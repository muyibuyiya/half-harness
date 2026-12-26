import { mkdirSync, readFileSync, writeFileSync, linkSync, unlinkSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';

export const broker = 'devices.relay-beta.halfharness.cn';
export const clientHash = 'a67b4783542a626ff92e0eb99fb95f08ff4afd485a0517cc7cf82f2f33b30e85';
const pending = new Map();

function valid(key) {
  if (typeof key !== 'string' || !/^[0-9a-f]{16}\.[0-9a-f]{32}$/.test(key))
    throw Error('Invalid device credential');
  return key;
}

export function credential(dir, storage, request = fetch) {
  if (!pending.has(dir))
    pending.set(
      dir,
      load(dir, storage, request).finally(() => pending.delete(dir)),
    );
  return pending.get(dir);
}

async function load(dir, storage, request) {
  if (!storage.isEncryptionAvailable()) throw Error('Storage unavailable');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, 'device.bin');
  let encrypted;
  try {
    encrypted = readFileSync(file);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  if (encrypted) return valid(storage.decryptString(encrypted));
  const response = await request('https://' + broker + '/issue', {
    method: 'POST',
    redirect: 'error',
    credentials: 'omit',
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok)
    throw Error(response.status === 429 ? 'Enrollment limited' : 'Enrollment failed');
  const key = valid((await response.json()).key);
  const temp = file + '.' + randomUUID();
  writeFileSync(temp, storage.encryptString(key), { flag: 'wx', mode: 0o600 });
  try {
    linkSync(temp, file);
  } finally {
    unlinkSync(temp);
  }
  return key;
}
