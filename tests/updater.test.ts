import crypto from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppUpdater, compareSemver, extractSha256FromNotes } from '../electron/core/updater';

describe('AppUpdater utilities', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('compares semantic versions including v-prefix and prereleases accurately', () => {
    expect(compareSemver('1.1.0', '1.0.0')).toBeGreaterThan(0);
    expect(compareSemver('v1.2.0', '1.1.9')).toBeGreaterThan(0);
    expect(compareSemver('1.1.0', 'v1.1.0')).toBe(0);
    expect(compareSemver('1.1.0', '1.1.0-rc.1')).toBeGreaterThan(0);
    expect(compareSemver('1.0.0', '1.1.0')).toBeLessThan(0);
    expect(compareSemver('1.2.0-rc.10', '1.2.0-rc.2')).toBeGreaterThan(0);
    expect(compareSemver('1.2.0-beta', '1.2.0-beta.1')).toBeLessThan(0);
    expect(compareSemver('1.2.0-1', '1.2.0-alpha')).toBeLessThan(0);
    expect(compareSemver('1.2.0-rc-2+abc', '1.2.0-rc-2+def')).toBe(0);
  });

  it('extracts published SHA-256 checksum from GitHub release notes', () => {
    const hash = 'a'.repeat(64);
    expect(extractSha256FromNotes(`SHA-256: \`${hash}\``)).toBe(hash);
    expect(extractSha256FromNotes(`Release notes without hash`)).toBeUndefined();
  });

  it('reuses a verified cached installer on disk and persists ready state across view switches', async () => {
    const assetName = `Half-Harness-test-cache-${Date.now()}-Setup.exe`;
    const cacheDir = path.join(os.tmpdir(), 'HalfHarnessUpdates');
    mkdirSync(cacheDir, { recursive: true });
    const cachedPath = path.join(cacheDir, assetName);
    const payload = Buffer.from('mock-installer-binary-payload');
    const expectedSha = crypto.createHash('sha256').update(payload).digest('hex');
    writeFileSync(cachedPath, payload);

    try {
      const events: string[] = [];
      const updater = new AppUpdater('1.1.1', (ev) => events.push(ev.stage), 'win32', 'x64');
      const res = await updater.downloadUpdate({
        downloadUrl: `https://github.com/muyibuyiya/half-harness/releases/download/v1.1.2/${assetName}`,
        assetName,
        expectedSha256: expectedSha
      });

      expect(res.ok).toBe(true);
      expect(res.filePath).toBe(cachedPath);
      expect(res.sha256).toBe(expectedSha);
      expect(events).toEqual(['ready']);
      expect(updater.getState().progress?.stage).toBe('ready');
      expect(updater.getState().progress?.filePath).toBe(cachedPath);
      expect(updater.getState().progress?.assetName).toBe(assetName);
    } finally {
      try {
        unlinkSync(cachedPath);
      } catch {
        // ignore cleanup
      }
    }
  });

  it('clears stale ready state from 1.1.4 when a newer 1.1.5 release is discovered', async () => {
    const stamp = Date.now();
    const asset114 = `Half-Harness-1.1.4-${stamp}-Setup.exe`;
    const asset115 = `Half-Harness-1.1.5-${stamp}-Setup.exe`;
    const cacheDir = path.join(os.tmpdir(), 'HalfHarnessUpdates');
    mkdirSync(cacheDir, { recursive: true });
    const cached114 = path.join(cacheDir, asset114);
    const payload114 = Buffer.from('mock-1.1.4-installer');
    const sha114 = crypto.createHash('sha256').update(payload114).digest('hex');
    const sha115 = 'b'.repeat(64);
    writeFileSync(cached114, payload114);

    try {
      const stages: string[] = [];
      const updater = new AppUpdater('1.1.3', (ev) => stages.push(ev.stage), 'win32', 'x64');

      // Step 1: Discover 1.1.4 (already cached on disk -> becomes ready)
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            tag_name: 'v1.1.4',
            body: `SHA-256: \`${sha114}\``,
            assets: [
              {
                name: asset114,
                size: payload114.byteLength,
                browser_download_url: `https://github.com/muyibuyiya/half-harness/releases/download/v1.1.4/${asset114}`
              }
            ]
          })
        })
      );

      const first = await updater.checkForUpdates();
      expect(first.status).toBe('available');
      expect(first.latestVersion).toBe('1.1.4');
      expect(updater.getState().progress?.stage).toBe('ready');
      expect(updater.getState().progress?.assetName).toBe(asset114);

      // Step 2: 1.1.5 is published -> re-checking MUST clear stale 1.1.4 ready state
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            tag_name: 'v1.1.5',
            body: `SHA-256: \`${sha115}\``,
            assets: [
              {
                name: asset115,
                size: 123456,
                browser_download_url: `https://github.com/muyibuyiya/half-harness/releases/download/v1.1.5/${asset115}`
              }
            ]
          })
        })
      );

      const second = await updater.checkForUpdates();
      expect(second.status).toBe('available');
      expect(second.latestVersion).toBe('1.1.5');
      expect(updater.getState().progress).toBeNull();
      expect(stages).toEqual(['ready', 'idle']);
    } finally {
      try {
        unlinkSync(cached114);
      } catch {
        // ignore cleanup
      }
    }
  });
});

describe('installer identity and freshness', () => {
  const cleanup: string[] = [];
  afterEach(() => {
    vi.unstubAllGlobals();
    for (const file of cleanup.splice(0)) rmSync(file, { force: true });
  });

  function fixture() {
    const name = 'hh-test-' + crypto.randomUUID() + '-Setup.exe';
    const url = 'https://github.com/muyibuyiya/half-harness/releases/download/v2.0.0/' + name;
    const file = path.join(os.tmpdir(), 'HalfHarnessUpdates', name);
    cleanup.push(file);
    const stages: string[] = [];
    const updater = new AppUpdater('1.1.4', e => stages.push(e.stage), 'win32', 'x64');
    const release = (text: string) => Response.json({
      tag_name: 'v2.0.0', body: text ? 'SHA-256: ' + crypto.createHash('sha256').update(text).digest('hex') : '',
      assets: [{ name, size: 4, browser_download_url: url }]
    });
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const check = async (text: string) => {
      fetch.mockResolvedValueOnce(release(text));
      const result = await updater.checkForUpdates();
      return { assetName: name, downloadUrl: url, expectedSha256: result.expectedSha256 };
    };
    const install = () => updater.launchInstallerForUpdate({
      installerPath: file, isPackaged: false, execPath: 'not-launched'
    });
    return { updater, file, stages, fetch, check, install };
  }

  it('invalidates a same-name, same-size replacement and rechecks disk before launch', async () => {
    const { updater, file, stages, fetch, check, install } = fixture();
    const old = await check('aaaa');
    fetch.mockResolvedValueOnce(new Response('aaaa'));
    expect((await updater.downloadUpdate(old)).ok).toBe(true);
    expect((await install()).mode).toBe('dev_reveal');
    const current = await check('bbbb');
    expect(stages.at(-1)).toBe('idle');
    expect(updater.getState().progress).toBeNull();
    expect((await install()).ok).toBe(false);
    expect((await updater.downloadUpdate(old)).ok).toBe(false);
    fetch.mockResolvedValueOnce(new Response('bbbb'));
    expect((await updater.downloadUpdate(current)).ok).toBe(true);
    expect(readFileSync(file, 'utf8')).toBe('bbbb');
    writeFileSync(file, 'xxxx');
    expect((await install()).ok).toBe(false);
    expect(updater.getState().progress).toBeNull();
  });

  it('does not let a late download overwrite a replacement release', async () => {
    const { updater, fetch, check } = fixture();
    const old = await check('aaaa');
    let finish!: (r: Response) => void;
    const late = new Promise<Response>(resolve => { finish = resolve; });
    fetch.mockReturnValueOnce(late);
    const downloading = updater.downloadUpdate(old);
    await Promise.resolve();
    expect(updater.getState().progress?.stage).toBe('downloading');
    const current = await check('bbbb');
    fetch.mockResolvedValueOnce(new Response('bbbb'));
    expect((await updater.downloadUpdate(current)).ok).toBe(true);
    finish(new Response('aaaa'));
    expect((await downloading).ok).toBe(false);
    expect(updater.getState().progress?.sha256).toBe(current.expectedSha256);
  });

  it('clears ready on disk mismatch or missing checksum and never trusts size alone', async () => {
    const { updater, file, fetch, check } = fixture();
    const old = await check('aaaa');
    fetch.mockResolvedValueOnce(new Response('aaaa'));
    await updater.downloadUpdate(old);
    writeFileSync(file, 'xxxx');
    await check('aaaa');
    expect(updater.getState().progress).toBeNull();
    writeFileSync(file, 'aaaa');
    await check('aaaa');
    expect(updater.getState().progress?.stage).toBe('ready');
    const unverified = await check('');
    expect(updater.getState().progress).toBeNull();
    expect((await updater.downloadUpdate(unverified)).ok).toBe(false);
  });
});
