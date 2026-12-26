import { prepare } from './channel.mjs';
const route = location.pathname;
const back = document.createElement('a');
back.href = '/?pair=1';
back.textContent = '连接其他电脑';
back.className = 'pair-another';
document.querySelector('main').append(back);
const name = 'hh-host-v2:' + route;
const params = new URLSearchParams(location.hash.slice(1));
const incoming = params.get('host');
const pin = params.get('pk');
const known = localStorage.getItem(name);
const binding = incoming ? incoming + '.' + pin : known;
const [host, key] = (binding ?? '').split('.');
export async function relayPost(path, body) {
  if (!/^[\w-]{43}$/.test(host) || !/^[\w-]{87}$/.test(key) || (known && binding !== known))
    throw 403;
  const { envelope, open } = await prepare(key, route, path, body);
  const response = await fetch('/exchange/' + host, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: envelope,
    redirect: 'error',
    credentials: 'omit',
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw Error('Relay unavailable');
  const [status, result] = await open(await response.text());
  if (status !== 200) throw status;
  if (path === '/view' || path === '/pair') {
    localStorage.setItem(name, binding);
    localStorage.setItem('hh-last-v2', route);
  }
  return result;
}
