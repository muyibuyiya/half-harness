import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createHash } from 'node:crypto';
import { mkdtempSync, rmSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRemoteSettings } from './settings.mjs';
import { pilotRouter } from './saved.mjs';
import { enrollment, trialOrigin } from './relay/client.mjs';

function browser() {
  const { publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const bytes = publicKey.export({ type: 'spki', format: 'der' });
  return {
    key: bytes.toString('base64'),
    id: createHash('sha256').update(bytes).digest('base64url'),
  };
}
test('V2 offline and live per-browser removal covers all scopes without touching another browser', async (t) => {
  const profile = mkdtempSync(join(tmpdir(), 'hh-grants-'));
  t.after(() => rmSync(profile, { recursive: true, force: true }));
  const dir = join(profile, 'remote-beta-v2');
  const registration = enrollment(
    dir,
    {
      isEncryptionAvailable: () => true,
      encryptString: (s) => Buffer.from(s),
      decryptString: (b) => b.toString(),
    },
    async () => new Response(null, { status: 204 }),
  );
  assert.equal(await registration.redeem('HH2-' + 'a'.repeat(32)), 'ok');
  const ctx = registration.grantContext();
  assert.equal(ctx.origin, trialOrigin);
  let calls = 0,
    reader,
    ticket;
  function settings() {
    return createRemoteSettings({
      profile,
      enrollment: registration,
      getStore: () => ({ projects: [], conversations: [] }),
      dispatch: async () => ({ ok: true }),
      copy: (s) => (ticket = s),
      connect: async () => {
        calls++;
        const router = pilotRouter(ctx);
        return {
          router,
          get app() {
            return (reader = router.active);
          },
          stop() {
            router.stop();
          },
        };
      },
    });
  }
  let { command } = settings();
  const start = (access) =>
    command({ kind: 'start', confirmedScope: 'all-projects-and-independent', access });
  async function pair(device) {
    const { code } = await command({ kind: 'renew' });
    await command({ kind: 'copy' });
    const invite = new URLSearchParams(new URL(ticket).hash.slice(1)).get('pin');
    assert.equal((await reader.dispatch('/pair', { key: device.key, pin: code, invite }))[0], 200);
    assert.equal((await command({ kind: 'state' })).code, undefined);
  }
  const first = browser(),
    second = browser();
  for (const access of ['read', 'chat', 'review']) {
    assert.equal((await start(access)).enabled, true);
    await pair(first);
    await pair(second);
    await command({ kind: 'stop' });
  }
  assert.equal(readdirSync(ctx.stateDir).length, 3);
  for (const file of readdirSync(ctx.stateDir)) {
    const rows = JSON.parse(readFileSync(join(ctx.stateDir, file), 'utf8'));
    assert.deepEqual(rows, [
      [first.id, first.key],
      [second.id, second.key],
    ]);
  }
  command = settings().command;
  const before = await command({ kind: 'state' });
  assert.equal(before.enabled, false);
  assert.deepEqual(
    before.browsers.map((b) => b.permissions.length),
    [3, 3],
  );
  const remove = { kind: 'revokeBrowser', value: first.id };
  assert.ok((await command(remove)).error);
  assert.equal((await command({ ...remove, confirmed: true })).browsers.length, 1);
  assert.equal(calls, 3);
  for (const access of ['read', 'chat', 'review']) {
    const active = await start(access);
    assert.deepEqual(active.devices, [second.id]);
    assert.equal((await reader.dispatch('/challenge', { id: first.id }))[0], 403);
    assert.equal((await reader.dispatch('/challenge', { id: second.id }))[0], 200);
    if (access !== 'review') await command({ kind: 'stop' });
  }
  const after = await command({ kind: 'revokeBrowser', value: second.id, confirmed: true });
  assert.equal(after.enabled, true);
  assert.equal(after.code, undefined);
  assert.deepEqual(after.devices, []);
  assert.equal((await reader.dispatch('/challenge', { id: second.id }))[0], 403);
  await command({ kind: 'stop' });
  assert.deepEqual((await settings().command({ kind: 'state' })).browsers, []);
});

test('each permission exposes only its view of browser data and eligible approval details', async (t) => {
  const { workspaceSource } = await import('./saved.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'hh-privacy-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const privateText = 'fixture-do-not-share';
  const store = {
    projects: [{ id: 'proj', name: 'Demo', path: privateText }],
    conversations: [
      {
        id: 'conv',
        projectId: 'proj',
        title: 'Demo',
        panes: [
          {
            id: 'pane',
            model: 'Test',
            messages: [
              {
                id: 'a',
                role: 'assistant',
                content: 'Public answer',
                reasoning: privateText,
                toolCalls: [
                  { name: 'read_file', status: 'done', args: privateText, result: privateText },
                ],
                changedFiles: [{ relPath: privateText + '/index.ts', diff: privateText }],
              },
              { id: 'b', role: 'system', content: privateText },
              { id: 'c', role: 'user', content: 'Question', images: [privateText] },
            ],
          },
        ],
      },
    ],
  };
  const calls = [];
  for (const access of ['read', 'chat', 'review']) {
    const source = workspaceSource({
      dir,
      getStore: () => store,
      access,
      all: true,
      independent: true,
      models: () => [{ endpointId: privateText, model: 'Test', apiKey: privateText }],
      dispatch: async (intent) => {
        calls.push(intent);
        return { ok: true };
      },
    });
    const ev = { conversationId: 'conv', paneId: 'pane', runId: 'job', messageId: 'new' };
    source.event({ ...ev, type: 'run_start' });
    const base = {
      risk: 'write',
      toolName: 'edit_file',
      filePath: privateText + '/index.ts',
      diff: 'allowed-edit',
      requestId: 'ask',
    };
    for (const request of [
      { ...base, matchedDenyRule: true, diff: privateText },
      { ...base, toolName: 'run_command', risk: 'exec', diff: privateText },
      { ...base, diff: privateText.repeat(800) },
      base,
    ]) {
      source.event({ ...ev, type: 'approval_request', request });
      const data = source.snapshot(),
        raw = JSON.stringify(data);
      assert.equal(raw.includes(privateText), false);
      assert.ok(raw.includes('Public answer'));
      assert.equal(raw.includes('allowed-edit'), access === 'review' && request === base);
      const approval = data.workspace.control?.panes[0].approval;
      if (access === 'review') assert.equal(approval.canApprove, request === base);
      else assert.equal(approval, undefined);
    }
  }
  assert.deepEqual(calls, []);
});
