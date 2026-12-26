// Local synthetic traffic only. Reports round trips including encryption.
import { createHost, connectHost } from './desktop.mjs';
import { digest, relay } from './server.mjs';
import { prepare } from './channel.mjs';
import assert from 'node:assert/strict';
const count = 100;
const devices = await Promise.all(Array.from({ length: count }, () => createHost()));
const service = await relay({
  hosts: new Map(devices.map((h) => [h.id, digest(h.token)])),
  burst: 200,
});
const clients = [];
const times = [];
try {
  await Promise.all(
    devices.map(
      (host) =>
        new Promise((resolve, reject) => {
          const reader = {
            route: '/read/' + host.id,
            dispatch: async () => [200, { device: host.id, body: 'a'.repeat(4096) }],
          };
          const timeout = setTimeout(() => reject(Error('timeout')), 10000);
          clients.push(
            connectHost(
              service.origin,
              host,
              () => reader,
              (online) => {
                if (online) {
                  clearTimeout(timeout);
                  resolve();
                }
              },
            ),
          );
        }),
    ),
  );
  for (let round = 0; round < 5; round++) {
    await Promise.all(
      devices.map(async (host) => {
        const start = performance.now();
        const packet = await prepare(host.publicKey, '/read/' + host.id, '/view', { round });
        const response = await fetch(service.origin + '/exchange/' + host.id, {
          method: 'POST',
          headers: { origin: service.origin, 'content-type': 'application/octet-stream' },
          body: packet.envelope,
          signal: AbortSignal.timeout(12000),
        });
        assert.equal(response.status, 200);
        const [code, result] = await packet.open(await response.text());
        assert.equal(code, 200);
        assert.equal(result.device, host.id);
        assert.equal(result.body.length, 4096);
        times.push(performance.now() - start);
      }),
    );
  }
  times.sort((a, b) => a - b);
  console.log('Loopback only', {
    connections: service.peers.size,
    responses: times.length,
    p95ms: Math.ceil(times[Math.ceil(0.95 * times.length) - 1]),
  });
} finally {
  for (const c of clients) c.stop();
  service.close();
}
