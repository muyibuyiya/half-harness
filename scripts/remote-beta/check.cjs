// Run under Electron via verify.mjs. Only synthetic data is used.
const { app, BrowserWindow } = require('electron');
const path = require('node:path'),
  assert = require('node:assert/strict');
const dir = process.argv[2],
  publicTrial = process.argv[3] === 'public-relay',
  packaged = process.argv[3] === 'packaged-relay',
  encrypted = publicTrial || packaged || process.argv[3] === 'relay',
  phase = encrypted ? 'workspace' : process.argv[3];
const savedModule = packaged
  ? require('node:url').pathToFileURL(path.join(process.argv[4], 'scripts/remote-beta/saved.mjs')).href
  : './saved.mjs';
app.setPath(
  'userData',
  publicTrial
    ? path.join(app.getPath('appData'), 'Half Harness Beta Relay Lab', 'enrollment')
    : dir,
);
if (publicTrial) app.setPath('sessionData', app.getPath('userData'));
if (publicTrial && !app.requestSingleInstanceLock()) process.exit(1);
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('force-device-scale-factor', '1');
app
  .whenReady()
  .then(async () => {
    if (phase === 'desktop') {
      await require('./desktop-check.cjs')(dir);
      app.quit();
      return;
    }
    const { bridge, projectSource } = await import('./bridge.mjs');
    const origin = publicTrial
      ? (await import('./relay/lab.mjs')).trialOrigin
      : encrypted
        ? 'http://127.0.0.1:17864'
        : 'http://127.0.0.1:17863';
    const { liveSource } = await import('./live.mjs');
    const messages = Array.from({ length: 20 }, (_, i) => ({
      role: 'user',
      id: 'm' + i,
      content: '示例消息 ' + i,
    }));
    const conversation = {
      id: 'c',
      projectId: 'p',
      title: '示例阅读',
      panes: [{ id: 'a', model: 'Astra', messages }],
    };
    const live = liveSource({
      getStore: () => ({ projects: [{ id: 'p', name: '预览' }], conversations: [conversation] }),
      dir,
      projectId: 'p',
      conversationId: 'c',
    });
    let api = bridge({
      source: phase === 'reader' ? live : projectSource(),
      stateDir: path.join(dir, 'devices'),
      origin,
      notify: () => {},
    });

    const actions = [];
    let router, saved, persist;
    if (phase === 'workspace') {
      const { workspaceSource, pilotRouter } = await import(savedModule);
      const other = {
        id: 'second',
        projectId: null,
        title: '独立测试',
        panes: [
          {
            id: 'a',
            messages: [
              {
                id: 'u',
                role: 'assistant',
                content: '回答',
                toolCalls: [{ name: 'read_file', status: 'done', args: { token: 'secret' } }],
                changedFiles: [{ relPath: 'secret/a.ts', additions: 1, deletions: 2 }],
              },
            ],
          },
        ],
      };
      let items = [];
      saved = workspaceSource({
        access: 'review',
        dispatch: async (cmd) => {
          if (cmd.kind === 'queue') return { ok: true, items };
          if (cmd.run && cmd.kind === 'send')
            items.push({ id: 'queued', text: cmd.text, pid: cmd.pid });
          if (cmd.kind === 'withdraw') items = [];
          actions.push(cmd);
          return { ok: true, queued: cmd.run && cmd.kind === 'send' ? 'queued' : undefined };
        },
        dir,
        all: true,
        independent: true,
        getStore: () => ({
          projects: [{ id: 'p', name: '示例项目' }],
          conversations: [conversation, other],
        }),
      });
      router = pilotRouter({ origin, stateDir: path.join(dir, 'devices'), notify: () => {} });
      router.share(saved);
      api = { ...router.active, server: require('node:http').createServer(router.routeRequest) };
    }
    if (phase === 'saved') {
      const fs = require('node:fs');
      const { catalog, savedSource, pilotRouter } = await import('./saved.mjs');
      fs.mkdirSync(path.join(dir, 'conversations'));
      fs.writeFileSync(
        path.join(dir, 'sessions-index.json'),
        JSON.stringify({ projects: [{ id: 'p', name: '示例项目' }], conversationOrder: ['c'] }),
      );
      persist = () =>
        fs.writeFileSync(path.join(dir, 'conversations/c.json'), JSON.stringify(conversation));
      persist();
      saved = savedSource(dir, catalog(dir)[0]);
      router = pilotRouter({ origin, stateDir: path.join(dir, 'devices'), notify: () => {} });
      const server = require('node:http').createServer(router.routeRequest);
      router.share(saved);
      api = { ...router.active, server };
    }
    let session, proxy, restart;
    if (encrypted) {
      const { connectHost } = await import('./relay/desktop.mjs');
      const { relay, digest } = await import('./relay/server.mjs');
      const { mobileAssets } = await import('./relay/web.mjs');
      const { loadHost } = await import('./relay/lab.mjs');
      const { safeStorage } = require('electron');
      const hostDir = publicTrial
        ? path.join(app.getPath('appData'), 'Half Harness Beta Relay Lab')
        : dir;
      const host = await loadHost(hostDir, safeStorage);
      const second = await loadHost(hostDir, safeStorage);
      assert.equal(host.id, second.id);
      assert.equal(host.publicKey, second.publicKey);
      assert.equal(second.privateKey.extractable, false);
      if (!publicTrial) {
        const assets = await mobileAssets();
        if (packaged) {
          for (const [route, [mime, expected]] of assets) {
            const file = route === '/' ? 'index.html' : route.slice(1);
            const bytes = require('node:fs').readFileSync(path.join(process.argv[5], file));
            assert.ok(bytes.equals(expected), 'Stale mobile asset ' + file);
            assets.set(route, [mime, bytes]);
          }
        }
        proxy = await relay({
          port: 17864,
          assets,
          hosts: new Map([[host.id, digest(host.token)]]),
        });
      }
      const start = (identity) =>
        new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(Error('Host handshake timed out')), 15000);
          session = connectHost(
            origin,
            identity,
            () => router.active,
            (online) => {
              if (online) {
                clearTimeout(timer);
                resolve();
              }
            },
          );
        });
      await start(host);
      restart = async () => {
        session.stop();
        router.stop();
        const { pilotRouter } = await import(savedModule);
        router = pilotRouter({ origin, stateDir: path.join(dir, 'devices'), notify: () => {} });
        router.share(saved);
        assert.equal(api.route, router.active.route);
        api = { ...router.active, server: api.server };
        await start(await loadHost(hostDir, safeStorage));
      };
    } else await new Promise((r) => api.server.listen(17863, '127.0.0.1', r));
    if (publicTrial)
      require('electron')
        .session.fromPartition('public-test')
        .setPermissionRequestHandler((_wc, _p, callback) => callback(false));
    const w = new BrowserWindow({
      show: false,
      width: 390,
      height: 760,
      webPreferences: {
        offscreen: true,
        backgroundThrottling: false,
        ...(publicTrial
          ? {
              partition: 'public-test',
              sandbox: true,
              nodeIntegration: false,
              contextIsolation: true,
            }
          : {}),
      },
    });
    w.webContents.on('paint', () => {});
    const js = (s) => w.webContents.executeJavaScript(s);
    async function wait(s) {
      for (let i = 0; i < (publicTrial ? 180 : 80); i++) {
        if (await js(s)) return;
        await new Promise((r) => setTimeout(r, 100));
      }
      throw Error(s + ' ' + (await js('document.body.innerText')));
    }
    if (router) {
      await w.loadURL(origin + api.route);
      await wait('document.body.innerText.includes("请扫描")');
    }
    if (phase === 'workspace') {
      const { url, pin } = api.issuePin(() => {});
      const ticket = url.replace('/#pin=', api.route + '#pin=');
      if (encrypted) {
        await w.loadURL(origin + '/?pair=1');
        await wait('!!document.querySelector("#scan")');
        await js(
          `document.querySelector('form input').value='https://invalid.example/';document.querySelector('form').requestSubmit();void 0`,
        );
        await wait('document.querySelector("#status").textContent.includes("配对链接")');
        const navigated = require('node:events').once(w.webContents, 'did-finish-load');
        if (publicTrial) {
          // Exercise the real scanner with a synthetic video stream. No camera permission.
          const qr = require('qrcode').create(session.invitation(ticket)).modules;
          await js(`(()=>{
            const bits=${JSON.stringify(Array.from(qr.data))}, n=${qr.size};
            const c=document.createElement('canvas');c.width=c.height=(n+8)*8;
            const ctx=c.getContext('2d');
            function paint(){
              ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);ctx.fillStyle='black';
              bits.forEach((b,i)=>{if(b)ctx.fillRect((i%n+4)*8,(Math.floor(i/n)+4)*8,8,8)});
            }
            navigator.mediaDevices.getUserMedia=async()=>{
              const media=c.captureStream(8);setInterval(paint,125);return media
            };
            document.querySelector('#scan').click();
          })()`);
        } else
          await js(
            `document.querySelector('form input').value=${JSON.stringify(session.invitation(ticket))};document.querySelector('form').requestSubmit();void 0`,
          );
        await navigated;
      } else await w.loadURL(ticket);
      await wait('document.querySelector("#pair-pin")?.hidden===false');
      assert.equal(await js('location.hash'), '');
      const submitPin = (value) =>
        js(
          `const inputPin= document.querySelector("#pair-pin");inputPin.value="${value}";inputPin.oninput();document.querySelector("main button").click()`.replace(
            'const inputPin',
            'var inputPin',
          ),
        );
      await submitPin('000000');
      await wait('document.body.innerText.includes("配对码错误")');
      await submitPin(pin);
    } else
      await w.loadURL(
        phase !== 'resume' ? api.issue().replace('/#pair=', (api.route || '/') + '#pair=') : origin,
      );
    if (phase !== 'resume' && phase !== 'workspace') {
      await wait('!document.querySelector("button").hidden');
      assert.equal(await js('location.hash'), '');
      await js('document.querySelector("button").click()');
      await wait('document.querySelector("h1").textContent.length===6');
      const code = await js('document.querySelector("h1").textContent');
      assert.ok(api.approve(code));
      assert.ok(!api.approve(code));
    }
    if (router) {
      await wait('document.querySelectorAll(".mine").length===20');
      assert.equal(await js('location.pathname'), api.route);
      if (phase === 'workspace') {
        await js(
          'document.querySelector("#menu").click();document.querySelector("#threads button:last-child").click()',
        );
        await wait('document.querySelector("#heading strong").textContent==="独立测试"');
        assert.ok(
          await js('document.querySelector(".markdown details").textContent.includes("a.ts")'),
        );
        assert.ok(await js('!document.body.textContent.includes("secret")'));
        // Drop only the response after the desktop accepted the first command.
        await js(`const original=window.fetch; window.fetch=async (...args)=>{
          const response=await original(...args);
          if(String(args[0]).endsWith('/action') && response.ok){
            window.fetch=original;
            throw new TypeError('response lost');
          }
          return response;
        };void 0`);
        await js(
          'const editor=document.querySelector("textarea");editor.value="手机消息";editor.oninput();document.querySelector("#send").click()',
        );
        await wait('editor.value===""');
        assert.equal(actions.length, 1);
        assert.equal(actions[0].cid, 'second');
        assert.equal(actions[0].text, '手机消息');
        const ev = { conversationId: 'second', paneId: 'a', messageId: 'new', runId: 'live-id' };
        saved.event({ ...ev, type: 'run_start' });
        saved.event({ ...ev, type: 'text_delta', delta: '实时生成' });
        await wait('document.querySelector(".page").textContent.includes("实时生成")');
        await js('editor.value="下一条";editor.oninput();document.querySelector("#send").click()');
        await wait('document.querySelector("#remoteBar").textContent.includes("下一条")');
        await js(
          'editor.value="草稿";editor.oninput();window.dispatchEvent(new Event("offline"));window.dispatchEvent(new Event("online"))',
        );
        await wait(
          'editor.value==="草稿"&&document.querySelector("#remoteBar").textContent.includes("下一条")',
        );
        if (encrypted) {
          if (publicTrial) session.reconnect();
          else for (const peer of proxy.peers.values()) peer.socket.terminate();
          await new Promise((r) => setTimeout(r, 1200));
        }
        await w.loadURL(origin + (encrypted ? '/' : '/remote'));
        await wait('document.querySelector("#remoteBar").textContent.includes("下一条")');
        await js('const editor=document.querySelector("textarea")');
        assert.equal(await js('editor.value'), '');
        assert.equal(actions.length, 2);
        await js(
          'document.querySelector("#remoteBar button:last-child").click();document.querySelector("#sheet button").click()',
        );
        await wait('editor.value==="下一条"');
        assert.equal(actions.at(-1).kind, 'withdraw');
        saved.event({
          ...ev,
          type: 'approval_request',
          request: {
            requestId: 'r1',
            risk: 'write',
            toolName: 'edit_file',
            filePath: 'demo.ts',
            diff: '+value',
          },
        });
        await wait('document.querySelector("#remoteBar").textContent.includes("待审批")');
        await js(
          'document.querySelector("#remoteBar button:last-child").click();document.querySelector("#sheet button").click()',
        );
        await wait('!document.querySelector("#hint").textContent.includes("正在提交")');
        assert.equal(actions.at(-1).kind, 'approve');
        assert.equal(actions.at(-1).request, 'r1');
        console.log('signed remote send, queue, recall and approval OK');
        await js(
          'document.querySelector("#menu").click();document.querySelector("#threads button:not(.groupTitle)").click()',
        );
        await wait('document.querySelectorAll(".mine").length===20');
        console.log('workspace navigation, summaries, live events OK');
        if (encrypted) {
          await restart();
          await w.loadURL(origin + '/');
          await wait('document.querySelectorAll(".mine").length===20');
          console.log('Saved authorization restored after restarting the desktop transport');
          assert.ok(api.revoke(api.list()[0]));
          await w.loadURL(origin + api.route);
          await wait('document.body.innerText.includes("请扫描")');
          session.stop();
          proxy?.close();
          console.log('Encrypted relay pairing, reconnect and revocation OK');
        }
        w.destroy();
        api.server.close();
        app.quit();
        return;
      }
      messages.push({ id: 'extra', role: 'assistant', content: '**已更新**' });
      persist();
      await wait('document.querySelector(".markdown strong")?.textContent==="已更新"');
      router.stop();
      await wait('document.body.innerText.includes("未共享")');
      assert.equal(await js('document.querySelectorAll(".page").length'), 0);
      router.share(saved);
      await wait('document.querySelector(".markdown strong")?.textContent==="已更新"');
      assert.ok(router.active.revoke(router.active.list()[0]));
      console.log('saved reader: pairing, disk refresh, stop, resume OK');
      w.destroy();
      api.server.close();
      app.quit();
      return;
    }
    if (phase === 'reader') {
      await wait('document.querySelectorAll(".mine").length===20');
      assert.ok(
        await js(
          'document.querySelector(".composer").hidden && document.querySelector("#create").hidden && document.querySelector("#newChat").hidden',
        ),
      );
      await js('document.querySelector(".page").scrollTop=41');
      const info = { paneId: 'a', messageId: 'r', conversationId: 'c' };
      live.event({ ...info, type: 'run_start' });
      live.event({ ...info, type: 'text_delta', delta: '## 进度\n\n**检查中**' });
      await wait('document.querySelector(".markdown strong")?.textContent==="检查中"');
      live.event({
        ...info,
        type: 'text_delta',
        delta: '\n\n|a|b|\n|---|---|\n|1|2|\n\n<img src=x> ![image](https://example.org) ',
      });
      await wait('document.querySelector(".markdown table")');
      assert.ok(await js('!document.querySelector(".markdown img")'));
      assert.equal(await js('document.querySelector(".page").scrollTop'), 41);
      live.event({ ...info, type: 'run_end' });
      messages.push({ id: 'r', role: 'assistant', content: '**完成**' });
      await wait('document.querySelector(".markdown strong")?.textContent==="完成"');
      assert.equal(await js('document.querySelectorAll(".markdown").length'), 1);
      assert.ok(api.revoke(api.list()[0]));
      await wait('document.body.innerText.includes("请扫描")');
      assert.equal(await js('document.querySelectorAll(".page").length'), 0);
      console.log('live reader, streaming, markdown, scroll and revocation OK');
      w.destroy();
      api.server.close();
      app.quit();
      return;
    }
    await wait(
      '!document.querySelector("#demo").hidden && document.querySelectorAll(".page").length===3',
    );
    assert.equal(api.list().length, 1);
    console.log(phase, 'authorized');
    if (phase === 'resume') {
      const dev = w.webContents.debugger;
      dev.attach('1.3');
      if (process.env.HH_DEMO_SHOT) {
        await dev.sendCommand('Emulation.setDeviceMetricsOverride', {
          width: 393,
          height: 852,
          deviceScaleFactor: 3,
          mobile: true,
        });
        const safeArea = await w.webContents.insertCSS('#demo {padding:59px 0 34px !important}');
        await js('document.querySelector("details").open=true');
        await new Promise((r) => setTimeout(r, 350));
        assert.equal(
          await js('getComputedStyle(document.querySelector("#demo")).paddingTop'),
          '59px',
        );
        const shot = await dev.sendCommand('Page.captureScreenshot', { format: 'png' });
        const png = Buffer.from(shot.data, 'base64');
        assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1179, 2556]);
        require('node:fs').writeFileSync(process.env.HH_DEMO_SHOT, png);
        await js('document.querySelector("#menu").click()');
        await new Promise((r) => setTimeout(r, 350));
        const drawerShot = await dev.sendCommand('Page.captureScreenshot', { format: 'png' });
        require('node:fs').writeFileSync(
          process.env.HH_DEMO_SHOT + '.drawer.png',
          Buffer.from(drawerShot.data, 'base64'),
        );
        await js(
          'document.querySelector("#shade").click();document.querySelector("details").open=false',
        );
        await js(
          'document.querySelector("#menu").click();document.querySelector("#prefs").click()',
        );
        await new Promise((r) => setTimeout(r, 350));
        const settings = await dev.sendCommand('Page.captureScreenshot', { format: 'png' });
        require('node:fs').writeFileSync(
          process.env.HH_DEMO_SHOT + '.settings.png',
          Buffer.from(settings.data, 'base64'),
        );
        await js('document.querySelector("dialog button").click()');
        await w.webContents.removeInsertedCSS(safeArea);
        await dev.sendCommand('Emulation.clearDeviceMetricsOverride');
        await new Promise((r) => setTimeout(r, 200));
      }
      async function swipe(x, y, dx, dy) {
        for (let n = 0; n <= 6; n++) {
          await dev.sendCommand('Input.dispatchTouchEvent', {
            type: n ? 'touchMove' : 'touchStart',
            touchPoints: [{ x: x + (n * dx) / 6, y: y + (n * dy) / 6 }],
          });
        }
        await dev.sendCommand('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await new Promise((r) => setTimeout(r, 300));
      }
      await js(
        'document.querySelector("textarea").value="draft";document.querySelector("textarea").oninput();document.querySelector(".page").scrollTop=53',
      );

      await swipe(32, 260, 150, 0);
      await wait('!document.querySelector("#drawer").inert');
      await js(
        'document.querySelector("#find").click();const search=document.querySelector("#query");search.value="冲突";search.oninput()',
      );
      assert.equal(await js('document.querySelectorAll("#threads button").length'), 1);
      await js(
        'document.querySelector("#find").click();document.querySelector("#projectToggle").click()',
      );
      assert.equal(await js('document.querySelectorAll("#threads button").length'), 0);
      await js('document.querySelector("#projectToggle").click()');
      await swipe(250, 320, -170, 0);
      await wait('document.querySelector("#drawer").inert');
      const tabY = await js('document.querySelector("nav").getBoundingClientRect().top+16');
      await swipe(260, tabY, -65, 5);
      await wait('document.querySelector("nav [aria-pressed=true]").textContent==="Neon"');
      await swipe(90, tabY, 65, 0);
      await wait('document.querySelector("nav [aria-pressed=true]").textContent==="Astra"');
      const zoom = await js('visualViewport.scale');
      await dev.sendCommand('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [
          { x: 150, y: 300, id: 0 },
          { x: 200, y: 300, id: 1 },
        ],
      });
      await dev.sendCommand('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [
          { x: 40, y: 300, id: 0 },
          { x: 330, y: 300, id: 1 },
        ],
      });
      await dev.sendCommand('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      assert.equal(await js('visualViewport.scale'), zoom);
      assert.equal(
        await js('document.querySelector("nav [aria-pressed=true]").textContent'),
        'Astra',
      );
      await swipe(280, 330, -190, 3);
      await wait('document.querySelector("nav [aria-pressed=true]").textContent==="Neon"');
      assert.equal(await js('document.querySelector("textarea").value'), '');

      const codeY = await js(
        'const codeBlock=document.querySelector("pre");codeBlock.parentElement.scrollTop=10000;codeBlock.getBoundingClientRect().top+22',
      );
      await swipe(280, codeY, -170, 0);
      assert.equal(
        await js('document.querySelector("nav [aria-pressed=true]").textContent'),
        'Neon',
      );
      await swipe(80, 225, 180, 0);
      await wait('document.querySelector("textarea").value==="draft"');
      assert.equal(await js('document.querySelector(".page").scrollTop'), 53);
      await swipe(120, 225, 130, 0);
      await swipe(240, 410, -35, -160);
      assert.equal(
        await js('document.querySelector("nav [aria-pressed=true]").textContent'),
        'Astra',
      );
      await js(
        'document.querySelector("#menu").click();document.querySelector("#threads button:last-child").click()',
      );
      assert.ok(await js('document.querySelector("nav").hidden'));
      await js(
        'document.querySelector("#menu").click();document.querySelector("#threads button").click()',
      );
      assert.equal(await js('document.querySelector("textarea").value'), 'draft');

      await js(
        'document.querySelector("#menu").click();document.querySelector("#prefs").click();document.querySelector("[data-value=dark]").click();document.querySelector("[data-value=teal]").click();document.querySelector("[data-value=large]").click();document.querySelector("dialog button").click();document.querySelector("#send").click()',
      );
      assert.equal(await js('document.body.dataset.theme'), 'dark');
      assert.equal(
        await js('document.querySelector(".page .mine:last-of-type").textContent'),
        'draft',
      );

      await js(
        'document.querySelector("#menu").click();document.querySelector("#review").click();document.querySelector("#sheet button").click();document.querySelector("#sheet button").click()',
      );
      assert.ok(await js('document.querySelector("#review span").hidden'));
      await js(
        'document.querySelector("#shade").click();document.querySelector("#newChat").click()',
      );
      assert.equal(await js('document.querySelector("#heading strong").textContent'), '新对话');
      await js(
        'document.querySelector("#menu").click();document.querySelectorAll("#threads button")[1].click()',
      );
      await js(
        'document.querySelector("#menu").click();document.querySelector("#prefs").click();document.querySelector("#playExample").click()',
      );
      await wait('document.querySelector(".markdown table")');
      assert.ok(await js('document.querySelector(".markdown strong").textContent.includes("3")'));
      dev.detach();
      console.log('touch navigation OK');
      await new Promise((done) => api.server.close(done));
      await js("window.dispatchEvent(new Event('online'))");
      await wait('document.body.innerText.includes("正在重试")');
      assert.ok(await js('document.querySelector("#demo").hidden'));
      await new Promise((r) => api.server.listen(17863, '127.0.0.1', r));
      await wait(
        '!document.querySelector("#demo").hidden && document.querySelectorAll(".page").length===3',
      );
      assert.equal(
        await js('document.querySelector(".page .mine:last-of-type").textContent'),
        'draft',
      );
      console.log('automatic reconnect OK');
      assert.ok(api.revoke(api.list()[0]));
      await w.loadURL(origin);
      await wait('document.body.innerText.includes("请扫描")');
      assert.ok(await js('document.querySelector("#demo").hidden'));
      assert.equal(await js('document.body.dataset.size'), 'large');
      assert.equal(await js('document.body.dataset.accent'), 'teal');
      assert.equal(await js('document.body.dataset.theme'), 'dark');
      console.log('mobile settings persistence and revocation OK');
    }
    w.destroy();
    api.server.close();
    app.quit();
  })
  .catch((e) => {
    console.error(e);
    app.exit(1);
  });
