import os from 'node:os';
import path from 'node:path';
import type { ApprovalMode, ExecutionMode, HarnessConfig, ToolRisk } from './types';

const authority: ApprovalMode[] = ['read-only', 'ask', 'auto', 'unrestricted'];

export function leastAuthority(...modes: ApprovalMode[]): ApprovalMode {
  return authority[Math.min(...modes.map(mode => authority.indexOf(mode)))] ?? 'read-only';
}

export interface PolicyDecision {
  action: 'allow' | 'ask' | 'deny';
  reason?: string;
  matchedDenyRule?: string;
  warningTag?: string;
  canRememberSession: boolean;
}

const SENSITIVE_DIR_FRAGMENTS = [
  '.ssh',
  '.aws',
  '.gnupg',
  '.kube',
  '.docker',
  'AppData/Roaming/Half Harness/config-v3.json',
  'AppData/Roaming/Electron/config-v3.json'
];

const SYSTEM_PROTECTED_PREFIXES_WIN = [
  'c:/windows',
  'c:/program files',
  'c:/program files (x86)',
  'c:/programdata'
];

const SYSTEM_PROTECTED_PREFIXES_POSIX = ['/etc', '/usr', '/bin', '/sbin', '/boot', '/sys', '/proc'];

function normalizePathForCompare(p: string): string {
  const resolved = path.resolve(p).replace(/\\/g, '/').replace(/\/+$/, '');
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

export function isPathInsideDir(targetPath: string, parentDir: string): boolean {
  if (!targetPath || !parentDir) return false;
  const normTarget = normalizePathForCompare(targetPath);
  const normParent = normalizePathForCompare(parentDir);
  return normTarget === normParent || normTarget.startsWith(`${normParent}/`);
}

/**
 * Splits a shell command into individual chained segments while respecting single/double quotes
 * and backslash escapes. Detects subshell/command substitution constructs (`$(...)`, backticks,
 * `iex`, `Invoke-Expression`) so allowlisted prefixes can NEVER be bypassed via command chaining.
 */
export function splitShellCommandSegments(command: string): {
  segments: string[];
  hasSubshellOrEval: boolean;
} {
  const segments: string[] = [];
  let cur = '';
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  let hasSubshellOrEval = false;

  for (let i = 0; i < command.length; i++) {
    const ch = command[i];
    const next = command[i + 1] ?? '';

    if (escaped) {
      cur += ch;
      escaped = false;
      continue;
    }

    if (ch === '\\' && !inSingle) {
      escaped = true;
      cur += ch;
      continue;
    }

    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      cur += ch;
      continue;
    }

    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      cur += ch;
      continue;
    }

    if (!inSingle) {
      // Detect subshells / command substitution
      if ((ch === '$' && next === '(') || ch === '`') {
        hasSubshellOrEval = true;
      }
    }

    if (!inSingle && !inDouble) {
      // Split on ;, &&, ||, |, &, or newline
      if (ch === ';' || ch === '\n' || ch === '\r') {
        if (cur.trim()) segments.push(cur.trim());
        cur = '';
        continue;
      }
      if ((ch === '&' && next === '&') || (ch === '|' && next === '|')) {
        if (cur.trim()) segments.push(cur.trim());
        cur = '';
        i++; // skip second char
        continue;
      }
      if (ch === '|' || ch === '&') {
        if (cur.trim()) segments.push(cur.trim());
        cur = '';
        continue;
      }
    }

    cur += ch;
  }

  if (cur.trim()) segments.push(cur.trim());

  if (/\b(invoke-expression|iex|eval)\b/i.test(command)) {
    hasSubshellOrEval = true;
  }

  return { segments, hasSubshellOrEval };
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Segment-aware, hyphen-safe deny matcher. Prevents false positives like `Format-List` or
 * `--format` matching `format`, while catching dangerous patterns inside any chained segment.
 */
export function matchDenyPattern(command: string, patterns: string[]): string | null {
  const { segments } = splitShellCommandSegments(command);
  const targets = segments.length > 0 ? segments : [command];

  for (const raw of patterns) {
    const pat = raw.trim();
    if (!pat) continue;
    const patLower = pat.toLowerCase();

    for (const seg of targets) {
      // Strip single/double quoted string literals to avoid matching plain echo text
      const unquoted = seg.replace(/'[^']*'|"[^"]*"/g, ' ');

      if (patLower === 'format') {
        if (/^\s*format(?:\.com|\.exe)?\s+(?:[a-z]:|\/[a-z])/i.test(unquoted)) {
          return raw;
        }
        continue;
      }

      if (/\s/.test(pat)) {
        const tokens = pat.split(/\s+/).map(escapeRegex).join('\\s+');
        const re = new RegExp(`(?:^|[\\s(])${tokens}(?:$|[\\s)/\\\\])`, 'i');
        if (re.test(unquoted)) return raw;
        continue;
      }

      const escaped = escapeRegex(pat);
      const re = new RegExp(
        `^\\s*(?:[a-z]:\\\\[^\\s]*\\\\)?${escaped}(?:\\.exe|\\.com|\\.bat|\\.cmd)?(?:$|\\s)`,
        'i'
      );
      if (re.test(unquoted)) return raw;
    }
  }
  return null;
}

/**
 * Returns true ONLY if the command contains NO subshell/eval tricks, has at least one segment,
 * NO segment matches a deny pattern, and EVERY chained segment starts with an allowlisted prefix.
 */
export function isCommandFullyAllowlisted(
  command: string,
  allowPrefixes: string[],
  denyPatterns: string[]
): boolean {
  const trimmed = command.trim();
  if (!trimmed) return false;
  if (matchDenyPattern(trimmed, denyPatterns)) return false;

  const { segments, hasSubshellOrEval } = splitShellCommandSegments(trimmed);
  if (hasSubshellOrEval || segments.length === 0) return false;

  const normalizedPrefixes = allowPrefixes
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);
  if (normalizedPrefixes.length === 0) return false;

  return segments.every((seg) => {
    const lower = seg.toLowerCase();
    return normalizedPrefixes.some(
      (pref) => lower === pref || lower.startsWith(`${pref} `) || lower.startsWith(`${pref}\t`)
    );
  });
}

export interface FilePathPolicyAssessment {
  resolvedPath: string;
  insideWorkspace: boolean;
  isSensitivePath: boolean;
  isSystemPath: boolean;
  reason?: string;
}

/**
 * Evaluates a target filesystem path against workspace boundaries and sensitive/system directories.
 */
export function evaluateFilePathPolicy(opts: {
  targetPath: string;
  workspaceDir?: string;
  defaultScratchDir?: string;
  defaultProjectsDir?: string;
}): FilePathPolicyAssessment {
  const resolved = path.resolve(opts.targetPath);
  const norm = normalizePathForCompare(resolved);
  const homeNorm = normalizePathForCompare(os.homedir());

  const allowedRoots = [
    opts.workspaceDir,
    opts.defaultScratchDir,
    opts.defaultProjectsDir
  ].filter((d): d is string => Boolean(d && d.trim()));

  const insideWorkspace = allowedRoots.some((root) => isPathInsideDir(resolved, root));

  let isSensitivePath = false;
  let sensitiveReason: string | undefined;

  for (const frag of SENSITIVE_DIR_FRAGMENTS) {
    const fragNorm = frag.toLowerCase();
    const homeCandidate = `${homeNorm}/${fragNorm}`;
    if (norm === homeCandidate || norm.startsWith(`${homeCandidate}/`) || norm.includes(`/${fragNorm}/`) || norm.endsWith(`/${fragNorm}`)) {
      isSensitivePath = true;
      sensitiveReason = `敏感凭证或密钥路径 (${frag})`;
      break;
    }
  }

  let isSystemPath = false;
  const sysPrefixes =
    process.platform === 'win32' ? SYSTEM_PROTECTED_PREFIXES_WIN : SYSTEM_PROTECTED_PREFIXES_POSIX;
  for (const pref of sysPrefixes) {
    if (norm === pref || norm.startsWith(`${pref}/`)) {
      isSystemPath = true;
      if (!sensitiveReason) sensitiveReason = `系统受保护目录 (${pref})`;
      break;
    }
  }

  return {
    resolvedPath: resolved,
    insideWorkspace,
    isSensitivePath,
    isSystemPath,
    reason: sensitiveReason
  };
}

/**
 * Single source of truth for evaluating whether a tool call is allowed, needs user approval,
 * or is denied under the current execution mode, approval tier, FS sandbox, and shell rules.
 */
export function evaluateToolPolicy(opts: {
  toolName: string;
  args: Record<string, unknown>;
  risk: ToolRisk;
  isCollabTool: boolean;
  executionMode: ExecutionMode;
  approvalMode: ApprovalMode;
  config: HarnessConfig;
  workspaceDir: string;
  resolvedFilePath?: string;
  sessionAutoApproved: Set<string>;
}): PolicyDecision {
  const {
    toolName,
    args,
    risk,
    isCollabTool,
    executionMode,
    approvalMode,
    config,
    workspaceDir,
    resolvedFilePath,
    sessionAutoApproved
  } = opts;

  // 1. Plan mode & read-only mode hard gates
  if (!isCollabTool && risk !== 'read' && executionMode === 'plan') {
    return {
      action: 'deny',
      reason:
        '已拦截：当前处于规划模式（Plan Mode），请先使用只读工具与 update_plan 输出方案，待用户批准切换执行后再改动文件。',
      canRememberSession: false
    };
  }

  if (!isCollabTool && risk !== 'read' && approvalMode === 'read-only') {
    return {
      action: 'deny',
      reason: '已拦截：当前处于仅只读模式。',
      canRememberSession: false
    };
  }

  // 2. Unrestricted mode bypasses all interactive prompts
  if (approvalMode === 'unrestricted') {
    return { action: 'allow', canRememberSession: false };
  }

  // 3. Shell command chain & deny-list inspection
  const isCmdTool = toolName === 'run_command' || toolName === 'start_background_process';
  if (isCmdTool) {
    const cmdStr = String(args.command ?? '').trim();
    const denyPatterns = config.permissions?.denyCommandPatterns ?? [];
    const allowPrefixes = config.permissions?.allowCommandPrefixes ?? [];
    const matchedDeny = matchDenyPattern(cmdStr, denyPatterns);

    if (matchedDeny) {
      return {
        action: 'ask',
        matchedDenyRule: matchedDeny,
        warningTag: `⚠️ [高危拦截: ${matchedDeny.trim()}]`,
        canRememberSession: false
      };
    }

    if (isCommandFullyAllowlisted(cmdStr, allowPrefixes, denyPatterns)) {
      return { action: 'allow', canRememberSession: false };
    }
  }

  // 4. Filesystem sandbox boundary inspection (writes outside workspace OR sensitive paths)
  const isFsWriteTool = toolName === 'write_file' || toolName === 'edit_file';
  const isFsReadTool = toolName === 'read_file' || toolName === 'list_dir' || toolName === 'grep_files';
  if (resolvedFilePath && (isFsWriteTool || isFsReadTool)) {
    const fsEval = evaluateFilePathPolicy({
      targetPath: resolvedFilePath,
      workspaceDir,
      defaultScratchDir: config.defaultScratchDir,
      defaultProjectsDir: config.defaultProjectsDir
    });

    if (fsEval.isSensitivePath) {
      return {
        action: 'ask',
        warningTag: `⚠️ [敏感路径: ${fsEval.reason ?? fsEval.resolvedPath}]`,
        canRememberSession: false
      };
    }

    if (isFsWriteTool && fsEval.isSystemPath) {
      return {
        action: 'ask',
        warningTag: `⚠️ [系统目录写入保护]`,
        canRememberSession: false
      };
    }

    if (isFsWriteTool && workspaceDir && !fsEval.insideWorkspace) {
      return {
        action: 'ask',
        warningTag: '⚠️ [工作区外写入]',
        canRememberSession: false
      };
    }
  }

  // 5. Standard read / collab / auto / session-approved evaluation
  if (isCollabTool || risk === 'read' || approvalMode === 'auto' || sessionAutoApproved.has(toolName)) {
    return { action: 'allow', canRememberSession: true };
  }

  return { action: 'ask', canRememberSession: true };
}
