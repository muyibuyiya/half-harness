// Local test operator UI. Only explicitly selected saved messages can be shared.
const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('node:path');
const runFile = require('node:util').promisify(require('node:child_process').execFile);
const qr = require('qrcode');
let phase = '初始化';
const isolated = process.env.HH_REMOTE_LAB === '1';
const home = path.join(app.getPath('home'), '.hh-remote-beta', 'pilot');
let lab, panelWindow, relayEvent;
async function openPanel(options) {
  if (panelWindow && !panelWindow.isDestroyed()) {
    if (panelWindow.isMinimized()) panelWindow.restore();
    panelWindow.show();
    panelWindow.focus();
    return relayEvent;
  }
  try {
    relayEvent = await connectPanel(options);
    return relayEvent;
  } catch (error) {
    if (panelWindow && !panelWindow.isDestroyed()) panelWindow.destroy();
    dialog.showErrorBox('HH Remote Beta', phase + '，请检查连接和端口后重试。');
    throw error;
  }
}
async function connectRelay(exe, notify) {
  const { betaBridge } = await import('./windows.mjs');
  phase = 'SSH 读取测试凭据';
  let stdout;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      ({ stdout } = await runFile(
        'ssh',
        [
          '-n',
          '-T',
          '-o',
          'ConnectTimeout=8',
          '-o',
          'BatchMode=yes',
          '-o',
          'StrictHostKeyChecking=yes',
          'hh-beta',
          'cd ~/hh-remote-beta/deploy && cat auth contact.env',
        ],
        { encoding: 'utf8', windowsHide: true, timeout: 18000 },
      ));
      break;
    } catch (error) {
      const message = String(error.stderr || '');
      const reason = /Permission denied/i.test(message)
        ? '密钥未获授权'
        : /host key/i.test(message)
          ? '主机身份校验失败'
          : /timed out|timeout/i.test(message) || error.killed
            ? '连接超时'
            : /closed|reset/i.test(message)
              ? '连接中断'
              : '连接失败';
      console.error('SSH', attempt, reason, error.code);
      if (attempt === 3 || /Permission denied|host key/i.test(message)) {
        phase = 'SSH ' + reason;
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, attempt * 1200));
    }
  }
  const lines = stdout.trim().split(/\r?\n/);
  const auth = lines.map((v) => v.trim()).find((v) => /^[a-f0-9]{64}$/.test(v));
  const contact = lines.map((v) => v.trim()).find((v) => v.startsWith('TUNWG_SSL_EMAIL='));
  if (!auth || !contact) throw Error('format ' + lines.map((v) => v.length).join(','));
  phase = '认证中继';
  return betaBridge(exe, home, auth, contact.slice('TUNWG_SSL_EMAIL='.length), notify);
}
async function connectPanel({ profile, exe, getStore, dispatch, models }) {
  const { catalog, savedSource, projectChoices, workspaceSource } = await import('./saved.mjs');
  let projects = [],
    choices = [],
    selection = null,
    revision = 0;
  phase = '打开窗口';
  const win = new BrowserWindow({
    width: 460,
    height: 792,
    resizable: true,
    autoHideMenuBar: true,
    title: 'Half Harness Remote Beta',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      preload: path.join(__dirname, 'panel-preload.cjs'),
    },
  });
  panelWindow = win;
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.on('closed', () => {
    lab?.router.stop();
    lab?.stop();
    panelWindow = undefined;
    relayEvent = undefined;
    ipcMain.removeListener('pilot:action', onAction);
    if (!getStore) app.quit();
  });
  await win.loadFile(path.join(__dirname, 'panel.html'));
  if (isolated) win.setTitle('HH Remote Beta · 真机联调');
  let code = '',
    live = true;
  function update(info) {
    if (!win.isDestroyed())
      win.webContents.send('pilot:state', {
        address: lab?.origin + (lab?.app.route || ''),
        selected: selection?.label,
        devices: lab?.app.list() || [],
        ...info,
      });
  }
  phase = '认证中继';
  lab = await connectRelay(exe, (message) => {
    code = message.slice(-6);
    update({ code });
  });
  if (win.isDestroyed()) {
    lab.stop();
    return;
  }
  const connection = lab;
  lab.child.once('exit', () => {
    if (win.isDestroyed() || connection !== lab) return;
    live = false;
    lab.router.stop();
    update({ error: '连接已断开，请关闭后重新启动。' });
  });
  async function renew() {
    code = '';
    const turn = ++revision;
    const invite = lab.app.issue().replace('/#pair=', (lab.app.route || '/') + '#pair=');
    const image = await qr.toDataURL(invite, { width: 300, margin: 4 });
    if (turn !== revision || code || !live) return;
    update({ image, until: Date.now() + 299000 });
  }
  function onAction(e, action, arg) {
    if (win.isDestroyed() || e.senderFrame !== win.webContents.mainFrame || !live) return;
    if (action === 'catalog' && !selection) {
      try {
        choices = catalog(profile);
        projects = projectChoices(profile);
        win.webContents.send('pilot:choices', {
          sessions: choices.map((c) => c.label),
          projects: projects.map((p) => p.name),
          live: !!getStore,
        });
      } catch {
        dialog.showErrorBox('无法读取会话', '请确认本机 Half Harness 已保存会话。');
      }
    }
    if ((action === 'workspace' || action === 'share') && !selection) {
      try {
        let source,
          label,
          detail,
          permission = '只读';
        if (action === 'workspace') {
          if (
            !arg ||
            !Array.isArray(arg.indices) ||
            !arg.indices.every((i) => Number.isInteger(i) && projects[i])
          )
            return;
          const picked = arg.indices.map((i) => projects[i]);
          const all = arg.all === true,
            independent = arg.independent === true;
          if (!all && !independent && !picked.length) return;
          const access = getStore ? arg.access : 'read';
          permission =
            access === 'review' ? '对话及文件审批' : access === 'chat' ? '对话控制' : '只读';
          source = workspaceSource({
            access,
            dispatch,
            models,
            dir: profile,
            getStore,
            ids: picked.map((p) => p.id),
            all,
            independent,
          });
          label = [
            ...(all ? ['全部项目（含未来项目）'] : picked.map((p) => p.name)),
            ...(independent ? ['独立对话'] : []),
          ].join('、');
          detail =
            '共享范围包含当前及未来会话的正文、工具名称与状态、文件名和增删行数。' +
            (getStore ? '包含开发版生成中的文字。' : '仅同步已保存的内容。');
        } else {
          if (!Number.isInteger(arg) || !choices[arg]) return;
          source = savedSource(profile, choices[arg]);
          const view = source.snapshot();
          label = view.name + ' / ' + view.title;
          detail = '仅共享此会话已保存的正文。';
        }
        const result = dialog.showMessageBoxSync(win, {
          type: 'question',
          title: '确认共享 · ' + permission,
          message: permission + ' · ' + label,
          detail:
            (permission === '只读'
              ? ''
              : '设备可发送提示词、新建会话、排队和停止任务，使用已配置模型，可能产生费用并按分屏现有权限操作文件或工具。已提交的任务停止共享后仍可能继续。') +
            (permission === '对话及文件审批'
              ? '可查看待审批文件差异、单次批准文件写入或拒绝请求。'
              : '') +
            detail +
            '正文可能含敏感信息。已获相同范围授权的设备可重新访问，新设备需扫码并核对。停止共享保留授权，撤销仅影响当前范围及权限。',
          buttons: ['取消', '开启' + permission + '共享'],
          defaultId: 0,
          cancelId: 0,
        });
        if (result !== 1 || !live) return;
        lab.router.share(source);
        selection = { label: permission + ' · ' + label };
        choices = [];
        void renew();
      } catch {
        dialog.showErrorBox('无法开启共享', '所选会话已不可用，请重新选择。');
      }
    }
    if (action === 'stop' && selection) {
      lab.router.stop();
      selection = null;
      void renew();
    }
    if (action === 'renew') void renew();
    if (action === 'approve' && code && arg === code) {
      const ok = lab.app.approve(code);
      code = '';
      update({ message: ok ? '已授权 · 在手机上收藏当前页面' : '请求已过期，请重新生成二维码' });
    }
    if (action === 'revoke' && lab.app.revoke(arg))
      update({ message: '已撤销此设备在当前范围的授权，其他范围单独管理' });
  }
  ipcMain.on('pilot:action', onAction);
  phase = '生成二维码';
  if (isolated) {
    console.log('Lab origin', lab.origin);
    update({ openLab: true, message: '先选择 Lumen Lab 和权限，再生成二维码' });
  } else {
    await renew();
    console.log('QR ready');
  }
  return (e) => {
    try {
      if (!win.isDestroyed() && connection === lab) connection.app.event?.(e);
    } catch {
      lab?.router.stop();
      selection = null;
      update({ message: '同步异常，已停止共享' });
    }
  };
}
module.exports = { openPanel, connectRelay };
if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  require('node:fs').mkdirSync(path.join(home, 'console'), { recursive: true });
  app.setPath('userData', path.join(home, 'console'));
  if (!app.requestSingleInstanceLock()) app.exit(0);
  app.on('before-quit', () => lab?.stop());
  app
    .whenReady()
    .then(() =>
      openPanel({
        profile: path.join(app.getPath('appData'), 'Half Harness'),
        exe: process.argv[2],
      }),
    )
    .catch((e) => {
      console.error(phase, e.code || '启动失败');
      // openPanel already displayed the failed phase.
      app.exit(1);
    });
}
