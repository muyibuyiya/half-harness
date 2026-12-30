import { createHash } from 'node:crypto';
import { rmSync } from 'node:fs';
import { it, expect, vi, afterEach } from 'vitest';
import { AppUpdater, FALLBACK_BETA_RELEASE_API, GITHUB_RELEASE_API } from '../electron/core/updater';

function release(tag: string, beta = true) {
  const name = 'Half-Harness-' + tag.slice(1) + (beta ? '-remote-beta' : '') + '-Setup.exe';
  return {
    tag_name: tag,
    prerelease: beta,
    assets: [
      {
        name,
        size: 10,
        digest: 'sha256:' + 'd'.repeat(64),
        browser_download_url:
          'https://github.com/muyibuyiya/half-harness/releases/download/' + tag + '/' + name,
      },
    ],
  };
}
afterEach(() => vi.unstubAllGlobals());
it('isolates channels and ignores drafts, RC and stable packages in the Beta feed', async () => {
  const u = new AppUpdater('1.2.7', () => {}, 'win32', 'x64');
  const stable = release('v1.2.8', false);
  stable.assets.unshift(release('v1.2.9-beta.1').assets[0]);
  const feed = [
    release('v2.0.0', false),
    { ...release('v3.0.0-beta.1'), draft: true },
    release('v2.0.0-rc.1'),
    release('v1.2.9-beta.2'),
    release('v1.2.9-beta.10'),
  ];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => Response.json(url === GITHUB_RELEASE_API ? stable : feed)),
  );
  expect((await u.checkForUpdates()).assetName).toBe('Half-Harness-1.2.8-Setup.exe');
  u.setChannel('beta');
  expect(u.getState().result).toBeNull();
  const result = await u.checkForUpdates();
  expect(result.latestVersion).toEqual('1.2.9-beta.10');
  expect(result.expectedSha256).toBe('d'.repeat(64));
  u.setChannel('stable');
  expect(
    (
      await u.downloadUpdate({
        assetName: result.assetName!,
        downloadUrl: result.downloadUrl!,
        expectedSha256: result.expectedSha256,
      })
    ).ok,
  ).toBe(false);
});
it('does not fall back to stable when beta is unavailable or publish stale checks', async () => {
  const u = new AppUpdater('1.2.7', () => {}, 'win32', 'x64');
  u.setChannel('beta');
  const f = vi.fn(async () => Response.json([]));
  vi.stubGlobal('fetch', f);
  expect((await u.checkForUpdates()).status).toBe('error');
  expect(f).toHaveBeenCalledTimes(1);
  const pending = u.checkForUpdates();
  u.setChannel('stable');
  await pending;
  expect(u.getState().result).toBeNull();
});
it('does not downgrade a newer beta to an older stable', async () => {
  const u = new AppUpdater('1.2.9-beta.1', () => {}, 'win32', 'x64');
  u.setChannel('stable', true);
  vi.stubGlobal('fetch', async () => Response.json(release('v1.2.8', false)));
  expect((await u.checkForUpdates()).status).toBe('up-to-date');
});

function unifiedRelease(tag: string) {
  const row = release(tag);
  const a = row.assets[0];
  a.name = a.name.replace('-remote-beta-', '-unified-beta-');
  a.browser_download_url = a.browser_download_url.replace('-remote-beta-', '-unified-beta-');
  return row;
}

it('prefers the unified installer in a mixed release and excludes both beta packages on stable', async () => {
  const tag = 'v1.3.0-beta.3';
  const v2 = unifiedRelease(tag);
  const legacy = release(tag);
  const stable = release('v1.3.0', false);
  stable.assets.unshift(...v2.assets, ...legacy.assets);
  const mismatch = unifiedRelease('v1.3.0-beta.4');
  mismatch.assets[0].browser_download_url = v2.assets[0].browser_download_url;
  const feed = [mismatch, { ...v2, assets: [...legacy.assets, ...v2.assets] }];
  const u = new AppUpdater('1.2.7', () => {}, 'win32', 'x64');
  vi.stubGlobal('fetch', async (url: string) =>
    Response.json(url === GITHUB_RELEASE_API ? stable : feed),
  );
  u.setChannel('beta');
  const result = await u.checkForUpdates();
  expect(result.status).toBe('available');
  expect(result.assetName).toBe(v2.assets[0].name);
  u.setChannel('stable');
  expect((await u.checkForUpdates()).assetName).toBe('Half-Harness-1.3.0-Setup.exe');
  expect(
    (
      await u.downloadUpdate({
        downloadUrl: result.downloadUrl!,
        expectedSha256: result.expectedSha256,
        assetName: result.assetName!,
      })
    ).ok,
  ).toBe(false);
});

it('accepts V2-only releases, rejects mismatched filenames and permits graduation to stable', async () => {
  const v2 = unifiedRelease('v1.3.0-beta.2');
  const wrong = unifiedRelease('v1.3.0-beta.9');
  wrong.assets[0].name = v2.assets[0].name;
  const u = new AppUpdater('1.3.0-beta.1', () => {}, 'win32', 'x64');
  vi.stubGlobal('fetch', async (url: string) =>
    Response.json(url === GITHUB_RELEASE_API ? release('v1.3.0', false) : [wrong, v2]),
  );
  u.setChannel('beta', true);
  expect((await u.checkForUpdates()).latestVersion).toBe('1.3.0-beta.2');
  u.setChannel('stable');
  expect((await u.checkForUpdates()).status).toBe('available');
});

it('checks the V2 digest and invalidates the ready installer on channel change', async () => {
  const row = unifiedRelease('v1.3.0-beta.' + Date.now());
  const content = 'mock-setup';
  const asset = row.assets[0];
  asset.digest = 'sha256:' + createHash('sha256').update(content).digest('hex');
  vi.stubGlobal('fetch', async (url: string) =>
    url === asset.browser_download_url ? new Response(content) : Response.json([row]),
  );
  const u = new AppUpdater('1.2.7', () => {}, 'win32', 'x64');
  u.setChannel('beta');
  const result = await u.checkForUpdates();
  expect(result.releaseUrl).toContain('/tag/' + row.tag_name);
  const dl = await u.downloadUpdate({
    assetName: asset.name,
    downloadUrl: asset.browser_download_url,
    expectedSha256: result.expectedSha256,
  });
  expect(dl.ok).toBe(true);
  try {
    expect(u.getState().progress?.stage).toBe('ready');
    const opts = { installerPath: dl.filePath!, isPackaged: false, execPath: '' };
    expect((await u.launchInstallerForUpdate(opts)).mode).toBe('dev_reveal');
    u.setChannel('stable');
    expect(u.getState().progress).toBeNull();
    expect((await u.launchInstallerForUpdate(opts)).ok).toBe(false);
    u.setChannel('beta');
    await u.checkForUpdates();
    expect(u.getState().progress?.stage).toBe('ready');
  } finally {
    if (dl.filePath) rmSync(dl.filePath, { force: true });
  }
});

it('falls back to halfharness.cn/api/beta when GitHub Beta API returns HTTP 403', async () => {
  const v2 = unifiedRelease('v1.3.0-beta.3');
  const u = new AppUpdater('1.3.0-beta.1', () => {}, 'win32', 'x64');
  u.setChannel('beta', true);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url === FALLBACK_BETA_RELEASE_API) {
        return Response.json({ available: true, tag: 'v1.3.0-beta.3', size: 10, ...v2 });
      }
      return new Response('rate limit exceeded', {
        status: 403,
        headers: { 'x-ratelimit-remaining': '0' }
      });
    })
  );
  const result = await u.checkForUpdates();
  expect(result.status).toBe('available');
  expect(result.latestVersion).toBe('1.3.0-beta.3');
  expect(result.assetName).toBe(v2.assets[0].name);
  expect(result.expectedSha256).toBe('d'.repeat(64));
});

it('recognizes standard Half-Harness-X.Y.Z-beta.N-Setup.exe installers on beta channel', async () => {
  const tag = 'v1.4.0-beta.3';
  const name = 'Half-Harness-1.4.0-beta.3-Setup.exe';
  const stdBeta = {
    tag_name: tag,
    prerelease: true,
    assets: [
      {
        name,
        size: 10,
        digest: 'sha256:' + 'e'.repeat(64),
        browser_download_url:
          'https://github.com/muyibuyiya/half-harness/releases/download/' + tag + '/' + name
      }
    ]
  };
  const u = new AppUpdater('1.4.0-beta.2', () => {}, 'win32', 'x64');
  vi.stubGlobal('fetch', async () => Response.json([stdBeta]));
  u.setChannel('beta', true);
  const result = await u.checkForUpdates();
  expect(result.status).toBe('available');
  expect(result.latestVersion).toBe('1.4.0-beta.3');
  expect(result.assetName).toBe(name);
  expect(result.expectedSha256).toBe('e'.repeat(64));
});
