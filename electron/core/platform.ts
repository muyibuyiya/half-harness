import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { WindowsShellPreference, WindowsShellStatus } from '../../shared/types';

export interface ReleaseAssetCandidate {
  name: string;
  size: number;
  browser_download_url: string;
  digest?: string;
}

/**
 * On macOS/Linux GUI launches, process.env.PATH often omits Homebrew, npm global,
 * nvm, Cargo, and ~/.local/bin directories. Append existing standard binary dirs
 * without spawning a blocking login shell.
 */
export function hydratePosixPath(
  env: NodeJS.ProcessEnv = process.env,
  homeDir: string = os.homedir(),
  platform: NodeJS.Platform = process.platform
): string {
  const current = env.PATH || env.Path || '';
  if (platform === 'win32') return current;

  const existingParts = current.split(':').filter(Boolean);
  const seen = new Set(existingParts);
  const candidates: string[] = [
    '/opt/homebrew/bin',
    '/opt/homebrew/sbin',
    '/usr/local/bin',
    '/usr/local/sbin',
    path.join(homeDir, '.local', 'bin'),
    path.join(homeDir, '.npm-global', 'bin'),
    path.join(homeDir, '.volta', 'bin'),
    path.join(homeDir, '.cargo', 'bin'),
    path.join(homeDir, 'bin'),
    '/usr/bin',
    '/bin',
    '/usr/sbin',
    '/sbin'
  ];

  // Include newest installed nvm node bin directory if present
  const nvmDir = path.join(homeDir, '.nvm', 'versions', 'node');
  try {
    if (existsSync(nvmDir)) {
      const versions = readdirSync(nvmDir)
        .filter((v) => /^v\d+/i.test(v))
        .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
      if (versions[0]) {
        candidates.unshift(path.join(nvmDir, versions[0], 'bin'));
      }
    }
  } catch {
    // ignore unreadable nvm dir
  }

  for (const dir of candidates) {
    if (!seen.has(dir) && existsSync(dir)) {
      existingParts.push(dir);
      seen.add(dir);
    }
  }

  const next = existingParts.join(':');
  env.PATH = next;
  return next;
}

/**
 * Terminate a spawned shell command and its entire process tree cleanly across
 * Windows (taskkill /T /F) and POSIX (negative PID process group signal).
 */
export function terminateChildProcess(
  child: ChildProcess,
  platform: NodeJS.Platform = process.platform,
  signal: NodeJS.Signals = 'SIGTERM'
): void {
  const pid = child.pid;
  if (platform === 'win32' && pid && child.exitCode === null) {
    const killer = spawn(
      path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'),
      ['/PID', String(pid), '/T', '/F'],
      { windowsHide: true }
    );
    killer.on('error', () => {
      try {
        child.kill();
      } catch {
        // ignore
      }
    });
    killer.on('close', (code) => {
      if (code) {
        try {
          child.kill();
        } catch {
          // ignore
        }
      }
    });
    return;
  }

  if (platform !== 'win32' && pid && child.exitCode === null) {
    try {
      // Negative PID signals the detached process group on POSIX
      process.kill(-pid, signal);
      return;
    } catch {
      // Fall back to direct child signal if not group leader
    }
  }

  try {
    child.kill(signal);
  } catch {
    // ignore
  }
}

let currentWindowsShellPreference: WindowsShellPreference = 'auto';

export function setWindowsShellPreference(pref?: WindowsShellPreference): void {
  if (pref === 'pwsh' || pref === 'powershell' || pref === 'auto') {
    currentWindowsShellPreference = pref;
  } else {
    currentWindowsShellPreference = 'auto';
  }
}

export function getWindowsShellPreference(): WindowsShellPreference {
  return currentWindowsShellPreference;
}

function findExecutableInPath(
  exeNames: string[],
  env: NodeJS.ProcessEnv = process.env,
  existsFn: (p: string) => boolean = existsSync
): string | null {
  const pathEnv = env.PATH || env.Path || '';
  if (!pathEnv) return null;
  for (const rawDir of pathEnv.split(';')) {
    const dir = rawDir.trim().replace(/^"+|"+$/g, '');
    if (!dir) continue;
    for (const name of exeNames) {
      const full = path.join(dir, name);
      if (existsFn(full)) return full;
    }
  }
  return null;
}

/**
 * Detect installed PowerShell 7+ (`pwsh.exe`) via standard installation paths first
 * (so freshly winget-installed pwsh is discovered without restarting Electron), then PATH.
 */
export function detectPwshExecutable(
  env: NodeJS.ProcessEnv = process.env,
  existsFn: (p: string) => boolean = existsSync
): string | null {
  const programFiles = env.ProgramFiles || 'C:\\Program Files';
  const programFilesX86 = env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const localAppData = env.LOCALAPPDATA || '';
  const userProfile = env.USERPROFILE || os.homedir();

  const candidates: string[] = [
    path.join(programFiles, 'PowerShell', '7', 'pwsh.exe'),
    path.join(programFiles, 'PowerShell', '7-preview', 'pwsh.exe'),
    path.join(programFilesX86, 'PowerShell', '7', 'pwsh.exe')
  ];
  if (localAppData) {
    candidates.push(
      path.join(localAppData, 'Microsoft', 'PowerShell', '7', 'pwsh.exe'),
      path.join(localAppData, 'Microsoft', 'WindowsApps', 'pwsh.exe')
    );
  }
  if (userProfile) {
    candidates.push(
      path.join(userProfile, 'scoop', 'shims', 'pwsh.exe'),
      path.join(userProfile, '.dotnet', 'tools', 'pwsh.exe')
    );
  }

  for (const candidate of candidates) {
    if (existsFn(candidate)) return candidate;
  }
  return findExecutableInPath(['pwsh.exe'], env, existsFn);
}

export function detectWingetExecutable(
  env: NodeJS.ProcessEnv = process.env,
  existsFn: (p: string) => boolean = existsSync
): string | null {
  const localAppData = env.LOCALAPPDATA || '';
  if (localAppData) {
    const appAlias = path.join(localAppData, 'Microsoft', 'WindowsApps', 'winget.exe');
    if (existsFn(appAlias)) return appAlias;
  }
  return findExecutableInPath(['winget.exe'], env, existsFn);
}

export function resolveLegacyWindowsPowerShell(
  env: NodeJS.ProcessEnv = process.env,
  existsFn: (p: string) => boolean = existsSync
): string {
  const sysRoot = env.SystemRoot || env.WINDIR || 'C:\\Windows';
  const candidates = [
    path.join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    path.join(sysRoot, 'Sysnative', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  ];
  for (const candidate of candidates) {
    if (existsFn(candidate)) return candidate;
  }
  return 'powershell.exe';
}

export function resolveWindowsShellInfo(
  pref: WindowsShellPreference = currentWindowsShellPreference,
  opts?: {
    platform?: NodeJS.Platform;
    env?: NodeJS.ProcessEnv;
    existsFn?: (p: string) => boolean;
  }
): WindowsShellStatus {
  const platform = opts?.platform ?? process.platform;
  const env = opts?.env ?? process.env;
  const existsFn = opts?.existsFn ?? existsSync;

  if (platform !== 'win32') {
    return {
      platform,
      preference: pref,
      activeKind: 'posix',
      executable: env.SHELL || '/bin/bash',
      pwshInstalled: false,
      pwshPath: null,
      wingetAvailable: false
    };
  }

  const pwshPath = detectPwshExecutable(env, existsFn);
  const wingetAvailable = Boolean(detectWingetExecutable(env, existsFn));
  const usePwsh = pref !== 'powershell' && Boolean(pwshPath);
  const executable = usePwsh && pwshPath ? pwshPath : resolveLegacyWindowsPowerShell(env, existsFn);

  return {
    platform,
    preference: pref,
    activeKind: usePwsh ? 'pwsh' : 'powershell',
    executable,
    pwshInstalled: Boolean(pwshPath),
    pwshPath,
    wingetAvailable
  };
}

/**
 * Resolve the active Windows PowerShell executable (pwsh 7+ when preferred & installed,
 * otherwise Windows PowerShell 5.1 via absolute system path).
 */
export function resolveWindowsPowerShell(pref?: WindowsShellPreference): string {
  return resolveWindowsShellInfo(pref ?? currentWindowsShellPreference).executable;
}

export const PWSH_DOWNLOAD_URL = 'https://github.com/PowerShell/PowerShell/releases/latest';

export function installPwshViaWinget(
  onProgress?: (line: string) => void
): Promise<{ ok: boolean; status: WindowsShellStatus; message: string; fallbackUrl?: string }> {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') {
      resolve({
        ok: false,
        status: resolveWindowsShellInfo(),
        message: '仅 Windows 平台支持自动安装 PowerShell 7。'
      });
      return;
    }

    const existing = resolveWindowsShellInfo();
    if (existing.pwshInstalled) {
      resolve({
        ok: true,
        status: existing,
        message: `已检测到 PowerShell 7 (${existing.pwshPath})`
      });
      return;
    }

    const wingetExe = detectWingetExecutable();
    if (!wingetExe) {
      resolve({
        ok: false,
        status: existing,
        message: '未检测到 winget，请通过微软官方发布页手动下载安装 PowerShell 7。',
        fallbackUrl: PWSH_DOWNLOAD_URL
      });
      return;
    }

    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;

    onProgress?.('正在通过 winget 下载并安装 Microsoft.PowerShell（如弹出系统 UAC 授权请点击“是”）...');
    const child = spawn(
      wingetExe,
      [
        'install',
        '--id',
        'Microsoft.PowerShell',
        '--exact',
        '--source',
        'winget',
        '--accept-package-agreements',
        '--accept-source-agreements',
        '--disable-interactivity'
      ],
      { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }
    );

    let lastLine = '';
    const handleChunk = (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      for (const raw of text.split(/\r?\n|\r/)) {
        const cleaned = raw.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').trim();
        if (!cleaned || /^[-\\|/]+$/.test(cleaned)) continue;
        lastLine = cleaned;
        onProgress?.(cleaned);
      }
    };

    child.stdout.on('data', handleChunk);
    child.stderr.on('data', handleChunk);

    child.on('error', (err) => {
      resolve({
        ok: false,
        status: resolveWindowsShellInfo(),
        message: `启动 winget 失败：${err.message}`,
        fallbackUrl: PWSH_DOWNLOAD_URL
      });
    });

    child.on('close', (code) => {
      const after = resolveWindowsShellInfo();
      if (after.pwshInstalled) {
        resolve({
          ok: true,
          status: after,
          message: `PowerShell 7 安装成功（${after.pwshPath}）`
        });
      } else {
        resolve({
          ok: false,
          status: after,
          message:
            code === 0
              ? '安装流程已结束但暂未扫描到 pwsh.exe，请稍后点击“重新检测”或重启应用。'
              : `winget 安装未完成（退出码 ${code ?? 'unknown'}）${lastLine ? `：${lastLine}` : ''}`,
          fallbackUrl: PWSH_DOWNLOAD_URL
        });
      }
    });
  });
}

/**
 * Select the most appropriate GitHub Release installer asset for the current platform/arch.
 */
export function selectReleaseAsset<T extends ReleaseAssetCandidate>(
  assets: T[],
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch
): T | undefined {
  const valid = assets.filter((a) => Boolean(a.name && a.browser_download_url));
  if (platform === 'win32') {
    return valid.find((a) => /setup\.exe$/i.test(a.name));
  }
  if (platform === 'linux') {
    const isArm = arch === 'arm64';
    const archMatch = (name: string) =>
      isArm ? /(arm64|aarch64)/i.test(name) : /(x86_64|x64|amd64)/i.test(name) || !/(arm64|aarch64)/i.test(name);
    return (
      valid.find((a) => /\.AppImage$/i.test(a.name) && archMatch(a.name)) ??
      valid.find((a) => /\.deb$/i.test(a.name) && archMatch(a.name)) ??
      valid.find((a) => /\.tar\.gz$/i.test(a.name) && /linux/i.test(a.name) && archMatch(a.name))
    );
  }
  if (platform === 'darwin') {
    const isArm = arch === 'arm64';
    const archMatch = (name: string) =>
      isArm ? /(arm64|apple)/i.test(name) : /(x64|intel|x86_64)/i.test(name);
    return (
      valid.find((a) => /\.dmg$/i.test(a.name) && archMatch(a.name)) ??
      valid.find((a) => /\.zip$/i.test(a.name) && /(mac|darwin)/i.test(a.name) && archMatch(a.name)) ??
      valid.find((a) => /\.dmg$/i.test(a.name))
    );
  }
  return undefined;
}

/**
 * Extract the SHA-256 checksum corresponding to a specific asset from GitHub Release notes.
 * Supports both multi-platform release notes (matching the asset filename near its hash)
 * and legacy single-asset notes.
 */
export function extractAssetSha256(notes?: string, assetName?: string): string | undefined {
  if (!notes) return undefined;
  if (assetName) {
    const escaped = assetName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const nameRe = new RegExp(escaped, 'i');
    const lines = notes.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (!nameRe.test(lines[i])) continue;
      const sameLine = /\b([a-f0-9]{64})\b/i.exec(lines[i]);
      if (sameLine) return sameLine[1].toLowerCase();
      if (i + 1 < lines.length) {
        const nextLine = /\b([a-f0-9]{64})\b/i.exec(lines[i + 1]);
        if (nextLine) return nextLine[1].toLowerCase();
      }
    }
  }
  const labeled = /sha-?256[^a-f0-9]{0,24}([a-f0-9]{64})/i.exec(notes);
  if (labeled) return labeled[1].toLowerCase();
  const bare = /\b([a-f0-9]{64})\b/i.exec(notes);
  return bare ? bare[1].toLowerCase() : undefined;
}
