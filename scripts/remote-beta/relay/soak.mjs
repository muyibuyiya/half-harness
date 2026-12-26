// Synthetic clients, private loopback only. The child uses the relay's production V8 heap limit.
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { relay, digest } from './server.mjs';
import { createHost, connectHost } from './desktop.mjs';
import { prepare } from './channel.mjs';

const mb = (n) => Math.round((n / 1048576) * 10) / 10;
if (process.argv[2] === 'child' && process.send) {
  const [rows] = await once(process, 'message');
  const service = await relay({
    hosts: new Map(rows.map(([id, hash]) => [id, Buffer.from(hash, 'hex')])),
  });
  const usage = process.cpuUsage();
  const start = performance.now();
  let peak = 0;
  const sample = setInterval(() => {
    peak = Math.max(peak, process.memoryUsage.rss());
  }, 200);
  process.on('message', () => {
    const mem = process.memoryUsage(),
      cpu = process.cpuUsage(usage);
    process.send({
      connections: service.peers.size,
      pending: [...service.peers.values()].reduce((n, p) => n + p.pending.size, 0),
      rssMiB: mb(mem.rss),
      peakRssMiB: mb(Math.max(peak, mem.rss)),
      heapMiB: mb(mem.heapUsed),
      cpuCores: +((cpu.user + cpu.system) / (1000 * (performance.now() - start))).toFixed(3),
    });
  });
  process.once('disconnect', () => {
    clearInterval(sample);
    service.close();
  });
  process.send(service.origin);
} else {
  const seconds = Number(process.argv[2] ?? 300);
  assert.ok(Number.isInteger(seconds) && seconds >= 10 && seconds <= 3600);
  const devices = await Promise.all(Array.from({ length: 100 }, () => createHost()));
  const child = fork(import.meta.filename, ['child'], {
    execArgv: ['--max-old-space-size=112'],
    windowsHide: true,
  });
  const sessions = [],
    online = new Set(),
    times = [];
  async function ask(value) {
    const [reply] = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Relay timed out')), 10000);
      child.once('message', (row) => {
        clearTimeout(timer);
        resolve([row]);
      });
      child.send(value);
    });
    return reply;
  }
  async function ready() {
    for (let i = 0; i < 200; i++) {
      if (online.size === devices.length) return;
      await delay(50);
    }
    throw Error('Not all desktops connected');
  }
  try {
    const origin = await ask(devices.map((h) => [h.id, digest(h.token).toString('hex')]));
    assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
    for (const h of devices) {
      const reader = {
        route: '/read/' + h.id,
        dispatch: async (_, body) => [200, { id: h.id, round: body.round, text: 'm'.repeat(4096) }],
      };
      sessions.push(
        connectHost(
          origin,
          h,
          () => reader,
          (on) => (on ? online.add(h.id) : online.delete(h.id)),
        ),
      );
    }
    await ready();
    console.log('initial', await ask('stats'));
    const start = performance.now();
    let rounds = 0,
      wakes = 0;
    while (performance.now() - start < seconds * 1000) {
      const round = rounds++;
      if (round > 0 && round % 50 === 0) {
        for (let i = 0; i < 10; i++) {
          const idx = wakes++ % devices.length;
          online.delete(devices[idx].id);
          sessions[idx].reconnect();
        }
        await ready();
      }
      const n = (round % 4) * 25;
      await Promise.all(
        devices.slice(n, n + 25).map(async (h) => {
          const begin = performance.now();
          const req = await prepare(h.publicKey, '/read/' + h.id, '/view', { round });
          const res = await fetch(origin + '/exchange/' + h.id, {
            method: 'POST',
            headers: { origin, 'content-type': 'application/octet-stream' },
            body: req.envelope,
            signal: AbortSignal.timeout(12000),
          });
          assert.equal(res.status, 200);
          const [status, reply] = await req.open(await res.text());
          assert.equal(status, 200);
          assert.equal(reply.id, h.id);
          assert.equal(reply.round, round);
          assert.equal(reply.text.length, 4096);
          times.push(performance.now() - begin);
        }),
      );
      if (rounds % 100 === 0) console.log('round', rounds, await ask('stats'));
      await delay(Math.max(0, 500 * rounds - (performance.now() - start)));
    }
    times.sort((a, b) => a - b);
    const pct = (n) => Math.ceil(times[Math.ceil(times.length * n) - 1]);
    const stats = await ask('stats');
    console.log('final', {
      seconds: Math.round((performance.now() - start) / 1000),
      responses: times.length,
      wakes,
      p50ms: pct(0.5),
      p95ms: pct(0.95),
      p99ms: pct(0.99),
      maxms: pct(1),
      ...stats,
    });
    assert.equal(stats.connections, devices.length);
    assert.equal(stats.pending, 0);
    for (const session of sessions.splice(0)) session.stop();
    for (let i = 0; i < 50; i++) {
      if (!(await ask('stats')).connections) break;
      await delay(100);
    }
    const drained = await ask('stats');
    assert.equal(drained.connections, 0);
    assert.equal(drained.pending, 0);
    console.log('drained', drained);
  } finally {
    for (const s of sessions) s.stop();
    if (child.connected) child.disconnect();
  }
}
