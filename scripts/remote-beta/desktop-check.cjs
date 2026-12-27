// Real renderer and preload, synthetic main process. Never reach a provider.
const { ipcMain, BrowserWindow } = require('electron');
const path = require('node:path'),
  assert = require('node:assert/strict');
module.exports = async function (dir) {
  const config = require(path.join(dir, 'config.cjs')).defaultConfig();
  const endpoint = {
    id: 'test',
    name: 'Test',
    protocol: 'openai-chat',
    baseUrl: 'http://127.0.0.1',
    enabled: true,
    models: [{ id: 'Astra', enabled: true, reasoningProfile: 'full' }],
  };
  Object.assign(config, {
    onboardingCompleted: true,
    autoCheckUpdates: false,
    defaultEndpointId: 'test',
    defaultModel: 'Astra',
    endpoints: [endpoint],
  });
  const pane = {
    id: 'a',
    endpointId: 'test',
    model: 'Astra',
    protocol: endpoint.protocol,
    messages: [],
    approvalMode: 'ask',
  };
  const store = {
    activeProjectId: 'p',
    activeConversationId: 'c',
    projects: [{ id: 'p', name: 'Test', workspaceDir: dir }],
    conversations: [
      {
        id: 'c',
        projectId: 'p',
        title: 'Test',
        panes: [pane],
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
    ],
  };
  const calls = [];
  const answers = {
    'workspace:action': { items: [] },
    'runtime:interruptions': [],
    'tasks:list': [],
    'remote-beta:panel': true,
    'computer:available': false,
    'catalog:info': null,
    'security:status': null,
    'context:inspect': null,
    'update:getState': { status: 'idle' },
    'config:get': config,
    'store:get': store,
    'store:setActive': store,
    'mcp:status': [],
    'plugins:list': { installed: [] },
    'plugins:panels': [],
    'snapshots:list': [],
    'automations:list': [],
    'board:set': {},
    'pane:sync': { ok: true },
    'window:isMaximized': false,
    'workspace:listFiles': [],
    'skills:list': { skills: [], commands: [] },
    'project:context': { rules: [], memoryContent: '', memoryPath: '' },
    'git:status': { files: [], worktrees: [] },
  };
  for (const [channel, result] of Object.entries(answers)) ipcMain.handle(channel, () => result);
  ipcMain.handle('store:saveConversation', (_, c, opts) => {
    store.conversations = [c, ...store.conversations.filter((x) => x.id !== c.id)];
    return store;
  });
  for (const key of ['pane:run', 'pane:abort', 'pane:approve'])
    ipcMain.handle(key, (_, ...args) => {
      calls.push([key, ...args]);
      return { ok: true };
    });
  let paired = true;
  let shared = false,
    needsEnrollment = true;
  const image = await require('qrcode').toDataURL('http://127.0.0.1/example');
  ipcMain.handle('remote-beta:settings', (_, cmd) => {
    if (cmd.kind === 'revokeBrowser') {
      assert.equal(cmd.confirmed, true);
      assert.equal(cmd.value, 'a'.repeat(43));
      paired = false;
    }
    if (cmd.kind === 'enroll') {
      assert.equal(cmd.value, 'HH2-' + 'x'.repeat(32));
      needsEnrollment = false;
    }
    if (cmd.kind === 'start') {
      assert.equal(needsEnrollment, false);
      assert.equal(cmd.confirmedScope, 'all-projects-and-independent');
      assert.equal(cmd.access, 'read');
      shared = true;
    }
    if (cmd.kind === 'stop') shared = false;
    return {
      enabled: shared,
      needsEnrollment,
      until: shared ? Date.now() + 299000 : undefined,
      scope: '仅查看 · Test',
      device: 'Test',
      code: shared ? '123456' : undefined,
      image: shared ? image : undefined,
      browsers:
        paired && !needsEnrollment
          ? [{ id: 'a'.repeat(43), permissions: ['仅查看', '对话控制'] }]
          : [],
      devices: [],
    };
  });
  const root = path.resolve(__dirname, '../..');
  const w = new BrowserWindow({
    show: false,
    webPreferences: {
      preload: path.join(root, 'dist-electron/preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  const wc = w.webContents;
  wc.session.webRequest.onBeforeRequest({ urls: ['https://*/*', 'http://*/*'] }, (_, cb) =>
    cb({ cancel: true }),
  );
  wc.on('console-message', (d) => {
    if (d.level === 'error') console.error(d.message.slice(0, 250));
  });
  await w.loadFile(path.join(root, 'dist/index.html'));
  const wait = () => new Promise((r) => setTimeout(r, 150));
  await wait();
  assert.equal(
    await wc.executeJavaScript("document.body.textContent.includes('遇到渲染异常')"),
    false,
  );
  await wait();
  assert.equal(await wc.executeJavaScript(`!!document.querySelector('button[aria-label="Computer Use"]')`), false);
  const toggle = `document.querySelector('button[aria-label="启用远程控制"]')`;
  const step = () =>
    wc.executeJavaScript('document.querySelector("li[aria-current=step]")?.textContent');
  assert.ok(await wc.executeJavaScript(toggle + '.disabled'));
  assert.match(await step(), /登记电脑/);
  await wc.executeJavaScript(
    `(()=>{const input=document.querySelector('#remote-invitation');input.value='HH2-'+'x'.repeat(32);input.form.requestSubmit()})()`,
  );
  await wait();
  assert.match(await step(), /选择权限/);
  assert.equal(shared, false);
  await wc.executeJavaScript(toggle + '.click()');
  await wait();
  assert.equal(shared, false);
  assert.ok(await wc.executeJavaScript("!!document.querySelector('dialog[open] #remote-confirm')"));
  await wc.executeJavaScript("document.querySelector('dialog[open] button').click()");
  assert.equal(shared, false);
  await wc.executeJavaScript(toggle + '.click()');
  await wc.executeJavaScript("document.querySelector('#remote-confirm').click()");
  await wait();
  assert.equal(shared, true);
  assert.match(await step(), /手机配对/);
  assert.ok(await wc.executeJavaScript("document.body.innerText.includes('后失效')"));
  assert.ok(await wc.executeJavaScript("document.body.innerText.includes('123456')"));
  assert.ok(
    await wc.executeJavaScript(
      `document.querySelector('img[alt="手机配对二维码"]')?.naturalWidth>0`,
    ),
  );
  await wc.executeJavaScript(toggle + '.click()');
  await wait();
  assert.equal(shared, false);
  const revoke = "[...document.querySelectorAll('button')].find(b=>b.textContent==='撤销全部权限')";
  await wc.executeJavaScript(revoke + '.click()');
  await wait();
  await wc.executeJavaScript("document.querySelector('dialog[open] button').click()");
  assert.equal(paired, true);
  await wc.executeJavaScript(revoke + '.click()');
  await wait();
  await wc.executeJavaScript("document.querySelector('dialog[open] #revoke-confirm').click()");
  await wait();
  assert.equal(paired, false);
  assert.equal(shared, false);
  console.log('Embedded settings, scope, QR, shutdown and offline browser revocation OK');
  function request(kind, fields = {}) {
    return new Promise((resolve, reject) => {
      const id = String(Math.random());
      const timer = setTimeout(() => reject(Error('No desktop receipt: ' + kind)), 3000);
      ipcMain.once('remote-beta:receipt', (_, key, result) => {
        clearTimeout(timer);
        assert.equal(key, id);
        resolve(result);
      });
      wc.send('remote-beta:intent', id, {
        cid: 'c',
        pid: 'a',
        projectId: 'p',
        owner: 'phone',
        model: 'Astra',
        kind,
        text: 'hello',
        ...fields,
      });
    });
  }
  assert.equal((await request('send', { projectId: 'wrong' })).ok, false);
  assert.equal((await request('send', { model: 'other' })).ok, false);
  const settings = {expected:{endpointId:'test'},target:{endpointId:'test',model:'Astra',effort:'high'}};
  assert.equal((await request('configure', {...settings,expected:{endpointId:'other'}})).ok,false);
  assert.equal((await request('configure', settings)).ok,true);
  assert.equal(store.conversations[0].panes[0].reasoningEffort,'high');
  assert.equal((await request('configure', settings)).ok,false);
  settings.expected.effort = 'high';
  assert.equal(calls.length, 0);
  assert.equal((await request('send')).ok, true);
  assert.equal(calls[0][6], 'c');
  assert.equal(calls[0][8], true);
  wc.send('agent:event', { type: 'run_start', conversationId: 'c', paneId: 'a', runId: 'r' });
  await wait();
  const { queued } = await request('send', { run: 'r' });
  assert.match(queued, /^remote-phone-/);
  assert.equal((await request('configure', settings)).ok,false);
  assert.equal((await request('append', {item:queued,run:'r',owner:'other'})).ok,false);
  assert.deepEqual((await request('queue')).runs, [{ pid: 'a', run: 'r' }]);
  assert.deepEqual((await request('queue', { owner: 'other' })).items, []);
  assert.deepEqual((await request('queue')).items, [{ pid: 'a', id: queued, text: 'hello' }]);
  assert.equal((await request('withdraw', { item: queued, owner: 'wrong' })).ok, false);
  assert.equal((await request('withdraw', { item: queued })).ok, true);
  assert.deepEqual((await request('queue')).items, []);
  assert.equal((await request('stop', { run: 'wrong' })).ok, false);
  assert.equal((await request('stop', { run: 'r' })).ok, true);
  assert.equal(calls[1][0], 'pane:abort');
  const second = await request('send', { run: 'r' });
  assert.equal((await request('interrupt', { run: 'r', item: second.queued })).ok, true);
  assert.equal(calls[2][7], 'r');
  assert.equal(calls[2][8], true);
  const created = await request('create', { target: { endpointId: 'test', model: 'Astra' } });
  assert.ok(created.ok && created.created);
  assert.equal(calls[3][6], created.created);
  assert.equal(calls[3][2].approvalMode, 'read-only');
  assert.equal(calls[3][8], true);
  w.destroy();
  console.log('Desktop renderer remote intent checks OK');
};
