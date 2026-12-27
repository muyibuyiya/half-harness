// Start with Electron after npm run build. Only --public-test uses the registered V2 test host.
const { app, ipcMain } = require('electron');
const { join } = require('node:path');
const { mkdirSync, mkdtempSync, writeFileSync, existsSync } = require('node:fs');
const { createServer } = require('node:http');
const { randomUUID } = require('node:crypto');
const { format } = require('node:util');

// Windows GUI launchers can close their console pipes before the delayed
// renderer checks finish. Only disconnect this optional lab output stream.
const out = process.stdout;
let disconnected = false;
function handleOutputError(error) {
  if (!['EPIPE', 'ERR_STREAM_DESTROYED', 'ERR_STREAM_WRITE_AFTER_END'].includes(error.code))
    throw error;
  disconnected = true;
}
out.on('error', handleOutputError);
function log(...args) {
  if (disconnected || !out.writable || out.destroyed) return;
  try {
    out.write(format(...args) + '\n');
  } catch (error) {
    handleOutputError(error);
  }
}
const check = process.argv.includes('--check');
const publicTrial = process.argv.includes('--public-test');
const assistants = check && process.argv.includes('--assistants');
if (assistants && publicTrial) throw Error('Local test only');
// Only the isolated, hidden lab can supply this fixture. Never enumerate the real desktop.
const computerFixture = { calls: [], requests: 0 };
if (assistants && process.platform === 'win32') {
  const { desktopCapturer } = require('electron');
  const fake = async ({types, thumbnailSize}) => {
    computerFixture.calls.push([types[0], thumbnailSize.width]);
    if (computerFixture.source && types[0]==='window') return [computerFixture.source];
    if (!computerFixture.frame) throw Error('Fixture not ready');
    return (types[0] === 'window' ? ['Lumen · 工作台', 'Lumen · 离线阅读', 'Lumen · 项目计划'] : ['Display 1'])
      .map((name,i) => ({id: types[0]+':'+i, name, display_id:String(i), thumbnail:computerFixture.frame}));
  };
  desktopCapturer.getSources = fake;
  if (desktopCapturer.getSources !== fake) throw Error('Cannot isolate display sources');
}
const workflow = check && process.argv.includes('--workflow');
if (workflow && (publicTrial || !process.argv.includes('--encrypted'))) throw Error('Local test only');
const root = join(app.getPath('appData'), 'Half Harness Beta Relay Lab');
if (publicTrial && !existsSync(join(root, 'relay-host.bin')))
  throw Error('Test device is not registered');
const dir = publicTrial
  ? join(root, 'enrollment')
  : mkdtempSync(join(app.getPath('temp'), 'hh-device-lab-'));
app.setPath('userData', dir);
app.setPath('sessionData', dir);
process.env.HH_REMOTE_LAB = '1';
if (publicTrial && !app.requestSingleInstanceLock()) process.exit(0);
process.env.HH_REMOTE_BETA_PANEL = publicTrial
  ? 'public-lab'
  : process.argv.includes('--encrypted')
    ? 'encrypted-lab'
    : check
      ? 'settings'
      : '1';
for (const key of ['VITE_DEV_SERVER_URL', 'HH_READER_PROJECT', 'HH_READER_CONVERSATION'])
  delete process.env[key];
const project = join(dir, 'Lumen Lab');
mkdirSync(project, { recursive: true });
mkdirSync(join(dir, 'conversations'), { recursive: true });
const token = randomUUID();
const names = ['Astra', 'Neon', 'Echo'];
let completed=false;
const server = createServer(async (req, res) => {
  if (
    req.method !== 'POST' ||
    req.url !== '/v1/chat/completions' ||
    req.headers.authorization !== 'Bearer ' + token
  )
    return res.writeHead(403).end();
  let body = '';
  try {
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 2000000) return res.writeHead(413).end();
    }
    const { messages, model, tools } = JSON.parse(body);
    const last = messages.at(-1);
    if (!names.includes(model)) return res.writeHead(400).end();
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
    const emit = (delta, finish_reason = null) =>
      res.write(
        'data: ' +
          JSON.stringify({
            model,
            choices: [{ index: 0, delta, finish_reason }],
          }) +
          '\n\n',
      );
    const done = (reason) => {
      emit({}, reason);
      res.end('data: [DONE]\n\n');
    };
    emit({ role: 'assistant' });
    const content = Array.isArray(last.content)
      ? last.content.map((x) => x.text).join('')
      : String(last.content);
    if (assistants) {
      if (last.role === 'user' && content.includes('本地桌面请求测试')) {
        if (!tools?.some(t => t.function?.name === 'computer_use')) return done('stop');
        emit({tool_calls:[{index:0, id:'call_' + randomUUID(), type:'function', function:{
          name:'computer_use', arguments: JSON.stringify({ goal:'选择预览按钮' })
        }}]});
        return done('tool_calls');
      }
      if (last.role === 'tool' && content.includes('cancelled')) {
        emit({content:'已取消桌面操作'});
        return done('stop');
      }
      const aux = messages[0]?.content || '';
      if (aux.startsWith('Choose one numbered control')) {
        const request=JSON.parse(content);
        if (tools?.length || messages.length!==2 || !last.content.some(c=>c.type==='image_url') ||
          body.includes('PRIVATE_DRAFT') || body.includes('Private field') || request.controls.some(c=>c.label) ||
          request.goal!=='选择预览按钮' || model!=='Echo') return res.destroy();
        computerFixture.plans=(computerFixture.plans||0)+1;
        emit({content:JSON.stringify({index:request.controls.find(c=>c.action==='click').index})});
        return done('stop');
      }
      const kind = aux.startsWith('Predict one short') ? 'prediction' : aux.startsWith('Describe each') ? 'vision' : '';
      if (kind) {
        if (tools?.length || messages.length !== 2 || body.includes('PRIVATE_DRAFT')) return res.destroy();
        if (kind === 'vision' && !last.content.some(c => c.type === 'image_url')) return res.destroy();
        if (kind === 'vision' && body.includes('image/jpeg')) {
          if (model!=='Echo' || body.includes('Lumen') || last.content.length!==2)
            return res.destroy();
          computerFixture.requests++;
        }
        if (kind === 'prediction' && content.includes('延迟')) await new Promise(r => setTimeout(r,1200));
        emit({content:kind === 'prediction' ? '先用 ' + model + ' 检查一下移动端布局。' : model + ' 识别到一张示例图。'});
      } else {
        emit({content:'已经整理好待检查的界面。接下来可以检查移动端布局。'});
      }
      return done('stop');
    }
    if (workflow && last.role === 'user' && content.includes('测试滚动')) {
      emit({content:'滚动段落\n\n'.repeat(40)});
      await new Promise(r => setTimeout(r, 2500));
      emit({content:'更多文字\n\n'.repeat(20) + '滚动结束'});
      return done('stop');
    }
    if (last.role === 'user' && content.includes('测试提问')) {
      emit({tool_calls:[{index:0, id:'call_' + randomUUID(), type:'function', function:{
        name:'ask_user', arguments: JSON.stringify({ questions:[
          { prompt:'先优化哪个界面？', options:['对话页','侧栏'], recommended:0 },
          { prompt:'需要检查哪些主题？', options:['浅色','深色'], multiple:true }
        ] })
      }}]});
      return done('tool_calls');
    }
    if (last.role === 'user' && content.includes('测试审批')) {
      emit({
        tool_calls: [
          {
            index: 0,
            id: 'call_' + randomUUID(),
            type: 'function',
            function: {
              name: 'write_file',
              arguments: JSON.stringify({
                path: 'lab-note.txt',
                content: 'HH Remote Beta · ' + new Date().toISOString() + '\n',
              }),
            },
          },
        ],
      });
      return done('tool_calls');
    }
    const count = last.role === 'user' && content.includes('长回复') ? 20 : 2;
    log('Lab request', model, count);
    emit({ content: model + ' · 本地模拟模型已收到消息。\n\n' });
    for (let i = 1; i <= count; i++) {
      await new Promise((r) => setTimeout(r, 850));
      if (res.destroyed) return;
      emit({ content: i === count ? '测试结束。' : '进度 ' + i + ' / ' + count + '  \n' });
    }
    done('stop');
    completed=true;
  } catch {
    res.destroy();
  }
});
server.listen(0, '127.0.0.1', () => {
  const now = Date.now();
  const save = (name, data) => writeFileSync(join(dir, name), JSON.stringify(data));
  const endpoint = {
    id: 'lab',
    name: '本机模拟',
    enabled: true,
    protocol: 'openai-chat',
    apiKey: token,
    baseUrl: 'http://127.0.0.1:' + server.address().port + '/v1',
    maxTokens: 2048,
    models: names.map((id) => ({ id, enabled: true, reasoningProfile: 'full' })),
  };
  save('config-v3.json', {
    workspaceDir: project,
    defaultProjectsDir: dir,
    defaultScratchDir: join(dir, 'scratch'),
    onboardingCompleted: true,
    autoCheckUpdates: false,
    defaultEndpointId: 'lab',
    defaultModel: names[0],
    endpoints: [endpoint],
  });
  const dates = { createdAt: now, updatedAt: now };
  if (!existsSync(join(dir, 'sessions-index.json')))
    save('sessions-index.json', {
      schemaVersion: 2,
      projects: [{ id: 'lab', name: 'Lumen Lab', path: project, ...dates }],
      conversationOrder: ['trial'],
      activeProjectId: 'lab',
      activeConversationId: 'trial',
    });
  if (!existsSync(join(dir, 'conversations/trial.json')))
    save('conversations/trial.json', {
      id: 'trial',
      projectId: 'lab',
      title: '手机联调',
      ...dates,
      sharedBoard: '',
      panes: names.map((model, i) => ({
        id: 'lab-' + i,
        model,
        title: model,
        handle: model.toLowerCase(),
        endpointId: 'lab',
        approvalMode: 'ask',
        executionMode: 'execute',
        protocol: endpoint.protocol,
        reasoningEffort: 'off',
        promptProfileId: 'engineering',
        role: 'standard',
        messages: [
          {
            id: 'intro-' + i,
            role: 'assistant',
            createdAt: now,
            content:
              '**' +
              model +
              ' · 真机联调**\n\n发送任意文字测试回复。发送「长回复」测试排队或停止。发送「测试审批」请求写入测试目录的 lab-note.txt。请勿输入私人信息。',
          },
        ],
      })),
    });
  log('Lab profile', dir);
  if (!check)
    app.once('browser-window-created', (_, win) => {
      win.on('page-title-updated', (e) => e.preventDefault());
      win.setTitle(
        publicTrial ? 'Half Harness · 香港加密中继 · Lumen Lab' : 'Half Harness · Lumen Lab',
      );
      win.webContents.once('did-finish-load', () =>
        setTimeout(async () => {
          if (!win.isDestroyed())
            log(
              'Remote settings ready',
              await win.webContents.executeJavaScript(
                "!!document.querySelector('#remote-name')?.value",
              ),
            );
        }, 1600),
      );
    });
  if (check) {
    setTimeout(() => app.exit(1), workflow || assistants ? 75000 : 20000);
    app.once('browser-window-created', (_, win) => {
      win.hide();
      win.webContents.once('did-finish-load', () =>
        setTimeout(async () => {
          const available = await win.webContents.executeJavaScript(
            "window.halfHarness.remotePanel('available')",
          );
          if (!available) return app.exit(1);
          const visible = await win.webContents.executeJavaScript(
            `document.querySelector('#remote-name')?.value && document.body.innerText.includes('Lumen Lab')`,
          );
          if (process.env.HH_LAB_SCREENSHOT)
            writeFileSync(
              join(dir, 'settings.png'),
              (await win.webContents.capturePage()).resize({ width: 1050 }).toPNG(),
            );
          if (!visible) {
            log(
              'Settings failed',
              await win.webContents.executeJavaScript('document.body.innerText.slice(-400)'),
            );
            return app.exit(1);
          }
          if (assistants) {
            try {
              if (process.platform === 'win32') {
                win.isFocused = () => true;
                computerFixture.pointer = 0;
                // Some headless Windows sessions return an empty hidden-window frame.
                // Use only synthetic page content, never the user's desktop.
                const frame = await win.webContents.capturePage();
                if (frame.isEmpty()) {
                  const url = await win.webContents.executeJavaScript(`(() => {
                    const c = document.createElement('canvas');
                    c.width = 900; c.height = 500;
                    const g = c.getContext('2d');
                    g.fillStyle = '#edf4ff'; g.fillRect(0,0,900,500);
                    g.fillStyle = '#154578'; g.font = '28px sans-serif'; g.fillText('Lumen Lab',48,76);
                    return c.toDataURL();
                  })()`);
                  computerFixture.frame = require('electron').nativeImage.createFromDataURL(url);
                  log('Hidden lab returned an empty capture, using synthetic Lumen frame');
                } else computerFixture.frame = frame.resize({width:900});
                if (computerFixture.frame.isEmpty()) throw Error('Empty test frame');
              }
              await require('./assistant-check.cjs')(win, log, computerFixture);
              return app.exit(0);
            } catch (err) {
              console.error('Assistant check failed', err.message);
              return app.exit(1);
            }
          }
          if (workflow) {
            try {
              await require('./workspace-check.cjs')(win, project, log);
              return app.exit(0);
            } catch (err) {
              console.error('Workspace check failed', err.message);
              return app.exit(1);
            }
          }
          if (publicTrial || process.argv.includes('--encrypted')) {
            const ok = await win.webContents.executeJavaScript(`(async()=>{
              const api = window.halfHarness;
              const cmd = {kind:'start',access:'read',confirmedScope:'all-projects-and-independent'};
              const first = await api.remoteSettings(cmd);
              if(!first.enabled || !first.image || !first.code || first.address !== '${publicTrial ? 'https://remote.relay-beta.halfharness.cn/' : 'http://127.0.0.1:17868/'}') return false;
              await api.remoteSettings({kind:'stop'});
              const next = await api.remoteSettings(cmd);
              await api.remoteSettings({kind:'stop'});
              return next.enabled && next.address === first.address;
            })()`);
            if (!ok) return app.exit(1);
            log(
              publicTrial
                ? 'Public V2 relay desktop start, QR, stop and restart OK'
                : 'Encrypted local relay desktop start, QR, stop and restart OK',
            );
          } else log('Settings entry available without starting relay');
          await win.webContents.executeJavaScript(
            "window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))",
          );
          ipcMain.once('remote-beta:receipt', (_, id, res) => log('Lab receipt', res.ok));
          win.webContents.send('remote-beta:intent', 'trial', {
            kind: 'send',
            cid: 'trial',
            projectId: 'lab',
            pid: 'lab-1',
            model: 'Neon',
            owner: 'test',
            text: 'ping',
          });
          const timer = setInterval(async () => {
            if (win.isDestroyed()) return clearInterval(timer);
            const ok = await win.webContents.executeJavaScript(
              "document.body.innerText.includes('测试结束。')",
            );
            if (ok && completed) {
              clearInterval(timer);
              log('Real desktop and loopback model OK');
              setTimeout(()=>app.quit(),500);
            }
          }, 400);
          win.once('closed', () => clearInterval(timer));
        }, 900),
      );
    });
  }
  if (!assistants || process.platform !== 'win32') return require('../../dist-electron/main.cjs');
  // Electron's screen is a lazy proxy. Supply a deterministic cursor only to the hidden lab bundle.
  const Module = require('node:module');
  const original = Module._load;
  const lab = Object.create(require('electron'));
  const display = Object.create(require('electron').screen);
  Object.defineProperty(display, 'getCursorScreenPoint', { value: () => ({ x:computerFixture.pointer,y:0 }) });
  Object.defineProperty(lab, 'screen', { value: display });
  const main = require.resolve('../../dist-electron/main.cjs');
  try {
    Module._load = function(id, parent, ...rest) {
      if (id === 'electron' && parent?.filename === main) return lab;
      return original.call(this,id,parent,...rest);
    };
    require(main);
  } finally { Module._load = original; }
});
app.on('before-quit', () => {
  server.close();
  server.closeAllConnections();
});
