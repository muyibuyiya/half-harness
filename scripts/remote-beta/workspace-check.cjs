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
    const desk = script => desktop.webContents.executeJavaScript(script);
    await desk('document.querySelector("[aria-label=关闭设置]").click()');
    await wait('workspace visible', () => desk('!document.querySelector("#remote-name") && !!document.querySelector(".hh-chat-scroll")'));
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
    const click = selector => js('document.querySelector(' + JSON.stringify(selector) + ').click()');
    const choose = label => js('[...document.querySelectorAll("#sheet button")].find(b=>b.textContent===' +
      JSON.stringify(label) + ').click()');
    const capture = async name => {
      if (!process.env.HH_LAB_SCREENSHOT) return;
      const fs = require('node:fs');
      const out = join(__dirname, '../../release/board-test/beta2');
      fs.mkdirSync(out, { recursive: true });
      await delay(280);
      fs.writeFileSync(join(out, name + '.png'), (await mobile.webContents.capturePage()).toPNG());
    };
    await until('context ready', '!!document.querySelector("#contextChoice")');
    await capture('phone');
    mobile.setContentSize(320, 680);
    await delay(200);
    assert.ok(await js(`(() => {
      const label = document.querySelector('.modelLabel');
      const original = label.textContent;
      label.textContent = 'a-very-long-model-name/'.repeat(8);
      const row = document.querySelector('.modelControls');
      const fits = row.scrollWidth <= row.clientWidth && label.scrollWidth > label.clientWidth;
      label.textContent = original;
      return fits;
    })()`));
    mobile.setContentSize(393, 852);
    await delay(200);
    await click('#contextChoice');
    assert.ok(await js('document.querySelector("#sheet").innerText.includes("对话历史")'));
    await capture('context');
    await click('dialog button');
    await click('#menu');
    await capture('drawer');
    await click('#shade');
    await delay(350);
    await type('保留草稿');
    await click('#modelChoice');
    await choose('Neon');
    await until('new model', 'document.querySelector(".modelLabel")?.textContent==="Neon"');
    await click('#effortChoice');
    await capture('effort');
    await choose('高');
    await until('new effort', 'document.querySelector("#effortChoice")?.textContent.includes("高")');
    assert.equal(await js('document.querySelector("textarea").value'), '保留草稿');
    await click('nav button:nth-child(2)');
    assert.ok(await js('document.querySelector("#effortChoice").textContent.includes("关")'));
    await click('nav button:first-child');
    assert.ok(await js('document.querySelector("#effortChoice").textContent.includes("高")'));
    log('Per-pane model and effort, context breakdown and draft preservation passed');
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
      if (decision === '拒绝') {
        await click('#modelChoice');
        assert.ok(await js('document.querySelector("#sheet").innerText.includes("无法切换")'));
        await click('dialog button');
        await type('取消这条');
        await capture('typing');
        await click('#appendPrompt');
        await until('pending instruction', 'document.querySelector("#remoteBar").textContent.includes("待追加")');
        await click('#remoteBar button:last-child');
        await choose('撤回并编辑');
        await until('draft restored', 'document.querySelector("textarea").value==="取消这条"');
        await type('补充要求');
        await click('#appendPrompt');
        await until('pending again', 'document.querySelector("#remoteBar").textContent.includes("补充要求")');
        await capture('append');
      }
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
    await until('applied once', '[...document.querySelectorAll(".page:first-child .mine")].filter(b=>b.textContent==="补充要求").length===1');
    assert.ok(await js('!document.querySelector(".page:first-child").innerText.includes("取消这条")'));
    assert.ok(await js('document.querySelector(".page:first-child .addedInstruction")?.textContent.includes("已追加")'));
    await capture('applied');
    log('Locked configuration, withdrawal and in-run delivery across a denied write passed');
    await request('测试审批 第二次', '仅允许这一次');
    assert.match(readFileSync(file, 'utf8'), /^HH Remote Beta · .+\n$/);
    log('Approved write verified on disk');
    await type('测试提问');
    await click('#send');
    await until('pending questions','!!document.querySelector("#decisionInbox")');
    await wait('desktop inbox', () => desk('!!document.querySelector("[data-decision]")'));
    await desk('document.querySelector("[data-decision] summary").click()');
    if (process.env.HH_LAB_SCREENSHOT) {
      await delay(300);
      require('node:fs').writeFileSync(join(__dirname, '../../release/board-test/beta2/desktop.png'),
        (await desktop.webContents.capturePage()).resize({width:1100}).toPNG());
    }
    await click('#decisionInbox');
    assert.ok(await js('document.querySelector("#submitAnswers").disabled'));
    await choose('侧栏');
    await choose('浅色');
    await choose('深色');
    await click('dialog button');
    await click('#decisionInbox');
    assert.equal(await js('document.querySelectorAll("#sheet button[aria-pressed=true]").length'),3);
    await capture('question');
    await click('#submitAnswers');
    await until('answered', '!document.querySelector("#decisionInbox") && document.querySelector("#hint").textContent.includes("已连接") && document.querySelector(".page:first-child").innerText.includes("浅色 · 深色")');
    log('Bundled mobile decision applied to original desktop run');
    await wait('desktop cleared', () => desk('!document.querySelector("[data-decision]")'));
    await type('测试提问 再次');
    await click('#send');
    await until('mobile pending again', '!!document.querySelector("#decisionInbox")');
    await click('#decisionInbox');
    await wait('desktop decision', () => desk('!!document.querySelector("[data-decision]")'));
    await desk(`(()=>{
      const q = document.querySelector('[data-decision]');
      q.querySelector('summary').click();
      for (const field of q.querySelectorAll('fieldset')) field.querySelector('button').click();
    })()`);
    await wait('desktop valid', () => desk('!!document.querySelector("[data-decision] button[type=submit]:enabled")'));
    await desk('document.querySelector("[data-decision] button[type=submit]").click()');
    await until('desktop answered', '!document.querySelector("#decisionInbox") && document.querySelector("#hint").textContent.includes("已连接") && document.querySelector(".page:first-child").innerText.includes("→ 对话页")');
    assert.ok(await js('!document.querySelector("dialog").open'));
    log('Desktop decision synced back to mobile');
    await type('测试滚动');
    await click('#send');
    const scroll = 'document.querySelector("#chat-pane-lab-0 .hh-chat-scroll")';
    await wait('desktop streaming', () => desk(scroll + '.innerText.includes("滚动段落")'));
    await until('mobile streaming', 'document.querySelector(".page").innerText.includes("滚动段落")');
    await wait('following latest', () => desk('((el)=>el.scrollHeight-el.clientHeight-el.scrollTop < 5)(' + scroll + ')'));
    await desk(scroll + '.scrollTop=0');
    await js('document.querySelector(".page").scrollTop=0');
    await until('mobile back button', '!document.querySelector("#backToLatest").hidden');
    await wait('desktop back button', () => desk('!!document.querySelector("#chat-pane-lab-0 [aria-label=回到最新]")'));
    await until('stream complete', 'document.querySelector(".page").innerText.includes("滚动结束")');
    assert.ok(await desk(scroll + '.scrollTop < 30'));
    assert.ok(await js('document.querySelector(".page").scrollTop < 30'));
    await click('#backToLatest');
    await desk('document.querySelector("#chat-pane-lab-0 [aria-label=回到最新]").click()');
    await wait('desktop latest', () => desk('((el)=>el.scrollHeight-el.clientHeight-el.scrollTop < 5)(' + scroll + ')'));
    await until('mobile latest', 'document.querySelector("#backToLatest").hidden');
    log('Desktop and mobile streaming respect reading position and return to latest');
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
