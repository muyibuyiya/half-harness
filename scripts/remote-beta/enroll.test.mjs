import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { credential } from './enroll.mjs';

const key = '1'.repeat(16) + '.' + '2'.repeat(32);
const storage = {
  isEncryptionAvailable: () => true,
  encryptString: () => Buffer.from('ciphertext'),
  decryptString: (value) => (value.toString() === 'ciphertext' ? key : 'invalid'),
};
function profile(t) {
  const dir = mkdtempSync(join(tmpdir(), 'hh-enroll-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
test('one enrollment per profile including concurrent starts and restarts', async (t) => {
  const dir = profile(t);
  let calls = 0;
  const request = async (url, options) => {
    calls++;
    assert.equal(url, 'https://devices.relay-beta.halfharness.cn/issue');
    assert.equal(options.method, 'POST');
    assert.equal(options.redirect, 'error');
    assert.equal(options.body, undefined);
    return Response.json({ key });
  };
  const start = () => credential(dir, storage, request);
  assert.deepEqual(await Promise.all([start(), start()]), [key, key]);
  assert.equal(readFileSync(join(dir, 'device.bin'), 'utf8'), 'ciphertext');
  assert.equal(await start(), key);
  assert.equal(calls, 1);
});
test('unavailable encryption and damaged records never trigger reissue', async (t) => {
  const dir = profile(t);
  let called = false;
  const request = () => {
    called = true;
  };
  await assert.rejects(credential(dir, { isEncryptionAvailable: () => false }, request));
  writeFileSync(join(dir, 'device.bin'), 'damaged');
  await assert.rejects(credential(dir, storage, request));
  assert.equal(called, false);
});
test('rate limits and malformed credentials fail closed', async (t) => {
  const dir = profile(t);
  await assert.rejects(
    credential(dir, storage, async () => new Response(null, { status: 429 })),
    /limited/,
  );
  await assert.rejects(
    credential(dir, storage, async () => Response.json({ key: 'bad' })),
    /Invalid/,
  );
  assert.throws(() => readFileSync(join(dir, 'device.bin')), { code: 'ENOENT' });
});
