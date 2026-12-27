import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { readFileSync, lstatSync } from 'node:fs';
import { controller } from './controller.mjs';
import { liveSource } from './live.mjs';
import { bridge, projectSource } from './bridge.mjs';

function json(path) {
  const file = lstatSync(path);
  if (!file.isFile() || file.size > 32 * 1024 * 1024) throw Error('记录不可用');
  return JSON.parse(readFileSync(path, 'utf8'));
}
function load(dir, index, id) {
  if (
    typeof id !== 'string' ||
    !/^[\w.-]{1,160}$/.test(id) ||
    !index.conversationOrder.includes(id)
  )
    throw Error('无效会话');
  const folder = join(dir, 'conversations');
  if (!lstatSync(folder).isDirectory()) throw Error('目录不可用');
  const c = json(join(folder, id + '.json'));
  const project =
    c.projectId === null
      ? { id: null, name: '独立对话' }
      : index.projects.find((p) => p.id === c.projectId);
  if (c.id !== id || c.archived || !project || !c.panes.some((p) => !p.temporary))
    throw Error('不可分享');
  return { project, c };
}
// This catalog is only used by the local operator window.
export function catalog(dir) {
  const index = json(join(dir, 'sessions-index.json'));
  const choices = [];
  for (const id of index.conversationOrder) {
    try {
      const { project, c } = load(dir, index, id);
      choices.push({
        projectId: project.id,
        conversationId: id,
        label: String(project.name).slice(0, 60) + ' / ' + String(c.title).slice(0, 90),
        updated: c.updatedAt,
      });
    } catch {
      /* Skip unreadable or archived records. */
    }
  }
  return choices.sort((a, b) => b.updated - a.updated);
}
export function savedSource(dir, choice) {
  const { projectId, conversationId } = choice;
  const scopedProject = JSON.stringify(projectId);
  const getStore = () => {
    const index = json(join(dir, 'sessions-index.json'));
    const { project, c } = load(dir, index, conversationId);
    if (project.id !== projectId) throw Error('会话已移动');
    return {
      projects: [{ ...project, id: scopedProject }],
      conversations: [{ ...c, projectId: scopedProject }],
    };
  };
  const live = liveSource({ getStore, dir, projectId: scopedProject, conversationId });
  return {
    scope: 'saved-v1-' + live.scope,
    snapshot(version) {
      return { ...live.snapshot(version), saved: true };
    },
  };
}

const opaque = (value) => createHash('sha256').update(JSON.stringify(value)).digest('base64url');
export function projectChoices(dir) {
  return json(join(dir, 'sessions-index.json'))
    .projects.filter((p) => typeof p.id === 'string' && p.id)
    .map((p) => ({ id: p.id, name: String(p.name).slice(0, 80) }));
}
export function hostScope(hostId, scope) {
  return 'saved-v1-' + opaque([hostId, scope]);
}
export function workspaceScope({dir, all, independent, getStore, access}, allowed = []) {
  return 'saved-v1-' + opaque([
    'workspace-v1', resolve(dir), all, [...allowed].sort(), independent, !!getStore,
    ...(access === 'read' ? [] : [access]),
  ]);
}
// Selection is owned by the desktop. Mobile requests carry only opaque thread keys.
export function workspaceSource({
  dir,
  ids = [],
  all = false,
  independent = false,
  getStore,
  deviceName,
  access = 'read',
  dispatch,
  models,
}) {
  const allowed = new Set(all ? [] : ids);
  if (!all && !independent && !allowed.size) throw Error('请选择授权范围');
  if (access !== 'read' && (!getStore || !dispatch || !['chat', 'review'].includes(access)))
    throw Error('控制仅支持开发版');
  const scope = workspaceScope({ dir, all, independent, getStore, access }, allowed);
  const cache = new Map(),
    streams = new Map();
  function permitted(id) {
    return id === null ? independent : typeof id === 'string' && (all || allowed.has(id));
  }
  function metadata(c) {
    if (!c || c.archived || !permitted(c.projectId) || !c.panes.some((p) => !p.temporary))
      return null;
    return {
      id: c.id,
      projectId: c.projectId,
      title: String(c.title).slice(0, 120),
      updated: Number(c.updatedAt) || 0,
    };
  }
  const control =
    access === 'read'
      ? null
      : controller({ getStore, metadata, opaque, dispatch, access, scope, models });
  function disk(index) {
    const result = [];
    const seen = new Set();
    if (!lstatSync(join(dir, 'conversations')).isDirectory()) throw Error('目录不可用');
    for (const id of index.conversationOrder) {
      if (typeof id !== 'string' || !/^[\w.-]{1,160}$/.test(id) || seen.has(id)) continue;
      seen.add(id);
      try {
        const file = join(dir, 'conversations', id + '.json');
        const st = lstatSync(file);
        if (!st.isFile() || st.size > 32 * 1024 * 1024) continue;
        const stamp = [st.ino, st.size, st.mtimeMs, st.ctimeMs].join(':');
        if (cache.get(id)?.stamp !== stamp) {
          const c = json(file);
          cache.set(id, { stamp, row: c.id === id ? metadata(c) : null });
        }
        const row = cache.get(id).row;
        if (row) result.push(row);
      } catch {
        cache.delete(id);
      }
    }
    for (const id of cache.keys()) if (!seen.has(id)) cache.delete(id);
    return result;
  }
  function reader(c) {
    const pid = JSON.stringify(c.projectId);
    const make = () =>
      liveSource({
        dir,
        projectId: pid,
        conversationId: c.id,
        details: true,
        getStore() {
          const store = getStore?.();
          const pair = store
            ? {
                c: store.conversations.find((item) => item.id === c.id),
                project:
                  c.projectId === null
                    ? { name: '独立对话' }
                    : store.projects.find((p) => p.id === c.projectId),
              }
            : load(dir, json(join(dir, 'sessions-index.json')), c.id);
          if (!pair.project || pair.c?.projectId !== c.projectId || !permitted(c.projectId))
            throw Error('会话不可用');
          return {
            projects: [{ id: pid, name: pair.project.name }],
            conversations: [{ ...pair.c, projectId: pid }],
          };
        },
      });
    return streams.get(c.id)?.projectId === c.projectId ? streams.get(c.id).source : make();
  }
  function event(e) {
    if (!getStore || !e.conversationId) return;
    control?.event(e);
    if (e.type === 'run_start') {
      const c = getStore().conversations.find((r) => r.id === e.conversationId);
      if (!metadata(c)) return;
      const source = reader(c);
      streams.set(c.id, { projectId: c.projectId, source });
    }
    const item = streams.get(e.conversationId);
    if (!item) return;
    item.source.event(e);
    if (e.type === 'run_end' && !item.source.running())
      setTimeout(() => {
        if (streams.get(e.conversationId) === item && !item.source.running())
          streams.delete(e.conversationId);
      }, 5500).unref();
  }
  function selection(requested) {
    const store = getStore?.();
    const index = store || json(join(dir, 'sessions-index.json'));
    const projects = index.projects
      .filter((p) => p.id && permitted(p.id))
      .map((p) => ({ id: p.id, name: String(p.name).slice(0, 80) }));
    if (independent) projects.push({ id: null, name: '独立对话' });
    const groups = new Map(projects.map((p) => [p.id, { key: opaque(p.id), name: p.name }]));
    const records = (store ? store.conversations.map(metadata).filter(Boolean) : disk(index))
      .filter((r) => groups.has(r.projectId))
      .sort((a, b) => b.updated - a.updated);
    const attention = new Set(control ? store.conversations.filter(c => metadata(c) && control.pending(c)).map(c => c.id) : []);
    const threads = records.map((c) => ({
      key: opaque([c.projectId, c.id]),
      group: groups.get(c.projectId).key,
      title: c.title,
      running: !!streams.get(c.id)?.source.running(),
      ...(attention.has(c.id) ? {pending:true} : {}),
    }));
    const idx = Math.max(
      0,
      threads.findIndex((t) => t.key === requested),
    );
    return { groups, threads, idx, records };
  }
  function snapshot(version, requested, { items = [], info = [] } = {}, selected = selection(requested)) {
    const { groups, threads, idx, records } = selected;
    const view = records.length
      ? reader(records[idx]).snapshot()
      : { live: true, name: '工作台', title: '暂无会话', panes: [] };
    const workspace = { groups: [...groups.values()], threads, active: threads[idx]?.key || null };
    if (deviceName) workspace.deviceName = deviceName();
    if (control) {
      workspace.control = control.describe(records[idx], info);
      for (const pane of workspace.control.panes) {
        pane.queue = items
          .filter((item) => opaque(item.pid) === pane.key)
          .map(({ id, text, adding }) => ({ id, text, adding }));
      }
    }
    const revision = opaque([workspace, view.revision]);
    const base = { live: true, saved: !getStore, idle: !threads.some((t) => t.running) };
    return revision === version
      ? { ...base, unchanged: true }
      : { ...view, ...base, workspace, revision };
  }
  async function view(version, thread, device) {
    const initial = selection(thread);
    const c = initial.records[initial.idx];
    const items = await control.queue(c, device);
    // Re-check membership after the asynchronous desktop round trip.
    const selected = selection(initial.threads[initial.idx]?.key);
    const current = selected.records[selected.idx];
    if (c?.id !== current?.id || c?.projectId !== current?.projectId) throw Error('会话已变化');
    return snapshot(version, thread, items, selected);
  }
  return { scope, snapshot, event, action: control?.action, view: control ? view : undefined };
}

// Only a local panel action can mount a reader. No HTTP endpoint accepts a path or a selection.
export function pilotRouter({ origin, stateDir, notify, hostId }) {
  const demo = bridge({ origin, stateDir, notify, source: projectSource() });
  let current;
  function stop() {
    current = null;
  }
  function share(source) {
    if (!source.scope.startsWith('saved-v1-')) throw Error('只读范围无效');
    if (hostId) source = { ...source, scope: hostScope(hostId, source.scope) };
    const route = '/read/' + source.scope.slice(9);
    const reader = bridge({ origin, stateDir, notify, source, enabled: () => current === reader });
    reader.route = route;
    reader.event = source.event;
    demo.cancelInvite();
    current = reader;
  }
  function routeRequest(req, res) {
    if (req.method === 'GET' && (req.url === '/remote' || req.url === '/remote/')) {
      if (current)
        return res.writeHead(302, { Location: current.route, 'Cache-Control': 'no-store' }).end();
      return res
        .writeHead(503, {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'no-store',
        })
        .end('电脑尚未开启共享，请开启后刷新。');
    }
    if (!req.url.startsWith('/read/')) return demo.server.emit('request', req, res);
    if (req.method === 'GET' && /^\/read\/[a-zA-Z0-9_-]{43}$/.test(req.url)) {
      req.url = '/';
      return demo.server.emit('request', req, res);
    }
    const route = current?.route;
    if (!route || !(req.url === route || req.url.startsWith(route + '/'))) {
      res.writeHead(404, { 'Cache-Control': 'no-store' }).end();
      return;
    }
    req.url = req.url.slice(route.length) || '/';
    current.server.emit('request', req, res);
  }
  return {
    share,
    stop,
    routeRequest,
    get active() {
      return current || demo;
    },
  };
}
