import { WebSocket } from 'ws';
import { base64url } from 'jose';
import { randomBytes } from 'node:crypto';
import { receiver } from './channel.mjs';

export async function createHost() {
  const keys = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, [
    'deriveBits',
  ]);
  const publicKey = base64url.encode(
    new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey)),
  );
  return {
    id: randomBytes(32).toString('base64url'),
    token: randomBytes(32).toString('base64url'),
    publicKey,
    privateKey: keys.privateKey,
  };
}
export function connectHost(origin, host, getReader, onState = () => {}) {
  const url = new URL(origin);
  if (
    url.origin !== origin ||
    !(url.protocol === 'https:' || (url.hostname === '127.0.0.1' && url.protocol === 'http:'))
  )
    throw Error('Invalid relay origin');
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.pathname = '/host/' + host.id;
  const receive = receiver(host.privateKey, getReader);
  let socket,
    timer,
    stopped = false,
    retries = 0;
  function connect() {
    if (stopped) return;
    timer = undefined;
    const ws = (socket = new WebSocket(url, {
      headers: { Authorization: 'Bearer ' + host.token },
      handshakeTimeout: 8000,
      maxPayload: 70000,
      perMessageDeflate: false,
    }));
    let active = 0,
      heartbeat;
    const watch = () => {
      clearTimeout(heartbeat);
      heartbeat = setTimeout(() => ws.terminate(), 40000);
    };
    ws.on('open', () => {
      watch();
      retries = 0;
      onState(true);
    });
    ws.on('ping', watch);
    ws.on('message', async (data) => {
      if (stopped || active >= 16) return;
      active++;
      try {
        const [ticket, envelope] = JSON.parse(data.toString());
        if (typeof ticket !== 'string' || ticket.length !== 36 || typeof envelope !== 'string')
          return;
        const reply = await receive(envelope).catch(() => '');
        if (!stopped && ws.readyState === WebSocket.OPEN && ws.bufferedAmount < 2097152)
          ws.send(JSON.stringify([ticket, reply.length < 2097000 ? reply : '']));
      } catch {
        ws.terminate();
      } finally {
        active--;
      }
    });
    ws.on('unexpected-response', (_request, response) => {
      response.destroy();
      if (response.statusCode === 403 && !stopped) {
        stopped = true;
        onState(false, 'denied');
      }
      ws.terminate();
    });
    ws.on('error', () => ws.terminate());
    ws.on('close', () => {
      clearTimeout(heartbeat);
      if (stopped) return;
      onState(false);
      if (stopped) return;
      timer = setTimeout(
        connect,
        Math.min(15000, 500 * 2 ** Math.min(5, retries++)) + Math.random() * 300,
      );
    });
  }
  connect();
  return {
    invitation(ticket) {
      return ticket + '&host=' + host.id + '&pk=' + host.publicKey;
    },
    reconnect() {
      if (stopped) return;
      // After sleep the OS can keep an unusable TCP connection until the next heartbeat.
      retries = 0;
      if (timer) {
        clearTimeout(timer);
        connect();
      } else socket.terminate();
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
      socket.terminate();
    },
  };
}
