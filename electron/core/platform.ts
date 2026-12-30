import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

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

/**
 * Resolve Windows PowerShell via absolute system path so `spawn` never fails with ENOENT
 * even when `System32\WindowsPowerShell\v1.0` is missing from PATH.
 */
export function resolveWindowsPowerShell(): string {
  const sysRoot = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows';
  const candidates = [
    path.join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    path.join(sysRoot, 'Sysnative', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return 'powershell.exe';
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
