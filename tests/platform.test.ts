import { mkdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  extractAssetSha256,
  hydratePosixPath,
  selectReleaseAsset
} from '../electron/core/platform';
import { AppUpdater } from '../electron/core/updater';

describe('cross-platform helpers', () => {
  const tmpDirs: string[] = [];

  afterEach(() => {
    for (const d of tmpDirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it('selects platform-appropriate release assets across win32, linux, and darwin', () => {
    const assets = [
      {
        name: 'Half-Harness-1.2.1-Setup.exe',
        size: 140_000_000,
        browser_download_url: 'https://github.com/muyibuyiya/half-harness/releases/download/v1.2.1/Half-Harness-1.2.1-Setup.exe'
      },
      {
        name: 'Half-Harness-1.2.1-linux-x64.AppImage',
        size: 130_000_000,
        browser_download_url: 'https://github.com/muyibuyiya/half-harness/releases/download/v1.2.1/Half-Harness-1.2.1-linux-x64.AppImage'
      },
      {
        name: 'Half-Harness-1.2.1-linux-x64.deb',
        size: 110_000_000,
        browser_download_url: 'https://github.com/muyibuyiya/half-harness/releases/download/v1.2.1/Half-Harness-1.2.1-linux-x64.deb'
      },
      {
        name: 'Half-Harness-1.2.1-mac-arm64.dmg',
        size: 135_000_000,
        browser_download_url: 'https://github.com/muyibuyiya/half-harness/releases/download/v1.2.1/Half-Harness-1.2.1-mac-arm64.dmg'
      }
    ];

    expect(selectReleaseAsset(assets, 'win32', 'x64')?.name).toBe('Half-Harness-1.2.1-Setup.exe');
    expect(selectReleaseAsset(assets, 'linux', 'x64')?.name).toBe('Half-Harness-1.2.1-linux-x64.AppImage');
    expect(selectReleaseAsset(assets, 'darwin', 'arm64')?.name).toBe('Half-Harness-1.2.1-mac-arm64.dmg');
    expect(selectReleaseAsset(assets.slice(0, 1), 'darwin', 'arm64')).toBeUndefined();
  });

  it('extracts the exact per-asset SHA-256 when release notes list multiple platform checksums', () => {
    const winHash = 'a'.repeat(64);
    const linuxHash = 'b'.repeat(64);
    const notes = [
      '### Checksums',
      `- \`Half-Harness-1.2.1-Setup.exe\`: \`${winHash}\``,
      `- \`Half-Harness-1.2.1-linux-x64.AppImage\`: \`${linuxHash}\``
    ].join('\n');

    expect(extractAssetSha256(notes, 'Half-Harness-1.2.1-Setup.exe')).toBe(winHash);
    expect(extractAssetSha256(notes, 'Half-Harness-1.2.1-linux-x64.AppImage')).toBe(linuxHash);
  });

  it('hydrates missing POSIX user bin directories without touching Windows PATH', () => {
    const fakeHome = path.join(os.tmpdir(), `hh-home-${Date.now()}`);
    const localBin = path.join(fakeHome, '.local', 'bin');
    mkdirSync(localBin, { recursive: true });
    tmpDirs.push(fakeHome);

    const winEnv: NodeJS.ProcessEnv = { PATH: 'C:\\Windows\\System32' };
    expect(hydratePosixPath(winEnv, fakeHome, 'win32')).toBe('C:\\Windows\\System32');

    const posixEnv: NodeJS.ProcessEnv = { PATH: '/usr/bin' };
    const hydrated = hydratePosixPath(posixEnv, fakeHome, 'darwin');
    expect(hydrated).toContain(localBin);
    expect(posixEnv.PATH).toBe(hydrated);
  });

  it('reveals downloaded updates safely on Linux instead of executing Windows installer flags', async () => {
    const linuxHash = 'c'.repeat(64);
    const updater = new AppUpdater('1.2.0', () => undefined, 'linux', 'x64');
    const origFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async () =>
        Response.json({
          tag_name: 'v1.2.1',
          body: `\`Half-Harness-1.2.1-linux-x64.AppImage\`: \`${linuxHash}\``,
          assets: [
            {
              name: 'Half-Harness-1.2.1-Setup.exe',
              size: 100,
              browser_download_url: 'https://github.com/muyibuyiya/half-harness/releases/download/v1.2.1/Half-Harness-1.2.1-Setup.exe'
            },
            {
              name: 'Half-Harness-1.2.1-linux-x64.AppImage',
              size: 200,
              browser_download_url: 'https://github.com/muyibuyiya/half-harness/releases/download/v1.2.1/Half-Harness-1.2.1-linux-x64.AppImage'
            }
          ]
        })) as typeof fetch;

      const check = await updater.checkForUpdates();
      expect(check.status).toBe('available');
      expect(check.assetName).toBe('Half-Harness-1.2.1-linux-x64.AppImage');
      expect(check.expectedSha256).toBe(linuxHash);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
