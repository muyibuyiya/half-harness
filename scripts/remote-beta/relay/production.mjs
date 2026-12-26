// Only the gateway in this network namespace may supply client IPs.
import { readFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { relay } from './server.mjs';
import { openRegistry, validHost } from './registry.mjs';

process.umask(0o077);
const accounts = openRegistry('/accounts/devices.sqlite');
const hosts = new Map();

function legacyHosts() {
  const rows = JSON.parse(readFileSync('/registry/hosts.json', 'utf8'));
  if (!Array.isArray(rows) || rows.length > 100 || !rows.every(validHost))
    throw Error('Invalid legacy registry');
  return new Map(rows.map((row) => [row.id, Buffer.from(row.hash, 'hex')]));
}

function reload(legacy = legacyHosts()) {
  const next = new Map(legacy);
  for (const row of accounts.active()) {
    if (!validHost(row) || next.has(row.id)) throw Error('Invalid registration');
    next.set(row.id, Buffer.from(row.hash, 'hex'));
  }
  hosts.clear();
  for (const [id, hash] of next) hosts.set(id, hash);
}

async function start() {
  reload();
  const server = await relay({
    port: 8080,
    hosts,
    enroll(row) {
      const legacy = legacyHosts();
      if (!accounts.enroll(row, legacy)) return false;
      reload(legacy);
      return true;
    },
    publicOrigin: 'https://remote.relay-beta.halfharness.cn',
    clientIP(req) {
      const ip = req.headers['x-hh-address'];
      return req.socket.remoteAddress === '127.0.0.1' && typeof ip === 'string' && isIP(ip)
        ? ip
        : null;
    },
  });
  const timer = setInterval(() => {
    try {
      reload();
    } catch {
      hosts.clear();
      console.error('Registry unavailable; connections disabled');
    }
    for (const [id, peer] of server.peers) {
      if (!hosts.get(id)?.equals(peer.credential)) peer.socket.terminate();
    }
  }, 3000);
  process.once('SIGTERM', () => {
    clearInterval(timer);
    server.close();
    accounts.close();
  });
}

const [, , command, value] = process.argv;
if (!command) await start();
else {
  try {
    if (command === 'issue') console.log(accounts.issue(value === undefined ? 15 : Number(value)));
    else if (command === 'list') for (const { id } of accounts.active()) console.log(id);
    else if (command === 'revoke' && /^[\w-]{43}$/.test(value) && accounts.revoke(value))
      console.log('Revoked');
    else throw Error('Unknown command or device');
  } finally {
    accounts.close();
  }
}
