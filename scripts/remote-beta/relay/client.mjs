export const trialOrigin = 'https://remote.relay-beta.halfharness.cn';
import { randomBytes, createHash } from 'node:crypto';
import { base64url } from 'jose';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pilotRouter } from '../saved.mjs';
import { connectHost } from './desktop.mjs';

export async function loadHost(dir, storage) {
  if (!storage.isEncryptionAvailable()) throw Error('Encrypted storage required');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, 'relay-host.bin');
  let bytes;
  const curve = { name: 'ECDH', namedCurve: 'P-256' };
  try {
    bytes = readFileSync(path);
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    const pair = await crypto.subtle.generateKey(curve, true, ['deriveBits']);
    const key = await crypto.subtle.exportKey('jwk', pair.privateKey);
    const publicKey = base64url.encode(
      new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)),
    );
    bytes = storage.encryptString(
      JSON.stringify({
        key,
        publicKey,
        id: randomBytes(32).toString('base64url'),
        token: randomBytes(32).toString('base64url'),
      }),
    );
    writeFileSync(path, bytes, { flag: 'wx', mode: 0o600 });
  }
  const { key, ...host } = JSON.parse(storage.decryptString(bytes));
  return {
    ...host,
    privateKey: await crypto.subtle.importKey('jwk', key, curve, false, ['deriveBits']),
  };
}

export async function startBridge(dir, host, notify, origin, server) {
  const router = pilotRouter({ origin, stateDir: join(dir, 'devices'), notify, hostId: host.id });
  let session,
    onDenied,
    online = false;
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Relay unavailable')), server ? 5000 : 16000);
      session = connectHost(
        origin,
        host,
        () => router.active,
        (connected, reason) => {
          online = connected;
          if (reason === 'denied') {
            clearTimeout(timer);
            reject(Error('Registration denied'));
            onDenied?.();
          } else if (online) {
            clearTimeout(timer);
            resolve();
          }
        },
      );
    });
    return {
      origin,
      get online() {
        return online;
      },
      onDenied(callback) {
        onDenied = callback;
      },
      address: origin + '/',
      router,
      get app() {
        return router.active;
      },
      invitation: session.invitation,
      reconnect: session.reconnect,
      stop() {
        router.stop();
        session.stop();
        server?.close();
      },
    };
  } catch (e) {
    session?.stop();
    server?.close();
    throw e;
  }
}

export function enrollment(dir, storage, request = fetch) {
  const marker = join(dir, 'registered.txt');
  let pending = false;
  function registered() {
    try {
      const { id } = JSON.parse(storage.decryptString(readFileSync(join(dir, 'relay-host.bin'))));
      return typeof id === 'string' && readFileSync(marker, 'utf8') === id;
    } catch {
      return false;
    }
  }
  return {
    registered,
    grantContext() {
      return { origin: trialOrigin, stateDir: join(dir, 'devices'), hostId: readFileSync(marker, 'utf8') };
    },
    async redeem(invite) {
      if (pending || registered() || typeof invite !== 'string' || !/^HH2-[\w-]{32}$/.test(invite))
        return 'invalid';
      pending = true;
      try {
        const { id, token } = await loadHost(dir, storage);
        const hash = createHash('sha256').update(token).digest('hex');
        const response = await request(trialOrigin + '/host/enroll', {
          method: 'POST',
          redirect: 'error',
          credentials: 'omit',
          cache: 'no-store',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id, hash, invite }),
          signal: AbortSignal.timeout(10000),
        });
        if (response.status === 429) return 'limited';
        if (response.status === 403) return 'invalid';
        if (response.status !== 204) return 'failed';
        writeFileSync(marker, id, { mode: 0o600 });
        return 'ok';
      } catch {
        return 'failed';
      } finally {
        pending = false;
      }
    },
    async connect(notify) {
      if (!registered()) throw Error('Enrollment required');
      const host = await loadHost(dir, storage);
      if (readFileSync(marker, 'utf8') !== host.id) throw Error('Enrollment required');
      return startBridge(dir, host, notify, trialOrigin);
    },
  };
}
