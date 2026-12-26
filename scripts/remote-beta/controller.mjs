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
  const slot = (cid, pid) => JSON.stringify([cid, pid]);
  const owner = (device) => opaque([scope, device]);
  async function queue(c, device) {
    if (!c || !device) return [];
    const record = getStore().conversations.find(
      (t) => t.id === c.id && t.projectId === c.projectId,
    );
    if (!metadata(record)) return [];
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
    }
    return result.items || [];
  }
  function event(e) {
    const k = slot(e.conversationId, e.paneId);
    if (e.type === 'run_start') {
      if (metadata(getStore().conversations.find((c) => c.id === e.conversationId)))
        runs.set(k, { id: e.runId });
      return;
    }
    const run = runs.get(k);
    if (!run) return;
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
  function describe(c) {
    const record = c && getStore().conversations.find((t) => t.id === c.id);
    return {
      access,
      models: models().map((m) => ({ key: opaque([m.endpointId, m.model]), label: m.model })),
      panes:
        record?.panes
          .filter((p) => !p.temporary)
          .slice(0, 8)
          .map((p) => {
            const run = runs.get(slot(c.id, p.id));
            return {
              key: opaque(p.id),
              model: p.model,
              run: run ? opaque(run.id) : null,
              approval: run?.pending?.display,
            };
          }) || [],
    };
  }
  async function action(a, device) {
    if (
      !a ||
      typeof a.id !== 'string' ||
      !/^[-\w]{12,80}$/.test(a.id) ||
      !['receipt', 'send', 'create', 'stop', 'reject', 'approve', 'withdraw', 'interrupt'].includes(
        a.kind,
      )
    )
      return;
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
    if (['send', 'create'].includes(a.kind)) {
      if (
        typeof a.text !== 'string' ||
        !a.text.trim() ||
        a.text.length > 4000 ||
        a.model !== p.model
      )
        return;
      command.text = a.text.trim();
      if (a.kind === 'create' && a.target) {
        const m = models().find((m) => opaque([m.endpointId, m.model]) === a.target);
        if (!m) return;
        command.target = { endpointId: m.endpointId, model: m.model };
      }
    } else if (['withdraw', 'interrupt'].includes(a.kind)) {
      if (typeof a.item !== 'string' || a.item.length > 100) return;
      command.item = a.item;
    }
    if (a.kind !== 'create' && a.kind !== 'withdraw' && (run ? opaque(run.id) : null) !== a.run)
      return;
    if (a.kind === 'stop' && !run) return;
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
  return { event, describe, action, queue };
}
