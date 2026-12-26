import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openRegistry } from './registry.mjs';
import { relay } from './server.mjs';
import { enrollment } from './client.mjs';
import { createRemoteSettings } from '../settings.mjs';

function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'hh-registration-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const one = { id: 'a'.repeat(43), hash: '1'.repeat(64) };
const two = { id: 'b'.repeat(43), hash: '2'.repeat(64) };
const legacy = new Map();
test('single binding survives restart, retries require exact match, revocation persists', (t) => {
  const path = join(temp(t), 'db');
  let db = openRegistry(path);
  const invite = db.issue();
  try {
    assert.equal(db.enroll({ ...one, invite }, legacy), true);
    assert.equal(db.enroll({ ...two, invite }, legacy), false);
    assert.equal(db.enroll({ ...one, hash: two.hash, invite }, legacy), false);
    assert.equal(readFileSync(path).includes(invite), false);
  } finally {
    db.close();
  }
  db = openRegistry(path);
  try {
    assert.equal(db.enroll({ ...one, invite }, legacy), true);
    assert.equal(db.revoke(one.id), true);
    assert.equal(db.enroll({ ...one, invite }, legacy), false);
    assert.equal(db.enroll({ ...one, invite: db.issue() }, legacy), false);
    assert.equal(db.active().length, 0);
  } finally {
    db.close();
  }
});

test('expiry, quotas and legacy reservation do not burn a valid invitation', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 });
  const db = openRegistry(':memory:', 1);
  t.after(() => db.close());
  for (const m of [0, NaN, 0.5, 1441]) assert.throws(() => db.issue(m));
  const expired = db.issue(1);
  assert.throws(() => db.issue());
  t.mock.timers.tick(60000);
  assert.equal(db.enroll({ ...one, invite: expired }, legacy), false);
  const invite = db.issue();
  for (const bad of [
    null,
    [],
    { ...one, invite: 123 },
    { ...one, id: 'x', invite },
    { ...one, hash: [], invite },
  ])
    assert.equal(db.enroll(bad, legacy), false);
  const occupied = new Map([[one.id, true]]);
  for (const row of [one, two]) assert.equal(db.enroll({ ...row, invite }, occupied), false);
  assert.equal(db.enroll({ ...one, invite }, legacy), true);
  const row = { ...two, invite: db.issue() };
  assert.equal(db.enroll(row, legacy), false);
  db.revoke(one.id);
  assert.equal(db.enroll(row, legacy), true);
});

test('enrollment rejects browser requests, malformed bodies and bursts', async (t) => {
  const server = await relay({ hosts: new Map(), enroll: () => false });
  t.after(() => server.close());
  const send = async (body, headers = {}) =>
    (
      await fetch(server.origin + '/host/enroll', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body,
      })
    ).status;
  assert.equal(await send('{}', { Origin: server.origin }), 403);
  assert.equal(await send('x'.repeat(513)), 413);
  assert.equal(await send('{'), 400);
  for (let i = 0; i < 3; i++) assert.equal(await send('{}'), 403);
  assert.equal(await send('{}'), 429);
});

test('settings enroll without sharing, recover lost response and remember device', async (t) => {
  const dir = temp(t);
  const db = openRegistry(':memory:');
  const server = await relay({ hosts: new Map(), enroll: (row) => db.enroll(row, legacy) });
  t.after(() => {
    server.close();
    db.close();
  });
  const storage = {
    isEncryptionAvailable: () => true,
    encryptString: (s) => Buffer.from(s),
    decryptString: (b) => b.toString(),
  };
  let lost = true,
    calls = 0;
  function settings() {
    return createRemoteSettings({
      profile: dir,
      connect() {
        calls++;
        throw Error();
      },
      enrollment: enrollment(dir, storage, async (url, options) => {
        const response = await fetch(server.origin + new URL(url).pathname, options);
        if (lost) {
          lost = false;
          throw Error();
        }
        return response;
      }),
    });
  }
  let s = settings();
  const start = { kind: 'start', access: 'read', confirmedScope: 'all-projects-and-independent' };
  assert.ok((await s.command(start)).error);
  assert.equal(calls, 0);
  const value = db.issue();
  assert.ok((await s.command({ kind: 'enroll', value })).error);
  const state = await settings().command({ kind: 'enroll', value });
  assert.equal(state.needsEnrollment, false);
  assert.equal(state.enabled, false);
  assert.equal(JSON.stringify(state).includes(value), false);
  assert.equal(calls, 0);
  assert.equal(db.active().length, 1);
  s = settings();
  assert.equal((await s.command({ kind: 'state' })).needsEnrollment, false);
  await s.command({ ...start, confirmedScope: undefined });
  assert.equal(calls, 0);
  await s.command(start);
  assert.equal(calls, 1);
});
