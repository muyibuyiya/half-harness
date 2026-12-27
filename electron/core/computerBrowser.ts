// R-phase isolated Playwright browser context controller.
// Uses ephemeral isolated context (never touches default browser profiles),
// enforces navigation/login/download safety boundaries, supports multi-tab tracking,
// unifies action results with Computer Use ActionResult, and reuses ComputerPolicyManager.
import { extname } from 'node:path';
import type { ActionResult, ComputerPermission } from '../../shared/computer';
import type { ComputerPolicyManager } from './computerPolicy';

export interface BrowserTabInfo {
  id: string;
  url: string;
  title: string;
  active: boolean;
}

export interface BrowserDriver {
  openTab(url: string): Promise<BrowserTabInfo>;
  navigate(tabId: string, url: string): Promise<BrowserTabInfo>;
  click(tabId: string, selector: string): Promise<boolean>;
  fill(tabId: string, selector: string, text: string): Promise<boolean>;
  closeTab(tabId: string): Promise<void>;
  listTabs(): Promise<BrowserTabInfo[]>;
  hasPasswordField(tabId: string): Promise<boolean>;
  dispose(): Promise<void>;
}

const BLOCKED_SCHEMES = new Set(['file:', 'chrome:', 'edge:', 'about:', 'javascript:', 'data:', 'vbscript:']);
const BLOCKED_DOWNLOAD_EXTS = new Set(['.exe', '.msi', '.bat', '.cmd', '.ps1', '.vbs', '.js', '.scr', '.com', '.dll']);
const LOGIN_OR_PAYMENT_URL_PATTERN = /(login|signin|sign-in|oauth|authorize|auth\/|checkout|payment|billing|bank|wallet)/i;

export function isAllowedNavigationUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (BLOCKED_SCHEMES.has(parsed.protocol.toLowerCase())) return false;
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isSensitiveBoundaryUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return LOGIN_OR_PAYMENT_URL_PATTERN.test(parsed.pathname + parsed.search + parsed.hostname);
  } catch {
    return true;
  }
}

export function isSafeDownloadFilename(filename: string): boolean {
  if (!filename || filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
    return false;
  }
  const ext = extname(filename).toLowerCase();
  return !BLOCKED_DOWNLOAD_EXTS.has(ext);
}

export class IsolatedComputerBrowser {
  private readonly maxTabs = 8;
  private disposed = false;

  constructor(
    private readonly driver: BrowserDriver,
    private readonly policy: ComputerPolicyManager,
    private readonly contextMeta: {
      isolatedProfile: true;
      downloadDir: string;
    }
  ) {
    if (!contextMeta.isolatedProfile || !contextMeta.downloadDir) {
      throw new Error('Browser context must use an isolated profile and dedicated download directory');
    }
  }

  get isolatedProfile() {
    return this.contextMeta.isolatedProfile;
  }

  get downloadDir() {
    return this.contextMeta.downloadDir;
  }

  validateDownload(filename: string): boolean {
    return !this.disposed && isSafeDownloadFilename(filename);
  }

  async openTab(
    url: string,
    auth: { permission: ComputerPermission; approved: boolean; taskId?: string; grantId?: string }
  ): Promise<{ result: ActionResult; tab?: BrowserTabInfo }> {
    if (this.disposed || !isAllowedNavigationUrl(url)) return { result: 'blocked' };
    const tabs = await this.driver.listTabs();
    if (tabs.length >= this.maxTabs) return { result: 'blocked' };

    const decision = this.policy.evaluate({
      permission: auth.permission,
      action: 'activate',
      label: isSensitiveBoundaryUrl(url) ? 'login/payment navigation' : 'open tab',
      taskId: auth.taskId,
      appIdentity: 'isolated-browser',
      grantId: auth.grantId
    });
    if (decision === 'deny') return { result: 'blocked' };
    if (decision === 'confirm' && !auth.approved) return { result: 'blocked' };
    if (decision === 'allow-grant' && auth.grantId && !this.policy.consumeGrantStep(auth.grantId)) {
      return { result: 'blocked' };
    }

    try {
      const tab = await this.driver.openTab(url);
      return { result: 'issued', tab };
    } catch {
      return { result: 'uncertain' };
    }
  }

  async navigate(
    tabId: string,
    url: string,
    auth: { permission: ComputerPermission; approved: boolean; taskId?: string; grantId?: string }
  ): Promise<{ result: ActionResult; tab?: BrowserTabInfo }> {
    if (this.disposed || !isAllowedNavigationUrl(url)) return { result: 'blocked' };
    const sensitive = isSensitiveBoundaryUrl(url);
    const decision = this.policy.evaluate({
      permission: auth.permission,
      action: 'activate',
      label: sensitive ? 'login/payment page' : 'navigate',
      taskId: auth.taskId,
      appIdentity: 'isolated-browser',
      grantId: auth.grantId
    });
    if (decision === 'deny') return { result: 'blocked' };
    if ((decision === 'confirm' || sensitive) && !auth.approved) return { result: 'blocked' };
    if (decision === 'allow-grant' && auth.grantId && !this.policy.consumeGrantStep(auth.grantId)) {
      return { result: 'blocked' };
    }

    try {
      const tab = await this.driver.navigate(tabId, url);
      return { result: 'issued', tab };
    } catch {
      return { result: 'uncertain' };
    }
  }

  async click(
    tabId: string,
    selector: string,
    label: string,
    auth: { permission: ComputerPermission; approved: boolean; taskId?: string; grantId?: string }
  ): Promise<ActionResult> {
    if (this.disposed || !selector) return 'blocked';
    const hasPw = await this.driver.hasPasswordField(tabId).catch(() => true);
    const decision = this.policy.evaluate({
      permission: auth.permission,
      action: 'click',
      label: hasPw ? `${label} password login` : label,
      taskId: auth.taskId,
      appIdentity: 'isolated-browser',
      grantId: auth.grantId
    });
    if (decision === 'deny') return 'blocked';
    if ((decision === 'confirm' || hasPw) && !auth.approved) return 'blocked';
    if (decision === 'allow-grant' && auth.grantId && !this.policy.consumeGrantStep(auth.grantId)) {
      return 'blocked';
    }

    try {
      const ok = await this.driver.click(tabId, selector);
      return ok ? 'issued' : 'blocked';
    } catch {
      return 'uncertain';
    }
  }

  async fill(
    tabId: string,
    selector: string,
    text: string,
    label: string,
    auth: { permission: ComputerPermission; approved: boolean; taskId?: string; grantId?: string }
  ): Promise<ActionResult> {
    if (this.disposed || !selector || !text || text.length > 240) return 'blocked';
    const hasPw = await this.driver.hasPasswordField(tabId).catch(() => true);
    // Never auto-fill pages with password fields
    if (hasPw) return 'blocked';

    const decision = this.policy.evaluate({
      permission: auth.permission,
      action: 'type',
      label,
      text,
      taskId: auth.taskId,
      appIdentity: 'isolated-browser',
      grantId: auth.grantId
    });
    if (decision === 'deny') return 'blocked';
    if (decision === 'confirm' && !auth.approved) return 'blocked';
    if (decision === 'allow-grant' && auth.grantId && !this.policy.consumeGrantStep(auth.grantId)) {
      return 'blocked';
    }

    try {
      const ok = await this.driver.fill(tabId, selector, text);
      return ok ? 'issued' : 'blocked';
    } catch {
      return 'uncertain';
    }
  }

  async dispose() {
    if (this.disposed) return;
    this.disposed = true;
    await this.driver.dispose();
  }
}
