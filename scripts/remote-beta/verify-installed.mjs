// Validate only local release artifacts. Keep this outside the distributable client.
import { _electron as electron } from 'playwright-core';
import electronBinary from 'electron';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  createReadStream,
  existsSync,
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
// Published predecessor, if present locally. Never download an installer during testing.
const priorVersion = '1.3.0-beta.1';
const prior = join(root, 'release', 'v'+priorVersion, 'assets', 'Half-Harness-'+priorVersion+'-unified-beta-Setup.exe');
const checkPrior = beta==='1.3.0-beta.2' && existsSync(prior);
if (checkPrior) {
  const priorHash=createHash('sha256');
  for await (const bytes of createReadStream(prior)) priorHash.update(bytes);
  assert.equal(priorHash.digest('hex'),'ac4919e722de6dd5634e5484c3ef0fef737bb236b36f177bbee425fe9de96b4d');
}
async function exercise(freshBeta, fromPrior=false) {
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
    function install(isBeta, upgrade, previous=false) {
      const expected = previous ? priorVersion : isBeta ? beta : version;
      execFileSync(
        helper,
        [previous ? prior : isBeta ? setup : stable, expected, upgrade ? 'upgrade' : 'fresh'],
        options,
      );
      const pkg = JSON.parse(readFileSync(join(target, 'resources/app/package.json')));
      assert.equal(pkg.version, expected);
      assert.equal(!!pkg.hhRemoteBeta, isBeta);
      assert.equal(!!pkg.hhUnifiedRelay, isBeta);
      const native=join(target,'resources/app/dist-electron/hh-computer.exe');
      if (isBeta && !previous) {
        assert.deepEqual(readFileSync(native),readFileSync(join(root,'release/.unified-build/dist-electron/hh-computer.exe')));
      } else if (!upgrade) assert.ok(!existsSync(native));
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
    async function openApp(isBeta, restart = false, previous=false) {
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
        assert.deepEqual(identity, [true, profile, previous ? priorVersion : isBeta ? beta : version]);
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
        const hasComputer = isBeta && !previous;
        assert.equal(await page.evaluate(async()=> (await window.halfHarness.computer?.available()) ?? false),hasComputer);
        const button=page.getByRole('button',{name:'Computer Use',exact:true});
        if (hasComputer) {
          await page.locator('[aria-label="Half Harness Beta"]').first().waitFor();
          await button.click();
          await page.locator('dialog[data-computer=setup]').waitFor();
          await page.locator('dialog[data-computer=setup] .hh-btn-primary').click();
          await page.locator('[data-assistant=vision]').waitFor();
          assert.equal(await page.locator('[data-assistant=toggle] button').getAttribute('aria-checked'),'false');
          await page.locator('[aria-label=关闭设置]').click();
        } else {
          assert.equal(await button.count(),0);
        }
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
    function checkMobile() {
      const profile = mkdtempSync(join(temp, 'mobile-'));
      const env = { ...process.env };
      delete env.ELECTRON_RUN_AS_NODE;
      console.log('Checking staged web against installed router', fromPrior ? priorVersion : beta);
      execFileSync(electronBinary, [
        join(import.meta.dirname, 'check.cjs'), profile, 'packaged-relay',
        join(target, 'resources/app'), join(assets, '../mobile-web'),
      ], { ...options, env });
    }
    if (fromPrior) {
      install(true,false,true);
      await openApp(true,false,true);
      checkMobile();
      install(true,true);
      await openApp(true,true);
      return;
    }
    if (freshBeta) {
      install(true, false);
      await openApp(true);
      checkMobile();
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
if(checkPrior) await exercise(true,true);
else console.log('No prior Beta fixture. Prior installer upgrade skipped.');
