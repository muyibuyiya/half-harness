import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AgentEvent, InterruptedRun } from './types';
import type { PaneRunContext } from './agent';

// An unfinished marker is evidence of interruption, never permission to replay.
// Never persist arguments, API keys, prompt bodies or model output here.
export class RuntimeLedger {
  readonly id = randomUUID();
  private directory?: string;
  private active = new Map<
    string,
    { record: InterruptedRun; calls: Map<string, string>; root?: string }
  >();
  private interrupted = new Map<string, InterruptedRun>();
  configure(directory: string) {
    fs.mkdirSync(directory, { recursive: true });
    this.directory = directory;
    for (const name of fs.readdirSync(directory)) {
      if (!/^[a-f0-9-]{36}\.json$/.test(name)) continue;
      try {
        const item: InterruptedRun = JSON.parse(fs.readFileSync(path.join(directory, name), 'utf8'));
        if (
          name === item.runId + '.json' &&
          item.conversationId &&
          Array.isArray(item.pending) &&
          Array.isArray(item.files)
        )
          this.interrupted.set(item.runId, item);
      } catch {
        console.warn('Unreadable recovery marker', name);
      }
    }
  }
  private persist(record: InterruptedRun, remove = false) {
    if (!this.directory) return;
    const file = path.join(this.directory, record.runId + '.json');
    try {
      if (remove) {
        fs.rmSync(file, { force: true });
        return;
      }
      fs.writeFileSync(file + '.tmp', JSON.stringify(record), { mode: 0o600 });
      fs.renameSync(file + '.tmp', file);
    } catch {
      console.warn('Unable to update recovery marker', record.runId);
    }
  }
  begin(runId: string, ctx: PaneRunContext) {
    if (!this.directory || !ctx.conversationId || ctx.unattended) return;
    const record: InterruptedRun = {
      runId,
      conversationId: ctx.conversationId,
      projectId: ctx.projectId,
      paneId: ctx.paneId,
      handle: ctx.handle,
      taskId: ctx.taskId,
      workspaceId: ctx.workspaceId,
      inputId: ctx.userMessageId,
      updatedAt: Date.now(),
      completed: 0,
      pending: [],
      files: [],
      phase: 'queued'
    };
    this.active.set(runId, { record, calls: new Map(), root: ctx.workspaceDir });
    this.persist(record);
  }
  bindProject(id: string, projectId: string, root: string) {
    const entry = this.active.get(id);
    if (!entry || entry.record.projectId) return;
    entry.root = root;
    entry.record.projectId = projectId;
    this.persist(entry.record);
  }
  event(id: string, e: AgentEvent) {
    const entry = this.active.get(id);
    if (!entry) return;
    const { record, calls, root } = entry;
    if (e.type === 'step_start') record.phase = 'model';
    else if (e.type === 'tool_start' || e.type === 'tool_update') {
      const t = e.toolCall;
      if (t.status === 'pending_approval' || t.status === 'running') {
        const phase = t.status === 'pending_approval' ? 'approval' : 'tools';
        if (
          record.phase === phase &&
          calls.get(t.id) === t.name &&
          e.type === 'tool_update' &&
          !t.finishedAt
        )
          return;
        record.phase = phase;
        calls.set(t.id, t.name);
      } else {
        if (calls.delete(t.id)) record.completed++;
        if (t.filePath && t.diff && root && t.status === 'done') {
          const file = path.relative(root, t.filePath);
          if (
            !file.startsWith('..') &&
            !path.isAbsolute(file) &&
            !record.files.includes(file) &&
            record.files.length < 50
          )
            record.files.push(file);
        }
        record.phase = calls.size ? 'tools' : 'finishing';
      }
      record.pending = [...calls.values()];
    } else return;
    record.updatedAt = Date.now();
    this.persist(record);
  }
  interrupt(id: string) {
    const entry = this.active.get(id);
    if (!entry) return;
    this.active.delete(id);
    this.interrupted.set(id, entry.record);
  }
  interruptAll() {
    for (const id of this.active.keys()) this.interrupt(id);
  }
  finish(id: string) {
    const entry = this.active.get(id);
    if (entry) {
      this.active.delete(id);
      this.persist(entry.record, true);
    }
  }
  list(conversation: string, project?: string | null, remove?: string) {
    const item = remove ? this.interrupted.get(remove) : undefined;
    if (item && item.conversationId === conversation && item.projectId === project) {
      this.persist(item, true);
      this.interrupted.delete(item.runId);
    }
    return [...this.interrupted.values()].filter(
      (r) => r.conversationId === conversation && r.projectId === project
    );
  }
  forget(id: string) {
    for (const { record } of this.active.values())
      if (record.conversationId === id) this.finish(record.runId);
    for (const r of this.interrupted.values())
      if (r.conversationId === id) {
        this.interrupted.delete(r.runId);
        this.persist(r, true);
      }
  }
}
export const ledger = new RuntimeLedger();
