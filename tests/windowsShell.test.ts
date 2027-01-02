import { describe, expect, it } from 'vitest';
import {
  detectPwshExecutable,
  detectWingetExecutable,
  getWindowsShellPreference,
  resolveWindowsShellInfo,
  setWindowsShellPreference
} from '../electron/core/platform';

describe('Windows Shell (pwsh / PowerShell 5.1) resolution', () => {
  const baseEnv: NodeJS.ProcessEnv = {
    ProgramFiles: 'C:\\Program Files',
    'ProgramFiles(x86)': 'C:\\Program Files (x86)',
    LOCALAPPDATA: 'C:\\Users\\demo\\AppData\\Local',
    USERPROFILE: 'C:\\Users\\demo',
    SystemRoot: 'C:\\Windows',
    PATH: 'C:\\Windows\\System32;C:\\Tools'
  };

  it('prefers pwsh in auto mode when installed in Program Files', () => {
    const pwsh = 'C:\\Program Files\\PowerShell\\7\\pwsh.exe';
    const legacy = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
    const exists = (p: string) => p === pwsh || p === legacy;

    const info = resolveWindowsShellInfo('auto', {
      platform: 'win32',
      env: baseEnv,
      existsFn: exists
    });
    expect(info.activeKind).toBe('pwsh');
    expect(info.executable).toBe(pwsh);
    expect(info.pwshInstalled).toBe(true);
    expect(info.pwshPath).toBe(pwsh);
  });

  it('falls back gracefully to PowerShell 5.1 when pwsh is not installed', () => {
    const legacy = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
    const winget = 'C:\\Users\\demo\\AppData\\Local\\Microsoft\\WindowsApps\\winget.exe';
    const exists = (p: string) => p === legacy || p === winget;

    const info = resolveWindowsShellInfo('auto', {
      platform: 'win32',
      env: baseEnv,
      existsFn: exists
    });
    expect(info.activeKind).toBe('powershell');
    expect(info.executable).toBe(legacy);
    expect(info.pwshInstalled).toBe(false);
    expect(info.wingetAvailable).toBe(true);
    expect(detectWingetExecutable(baseEnv, exists)).toBe(winget);
  });

  it('respects explicit powershell preference even when pwsh is installed', () => {
    const pwsh = 'C:\\Program Files\\PowerShell\\7\\pwsh.exe';
    const legacy = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
    const exists = (p: string) => p === pwsh || p === legacy;

    const info = resolveWindowsShellInfo('powershell', {
      platform: 'win32',
      env: baseEnv,
      existsFn: exists
    });
    expect(info.activeKind).toBe('powershell');
    expect(info.executable).toBe(legacy);
    expect(info.pwshInstalled).toBe(true);
  });

  it('discovers pwsh from PATH when not in standard folders', () => {
    const pathPwsh = 'C:\\Tools\\pwsh.exe';
    expect(detectPwshExecutable(baseEnv, (p) => p === pathPwsh)).toBe(pathPwsh);
  });

  it('returns posix shell info on non-Windows platforms and persists preference setter', () => {
    const info = resolveWindowsShellInfo('auto', {
      platform: 'darwin',
      env: { SHELL: '/bin/zsh' },
      existsFn: () => false
    });
    expect(info.activeKind).toBe('posix');
    expect(info.executable).toBe('/bin/zsh');
    expect(info.pwshInstalled).toBe(false);

    setWindowsShellPreference('pwsh');
    expect(getWindowsShellPreference()).toBe('pwsh');
    setWindowsShellPreference(undefined);
    expect(getWindowsShellPreference()).toBe('auto');
  });
});
