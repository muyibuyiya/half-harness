import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { relay, digest } from './server.mjs';
import { connectHost, createHost } from './desktop.mjs';
import { prepare, receiver } from './channel.mjs';
import { mobileAssets } from './web.mjs';

const reader = {
  route: '/read/' + 'a'.repeat(43),
  dispatch: async (path, body) => [200, { path, body }],
};
const secret = 'private project text';
test('authenticated request and response, scope isolation, duplicate rejection', async () => {
  const a = await createHost(),
    b = await createHost();
  const receive = receiver(a.privateKey, () => reader);
  const packet = await prepare(a.publicKey, reader.route, '/view', secret);
  assert.ok(!packet.envelope.includes(secret));
  await assert.rejects(receiver(b.privateKey, () => reader)(packet.envelope));
  const response = await receive(packet.envelope);
  assert.ok(!response.includes(secret));
  assert.deepEqual(await packet.open(response), [200, { path: '/view', body: secret }]);
  await assert.rejects(receive(packet.envelope));
  const other = await prepare(a.publicKey, '/wrong', '/view', secret);
  await assert.rejects(other.open(response));
  assert.deepEqual(await other.open(await receive(other.envelope)), [403]);
});
test('relay reconnects, enforces origin, quota, revocation and closed state', async (t) => {
  const host = await createHost();
  const hosts = new Map([[host.id, digest(host.token)]]);
  const server = await relay({ hosts, assets: await mobileAssets(), burst: 2 });
  const { origin, peers } = server;
  const session = connectHost(origin, host, () => reader);
  t.after(() => {
    session.stop();
    server.close();
  });
  assert.equal((await fetch(origin + reader.route)).status, 200);
  const wait = async () => {
    for (let i = 0; i < 100; i++) {
      if (peers.size) return;
      await delay(30);
    }
    throw Error('no connection');
  };
  await wait();
  const exchange = (body, ref = origin) =>
    fetch(origin + '/exchange/' + host.id, {
      method: 'POST',
      headers: { origin: ref, 'content-type': 'application/octet-stream' },
      body,
    });
  const packet = await prepare(host.publicKey, reader.route, '/view', secret);
  assert.equal((await exchange(packet.envelope, 'https://not-allowed.test')).status, 403);
  assert.deepEqual(await packet.open(await (await exchange(packet.envelope)).text()), [
    200,
    { path: '/view', body: secret },
  ]);
  assert.equal((await exchange(packet.envelope)).status, 400);
  assert.equal((await exchange(packet.envelope)).status, 429);
  peers.get(host.id).socket.terminate();
  await delay(100);
  assert.equal((await exchange(packet.envelope)).status, 503);
  await wait();
  hosts.delete(host.id);
  peers.get(host.id).socket.terminate();
  await delay(1100);
  assert.equal(peers.size, 0);
});

test('a revoked desktop stops reconnecting after the relay denies its credential', async (t) => {
  const host = await createHost();
  const server = await relay({ hosts: new Map() });
  let session;
  t.after(() => {
    session?.stop();
    server.close();
  });
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(Error('no denial')), 3000);
    session = connectHost(
      server.origin,
      host,
      () => reader,
      (online, reason) => {
        clearTimeout(timeout);
        if (!online && reason === 'denied') resolve();
        else reject(Error('unexpected response'));
      },
    );
  });
});

test('wake during backoff uses one connection and cannot restart stopped sharing', async (t) => {
  const host = await createHost();
  const server = await relay({ hosts: new Map([[host.id, digest(host.token)]]) });
  const states = [];
  const session = connectHost(
    server.origin,
    host,
    () => reader,
    (online) => states.push(online),
  );
  t.after(() => {
    session.stop();
    server.close();
  });
  const waitCount = async (n) => {
    for (let i = 0; i < 120; i++) {
      if (states.length >= n) return;
      await delay(15);
    }
    throw Error('Connection state timed out');
  };
  await waitCount(1);
  server.peers.get(host.id).socket.terminate();
  await waitCount(2);
  session.reconnect();
  await waitCount(3);
  const restored = server.peers.get(host.id);
  await delay(950);
  assert.equal(server.peers.get(host.id), restored);
  assert.deepEqual(states, [true, false, true]);
  session.stop();
  session.reconnect();
  await delay(900);
  assert.equal(server.peers.size, 0);
});
