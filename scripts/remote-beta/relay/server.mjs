// Loopback backend. Only an outer trusted HTTPS/WSS listener may expose it.
// Desktop enrollment is disabled unless a registry is explicitly supplied.
import { createServer } from 'node:http';
import { randomUUID, createHash, timingSafeEqual } from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { once } from 'node:events';

export const digest = (token) => createHash('sha256').update(token).digest();
export async function relay({
  hosts,
  enroll,
  assets = new Map(),
  port = 0,
  publicOrigin,
  burst = 100,
  clientIP = (req) => req.socket.remoteAddress,
}) {
  const peers = new Map(),
    buckets = new Map();
  const ws = new WebSocketServer({
    noServer: true,
    maxPayload: 2 * 1024 * 1024,
    perMessageDeflate: false,
  });
  function limit(key, max) {
    const now = Date.now();
    if (!buckets.has(key) && buckets.size >= 10000) return false;
    const old = buckets.get(key) ?? { n: max, time: now };
    old.n = Math.min(max, old.n + ((now - old.time) * max) / 10000);
    old.time = now;
    buckets.set(key, old);
    if (old.n < 1) return false;
    old.n--;
    return true;
  }
  function admitted(req) {
    const ip = clientIP(req);
    if (!ip) return false;
    return req.headers.host === new URL(origin).host && limit('ip:' + ip, burst * 10);
  }
  const server = createServer({ requestTimeout: 10000, headersTimeout: 6000 }, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'none'",
    );
    const fail = (code) => res.writeHead(code).end();
    if (!admitted(req)) return fail(429);
    if (req.method === 'GET') {
      const path = /^\/read\/[\w-]{43}$/.test(req.url) || req.url === '/?pair=1' ? '/' : req.url;
      const asset = assets.get(path);
      if (!asset) return fail(404);
      return res.writeHead(200, { 'Content-Type': asset[0] + '; charset=utf-8' }).end(asset[1]);
    }
    if (enroll && req.url === '/host/enroll') {
      if (
        req.method !== 'POST' ||
        req.headers.origin !== undefined ||
        req.headers['content-type'] !== 'application/json' ||
        req.headers['content-encoding']
      )
        return fail(403);
      if (!limit('enroll:' + clientIP(req), 5) || !limit('enroll:global', 50)) return fail(429);
      const length = Number(req.headers['content-length']);
      if (!Number.isInteger(length) || length <= 0 || length > 512) return fail(413);
      let row;
      try {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        row = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        return fail(400);
      }
      try {
        if (!enroll(row)) return fail(403);
        return res.writeHead(204).end();
      } catch {
        return fail(503);
      }
    }
    const id = /^\/exchange\/([\w-]{43})$/.exec(req.url)?.[1];
    if (
      !id ||
      req.method !== 'POST' ||
      req.headers.origin !== origin ||
      req.headers['content-type'] !== 'application/octet-stream'
    )
      return fail(403);
    const peer = peers.get(id);
    if (
      !peer ||
      !hosts.get(id)?.equals(peer.credential) ||
      peer.socket.readyState !== WebSocket.OPEN
    )
      return fail(503);
    if (!limit(id, burst) || peer.pending.size >= 16) return fail(429);
    try {
      let envelope = '';
      for await (const chunk of req) {
        if (chunk.length + envelope.length > 65536) return fail(413);
        envelope += chunk.toString('ascii');
      }
      if (!/^[\w.-]+$/.test(envelope)) return fail(400);
      if (peers.get(id) !== peer || !hosts.get(id)?.equals(peer.credential) || res.destroyed)
        return fail(503);
      if (peer.pending.size >= 16 || peer.socket.bufferedAmount > 524288) return fail(429);
      const ticket = randomUUID();
      const timeout = setTimeout(() => finish(504), 9000);
      function finish(status, response) {
        if (!peer.pending.delete(ticket)) return;
        clearTimeout(timeout);
        if (!res.destroyed)
          res.writeHead(status, { 'Content-Type': 'application/octet-stream' }).end(response);
      }
      peer.pending.set(ticket, finish);
      res.once('close', () => finish(499));
      peer.socket.send(JSON.stringify([ticket, envelope]), (err) => {
        if (err) finish(503);
      });
    } catch {
      if (!res.destroyed) fail(400);
    }
  });
  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => socket.destroy());
    const id = /^\/host\/([\w-]{43})$/.exec(req.url)?.[1];
    const token = /^Bearer ([\w-]{43})$/.exec(req.headers.authorization || '')?.[1];
    if (
      !admitted(req) ||
      !limit('host:' + clientIP(req), Math.max(30, burst)) ||
      req.headers.origin ||
      !token ||
      !id
    )
      return socket.destroy();
    if (!hosts.has(id) || !timingSafeEqual(hosts.get(id), digest(token))) {
      return socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    }
    ws.handleUpgrade(req, socket, head, (s) => {
      const pending = new Map();
      const peer = { socket: s, pending, alive: true, credential: hosts.get(id) };
      peers.get(id)?.socket.terminate();
      peers.set(id, peer);
      s.on('pong', () => {
        peer.alive = true;
      });
      s.on('error', () => s.terminate());
      s.on('message', (data) => {
        try {
          const [ticket, reply] = JSON.parse(data.toString());
          if (typeof reply !== 'string') throw Error();
          pending.get(ticket)?.(reply ? 200 : 400, reply);
        } catch {
          s.terminate();
        }
      });
      s.on('close', () => {
        if (peers.get(id) === peer) peers.delete(id);
        for (const end of pending.values()) end(503);
      });
    });
  });
  const timer = setInterval(() => {
    for (const [id, p] of peers) {
      if (!p.alive || !hosts.has(id)) p.socket.terminate();
      else {
        p.alive = false;
        p.socket.ping();
      }
    }
    for (const [id, b] of buckets) if (Date.now() - b.time > 30000) buckets.delete(id);
  }, 15000);
  timer.unref();
  let origin = publicOrigin;
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  origin ??= 'http://127.0.0.1:' + server.address().port;
  return {
    origin,
    peers,
    close() {
      clearInterval(timer);
      for (const p of peers.values()) p.socket.terminate();
      ws.close();
      server.close();
      server.closeAllConnections();
    },
  };
}
