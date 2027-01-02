import { showDemo, hideDemo, showReader } from './demo.js';
const status = document.querySelector('#status'),
  title = document.querySelector('h1');
const list = document.querySelector('#list'),
  button = document.querySelector('button');
const route = /^\/read\/[a-zA-Z0-9_-]{43}$/.test(location.pathname) ? location.pathname : '';
if (route) document.querySelector('footer').textContent = '远程访问 · 权限由电脑端指定';
const pinInput = document.querySelector('#pair-pin');
const params = () => new URLSearchParams(location.hash.slice(1));
let pinMode = params().has('pin');
let invite = params().get(pinMode ? 'pin' : 'pair');
function enterPin(wrong) {
  title.textContent = '输入配对码';
  status.textContent = wrong
    ? '配对码错误，请重试。连续输错 5 次将失效。'
    : '请输入电脑「远程控制」中显示的 6 位数字';
  pinInput.hidden = button.hidden = false;
  button.textContent = '连接这台电脑';
  button.disabled = true;
  pinInput.oninput = () => {
    pinInput.value = pinInput.value.replace(/\D/g, '').slice(0, 6);
    button.disabled = pinInput.value.length !== 6;
  };
  pinInput.onkeydown = (e) => {
    if (e.key === 'Enter' && !button.disabled) button.click();
  };
  button.onclick = () => refresh(true, false, pinInput.value);
}
if (location.hash) history.replaceState(null, '', route || '/');
window.addEventListener('hashchange', () => {
  if (typeof relayPost === 'function' && params().has('host')) return location.reload();
  const usePin = params().has('pin');
  const next = params().get(usePin ? 'pin' : 'pair');
  history.replaceState(null, '', route || '/');
  if (!next) return;
  pinMode = usePin;
  invite = next;
  waiting = 0;
  refresh();
});
const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
function request(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function identity() {
  const open = indexedDB.open('hh-device-v1', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('device');
  const db = await request(open);
  try {
    const keys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, [
      'sign',
      'verify',
    ]);
    const store = db.transaction('device', 'readwrite').objectStore('device');
    const old = await request(store.get('pair'));
    if (old) return old;
    await request(store.put(keys, 'pair'));
    return keys;
  } finally {
    db.close();
  }
}
async function post(path, data) {
  if (typeof relayPost === 'function') return relayPost(path, data);
  const response = await fetch(route + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) throw response.status;
  return response.json();
}
async function submit(command) {
  const { nonce } = await post('/challenge', { id });
  const signed = JSON.stringify([
    'hh-action-v1',
    location.origin,
    'saved-v1-' + route.slice(6),
    nonce,
    command,
  ]);
  const signature = b64(
    await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      keys.privateKey,
      new TextEncoder().encode(signed),
    ),
  );
  try {
    return await post('/action', { id, nonce, command, signature });
  } catch (error) {
    if (error === 403 || error === 404) refresh();
    if (command.kind === 'receipt' || (typeof error === 'number' && error < 500)) throw error;
    // A missing acknowledgment never authorizes a second execution.
    try {
      return await submit({ kind: 'receipt', id: command.id });
    } catch {
      throw error;
    }
  }
}
let thread,
  failures = 0;
const threadKey = 'hh-thread:' + route;
if (route)
  try {
    thread = sessionStorage.getItem(threadKey) || undefined;
  } catch {}
function retry() {
  const delay = Math.min(15000, 1000 * 2 ** Math.min(failures++, 4));
  timer = setTimeout(() => refresh(), delay);
}
window.addEventListener('reader-select', (e) => {
  thread = e.detail;
  version = undefined;
  refresh(false, true);
});
let version,
  keys,
  id,
  key,
  timer,
  revision = 0,
  waiting = 0;
function clear() {
  version = undefined;
  hideDemo();
  clearTimeout(timer);
  revision++;
  title.textContent = '';
  list.replaceChildren();
  pinInput.hidden = button.hidden = true;
  pinInput.value = '';
  button.disabled = false;
}
async function refresh(pair = false, background = false, pin) {
  if (document.hidden) return;
  if (background) {
    clearTimeout(timer);
    revision++;
  } else clear();
  const current = revision;
  try {
    if (!keys) {
      const pairKeys = await identity();
      const raw = await crypto.subtle.exportKey('spki', pairKeys.publicKey);
      key = b64(raw);
      id = b64(await crypto.subtle.digest('SHA-256', raw))
        .replaceAll('+', '-')
        .replaceAll('/', '_')
        .replace(/=+$/, '');
      keys = pairKeys;
      if (current !== revision) return;
    }
    if (pair) {
      const result = await post('/pair', { key, invite, pin });
      if (current !== revision) return;
      invite = null;
      waiting = result.paired ? 0 : { code: result.code, until: Date.now() + 300000 };
    }
    const { nonce } = await post('/challenge', { id });
    const signature = b64(
      await crypto.subtle.sign(
        { name: 'ECDSA', hash: 'SHA-256' },
        keys.privateKey,
        new TextEncoder().encode('hh-view-v1|' + location.origin + '|' + nonce),
      ),
    );
    const data = await post('/view', { id, nonce, signature, version, thread });
    if (current !== revision) return;
    waiting = 0;
    failures = 0;
    if (data.live) {
      if (!data.unchanged) {
        const { render } = await import('./markdown.js');
        if (current !== revision) return;
        thread = data.workspace?.active;
        if (thread)
          try {
            sessionStorage.setItem(threadKey, thread);
          } catch {}
        showReader(data, render, submit);
        version = data.revision;
      }
      timer = setTimeout(() => refresh(false, true), data.saved || data.idle ? 5000 : 800);
      return;
    }
    if (data.demo === true) {
      showDemo(data);
      timer = setTimeout(() => refresh(false, true), 30000);
      return;
    }
    status.textContent = '已连接 · 已配对设备';
    title.textContent = data.name;
    list.replaceChildren();
    for (const s of data.sessions) {
      const item = document.createElement('article'),
        meta = document.createElement('span');
      item.textContent = s.title;
      meta.textContent =
        s.panes + ' 个分屏' + (s.updated ? ' · ' + new Date(s.updated).toLocaleString() : '');
      item.append(meta);
      list.append(item);
    }
    timer = setTimeout(() => refresh(false, true), 30000);
  } catch (e) {
    if (current !== revision) return;
    version = undefined;
    if (e === 403 || e === 410) {
      thread = undefined;
      try {
        sessionStorage.removeItem(threadKey);
      } catch {}
    }
    hideDemo(e === 403 || e === 410 || e === 404);
    title.textContent = '';
    list.replaceChildren();
    if (route && e === 404) {
      waiting = 0;
      invite = null;
      status.textContent = '电脑未共享这条会话';
      title.textContent = '重新开启同一范围后将自动连接';
      retry();
      return;
    }
    if (pinMode && invite && (e === 422 || e === 403)) {
      enterPin(e === 422);
      return;
    }
    if (pinMode && pair && e === 429) {
      status.textContent = '设备数量已达上限，请在电脑撤销不再使用的设备。';
      return;
    }
    if (e === 403 && waiting && waiting.until > Date.now()) {
      title.textContent = waiting.code;
      status.textContent = '请在电脑核对配对码并确认';
      timer = setTimeout(() => refresh(false, true), 2000);
      return;
    }
    if (e === 410 || (e === 403 && !invite)) {
      invite = null;
      status.textContent = e === 410 ? '配对链接已使用或过期' : '此浏览器尚未获得访问权限';
      title.textContent = '请扫描电脑上的新配对码';
      return;
    }
    if (e === 403) {
      status.textContent = '此浏览器尚未获得访问权限';
      button.hidden = false;
      button.textContent = route ? '申请连接此工作台' : '与电脑配对';
      button.onclick = () => refresh(true);
      return;
    }
    status.textContent = keys ? '连接暂不可用，正在重试…' : '请允许浏览器存储设备凭据';
    if (keys) retry();
  }
}
function hide() {
  clear();
  status.textContent = '正在连接电脑…';
}
window.addEventListener('pagehide', hide);
window.addEventListener('pageshow', (e) => {
  if (e.persisted) refresh();
});
document.addEventListener('visibilitychange', () => (document.hidden ? hide() : refresh()));
window.addEventListener('offline', () => {
  hide();
  status.textContent = '网络已断开，正在等待连接…';
  retry();
});
window.addEventListener('online', () => {
  failures = 0;
  refresh();
});
if (!document.hidden) refresh();
