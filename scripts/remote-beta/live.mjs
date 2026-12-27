import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { bridge, controls } from './bridge.mjs';

const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('base64url');
const limit = 16000;
const safeNumber = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : 0);
function summary(m) {
  const tools = (m.toolCalls || []).slice(-16).map((t) => ({
    name: typeof t.name === 'string' && /^[a-zA-Z][a-zA-Z0-9_.-]{0,47}$/.test(t.name) ? t.name : '工具',
    status: ['pending_approval', 'running', 'done', 'error', 'rejected'].includes(t.status)
      ? t.status
      : 'unknown',
  }));
  const files = (m.changedFiles || []).slice(0, 16).map((f) => ({
    name: String(f.relPath || '文件')
      .split(/[\\/]/)
      .pop()
      .slice(0, 80),
    plus: safeNumber(f.additions),
    minus: safeNumber(f.deletions),
  }));
  return { tools, files };
}
export function liveSource({ getStore, dir, projectId, conversationId, details = false }) {
  if (!projectId || !conversationId) throw Error('需指定项目和会话');
  const streams = new Map();
  function selected() {
    const store = getStore();
    const project = store.projects.find((p) => p.id === projectId);
    const conversation = store.conversations.find(
      (c) => c.id === conversationId && c.projectId === projectId && !c.archived,
    );
    if (!project || !conversation) {
      streams.clear();
      throw Error('会话不可用');
    }
    return { project, conversation };
  }
  function event(e) {
    if (
      e.conversationId !== conversationId ||
      !['run_start', 'instructions_applied', 'text_delta', 'run_end', 'tool_start', 'tool_update'].includes(e.type)
    )
      return;
    if (e.type === 'run_start' || e.type === 'instructions_applied') {
      if (streams.size >= 16 && !streams.has(e.paneId)) streams.delete(streams.keys().next().value);
      streams.set(e.paneId, { id: e.messageId, text: '', running: true, tools: new Map() });
      return;
    }
    const item = streams.get(e.paneId);
    if (!item?.running || item.id !== e.messageId) return;
    if (e.type === 'tool_start' || e.type === 'tool_update') {
      if (details && e.toolCall) {
        const t = e.toolCall;
        item.tools.set(t.id, { name: t.name, status: t.status });
        if (item.tools.size > 16) item.tools.delete(item.tools.keys().next().value);
      }
      return;
    }
    if (e.type === 'text_delta') {
      if (item.text.length <= limit) item.text = (item.text + e.delta).slice(0, limit + 1);
    } else {
      item.running = false;
      if (details) item.files = summary({ changedFiles: e.changedFiles }).files;
      item.expire = Date.now() + 5000;
    }
  }
  function snapshot(version) {
    const { project, conversation: c } = selected();
    const panes = c.panes
      .filter((p) => !p.temporary)
      .slice(0, 8)
      .map((p, i) => {
        let stream = streams.get(p.id);
        if (
          stream &&
          !stream.running &&
          (stream.expire < Date.now() || p.messages.some((m) => m.id === stream.id && m.content))
        ) {
          streams.delete(p.id);
          stream = null;
        }
        const rows = p.messages.filter(
          (m) =>
            !m.isCompactionSummary &&
            !m.fromPaneHandle &&
            ['user', 'assistant'].includes(m.role) &&
            typeof m.content === 'string' &&
            (m.content.trim() ||
              (details && m.role === 'assistant' && (m.toolCalls?.length || m.changedFiles?.length))) &&
            m.id !== stream?.id,
        );
        if (stream && (stream.text || stream.tools.size || stream.files?.length))
          rows.push({
            id: stream.id,
            role: 'assistant',
            content: stream.text,
            toolCalls: [...stream.tools.values()],
          });
        let left = 32000;
        const messages = [];
        for (let j = rows.length - 1; j >= 0 && left > 0 && messages.length < 40; j--) {
          const m = rows[j],
            content = m.content.slice(0, Math.min(limit, left));
          messages.unshift({
            key: hash(m.id),
            role: m.role,
            ...(m.instructionFor && m.role === 'user' ? { added: true, ...(/^(remote-)?answer-/.test(m.id) ? {answer:true} : {}) } : {}),
            content,
            truncated: content.length < m.content.length,
            ...(details && m.role === 'assistant'
              ? {
                  activity: {
                    ...summary(m),
                    ...(stream && m.id === stream.id && stream.files ? { files: stream.files } : {}),
                  },
                }
              : {}),
          });
          left -= content.length;
        }
        return {
          key: hash(p.id),
          name: String(p.title || p.model || '分屏 ' + (i + 1)).slice(0, 64),
          running: !!stream?.running,
          older: rows.length > messages.length,
          messages,
        };
      });
    if (!panes.length) throw Error('没有可查看的分屏');
    const view = {
      live: true,
      name: String(project.name).slice(0, 80),
      title: String(c.title).slice(0, 120),
      panes,
    };
    const revision = hash(view);
    return version === revision ? { live: true, unchanged: true } : { ...view, revision };
  }
  return {
    scope: hash(['read-text-v1', resolve(dir), projectId, conversationId]),
    localOnly: true,
    running: () => [...streams.values()].some((s) => s.running),
    event,
    snapshot,
  };
}
export async function startReader(options) {
  const source = liveSource(options);
  const view = source.snapshot();
  const origin = 'http://127.0.0.1:17867';
  const api = bridge({ source, origin, stateDir: join(options.dir, 'remote-beta-reader') });
  await new Promise((ok, fail) => api.server.once('error', fail).listen(17867, '127.0.0.1', ok));
  try {
    console.log('本机只读 · 包含消息正文', view.name, view.title, origin);
    const cli = await controls(api);
    cli.once('close', () => api.server.close());
    return source.event;
  } catch (e) {
    api.server.close();
    throw e;
  }
}
