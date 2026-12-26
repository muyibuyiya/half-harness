// Operator-only smoke test. Issue a short-lived invitation over SSH, exercise the
// packaged client in a disposable profile and revoke only the new test identity.
const electron = require('electron');
const { mkdtempSync, readFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');
const delay = require('node:timers/promises').setTimeout;
if (typeof electron === 'string') {
  const tmp = mkdtempSync(join(tmpdir(), 'hh-enrollment-'));
  try {
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    execFileSync(electron, [__filename, tmp], {
      stdio: 'inherit',
      windowsHide: true,
      env,
      timeout: 120000,
    });
  } finally {
    require('node:fs').rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
  }
  return;
}
const { app, safeStorage } = electron;
const dir = process.argv[2];
app.setPath('userData', dir);
app.setPath('sessionData', dir);
app.disableHardwareAcceleration();
function manage(command) {
  return execFileSync(
    'ssh',
    [
      '-o',
      'BatchMode=yes',
      '-o',
      'StrictHostKeyChecking=yes',
      'hh-beta',
      'cd hh-remote-beta/hh-v2-service && sudo docker compose exec -T relay node /app/relay.mjs ' +
        command,
    ],
    { encoding: 'utf8', timeout: 18000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
  ).trim();
}
let stage = 'load packaged modules';
app
  .whenReady()
  .then(async () => {
    const version = require('../../../package.json').remoteBetaVersion;
    const root = resolve(
      'release',
      'Half-Harness-' + version + '-unified-beta',
      'resources',
      'app',
    );
    assert.equal(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).hhUnifiedRelay, true);
    const load = (file) => import(pathToFileURL(join(root, 'scripts/remote-beta', file)).href);
    const { enrollment, loadHost, trialOrigin } = await load('relay/client.mjs');
    const { createRemoteSettings } = await load('settings.mjs');
    const { prepare } = await import('./channel.mjs');
    const folder = join(dir, 'host');
    const host = await loadHost(folder, safeStorage);
    assert.match(host.id, /^[\w-]{43}$/);
    const client = enrollment(folder, safeStorage);
    const settings = createRemoteSettings({
      profile: dir,
      enrollment: client,
      connect: client.connect,
      getStore: () => ({ projects: [], conversations: [] }),
      models: () => [],
      dispatch: async () => {},
    });
    stage = 'issue';
    const invite = manage('issue 5');
    assert.ok(/^HH2-[\w-]{32}$/.test(invite));
    let revoked = false;
    try {
      stage = 'redeem';
      const state = await settings.command({ kind: 'enroll', value: invite });
      assert.equal(state.needsEnrollment, false);
      assert.equal(state.enabled, false);
      assert.equal(enrollment(folder, safeStorage).registered(), true);
      stage = 'reject a different computer';
      assert.equal(await enrollment(join(dir, 'other'), safeStorage).redeem(invite), 'invalid');
      const probe = async () => {
        const packet = await prepare(host.publicKey, '/invalid', '/view', '');
        const response = await fetch(trialOrigin + '/exchange/' + host.id, {
          method: 'POST',
          headers: { Origin: trialOrigin, 'Content-Type': 'application/octet-stream' },
          body: packet.envelope,
          signal: AbortSignal.timeout(12000),
        });
        if (response.status === 200)
          assert.deepEqual(await packet.open(await response.text()), [403]);
        return response.status;
      };
      stage = 'no auto sharing';
      assert.equal(await probe(), 503);
      const start = async () => {
        const active = await settings.command({
          kind: 'start',
          access: 'read',
          confirmedScope: 'all-projects-and-independent',
        });
        assert.ok(active.enabled && active.code && active.image);
        assert.equal(await probe(), 200);
      };
      stage = 'packaged handshake and QR';
      await start();
      settings.stop();
      stage = 'restart';
      await start();
      stage = 'revoke';
      assert.equal(manage('revoke ' + host.id), 'Revoked');
      revoked = true;
      await delay(4000);
      assert.equal(await probe(), 503);
      for (let i = 0; i < 20 && (await settings.command({ kind: 'state' })).enabled; i++)
        await delay(500);
      const stopped = await settings.command({ kind: 'state' });
      assert.ok(!stopped.enabled && !stopped.image && !stopped.code && stopped.error);
      await delay(1600);
      assert.equal(await probe(), 503);
      console.log(
        'PASS: enrollment, passive state, duplicate refusal, QR, encrypted probe, restart, revocation',
      );
    } finally {
      settings.stop();
      if (!revoked && manage('list').split(/\s+/).includes(host.id)) manage('revoke ' + host.id);
    }
  })
  .then(() => app.exit(0))
  .catch((e) => {
    console.error('Registration smoke failed during ' + stage + ' ' + (e.code || e.name));
    app.exit(1);
  });
