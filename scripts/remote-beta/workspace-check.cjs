// Real desktop, model loopback, isolated browser network and temporary project.
const { BrowserWindow, powerMonitor } = require('electron');
const { join } = require('node:path');
const { readFileSync, existsSync } = require('node:fs');
const { setTimeout: delay } = require('node:timers/promises');
const assert = require('node:assert/strict');
const jsQR = require('jsqr');
const { PNG } = require('pngjs');
module.exports = async function check(desktop, project, log) {
  const file = join(project, 'lab-note.txt');
  assert.ok(!existsSync(file));
  const command = (cmd) =>
    desktop.webContents.executeJavaScript(
      'window.halfHarness.remoteSettings(' + JSON.stringify(cmd) + ')',
    );
  const mobile = new BrowserWindow({
    show: false,
    width: 393,
    height: 852,
    webPreferences: {
      partition: 'hh-workspace-check',
      backgroundThrottling: false,
      offscreen: true,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  const js = (s) => mobile.webContents.executeJavaScript(s);
  const network = mobile.webContents.session;
  network.setPermissionRequestHandler((_web, _perm, done) => done(false));
  const wait = async (label, fn, timeout = 13000) => {
    const until = Date.now() + timeout;
    while (Date.now() < until) {
      if (await fn()) return;
      await delay(120);
    }
    const status = await js(
      "['#status','#hint','#remoteBar','#sheet'].map(sel=>document.querySelector(sel)?.textContent?.slice(0,100)).join(' ')",
    );
    throw Error('Timeout: ' + label + ' ' + status);
  };
  const until = (label, s) => wait(label, () => js(s));
  try {
    const state = await command({
      kind: 'start',
      access: 'review',
      confirmedScope: 'all-projects-and-independent',
    });
    assert.ok(state.enabled && state.image && state.code);
    const png = PNG.sync.read(Buffer.from(state.image.split(',')[1], 'base64'));
    const ticket = jsQR(new Uint8ClampedArray(png.data), png.width, png.height)?.data;
    assert.ok(ticket?.startsWith('http://127.0.0.1:17868/read/'));
    await mobile.loadURL(ticket);
    await until('pairing form', 'document.querySelector("#pair-pin")?.hidden===false');
    await js(
      `(()=>{const p=document.querySelector('#pair-pin');p.value=${JSON.stringify(state.code)};p.oninput();document.querySelector('main button').click()})()`,
    );
    await until('paired', 'document.querySelector("#hint")?.textContent.includes("已连接")');
    log('Mobile pairing from the actual QR passed');
    const paired = await command({ kind: 'state' });
    assert.ok(paired.devices.length === 1 && !paired.code);
    const type = (text) =>
      js(
        `(()=>{const editor=document.querySelector('textarea');editor.value=${JSON.stringify(text)};editor.oninput()})()`,
      );
    await type('切网草稿');
    const dev = mobile.webContents.debugger;
    dev.attach('1.3');
    const emulate = (offline) =>
      dev.sendCommand('Network.emulateNetworkConditions', {
        offline,
        latency: 0,
        downloadThroughput: -1,
        uploadThroughput: -1,
      });
    await dev.sendCommand('Network.enable');
    await emulate(true);
    assert.ok(await js("fetch('/').then(()=>false,()=>true)"));
    await until(
      'offline',
      '!navigator.onLine && document.querySelector("#status").textContent.includes("断开")',
    );
    await delay(1400);
    await emulate(false);
    const restored =
      'navigator.onLine && document.querySelector("textarea")?.value==="切网草稿" && document.querySelector("#hint").textContent.includes("已连接") && !document.querySelector("#demo")?.hidden';
    await until('restored draft', restored);
    powerMonitor.emit('resume');
    await wait('reconnecting', async () => (await command({ kind: 'state' })).reconnecting, 1500);
    await wait('connected', async () => {
      const state = await command({ kind: 'state' });
      return state.enabled && !state.reconnecting && state.devices.length === 1;
    });
    await until('restored after resume', restored);
    log('Offline browser, draft restoration and simulated desktop resume passed');
    const request = async (text, decision) => {
      await type(text);
      await js('document.querySelector("#send").click()');
      await until(
        'file approval',
        'document.querySelector("#remoteBar").textContent.includes("待审批")',
      );
      assert.ok(!existsSync(file));
      await js(
        '[...document.querySelectorAll("#remoteBar button")].find(b=>b.textContent==="待审批").click()',
      );
      await until(
        'write diff',
        'document.querySelector("#sheet pre")?.textContent.includes("HH Remote Beta")',
      );
      await js(
        `[...document.querySelectorAll('#sheet button')].find(b=>b.textContent===${JSON.stringify(decision)}).click()`,
      );
      await until(
        'decision delivered',
        '!document.querySelector("#remoteBar").textContent.includes("待审批") && document.querySelector("#hint").textContent.includes("已连接")',
      );
    };
    await request('测试审批 第一次', '拒绝');
    assert.ok(!existsSync(file));
    log('Denied write left the temporary project unchanged');
    await request('测试审批 第二次', '仅允许这一次');
    assert.match(readFileSync(file, 'utf8'), /^HH Remote Beta · .+\n$/);
    log('Approved write verified on disk');
    await command({ kind: 'stop' });
    powerMonitor.emit('resume');
    await delay(900);
    assert.ok(!(await command({ kind: 'state' })).enabled);
    log('Workspace acceptance passed');
  } finally {
    if (mobile.webContents.debugger.isAttached()) mobile.webContents.debugger.detach();
    mobile.destroy();
    await command({ kind: 'stop' });
  }
};
