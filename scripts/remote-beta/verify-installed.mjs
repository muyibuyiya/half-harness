// Validate only local release artifacts. Keep this outside the distributable client.
import { _electron as electron } from 'playwright-core';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  createReadStream,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
  mkdirSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const { version, remoteBetaVersion: beta } = JSON.parse(readFileSync(join(root, 'package.json')));
const assets = join(root, 'release', 'v' + beta, 'assets');
const name = 'Half-Harness-' + beta + '-unified-beta-Setup.exe';
const setup = join(assets, name);
const stable = join(root, 'release', 'Half-Harness-' + version + '-Setup.exe');
const hash = createHash('sha256');
for await (const bytes of createReadStream(setup)) hash.update(bytes);
assert.equal(
  readFileSync(join(assets, 'SHA256SUMS-windows-beta.txt'), 'utf8'),
  hash.digest('hex') + '  ' + name + '\n',
);
async function exercise(freshBeta) {
  const temp = mkdtempSync(join(tmpdir(), 'hh-installed-'));
  const target = join(temp, '安装验收 HH');
  const helper = join(temp, 'check.exe');
  const options = { cwd: temp, stdio: 'inherit', windowsHide: true, timeout: 60000 };
  const fx = join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319');
  try {
    execFileSync(
      join(fx, 'csc.exe'),
      [
        '/nologo',
        '/codepage:65001',
        '/platform:x64',
        '/out:' + helper,
        ...[
          'WPF/WindowsBase',
          'WPF/PresentationFramework',
          'WPF/PresentationCore',
          'System.Xaml',
        ].map((n) => '/r:' + join(fx, n + '.dll')),
        join(import.meta.dirname, 'installed-check.cs'),
      ],
      options,
    );
    function install(isBeta, upgrade) {
      const expected = isBeta ? beta : version;
      execFileSync(
        helper,
        [isBeta ? setup : stable, expected, upgrade ? 'upgrade' : 'fresh'],
        options,
      );
      const pkg = JSON.parse(readFileSync(join(target, 'resources/app/package.json')));
      assert.equal(pkg.version, expected);
      assert.equal(!!pkg.hhRemoteBeta, isBeta);
      assert.equal(!!pkg.hhUnifiedRelay, isBeta);
    }

    const profile = join(temp, 'profile');
    mkdirSync(profile);
    writeFileSync(
      join(profile, 'config-v3.json'),
      JSON.stringify({
        onboardingCompleted: true,
        autoCheckUpdates: false,
        language: 'zh-CN',
        endpoints: [],
        defaultProjectsDir: join(temp, 'projects'),
        defaultScratchDir: join(temp, 'scratch'),
      }),
    );
    async function openApp(isBeta, restart = false) {
      const env = {
        ...process.env,
        USERPROFILE: temp,
        HOME: temp,
        APPDATA: temp,
        LOCALAPPDATA: temp,
        TEMP: temp,
        TMP: temp,
      };
      for (const key of Object.keys(env))
        if (/^(ELECTRON_|HH_|VITE_|NODE_OPTIONS)/i.test(key)) delete env[key];
      const client = await electron.launch({
        executablePath: join(target, 'Half Harness.exe'),
        cwd: target,
        env,
        args: ['--user-data-dir=' + profile, '--disable-background-networking'],
        timeout: 18000,
      });
      const child = client.process();
      try {
        const identity = await client.evaluate(({ app }) => [
          app.isPackaged,
          app.getPath('userData'),
          app.getVersion(),
        ]);
        assert.deepEqual(identity, [true, profile, isBeta ? beta : version]);
        const page = await client.firstWindow({ timeout: 15000 });
        page.setDefaultTimeout(8000);
        await page.waitForFunction(() => document.querySelector('#root')?.innerText.length > 0);
        assert.equal(
          await page.evaluate(() => document.body.innerText.includes('遇到渲染异常')),
          false,
        );
        const available = await page.evaluate(
          () => window.halfHarness.remotePanel?.('available') ?? false,
        );
        assert.equal(available, isBeta);
        if (isBeta) {
          const state = await page.evaluate(() =>
            window.halfHarness.remoteSettings({ kind: 'state' }),
          );
          if (freshBeta) {
            assert.equal(
              await page.evaluate(async () => (await window.halfHarness.getConfig()).updateChannel),
              'beta',
            );
          }
          assert.equal(state.enabled, false);
          assert.equal(state.needsEnrollment, true);
          assert.equal(state.devices.length, 0);
          if (restart) assert.equal(state.device, '验收设备');
          else
            await page.evaluate(() =>
              window.halfHarness.remoteSettings({ kind: 'rename', value: '验收设备' }),
            );
          await page.keyboard.press('Control+,');
          await page.getByText('运行环境', { exact: true }).first().click();
          await page.locator('#remote-invitation').waitFor();
          assert.equal(await page.getByRole('switch', { name: '启用远程控制' }).isDisabled(), true);
          assert.match(await page.locator('li[aria-current=step]').innerText(), /登记电脑/);
        }
        console.log(
          'Packaged app ' +
            identity[2] +
            (restart ? ' restart' : ' launch') +
            ' and channel checks passed.',
        );
      } finally {
        await client.close();
      }
      assert.equal(child.exitCode, 0);
    }
    if (freshBeta) {
      install(true, false);
      await openApp(true);
      return;
    }
    install(false, false);
    await openApp(false);
    writeFileSync(join(target, 'keep.txt'), 'preserve');
    install(true, true);
    await openApp(true);
    await openApp(true, true);
    install(false, true);
    await openApp(false);
    assert.equal(readFileSync(join(target, 'keep.txt'), 'utf8'), 'preserve');
  } finally {
    rmSync(temp, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  }
}
await exercise(true);
await exercise(false);
