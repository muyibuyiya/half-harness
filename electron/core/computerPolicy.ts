// N-phase permission policy, time-limited task grants, sensitive action classifier,
// and user-allowlisted application launcher guard for Windows Computer Use.
import { basename, isAbsolute } from 'node:path';
import type { ComputerAction, ComputerPermission } from '../../shared/computer';

export type ActionCategory = 'observe' | 'navigate' | 'pointer' | 'edit' | 'launch';
export type RiskClass = 'safe' | 'sensitive' | 'unclassified';

export interface TaskGrant {
  id: string;
  taskId: string;
  appIdentity: string;
  categories: ActionCategory[];
  expiresAt: number;
  maxSteps: number;
  usedSteps: number;
  revoked: boolean;
}

export interface AllowedAppEntry {
  id: string;
  name: string;
  executablePath: string;
}

const SENSITIVE_PATTERNS: RegExp[] = [
  // Delete / destructive
  /\b(delete|remove|erase|purge|destroy|format|wipe|uninstall|drop|clear all)\b/i,
  /(删除|移除|清空|卸载|销毁|格式化|永久删除|削除|消去)/,
  // Send / publish / external transmission
  /\b(send|submit|publish|post|tweet|reply|forward|share|export|upload|email|mail)\b/i,
  /(发送|提交|发布|转发|分享|上传|群发|送信|公開|投稿)/,
  // Payment / financial
  /\b(pay|purchase|checkout|buy|order|transfer|withdraw|confirm payment|charge|billing|subscribe)\b/i,
  /(支付|付款|购买|下单|转账|提现|充值|结算|订阅|購入|決済|送金)/,
  // Permissions / security / credentials
  /\b(grant|revoke|admin|elevate|sudo|uac|password|secret|token|api ?key|credential|sign in|log ?in|authorize|permission|security)\b/i,
  /(权限|管理员|提权|密码|密钥|口令|凭据|授权|登录|安全设置|パスワード|権限|承認)/
];

const DENIED_APP_EXECUTABLES = new Set([
  'cmd.exe',
  'powershell.exe',
  'pwsh.exe',
  'windowsterminal.exe',
  'wt.exe',
  'conhost.exe',
  'openconsole.exe',
  'regedit.exe',
  'taskmgr.exe',
  'mmc.exe',
  'msiexec.exe',
  'rundll32.exe',
  'wscript.exe',
  'cscript.exe',
  'mshta.exe',
  'consent.exe'
]);

export function categorizeAction(action: ComputerAction): ActionCategory | null {
  if (['up', 'down', 'left', 'right', 'activate', 'pageUp', 'pageDown', 'homeKey', 'endKey', 'wheelUp', 'wheelDown'].includes(action)) {
    return 'navigate';
  }
  if (['hover', 'buttonClick', 'click', 'check', 'uncheck', 'select', 'rightClick', 'doubleClick', 'drag'].includes(action)) {
    return 'pointer';
  }
  if (['type', 'keyPress', 'hotkey'].includes(action)) {
    return 'edit';
  }
  return null;
}

export function classifyActionRisk(input: {
  action: ComputerAction;
  label?: string;
  text?: string;
  hotkey?: string;
}): RiskClass {
  const category = categorizeAction(input.action);
  if (!category) return 'unclassified';

  // Hotkeys that close windows or could submit/destructive-act are sensitive unless strictly benign navigation/copy
  if (input.action === 'hotkey') {
    const combo = (input.hotkey ?? input.text ?? '').trim();
    if (!['Ctrl+C', 'Ctrl+A', 'Ctrl+F', 'Alt+Left', 'Alt+Right'].includes(combo)) {
      return 'sensitive';
    }
  }

  // Enter / Delete key presses can submit forms or delete items
  if (input.action === 'keyPress') {
    const k = (input.text ?? '').trim().toLowerCase();
    if (k === 'enter' || k === 'delete') return 'sensitive';
  }

  // Check label and text against sensitive patterns
  const combined = `${input.label ?? ''} ${input.text ?? ''}`.trim();
  if (combined) {
    for (const pattern of SENSITIVE_PATTERNS) {
      if (pattern.test(combined)) return 'sensitive';
    }
  }

  // Dragging or right-clicking without a clear benign label requires confirmation
  if (input.action === 'drag' && !input.label) return 'unclassified';

  return 'safe';
}

export class ComputerPolicyManager {
  private grants = new Map<string, TaskGrant>();
  private now: () => number;

  constructor(now: () => number = () => Date.now()) {
    this.now = now;
  }

  createTaskGrant(params: {
    id: string;
    taskId: string;
    appIdentity: string;
    categories: ActionCategory[];
    ttlMs: number;
    maxSteps: number;
  }): TaskGrant | null {
    if (!params.id || !params.taskId || !params.appIdentity) return null;
    if (!params.categories.length || params.ttlMs <= 0 || params.ttlMs > 300_000) return null;
    if (!Number.isInteger(params.maxSteps) || params.maxSteps < 1 || params.maxSteps > 20) return null;
    const grant: TaskGrant = {
      id: params.id,
      taskId: params.taskId,
      appIdentity: params.appIdentity,
      categories: Array.from(new Set(params.categories)),
      expiresAt: this.now() + params.ttlMs,
      maxSteps: params.maxSteps,
      usedSteps: 0,
      revoked: false
    };
    this.grants.set(grant.id, grant);
    return grant;
  }

  revokeGrant(grantId: string) {
    const g = this.grants.get(grantId);
    if (g) g.revoked = true;
    this.grants.delete(grantId);
  }

  revokeForTask(taskId: string) {
    for (const [id, g] of this.grants) {
      if (g.taskId === taskId) {
        g.revoked = true;
        this.grants.delete(id);
      }
    }
  }

  revokeAll() {
    for (const g of this.grants.values()) g.revoked = true;
    this.grants.clear();
  }

  /**
   * Decides whether an action can proceed automatically under an active TaskGrant
   * or must fall back to explicit step-by-step confirmation (or be denied).
   */
  evaluate(params: {
    permission: ComputerPermission;
    action: ComputerAction;
    label?: string;
    text?: string;
    taskId?: string;
    appIdentity?: string;
    grantId?: string;
  }): 'deny' | 'confirm' | 'allow-grant' {
    if (params.permission === 'observe') return 'deny';

    const risk = classifyActionRisk({
      action: params.action,
      label: params.label,
      text: params.text
    });
    // Sensitive or unclassifiable actions NEVER auto-run under a task grant
    if (risk !== 'safe') return 'confirm';

    if (params.permission !== 'task' || !params.grantId || !params.taskId || !params.appIdentity) {
      return 'confirm';
    }

    const grant = this.grants.get(params.grantId);
    if (!grant || grant.revoked || this.now() >= grant.expiresAt) return 'confirm';
    if (grant.taskId !== params.taskId || grant.appIdentity !== params.appIdentity) return 'confirm';
    if (grant.usedSteps >= grant.maxSteps) return 'confirm';

    const category = categorizeAction(params.action);
    if (!category || !grant.categories.includes(category)) return 'confirm';

    return 'allow-grant';
  }

  consumeGrantStep(grantId: string): boolean {
    const grant = this.grants.get(grantId);
    if (!grant || grant.revoked || this.now() >= grant.expiresAt || grant.usedSteps >= grant.maxSteps) {
      return false;
    }
    grant.usedSteps += 1;
    return true;
  }

  static validateAllowedApp(entry: AllowedAppEntry): boolean {
    if (!entry || !entry.id || !entry.name || !entry.executablePath) return false;
    if (!isAbsolute(entry.executablePath)) return false;
    const exe = basename(entry.executablePath).toLowerCase();
    if (!exe.endsWith('.exe')) return false;
    if (DENIED_APP_EXECUTABLES.has(exe)) return false;
    return true;
  }
}
