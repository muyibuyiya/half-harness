// Present only handles derived from the authorized workspace. No raw IPC method, path or tool arguments.
export function controller({
  getStore,
  metadata,
  opaque,
  dispatch,
  access,
  scope,
  models = () => [],
}) {
  const runs = new Map(),
    seen = new Map(),
    locks = new Set();
  const modelKey = m => opaque([m.endpointId, m.model]);
  const revision = p => opaque([p.id, p.endpointId, p.model, p.reasoningEffort]);
  const canAppend = (p, run) => !!run && p.protocol !== 'local-cli' &&
    (!run.model || run.model === p.model) && (!run.endpointId || run.endpointId === p.endpointId);
  const slot = (cid, pid) => JSON.stringify([cid, pid]);
  const owner = (device) => opaque([scope, device]);
  async function queue(c, device) {
    if (!c || !device) return {};
    const record = getStore().conversations.find(
      (t) => t.id === c.id && t.projectId === c.projectId,
    );
    if (!metadata(record)) return {};
    const result = await dispatch({
      kind: 'queue',
      cid: c.id,
      projectId: c.projectId,
      owner: owner(device),
      pid: '',
      model: '',
    });
    if (!result?.ok) throw Error('桌面暂不可用');
    // A share can be enabled while a desktop run is already in progress.
    for (const { pid, run } of result.runs || []) {
      const key = slot(c.id, pid);
      if (!runs.has(key) && record.panes.some((p) => p.id === pid && !p.temporary))
        runs.set(key, { id: run });
      const current = runs.get(key);
      if (current && current.id === run)
        current.questions = result.info?.find(i => i.pid === pid)?.questions || [];
    }
    return { items: result.items, info: result.info };
  }
  function event(e) {
    const k = slot(e.conversationId, e.paneId);
    if (e.type === 'run_start') {
      if (metadata(getStore().conversations.find((c) => c.id === e.conversationId)))
        runs.set(k, { id: e.runId, endpointId: e.endpointId, model: e.model });
      return;
    }
    const run = runs.get(k);
    if (!run) return;
    if (e.type === 'questions' && e.stamp?.runId === run.id) run.questions = e.questions;
    if (e.type === 'run_end' && e.runId === run.id) runs.delete(k);
    if (e.type === 'approval_resolved' && run.pending?.requestId === e.requestId)
      delete run.pending;
    if (e.type === 'approval_request' && access === 'review') {
      const r = e.request;
      const diff = typeof r.diff === 'string' ? r.diff : '';
      const file = String(r.filePath || '')
        .split(/[\\/]/)
        .pop()
        .slice(0, 100);
      const canApprove =
        !r.matchedDenyRule &&
        r.risk === 'write' &&
        ['edit_file', 'write_file'].includes(r.toolName) &&
        !!file &&
        !!diff.trim() &&
        diff.length <= 12000;
      run.pending = {
        requestId: r.requestId,
        display: {
          key: opaque([run.id, r.requestId]),
          tool: r.toolName,
          file,
          canApprove,
          diff: canApprove ? diff : '',
        },
      };
    }
  }
  function describe(c, info = []) {
    const available = models();
    const labels = new Map();
    for (const m of available) labels.set(m.model, (labels.get(m.model) || 0) + 1);
    const index = new Map();
    const record = c && getStore().conversations.find((t) => t.id === c.id);
    return {
      access,
      models: available.map(m => {
        const n = (index.get(m.model) || 0) + 1;
        index.set(m.model, n);
        return { key: modelKey(m), label: m.model + (labels.get(m.model) > 1 ? ' · ' + n : ''),
          efforts: m.efforts || [] };
      }),
      panes:
        record?.panes
          .filter((p) => !p.temporary)
          .slice(0, 8)
          .map((p) => {
            const run = runs.get(slot(c.id, p.id));
            const live = info.find(i => i.pid === p.id);
            const current = available.find(m => modelKey(m) === modelKey(p));
            return {
              key: opaque(p.id),
              revision: revision(p),
              current: current && modelKey(current),
              effort: p.reasoningEffort,
              locked: !!run || !live || live.locked,
              context: live?.context,
              canAppend: !!current && canAppend(p, run),
              model: p.model,
              run: run ? opaque(run.id) : null,
              approval: run?.pending?.display,
              attention: live?.attention,
              waiting: live?.waiting,
              questions: run?.questions?.map(({ id, questions }) => ({
                key: opaque([c.id, id]), questions
              })),
            };
          }) || [],
    };
  }
  async function action(a, device) {
    if (
      !a ||
      typeof a.id !== 'string' ||
      !/^[-\w]{12,80}$/.test(a.id) ||
      !['receipt', 'send', 'create', 'stop', 'reject', 'approve', 'withdraw', 'interrupt', 'append', 'configure', 'answer'].includes(
        a.kind,
      )
    )
      return;
    if (!device || !['chat', 'review'].includes(access)) return;
    const tag = opaque([device, a.id]);
    const now = Date.now();
    for (const [key, record] of seen) if (record.expiry <= now) seen.delete(key);
    if (a.kind === 'receipt') return seen.get(tag)?.result;
    const store = getStore();
    const c = store.conversations.find(
      (t) => metadata(t) && opaque([t.projectId, t.id]) === a.thread,
    );
    if (!c || (c.projectId !== null && !store.projects.some((p) => p.id === c.projectId))) return;
    const p = c.panes
      .filter((p) => !p.temporary)
      .slice(0, 8)
      .find((t) => opaque(t.id) === a.pane);
    if (!p) return;
    const k = slot(c.id, p.id),
      run = runs.get(k);
    const command = {
      kind: a.kind,
      cid: c.id,
      projectId: c.projectId,
      pid: p.id,
      model: p.model,
      run: run?.id,
      owner: owner(device),
    };
    if (a.revision !== undefined || ['configure', 'append', 'answer'].includes(a.kind)) {
      if (a.revision !== revision(p)) return;
      command.expected = { endpointId: p.endpointId, effort: p.reasoningEffort };
    }
    if (a.kind === 'append' && (!canAppend(p, run) ||
        !models().some(m => modelKey(m) === modelKey(p)))) return;
    if (a.kind === 'configure' || (a.kind === 'create' && a.target)) {
      if (a.kind === 'configure' && (run || a.model !== p.model)) return;
      const m = models().find(m => modelKey(m) === a.target);
      if (!m || (a.effort !== undefined && !m.efforts?.includes(a.effort))) return;
      command.target = { endpointId: m.endpointId, model: m.model, effort: a.effort };
    }
    if (['send', 'create'].includes(a.kind) || (a.kind === 'append' && a.item === undefined)) {
      if (
        typeof a.text !== 'string' ||
        !a.text.trim() ||
        a.text.length > 4000 ||
        a.model !== p.model
      )
        return;
      command.text = a.text.trim();
    } else if (['withdraw', 'interrupt', 'append'].includes(a.kind)) {
      if (typeof a.item !== 'string' || a.item.length > 100) return;
      command.item = a.item;
    }
    if (a.kind !== 'create' && a.kind !== 'withdraw' && (run ? opaque(run.id) : null) !== a.run)
      return;
    if (a.kind === 'stop' && !run) return;
    if (a.kind === 'answer') {
      const set = run?.questions?.find(s => opaque([c.id, s.id]) === a.request);
      if (!set || a.model !== p.model || !Array.isArray(a.answers) ||
          a.answers.length !== set.questions.length || typeof a.note !== 'string' || a.note.length > 300 ||
          a.answers.some(item => typeof item?.text !== 'string' || item.text.length > 400 ||
            !Array.isArray(item.choices) || item.choices.length > 6 || !item.choices.every(Number.isInteger))) return;
      command.request = set.id;
      command.answers = a.answers.map(({choices, text}) => ({choices, text}));
      command.note = a.note;
    }
    if (['approve', 'reject'].includes(a.kind)) {
      if (access !== 'review' || !run?.pending || run.pending.display.key !== a.request) return;
      if (a.kind === 'approve' && !run.pending.display.canApprove) return;
      command.request = run.pending.requestId;
    }
    if (seen.has(tag) || seen.size >= 500 || locks.has(k)) return;
    const entry = { expiry: now + 300000 };
    seen.set(tag, entry);
    locks.add(k);
    try {
      const result = await dispatch(command);
      if (!result?.ok) return;
      return (entry.result = {
        ok: true,
        queued: result.queued || undefined,
        thread: result.created ? opaque([c.projectId, result.created]) : undefined,
      });
    } finally {
      locks.delete(k);
    }
  }
  function pending(c) {
    return c.panes.filter(p => !p.temporary).slice(0,8).some(p => {
      const run = runs.get(slot(c.id, p.id));
      return run?.pending || run?.questions?.length;
    });
  }
  return { event, describe, action, queue, pending };
}
