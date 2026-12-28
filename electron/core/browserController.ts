import { BrowserWindow, session, type WebContents } from 'electron';
import { mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { BrowserConfig, BrowserSiteCookieSummary } from './types';

export const BROWSER_PARTITION = 'persist:hh-browser';

function wildcardMatch(target: string, pattern: string): boolean {
  const clean = pattern.trim().toLowerCase();
  if (!clean) return false;
  const escaped = clean
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*');
  // Match either full URL or hostname/path substring cleanly
  if (clean.includes('*') || clean.includes('://')) {
    return new RegExp(escaped, 'i').test(target);
  }
  return target.toLowerCase().includes(clean);
}

/**
 * Validates a target URL against configured browser allow/deny rules.
 */
export function checkBrowserUrlPolicy(
  rawUrl: string,
  cfg: BrowserConfig
): { allowed: boolean; reason?: string } {
  const trimmed = rawUrl.trim();
  if (!/^https?:\/\//i.test(trimmed)) {
    return { allowed: false, reason: '仅允许访问 http:// 或 https:// 协议网址。' };
  }

  for (const pat of cfg.denyUrlPatterns ?? []) {
    if (pat.trim() && wildcardMatch(trimmed, pat)) {
      return {
        allowed: false,
        reason: `URL 被浏览器拒绝规则拦截（命中：${pat.trim()}），可在「设置 → 浏览器」中修改规则。`
      };
    }
  }

  const allowList = (cfg.allowUrlPatterns ?? []).map((p) => p.trim()).filter(Boolean);
  if (allowList.length > 0) {
    const ok = allowList.some((pat) => wildcardMatch(trimmed, pat));
    if (!ok) {
      return {
        allowed: false,
        reason: 'URL 不在浏览器允许列表中，可在「设置 → 浏览器 → 浏览器操作规则」中添加允许规则。'
      };
    }
  }

  return { allowed: true };
}

export interface BrowserConsoleEntry {
  level: 'verbose' | 'info' | 'warning' | 'error';
  message: string;
  line: number;
  sourceId: string;
  timestamp: number;
}

export class EmbeddedBrowserController {
  private activeWebviewContents: WebContents | null = null;
  private headlessWin: BrowserWindow | null = null;
  private sessionInitialized = false;
  private consoleLogs: BrowserConsoleEntry[] = [];
  private attachedConsoleSet = new WeakSet<WebContents>();

  constructor(
    private getBrowserConfig: () => BrowserConfig,
    private notifyOpenUrlInUi: (url: string) => void,
    private screenshotsDir?: string
  ) {}

  ensureSessionConfigured(): Electron.Session {
    const ses = session.fromPartition(BROWSER_PARTITION);
    if (!this.sessionInitialized) {
      this.sessionInitialized = true;
      ses.on('will-download', (_event, item) => {
        const cfg = this.getBrowserConfig();
        const dir = cfg.downloadDir || path.join(os.homedir(), 'Downloads');
        try {
          mkdirSync(dir, { recursive: true });
          const safeName = item.getFilename().replace(/[\\/:*?"<>|]+/g, '_');
          item.setSavePath(path.join(dir, safeName));
        } catch {
          // fallback to Electron default download location
        }
      });
    }
    return ses;
  }

  private attachConsoleListener(wc: WebContents): void {
    if (this.attachedConsoleSet.has(wc)) return;
    this.attachedConsoleSet.add(wc);
    const levelMap: Array<BrowserConsoleEntry['level']> = ['verbose', 'info', 'warning', 'error'];
    wc.on('console-message', (_event, level, message, line, sourceId) => {
      this.consoleLogs.push({
        level: levelMap[level] ?? 'info',
        message: String(message ?? '').slice(0, 1000),
        line: Number(line ?? 0),
        sourceId: String(sourceId ?? '').slice(0, 240),
        timestamp: Date.now()
      });
      if (this.consoleLogs.length > 80) {
        this.consoleLogs.splice(0, this.consoleLogs.length - 80);
      }
    });
  }

  registerWebview(wc: WebContents): void {
    this.activeWebviewContents = wc;
    this.attachConsoleListener(wc);
    wc.once('destroyed', () => {
      if (this.activeWebviewContents === wc) {
        this.activeWebviewContents = null;
      }
    });
  }

  private async getOrCreateWebContents(): Promise<WebContents> {
    this.ensureSessionConfigured();
    if (this.activeWebviewContents && !this.activeWebviewContents.isDestroyed()) {
      return this.activeWebviewContents;
    }
    if (!this.headlessWin || this.headlessWin.isDestroyed()) {
      this.headlessWin = new BrowserWindow({
        width: 1280,
        height: 820,
        show: false,
        webPreferences: {
          partition: BROWSER_PARTITION,
          contextIsolation: true,
          nodeIntegration: false
        }
      });
      this.attachConsoleListener(this.headlessWin.webContents);
      this.headlessWin.on('closed', () => {
        this.headlessWin = null;
      });
    }
    return this.headlessWin.webContents;
  }

  readConsoleLogs(errorsOnly = false): string {
    const items = errorsOnly
      ? this.consoleLogs.filter((e) => e.level === 'error' || e.level === 'warning')
      : this.consoleLogs;
    if (items.length === 0) {
      return errorsOnly
        ? '内置浏览器控制台暂无错误或警告日志。'
        : '内置浏览器控制台暂无日志输出。';
    }
    return items
      .slice(-50)
      .map((e) => {
        const src = e.sourceId ? ` (${e.sourceId}:${e.line})` : '';
        return `[${e.level.toUpperCase()}] ${e.message}${src}`;
      })
      .join('\n');
  }

  private waitForLoadSettle(wc: WebContents, timeoutMs = 15_000): Promise<void> {
    if (wc.isDestroyed()) return Promise.resolve();
    if (!wc.isLoadingMainFrame()) return Promise.resolve();
    return new Promise((resolve, reject) => {
      let settled = false;
      const cleanup = () => {
        clearTimeout(timer);
        if (!wc.isDestroyed()) {
          wc.removeListener('did-stop-loading', onStop);
          wc.removeListener('did-fail-load', onFail);
        }
      };
      const done = () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve();
      };
      const onStop = () => done();
      const onFail = (
        _event: Electron.Event,
        errorCode: number,
        errorDescription: string,
        _validatedURL: string,
        isMainFrame: boolean
      ) => {
        // -3 is ERR_ABORTED (commonly fired by redirects or superseded navigations)
        if (!isMainFrame || errorCode === -3) return;
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error(`${errorDescription || 'ERR_FAILED'} (${errorCode})`));
      };
      const timer = setTimeout(done, timeoutMs);
      wc.on('did-stop-loading', onStop);
      wc.on('did-fail-load', onFail);
    });
  }

  private static isAbortError(err: unknown): boolean {
    if (!err || typeof err !== 'object') return false;
    const e = err as { code?: unknown; errno?: unknown; message?: unknown };
    return (
      e.code === 'ERR_ABORTED' ||
      e.errno === -3 ||
      (typeof e.message === 'string' && e.message.includes('ERR_ABORTED'))
    );
  }

  async openUrl(rawUrl: string): Promise<string> {
    const trimmed = rawUrl.trim();
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    let url = withProto;
    try {
      url = new URL(withProto).toString();
    } catch {
      url = withProto;
    }
    const policy = checkBrowserUrlPolicy(url, this.getBrowserConfig());
    if (!policy.allowed) throw new Error(policy.reason || 'URL blocked by browser policy');

    const wasAlreadyMounted = Boolean(
      this.activeWebviewContents && !this.activeWebviewContents.isDestroyed()
    );

    // Open visible browser panel in RightDrawer so user can watch live
    this.notifyOpenUrlInUi(url);

    // Wait briefly for RightDrawer webview to mount or start navigating from UI
    if (!wasAlreadyMounted) {
      for (let i = 0; i < 20; i++) {
        if (this.activeWebviewContents && !this.activeWebviewContents.isDestroyed()) break;
        await new Promise((r) => setTimeout(r, 120));
      }
    } else {
      await new Promise((r) => setTimeout(r, 120));
    }

    const wc = await this.getOrCreateWebContents();

    // If the <webview> already started loading this navigation via UI, wait for it to finish first
    if (wc.isLoadingMainFrame()) {
      await this.waitForLoadSettle(wc, 15_000);
    }

    const sameOriginOrUrl = (a: string, b: string) => {
      try {
        const ua = new URL(a);
        const ub = new URL(b);
        return ua.href === ub.href || (ua.origin === ub.origin && ub.pathname === '/');
      } catch {
        return a === b;
      }
    };

    const currentUrl = wc.getURL();
    if (!currentUrl || currentUrl === 'about:blank' || !sameOriginOrUrl(currentUrl, url)) {
      try {
        await wc.loadURL(url);
      } catch (err) {
        if (EmbeddedBrowserController.isAbortError(err)) {
          // Client-side redirects (e.g. / -> /zh-cn/) or concurrent webview mounts emit ERR_ABORTED
          await new Promise((r) => setTimeout(r, 250));
          await this.waitForLoadSettle(wc, 10_000);
          const landed = wc.getURL();
          if (!landed || landed === 'about:blank') {
            throw err;
          }
        } else {
          throw err;
        }
      }
    }

    await new Promise((r) => setTimeout(r, 350));
    const title = wc.getTitle();
    const preview = await this.readPage(3000);
    return `Opened ${wc.getURL()} (${title || 'Untitled'})\n\n${preview}`;
  }

  async readPage(maxChars = 10_000): Promise<string> {
    const wc = await this.getOrCreateWebContents();
    const currentUrl = wc.getURL();
    if (!currentUrl || currentUrl === 'about:blank') {
      return '内置浏览器当前尚未打开任何页面，请先调用 browser_open 打开网址。';
    }
    const policy = checkBrowserUrlPolicy(currentUrl, this.getBrowserConfig());
    if (!policy.allowed) throw new Error(policy.reason || 'Current URL blocked by policy');

    const result = (await wc.executeJavaScript(`
      (() => {
        const title = document.title || '';
        const text = (document.body?.innerText || '').replace(/\\n{3,}/g, '\\n\\n').trim();
        const interactives = Array.from(document.querySelectorAll('a[href], button, input, textarea, select, [role="button"]'))
          .slice(0, 45)
          .map((el, idx) => {
            const tag = el.tagName.toLowerCase();
            const id = el.id ? '#' + el.id : '';
            const name = el.getAttribute('name') ? '[name="' + el.getAttribute('name') + '"]' : '';
            const label = (el.innerText || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('value') || '').trim().slice(0, 60);
            const href = el.getAttribute('href') || '';
            return { idx: idx + 1, tag, selector: id || (tag + name), label, href: href.slice(0, 120) };
          })
          .filter((x) => x.label || x.selector !== x.tag);
        return { title, url: location.href, text, interactives };
      })()
    `)) as {
      title: string;
      url: string;
      text: string;
      interactives: Array<{ idx: number; tag: string; selector: string; label: string; href: string }>;
    };

    const capped = Math.min(20_000, Math.max(800, maxChars));
    const elemLines = result.interactives
      .map((i) => `- [${i.tag}] ${i.label || '(unnamed)'} (${i.selector}${i.href ? ` → ${i.href}` : ''})`)
      .join('\n');

    return [
      `URL: ${result.url}`,
      `Title: ${result.title}`,
      '',
      '--- Page Text ---',
      result.text.slice(0, capped),
      elemLines ? `\n--- Key Interactive Elements (${result.interactives.length}) ---\n${elemLines}` : ''
    ].join('\n');
  }

  async clickElement(target: string): Promise<string> {
    const wc = await this.getOrCreateWebContents();
    const policy = checkBrowserUrlPolicy(wc.getURL(), this.getBrowserConfig());
    if (!policy.allowed) throw new Error(policy.reason || 'Current URL blocked by policy');

    const safeTarget = JSON.stringify(target.trim());
    const outcome = (await wc.executeJavaScript(`
      (() => {
        const q = ${safeTarget};
        let el = null;
        try { el = document.querySelector(q); } catch {}
        if (!el) {
          const ql = q.toLowerCase();
          const all = Array.from(document.querySelectorAll('a, button, [role="button"], input[type="submit"], input[type="button"]'));
          el = all.find((node) => (node.innerText || node.getAttribute('aria-label') || node.getAttribute('value') || '').trim().toLowerCase().includes(ql));
        }
        if (!el) return { ok: false, error: 'Element not found: ' + q };
        el.scrollIntoView({ behavior: 'instant', block: 'center' });
        el.click();
        return { ok: true, desc: (el.tagName + ' ' + (el.innerText || el.getAttribute('aria-label') || '').trim().slice(0, 60)).trim() };
      })()
    `)) as { ok: boolean; desc?: string; error?: string };

    if (!outcome.ok) throw new Error(outcome.error || 'Click failed');
    await new Promise((r) => setTimeout(r, 350));
    return `Clicked ${outcome.desc}. Current URL: ${wc.getURL()}`;
  }

  async typeIntoElement(selector: string, text: string, submit = false): Promise<string> {
    const wc = await this.getOrCreateWebContents();
    const policy = checkBrowserUrlPolicy(wc.getURL(), this.getBrowserConfig());
    if (!policy.allowed) throw new Error(policy.reason || 'Current URL blocked by policy');

    const outcome = (await wc.executeJavaScript(`
      (() => {
        const sel = ${JSON.stringify(selector.trim())};
        const val = ${JSON.stringify(text)};
        let el = null;
        try { el = document.querySelector(sel); } catch {}
        if (!el) {
          const sl = sel.toLowerCase();
          const inputs = Array.from(document.querySelectorAll('input, textarea'));
          el = inputs.find((n) => (n.getAttribute('placeholder') || n.getAttribute('aria-label') || n.getAttribute('name') || '').toLowerCase().includes(sl));
        }
        if (!el) return { ok: false, error: 'Input element not found: ' + sel };
        el.focus();
        const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        if (setter) setter.call(el, val);
        else el.value = val;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        if (${JSON.stringify(submit)}) {
          el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
          if (el.form) el.form.requestSubmit?.();
        }
        return { ok: true };
      })()
    `)) as { ok: boolean; error?: string };

    if (!outcome.ok) throw new Error(outcome.error || 'Type failed');
    return `Typed ${text.length} chars into "${selector}"${submit ? ' and submitted' : ''}.`;
  }

  async captureScreenshot(
    baseDir: string
  ): Promise<{ output: string; dataUrl: string; size: number; fileName: string }> {
    const wc = await this.getOrCreateWebContents();
    const img = await wc.capturePage();
    const dims = img.getSize();
    const png = img.toPNG();
    const outDir =
      this.screenshotsDir ||
      path.join(baseDir || path.join(os.homedir(), '.halfharness', 'scratch'), '.halfharness', 'screenshots');
    mkdirSync(outDir, { recursive: true });
    const fileName = `browser-${Date.now()}.png`;
    const filePath = path.join(outDir, fileName);
    writeFileSync(filePath, png);
    return {
      output: `Captured embedded browser screenshot (${dims.width}x${dims.height}) for ${wc.getURL()} → ${filePath}`,
      dataUrl: `data:image/png;base64,${png.toString('base64')}`,
      size: png.byteLength,
      fileName
    };
  }

  async capturePageDataUrl(): Promise<{ ok: boolean; dataUrl?: string; url?: string; title?: string; error?: string }> {
    try {
      const wc = await this.getOrCreateWebContents();
      const img = await wc.capturePage();
      return {
        ok: true,
        dataUrl: img.toDataURL(),
        url: wc.getURL(),
        title: wc.getTitle()
      };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async listSiteCookies(): Promise<BrowserSiteCookieSummary[]> {
    const ses = this.ensureSessionConfigured();
    const cookies = await ses.cookies.get({});
    const counts = new Map<string, number>();
    for (const c of cookies) {
      const dom = (c.domain || 'unknown').replace(/^\./, '');
      counts.set(dom, (counts.get(dom) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([domain, count]) => ({ domain, count }))
      .sort((a, b) => b.count - a.count || a.domain.localeCompare(b.domain));
  }

  async clearDomainCookies(domain: string): Promise<BrowserSiteCookieSummary[]> {
    const ses = this.ensureSessionConfigured();
    const cookies = await ses.cookies.get({});
    const target = domain.replace(/^\./, '').toLowerCase();
    for (const c of cookies) {
      const dom = (c.domain || '').replace(/^\./, '').toLowerCase();
      if (dom === target || dom.endsWith(`.${target}`)) {
        const protocol = c.secure ? 'https://' : 'http://';
        const url = `${protocol}${dom}${c.path || '/'}`;
        await ses.cookies.remove(url, c.name).catch(() => undefined);
      }
    }
    return this.listSiteCookies();
  }

  async clearAllData(): Promise<void> {
    const ses = this.ensureSessionConfigured();
    await ses.clearStorageData();
    await ses.clearCache();
  }

  dispose(): void {
    if (this.headlessWin && !this.headlessWin.isDestroyed()) {
      this.headlessWin.destroy();
      this.headlessWin = null;
    }
  }
}
