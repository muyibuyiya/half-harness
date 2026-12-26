import { updatePage } from './reader.js';
let reader = false,
  projectName = 'Lumen';
const $ = (s) => document.querySelector(s),
  demo = $('#demo'),
  track = $('#track'),
  tabs = $('nav'),
  input = $('textarea'),
  dialog = $('dialog'),
  sheet = $('#sheet');
const models = ['Astra', 'Neon', 'Echo'];
const examples = [
  [
    [
      '想让收藏的文章在地铁里也能读，先从哪里开始？',
      '我建议先把「收藏」和「可离线阅读」分开。用户点下收藏时立即保存链接，正文下载完成后再显示离线标记。',
      '已整理 3 项任务',
      '正文缓存交给 Neon，断网验证交给 Echo。我负责检查阅读列表的状态。',
      '离线阅读的三个状态',
      '正在保存',
      '保留标题和来源，下载期间仍然可以打开原文。',
      '可离线阅读',
      '正文写入成功后再点亮图标。图片缺失时，优先保证文字可读。',
      '等待联网',
      '保留下载进度，恢复网络后继续，避免重复收藏。',
    ],
    [
      '缓存怎么处理？',
      '把正文按文章 ID 和修订号存储，更新失败时还能读旧版。',
      '已修改 2 个文件',
      'reader/cache.ts  +24 −6\nreader/list.ts  +8 −2',
      '先写入，再切换版本',
      '写入正文',
      '把新内容存到独立的缓存键。',
      '更新索引',
      '确认写入完成后再更新列表，最后清除过期副本。',
      '失败恢复',
      '保留旧的索引和正文，下次联网时重试。',
      'const key = ["article", article.id, article.revision].join(":");\nawait cache.put(key, response.clone());',
    ],
    [
      '断网后还能阅读吗？',
      '文字阅读已通过模拟测试。图片下载中断的情况还需要复查。',
      '运行了 6 项测试',
      '5 项通过 · 1 项待复查',
      '断网测试结果',
      '飞行模式',
      '已缓存的文章可直接打开，阅读进度保持不变。',
      '首次打开',
      '没有缓存时提示联网下载，保留返回列表入口。',
      '图片加载中断',
      '建议给图片预留位置，避免重新联网后正文突然跳动。',
    ],
  ],
  [
    [
      '两台设备都修改了阅读进度，保留哪一边？',
      '优先使用最近一次主动阅读的位置，单纯打开页面不算修改。',
      '已对比 2 个版本',
      '手机 42% · 电脑 67%',
      '保留两处位置',
      '手机',
      '最近一次主动翻页停在第 4 节。',
      '电脑',
      '保留第 7 节的书签，随时可以跳回。',
    ],
    [
      '怎么复现同步冲突？',
      '让两台设备离线阅读同一篇文章，再依次恢复网络。',
      '已准备 2 个用例',
      '先恢复手机网络，再交换顺序复测。',
      '检查顺序',
      '先同步手机',
      '记录两个版本。',
      '再同步电脑',
      '确认较晚到达的旧版本不会覆盖新进度。',
    ],
  ],
  [
    [
      '工具栏能再轻一点吗？',
      '让阅读时常用的操作留在拇指附近。',
      '已检查 5 个操作',
      '返回、收藏、分享、字号、主题',
      '简化工具栏',
      '常驻',
      '返回、收藏和更多。',
      '收起',
      '把分享、字号和主题移入更多菜单。',
    ],
  ],
];
let sessions = [],
  session,
  gesture;
const active = () => session.panes[session.index];
function add(root, tag, text, cls) {
  const el = document.createElement(tag);
  el.textContent = text;
  if (cls) el.className = cls;
  root.append(el);
  return el;
}
function action(root, label, fn) {
  const b = add(root, 'button', label);
  b.onclick = fn;
  return b;
}
function pane(content, i) {
  const [ask, reply, summary, details, heading, ...parts] = content;
  const page = document.createElement('section');
  page.className = 'page';
  page.tabIndex = 0;
  page.setAttribute('aria-label', models[i]);
  add(page, 'p', ask, 'mine');
  const by = add(page, 'b', models[i]);
  by.prepend($('#logo').content.cloneNode(true));
  add(page, 'p', reply);
  const tool = add(page, 'details', '');
  add(tool, 'summary', summary);
  add(tool, 'div', details);
  add(page, 'h2', heading);
  for (let n = 0; n < parts.length; n += 2) {
    if (n + 1 === parts.length) {
      add(page, 'pre', parts[n]);
      break;
    }
    const p = add(page, 'p', '');
    add(p, 'strong', parts[n] + '。');
    p.append(parts[n + 1]);
  }
  const copy = action(page, '复制回答', async () => {
    try {
      await navigator.clipboard.writeText([reply, heading, ...parts].join('\n'));
      copy.textContent = '已复制';
    } catch {
      copy.textContent = '请长按文字复制';
    }
    setTimeout(() => (copy.textContent = '复制回答'), 1800);
  });
  return { page, draft: '', name: models[i], scroll: 0 };
}
let submitRemote,
  busy = false;
const drafts = new Map();
const draftKey = (thread, pane) => JSON.stringify([thread, pane]);
function saveDrafts() {
  if (!workspace?.active || !session) return;
  for (const p of session.panes) {
    const key = draftKey(workspace.active, p.key);
    if (p.draft) drafts.set(key, p.draft);
    else drafts.delete(key);
  }
  while (drafts.size > 32) drafts.delete(drafts.keys().next().value);
}
function target() {
  const pane = workspace?.control?.panes.find((p) => p.key === active()?.key);
  return (
    pane && {
      thread: workspace.active,
      pane: pane.key,
      run: pane.run,
      model: pane.model,
      approval: pane.approval,
    }
  );
}
function controlBar() {
  const bar = $('#remoteBar');
  bar.replaceChildren();
  const t = target();
  if (!t) return;
  $('#send').disabled = busy || !input.value.trim();
  $('#send').setAttribute('aria-label', t.run ? '排队发送' : '发送消息');
  const label = t.run ? '运行中 · 发送将排队' : '已连接';
  $('#hint').textContent = busy ? '正在提交…' : t.model + ' · ' + label;
  if (t.run)
    action(bar, '停止', () => confirmAction('停止当前任务？', '确认停止', () => issue(t, 'stop')));
  const a = t.approval;
  if (a)
    action(bar, '待审批', () => {
      sheet.replaceChildren();
      add(sheet, 'h2', a.tool);
      add(sheet, 'p', a.file || '请求详情请在电脑查看');
      if (a.canApprove) {
        add(sheet, 'pre', a.diff);
        action(sheet, '仅允许这一次', () => {
          dialog.close();
          issue(t, 'approve', { request: a.key });
        });
      } else add(sheet, 'p', '此操作仅可在电脑端批准。');
      action(sheet, '拒绝', () => {
        dialog.close();
        issue(t, 'reject', { request: a.key });
      });
      dialog.showModal();
    });
  const queue = workspace.control.panes.find((p) => p.key === t.pane)?.queue || [];
  for (const entry of queue) {
    const item = entry.id;
    action(bar, '排队 · ' + entry.text.slice(0, 8), () => {
      menu('排队消息', ['撤回并编辑', '立即发送并中断当前任务'], (i) =>
        issue(t, i ? 'interrupt' : 'withdraw', { item }, entry.text),
      );
      add(sheet, 'p', entry.text);
    });
  }
}
function confirmAction(title, label, fn) {
  menu(title, [label, '取消'], (i) => {
    if (!i) fn();
  });
}
async function issue(t, kind, extra = {}, recalled = '') {
  if (!t || busy || !submitRemote || demo.hidden) return;
  const { approval, ...address } = t;
  busy = true;
  controlBar();
  try {
    const result = await submitRemote({ ...address, kind, ...extra, id: crypto.randomUUID() });
    if (demo.hidden && !drafts.has(draftKey(address.thread, address.pane))) return;
    const current =
      workspace?.active === address.thread && session.panes.find((p) => p.key === address.pane);
    const key = draftKey(address.thread, address.pane);
    let draft = current ? current.draft : drafts.get(key) || '';
    if (kind === 'send' && draft.trim() === extra.text) draft = '';
    if (kind === 'withdraw') draft = [draft, recalled].filter(Boolean).join('\n');
    if (current) current.draft = draft;
    if (draft) drafts.set(key, draft);
    else drafts.delete(key);
    if (demo.hidden) return;
    if (current && current === active()) {
      input.value = draft;
      size();
    }
    window.dispatchEvent(
      new CustomEvent('reader-select', { detail: result.thread || workspace.active }),
    );
  } catch (e) {
    if (!demo.hidden)
      $('#hint').textContent =
        e === 409 ? '状态已变化，请刷新核对' : '提交结果未确认，请先核对电脑状态';
    return;
  } finally {
    busy = false;
    if (!demo.hidden) size();
  }
  controlBar();
}
function startConversation() {
  const t = target();
  if (!t) return;
  setDrawer(false);
  sheet.replaceChildren();
  add(sheet, 'h2', '新对话');
  add(sheet, 'p', projectName + ' · 使用只读工具权限');
  const select = add(sheet, 'select', '');
  select.setAttribute('aria-label', '模型');
  select.add(new Option('当前模型 · ' + t.model, ''));
  for (const model of workspace.control.models) select.add(new Option(model.label, model.key));
  const text = add(sheet, 'textarea', '');
  text.maxLength = 4000;
  text.placeholder = '输入第一条消息';
  text.rows = 3;
  const send = action(sheet, '新建并发送', () => {
    if (!text.value.trim()) return;
    dialog.close();
    issue(t, 'create', { text: text.value.trim(), target: select.value });
  });
  send.disabled = true;
  text.oninput = () => (send.disabled = !text.value.trim());
  dialog.showModal();
  text.focus();
}

function size() {
  input.style.height = 'auto';
  input.style.height = input.scrollHeight + 'px';
  $('#send').disabled = busy || !input.value.trim();
}
input.oninput = () => {
  active().draft = input.value;
  size();
};
$('#send').onclick = () => {
  const p = active(),
    text = input.value.trim();
  if (!text || gesture || demo.hidden) return;
  if (reader) {
    void issue(target(), 'send', { text });
    return;
  }
  if (session.fresh) {
    session.fresh = false;
    session.title = Array.from(text).slice(0, 24).join('');
    $('#heading strong').textContent = session.title;
    p.page.replaceChildren();
  }
  session.last = ++sequence;
  add(p.page, 'p', text, 'mine');
  add(p.page, 'small', '模拟发送给 ' + p.name + ' · 未调用模型');
  input.value = p.draft = '';
  size();
  p.page.scrollTop = p.page.scrollHeight;
};
function move(dx = 0) {
  track.style.transform = 'translate3d(calc(' + -100 * session.index + '% + ' + dx + 'px),0,0)';
}
function select(i) {
  gesture = null;
  track.classList.remove('drag');
  session.index = i;
  move();
  session.panes.forEach(({ page }, n) => {
    page.inert = n !== i;
    tabs.children[n].setAttribute('aria-pressed', String(i === n));
  });
  const p = active();
  $('#heading strong').textContent = session.title;
  $('#heading small').textContent =
    projectName +
    ' · ' +
    (tabs.hidden ? p.name : '协奏 ' + (i + 1) + ' / ' + session.panes.length) +
    ' ﹀';
  input.value = p.draft;
  input.placeholder = '发给 ' + p.name;
  input.setAttribute('aria-label', input.placeholder);
  size();
  if (reader) controlBar();
}
function remember() {
  if (session && !demo.hidden) for (const p of session.panes) p.scroll = p.page.scrollTop;
}
function open(s) {
  stopPlayback();
  remember();
  session = s;
  track.replaceChildren();
  tabs.replaceChildren();
  tabs.hidden = s.panes.length === 1;
  s.panes.forEach((p, i) => {
    track.append(p.page);
    action(tabs, p.name, () => select(i));
  });
  select(s.index);
  for (const p of s.panes) p.page.scrollTop = p.scroll;
}

let workspace;
const folded = new Set(),
  positions = new Map();
function drawWorkspace(term) {
  $('#projectToggle').hidden = true;
  const list = workspace.threads;
  const groups = recent ? [{ name: '最近对话', key: 'recent' }] : workspace.groups;
  let matches = 0;
  for (const group of groups) {
    const items = list.filter(
      (t) =>
        (recent || t.group === group.key) &&
        (!term ||
          (t.title + ' ' + workspace.groups.find((g) => g.key === t.group)?.name)
            .toLowerCase()
            .includes(term)),
    );
    if (term && !items.length) continue;
    matches += items.length;
    if (!recent) {
      const closed = !term && folded.has(group.key);
      const head = action(threads, '', () => {
        if (term) return;
        if (closed) folded.delete(group.key);
        else folded.add(group.key);
        renderDrawer();
      });
      head.className = 'groupTitle';
      head.setAttribute('aria-expanded', String(!closed));
      add(head, 'strong', group.name);
      add(head, 'small', items.length + (closed ? '  ›' : '  ﹀'));
      if (closed) continue;
    }
    for (const t of items) {
      const b = action(threads, '', () => {
        setDrawer(false);
        if (t.key === workspace.active) return;
        $('#hint').textContent = '正在读取会话…';
        window.dispatchEvent(new CustomEvent('reader-select', { detail: t.key }));
      });
      add(b, 'strong', t.title || '未命名会话');
      if (t.running) add(b, 'small', '运行中');
      if (t.key === workspace.active) b.setAttribute('aria-current', 'true');
    }
  }
  if (!matches) add(threads, 'small', term ? '没有匹配的对话' : '此范围内暂无会话');
}
export function showReader(data, render, submit) {
  submitRemote = submit;
  saveDrafts();
  const old = workspace?.active;
  workspace = data.workspace;
  const switched = workspace?.active !== old;
  if (switched && session && old)
    positions.set(old, { pane: active().key, scroll: session.panes.map((p) => p.page.scrollTop) });
  const restored = switched && positions.get(workspace?.active);
  if (switched) {
    dialog.close();
    sheet.replaceChildren();
    gesture = null;
  }
  if (workspace && !data.panes.length) {
    data.panes = [{ name: '只读', key: 'empty', running: false, messages: [] }];
  }

  reader = true;
  projectName = data.name;
  $('#projectName').textContent = projectName;
  const writable = !!workspace?.control?.panes.length;
  $('#newChat').hidden = $('#create').hidden = $('.composer').hidden = !writable;
  $('.drawerFoot small').textContent = writable ? '远程对话' : '只读会话';
  $('#hint').textContent = data.saved
    ? '只读 · 仅同步电脑已保存的消息'
    : '只读同步 · ' + (data.panes.some((p) => p.running) ? '正在生成' : '已连接');
  $('main').hidden = true;
  demo.hidden = false;
  const changed =
    switched ||
    !session ||
    data.panes.length !== session.panes.length ||
    data.panes.some((p, i) => p.key !== session.panes[i].key || p.name !== session.panes[i].name);
  if (changed) {
    const previous = switched ? restored?.pane : session?.panes[session.index].key;
    const panes = data.panes.map((record) => {
      const page = document.createElement('section');
      page.className = 'page';
      page.tabIndex = 0;
      page.setAttribute('aria-label', record.name);
      return {
        page,
        name: record.name,
        key: record.key,
        draft: drafts.get(draftKey(workspace?.active, record.key)) || '',
        scroll: 0,
      };
    });
    sessions = [
      {
        title: data.title,
        panes,
        index: Math.max(
          0,
          panes.findIndex((p) => p.key === previous),
        ),
      },
    ];
    open(sessions[0]);
  }
  session.title = data.title;
  $('#heading strong').textContent = data.title;
  data.panes.forEach((record, i) => {
    updatePage(session.panes[i], record, render);
    if (restored)
      session.panes[i].page.scrollTop = restored.scroll[i] ?? session.panes[i].page.scrollTop;
    tabs.children[i].classList.toggle('busy', record.running);
  });
  if (writable) controlBar();
  if (!drawer.inert) renderDrawer();
}
export function showDemo(data) {
  if (!demo.hidden) return;
  $('main').hidden = true;
  demo.hidden = false;
  if (!sessions.length)
    sessions = data.sessions.map(({ title }, n) => ({
      title,
      pending: n === 0,
      running: n === 1,
      index: 0,
      panes: examples[n].map(pane),
    }));
  open(session || sessions[0]);
}
export function hideDemo(reset = false) {
  stopPlayback();
  remember();
  if (reset) {
    drafts.clear();
    positions.clear();
    folded.clear();
  }
  if (reader) {
    if (!reset) {
      saveDrafts();
      if (workspace?.active && session)
        positions.set(workspace.active, {
          pane: active().key,
          scroll: session.panes.map((p) => p.scroll),
        });
    }
    submitRemote = null;
    $('#remoteBar').replaceChildren();
    workspace = null;

    reset = true;
    $('#projectName').textContent = '';
    $('#hint').textContent = '';
  }
  setDrawer(false, false);
  threads.replaceChildren();
  dialog.close();
  sheet.replaceChildren();
  gesture = null;
  demo.hidden = true;
  $('main').hidden = false;
  if (reset) {
    input.removeAttribute('aria-label');
    input.placeholder = '';
    $('#heading small').textContent = '';
    sessions = [];
    session = null;
    track.replaceChildren();
    tabs.replaceChildren();
    input.value = '';
    $('#heading strong').textContent = '';
  }
}
function menu(title, items, callback, current) {
  sheet.replaceChildren();
  add(sheet, 'h2', title);
  items.forEach((label, i) => {
    const b = action(sheet, label, () => {
      dialog.close();
      callback(i);
    });
    if (current === i) b.setAttribute('aria-current', 'true');
  });
  dialog.showModal();
}
$('dialog button').onclick = () => dialog.close();
dialog.onclick = (e) => {
  if (e.target === dialog && e.clientY < dialog.getBoundingClientRect().top) dialog.close();
};
const drawer = $('#drawer'),
  chat = $('#chat'),
  shade = $('#shade'),
  query = $('#query'),
  threads = $('#threads');
let recent = false,
  collapsed = false,
  sequence = 0;
$('.drawerTop b').prepend($('#logo').content.cloneNode(true));
function renderDrawer() {
  const term = query.value.trim().toLowerCase();
  $('#links').hidden = reader || Boolean(term);
  $('.groups').hidden = Boolean(term);
  $('#projects').setAttribute('aria-pressed', String(!recent));
  $('#recent').setAttribute('aria-pressed', String(recent));
  $('#projectToggle').hidden = recent || Boolean(term);
  $('#projectToggle').setAttribute('aria-expanded', String(!collapsed));
  const count = sessions.filter((s) => s.pending).length;
  $('#review span').textContent = count;
  $('#review span').hidden = !count;
  threads.replaceChildren();
  if (workspace) return drawWorkspace(term);
  if (!term && !recent && collapsed) return;
  const list = recent ? [...sessions].sort((a, b) => (b.last || 0) - (a.last || 0)) : sessions;
  for (const s of list) {
    if (
      term &&
      !(projectName + ' ' + s.title).toLowerCase().includes(term) &&
      !s.panes.some((p) => p.page.textContent.toLowerCase().includes(term))
    )
      continue;
    const b = action(threads, '', () => visit(s));
    add(b, 'strong', s.title);
    const state = s.pending
      ? '待审批'
      : s.running
        ? '运行中'
        : s.panes.some((p) => p.draft)
          ? '草稿'
          : '';
    if (state) add(b, 'small', state, s.pending ? 'pending' : '');
    if (s === session) b.setAttribute('aria-current', 'true');
  }
  if (!threads.childElementCount) add(threads, 'small', '没有匹配的对话');
}
function visit(s) {
  s.last = ++sequence;
  setDrawer(false);
  open(s);
}
function setDrawer(on, focus = true) {
  demo.classList.remove('sliding');
  demo.style.removeProperty('--offset');
  demo.classList.toggle('expanded', on);
  drawer.inert = !on;
  chat.inert = on;
  shade.hidden = !on;
  $('#menu').setAttribute('aria-expanded', String(on));
  query.hidden = true;
  query.value = '';
  $('#find').setAttribute('aria-expanded', 'false');
  if (on) renderDrawer();
  if (focus) $(on ? '#find' : '#menu').focus({ preventScroll: true });
}
$('#menu').onclick = () => setDrawer(true);
shade.onclick = () => setDrawer(false);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !drawer.inert && !dialog.open) {
    if (!query.hidden) $('#find').click();
    else setDrawer(false);
  }
});
$('#find').onclick = () => {
  query.hidden = !query.hidden;
  query.value = '';
  $('#find').setAttribute('aria-expanded', String(!query.hidden));
  renderDrawer();
  if (!query.hidden) query.focus();
};
query.oninput = renderDrawer;
$('#projects').onclick = () => {
  recent = false;
  renderDrawer();
};
$('#recent').onclick = () => {
  recent = true;
  renderDrawer();
};
$('#projectToggle').onclick = () => {
  collapsed = !collapsed;
  renderDrawer();
};
$('#prefs').onclick = showSettings;
$('#newChat').onclick = $('#create').onclick = () => {
  if (reader) return startConversation();
  if (session.fresh && !active().draft && !active().page.querySelector('.markdown')) {
    setDrawer(false);
    input.focus();
    return;
  }
  const page = add(document.createDocumentFragment(), 'section', '', 'page');
  page.tabIndex = 0;
  page.setAttribute('aria-label', models[0]);
  add(page, 'h2', '今天想做什么？');
  add(page, 'small', 'Lumen · 仅模拟发送');
  const s = {
    title: '新对话',
    index: 0,
    fresh: true,
    panes: [{ page, name: models[0], scroll: 0, draft: '' }],
  };
  sessions.unshift(s);
  collapsed = false;
  visit(s);
  input.focus();
};
$('#overview').onclick = () =>
  menu(
    '工作台 · Lumen',
    sessions.map((s) => s.title + ' · ' + s.panes.length + ' 个分屏'),
    (i) => visit(sessions[i]),
    sessions.indexOf(session),
  );
$('#schedule').onclick = () => {
  const task = sessions.find((s) => s.running);
  menu('自动化任务 · 模拟', ['每日 09:00 · 同步冲突测试'], () => visit(task));
  add(sheet, 'p', '点按查看运行中的示例对话。此计划不会在电脑上执行。');
};
$('#review').onclick = () => {
  const items = sessions.filter((s) => s.pending);
  menu(
    '待审批 · 模拟',
    items.map((s) => s.title),
    (i) => {
      const s = items[i];
      menu('允许更新离线缓存吗？', ['模拟允许', '模拟拒绝'], (choice) => {
        s.pending = false;
        add(s.panes[0].page, 'small', choice ? '已模拟拒绝' : '已模拟允许');
        renderDrawer();
        $('#review').focus();
      });
      add(sheet, 'p', '仅演示审批流程，不会改变电脑上的文件。');
    },
  );
  if (!items.length) add(sheet, 'p', '没有待审批的请求');
};
$('#heading').onclick = () =>
  menu(
    '当前对话',
    session.panes.map((p) => p.name + (p.draft ? ' · 有草稿' : '')),
    select,
    session.index,
  );
const playbackText = [
  '## 离线阅读验证',
  '已经检查了 **3 个场景**。正文和阅读进度都能在断网后恢复。',
  '| 场景 | 结果 |\n| --- | --- |\n| 飞行模式 | 通过 |\n| 重启恢复 | 通过 |\n| 图片中断 | 待复查 |',
  '### 接下来',
  '- 给图片预留位置，避免文字跳动。\n- 联网后重试缺失的图片。',
  '缓存键保留文章的版本号，示例如下。',
  '~~~js\nconst key = ["article", article.id, article.revision].join(":");\n~~~',
  '> 这是本机生成的演示内容，没有调用模型。',
].join('\n\n');
let playback;
function stopPlayback() {
  if (!playback) return;
  clearInterval(playback.timer);
  playback.label.textContent = '模拟演示已停止';
  playback = null;
}
async function playExample() {
  dialog.close();
  stopPlayback();
  const page = active().page;
  const label = add(page, 'small', '正在加载演示…', 'liveState');
  const block = add(page, 'div', '', 'markdown');
  const run = (playback = { label });
  page.scrollTop = page.scrollHeight;
  try {
    const { render } = await import('./markdown.js');
    if (playback !== run) return;
    label.textContent = '模拟回答 · 正在生成';
    let end = 0;
    run.timer = setInterval(() => {
      const follow = page.scrollHeight - page.clientHeight - page.scrollTop < 42;
      end += 4;
      render(block, playbackText.slice(0, end));
      if (end >= playbackText.length) {
        clearInterval(run.timer);
        label.textContent = '模拟回答 · 已完成';
        playback = null;
      }
      if (follow) page.scrollTop = page.scrollHeight;
    }, 100);
  } catch {
    if (playback === run) {
      label.textContent = '演示加载失败，请重试';
      playback = null;
    }
  }
}
const settings = [
  ['theme', '外观', { light: '浅色', dark: '深色', frost: '毛玻璃', liquid: '液态玻璃' }, 'frost'],
  [
    'accent',
    '主题色',
    { blue: '海蓝', teal: '松绿', violet: '紫藤', rose: '玫瑰', orange: '琥珀', slate: '石墨' },
    'blue',
  ],
  ['size', '正文字号', { compact: '小', normal: '标准', large: '大', extra: '特大' }, 'normal'],
];
const prefKey = (key) => 'hh-mobile-v1-' + key;
for (const [key, , choices, fallback] of settings) {
  let value;
  try {
    value =
      localStorage.getItem(prefKey(key)) || (key === 'theme' && localStorage.getItem('demo-theme'));
  } catch {}
  document.body.dataset[key] = Object.hasOwn(choices, value) ? value : fallback;
}
function showSettings() {
  setDrawer(false);
  sheet.replaceChildren();
  add(sheet, 'h2', '移动端设置');
  if (workspace?.deviceName) add(sheet, 'p', '已连接 · ' + workspace.deviceName);
  const note = add(sheet, 'p', '仅保存在此浏览器，不影响电脑端。');
  for (const [key, title, choices] of settings) {
    const group = add(sheet, 'fieldset', '', 'pref ' + key);
    const legend = add(group, 'legend', title);
    const options = add(group, 'div', '');
    const sync = () => {
      for (const child of options.children)
        child.setAttribute(
          'aria-pressed',
          String(child.dataset.value === document.body.dataset[key]),
        );
      if (key === 'accent')
        legend.textContent = title + ' · ' + choices[document.body.dataset[key]];
    };
    for (const [value, label] of Object.entries(choices)) {
      const b = action(options, key === 'accent' ? '' : label, () => {
        document.body.dataset[key] = value;
        try {
          localStorage.setItem(prefKey(key), value);
        } catch {
          note.textContent = '浏览器未允许保存，设置仅在本页有效。';
        }
        sync();
      });
      b.dataset.value = value;
      b.setAttribute('aria-label', label);
      if (key === 'accent') b.dataset.accent = value;
    }
    sync();
  }
  add(sheet, 'div', '今天想做什么？', 'sample');
  if (!reader) action(sheet, '体验流式回答', playExample).id = 'playExample';
  else if (workspace?.control) add(sheet, 'p', '使用电脑授权的分屏与模型。');
  else add(sheet, 'p', '只读模式 · 仅显示已授权会话的文字。');
  dialog.showModal();
}
const commands = ['总结当前进度', '列出待确认事项', '检查最近的改动'];
$('#shortcuts').onclick = () =>
  menu('插入快捷指令', commands, (i) => {
    input.setRangeText(
      commands[i].slice(
        0,
        input.maxLength - input.value.length + input.selectionEnd - input.selectionStart,
      ),
      input.selectionStart,
      input.selectionEnd,
      'end',
    );
    input.oninput();
    input.focus();
  });
// Let vertical scrolling, selection, browser edges and horizontally scrollable code win.
function cancel() {
  if (gesture?.drawer) {
    demo.classList.remove('sliding');
    demo.style.removeProperty('--offset');
  }
  gesture = null;
  track.classList.remove('drag');
  if (session) move();
}

function startSwipe(e) {
  const t = e.touches[0];
  if (
    e.touches.length === 1 &&
    !e.target.closest('input, pre,.tableScroll') &&
    (!drawer.inert || (t.clientX >= 20 && t.clientX < 44))
  ) {
    gesture = { drawer: true, x: t.clientX, y: t.clientY };
    return;
  }
  if (
    tabs.hidden ||
    e.touches.length !== 1 ||
    t.clientX < 20 ||
    t.clientX > innerWidth - 20 ||
    e.target.closest('pre,a,table,.tableScroll') ||
    !window.getSelection()?.isCollapsed
  )
    return cancel();
  gesture = { x: t.clientX, y: t.clientY };
}
function dragSwipe(e) {
  if (!gesture) return;
  if (e.touches.length !== 1 || !window.getSelection()?.isCollapsed) return cancel();
  const dx = e.touches[0].clientX - gesture.x,
    dy = e.touches[0].clientY - gesture.y;
  if (!gesture.locked) {
    if (Math.hypot(dx, dy) < 10) return;
    if (Math.abs(dy) > Math.abs(dx) * 1.25) return cancel();
    if (Math.abs(dx) < Math.abs(dy) * 1.25) return;
    gesture.locked = true;
    if (gesture.drawer) {
      if (drawer.inert) renderDrawer();
      demo.classList.add('sliding');
    } else track.classList.add('drag');
  }
  if (e.cancelable) e.preventDefault();
  if (gesture.drawer) {
    const width = drawer.offsetWidth;
    demo.style.setProperty(
      '--offset',
      Math.min(width, Math.max(0, (drawer.inert ? 0 : width) + dx)) + 'px',
    );
    return;
  }
  const edge = dx > 0 ? session.index === 0 : session.index === session.panes.length - 1;
  move(edge ? dx * 0.12 : dx);
}
function finishSwipe(e) {
  if (!gesture) return;
  const t = e.changedTouches[0],
    dx = t.clientX - gesture.x,
    dy = t.clientY - gesture.y;
  // Fast flicks can arrive without an intermediate touchmove on mobile.
  const across =
    Math.abs(dx) >= Math.min(48, track.clientWidth * 0.12) && Math.abs(dx) > Math.abs(dy) * 1.25;
  if ((gesture.locked || across) && e.cancelable) e.preventDefault();
  if (gesture.drawer) {
    if (!across) return cancel();
    gesture = null;
    if (dx > 0 === !drawer.inert) {
      demo.classList.remove('sliding');
      demo.style.removeProperty('--offset');
      return;
    }
    setDrawer(dx > 0);
    return;
  }
  const next = session.index - Math.sign(dx);
  if (!across || !session.panes[next] || !window.getSelection()?.isCollapsed) return cancel();
  select(next);
}
for (const surface of [track, tabs, drawer, shade]) {
  surface.addEventListener('touchstart', startSwipe, { passive: true });
  surface.addEventListener('touchmove', dragSwipe, { passive: false });
  surface.addEventListener('touchcancel', cancel);
  surface.addEventListener('touchend', finishSwipe, { passive: false });
}
// Keep two-finger gestures local to the demo. Never interpret a pinch as a pane change.
function blockPinch(e) {
  if (e.touches && e.touches.length < 2) return;
  cancel();
  if (e.cancelable) e.preventDefault();
}
for (const root of [demo, dialog]) {
  for (const type of ['touchstart', 'touchmove', 'gesturestart', 'gesturechange'])
    root.addEventListener(type, blockPinch, { capture: true, passive: false });
}
function resize() {
  const v = window.visualViewport;
  if (v) {
    demo.style.height = v.height + 'px';
    demo.style.top = v.offsetTop + 'px';
  }
  if (!demo.hidden) size();
}
window.visualViewport?.addEventListener('resize', resize);
window.visualViewport?.addEventListener('scroll', resize);
resize();
