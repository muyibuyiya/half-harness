import { spawn } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { shell } from 'electron';

function findBinary(candidates: string[]): string | null {
  const pathEnv = process.env.PATH || process.env.Path || '';
  const dirs = pathEnv.split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    for (const name of candidates) {
      const full = path.join(dir, name);
      if (existsSync(full)) return full;
    }
  }
  return null;
}

function cleanEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  return env;
}

export function detectExternalIdeBinary(): { name: string; bin: string } | null {
  const isWin = process.platform === 'win32';
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const candidates: Array<{ name: string; names: string[]; paths: string[] }> = [
    {
      name: 'VS Code',
      names: isWin ? ['code.cmd', 'code.exe'] : ['code'],
      paths: isWin
        ? [
            path.join(localAppData, 'Programs', 'Microsoft VS Code', 'bin', 'code.cmd'),
            'C:\\Program Files\\Microsoft VS Code\\bin\\code.cmd'
          ]
        : ['/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code']
    },
    {
      name: 'Cursor',
      names: isWin ? ['cursor.cmd', 'cursor.exe'] : ['cursor'],
      paths: isWin
        ? [path.join(localAppData, 'Programs', 'cursor', 'resources', 'app', 'bin', 'cursor.cmd')]
        : ['/Applications/Cursor.app/Contents/Resources/app/bin/cursor']
    },
    {
      name: 'Windsurf',
      names: isWin ? ['windsurf.cmd', 'windsurf.exe'] : ['windsurf'],
      paths: isWin
        ? [path.join(localAppData, 'Programs', 'Windsurf', 'bin', 'windsurf.cmd')]
        : ['/Applications/Windsurf.app/Contents/Resources/app/bin/windsurf']
    },
    {
      name: 'Antigravity',
      names: isWin ? ['antigravity.cmd', 'agy.cmd', 'antigravity.exe'] : ['antigravity', 'agy'],
      paths: []
    }
  ];

  for (const item of candidates) {
    const found = findBinary(item.names) ?? item.paths.find((p) => existsSync(p)) ?? null;
    if (found) return { name: item.name, bin: found };
  }
  return null;
}

export async function openInExternalIde(
  targetPath: string,
  line?: number
): Promise<{ ok: boolean; ide?: string; error?: string }> {
  if (!targetPath || !existsSync(targetPath)) {
    return { ok: false, error: '目标路径不存在' };
  }
  const detected = detectExternalIdeBinary();
  if (!detected) {
    const err = await shell.openPath(targetPath);
    return err ? { ok: false, error: err } : { ok: true, ide: '系统默认程序' };
  }
  const isFile = statSync(targetPath).isFile();
  const args =
    isFile && typeof line === 'number' && line > 0
      ? ['--goto', `${targetPath}:${line}`]
      : [targetPath];

  const isCmd = process.platform === 'win32' && /\.(cmd|bat)$/i.test(detected.bin);
  const child = isCmd
    ? spawn('cmd.exe', ['/d', '/s', '/c', detected.bin, ...args], {
        env: cleanEnv(),
        detached: true,
        stdio: 'ignore',
        windowsHide: true
      })
    : spawn(detected.bin, args, {
        env: cleanEnv(),
        detached: true,
        stdio: 'ignore',
        windowsHide: true
      });
  child.unref();
  return { ok: true, ide: detected.name };
}

export function openInExternalTerminal(dirPath: string): { ok: boolean; error?: string } {
  const cwd = dirPath && existsSync(dirPath) ? dirPath : os.homedir();
  const env = cleanEnv();

  if (process.platform === 'win32') {
    const wt = findBinary(['wt.exe']);
    if (wt) {
      const child = spawn(wt, ['-d', cwd], { env, detached: true, stdio: 'ignore' });
      child.unref();
      return { ok: true };
    }
    const child = spawn('cmd.exe', ['/c', 'start', 'powershell.exe', '-NoExit'], {
      cwd,
      env,
      detached: true,
      stdio: 'ignore',
      windowsHide: false
    });
    child.unref();
    return { ok: true };
  }

  if (process.platform === 'darwin') {
    const child = spawn('open', ['-a', 'Terminal', cwd], { env, detached: true, stdio: 'ignore' });
    child.unref();
    return { ok: true };
  }

  const linuxTerm = findBinary(['x-terminal-emulator', 'gnome-terminal', 'konsole', 'alacritty', 'kitty']);
  if (!linuxTerm) return { ok: false, error: '未找到可用的系统终端' };
  const child = spawn(linuxTerm, [], { cwd, env, detached: true, stdio: 'ignore' });
  child.unref();
  return { ok: true };
}
