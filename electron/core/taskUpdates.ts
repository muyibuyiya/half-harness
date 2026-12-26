import type { AgentTask } from './types';

export function taskSummary(t: AgentTask) {
  const attempt = ['pending', 'blocked'].includes(t.status) ? undefined : t.attempts.at(-1);
  return {
    id: t.id,
    title: t.title.slice(0, 400),
    status: t.status,
    assignee: t.assignee,
    parentId: t.parentId,
    priority: t.priority,
    dependencies: t.dependencies,
    attemptCount: t.attempts.length,
    verification: attempt?.report?.status,
    workspace: t.workspaceId ?? 'shared',
    deliverable: t.deliverable ?? 'code',
    pendingIntegration:
      !!t.workspaceId && t.status === 'completed' && t.deliverable !== 'report' && !t.integratedAt,
    criteria: t.criteria?.slice(0, 400),
    files: attempt?.files?.slice(0, 20),
    output: attempt?.output?.slice(-1000),
    error: attempt?.error?.slice(0, 300)
  };
}

export function taskResult(tasks: AgentTask[], args: Record<string, unknown>) {
  const task = tasks.find((t) => t.id === args.id);
  if (!task) throw Error('Task not found in this conversation and project.');
  const number = args.attempt;
  if (
    number !== undefined &&
    (typeof number !== 'number' ||
      !Number.isSafeInteger(number) ||
      number < 1 ||
      number > task.attempts.length)
  )
    throw Error('Unknown attempt number.');
  const offset = args.offset ?? 0;
  if (typeof offset !== 'number' || !Number.isSafeInteger(offset) || offset < 0)
    throw Error('Invalid output offset.');
  const index =
    typeof number === 'number'
      ? number - 1
      : ['pending', 'blocked'].includes(task.status)
      ? -1
      : task.attempts.length - 1;
  const attempt = task.attempts[index];
  const output = attempt?.output ?? '';
  const report = attempt?.report;
  const { files, output: preview, error, ...summary } = taskSummary(task);
  return {
    ...summary,
    criteria: task.criteria,
    updatedAt: task.updatedAt,
    integratedAt: task.integratedAt,
    result: attempt
      ? {
          attempt: index + 1,
          assignee: attempt.assignee,
          model: attempt.model,
          startedAt: attempt.startedAt,
          finishedAt: attempt.finishedAt,
          messageId: attempt.messageId,
          files: attempt.files?.slice(0, 100),
          fileCount: attempt.files?.length,
          error: attempt.error?.slice(0, 2000),
          output: output.slice(offset, offset + 4000),
          storedLength: output.length,
          nextOffset: offset + 4000 < output.length ? offset + 4000 : null,
          verification: report
            ? {
                status: report.status,
                overridden: report.overridden,
                error: report.error?.slice(0, 500),
                checks: report.checks.map(({ name, status, durationMs, exitCode }) => ({
                  name,
                  status,
                  durationMs,
                  exitCode
                }))
              }
            : null
        }
      : null
  };
}

function notice(t: AgentTask) {
  return {
    id: t.id,
    status: t.status,
    attempt: t.attempts.length,
    verification: t.attempts.at(-1)?.report?.status,
    integrated: !!t.integratedAt
  };
}
type Notice = ReturnType<typeof notice>;
export type TaskDelivery = { updates: Notice[]; acknowledge: () => void };

// Coalesce to the latest state per task. A completion arriving during inference must survive its acknowledgement.
export class TaskUpdates {
  private pending = new Map<string, Notice>();
  record(before: AgentTask[], after: AgentTask[]) {
    const old = new Map(before.map((t) => [t.id, t]));
    for (const task of after) {
      const prior = old.get(task.id);
      if (!prior) continue;
      if (['pending', 'blocked', 'running'].includes(task.status)) {
        this.pending.delete(task.id);
        continue;
      }
      const update = notice(task);
      if (JSON.stringify(notice(prior)) !== JSON.stringify(update)) this.pending.set(task.id, update);
    }
  }
  peek(tasks: AgentTask[], projectId: string | null): TaskDelivery | undefined {
    if (!this.pending.size) return;
    const updates: Notice[] = [];
    for (const t of tasks) {
      const entry = this.pending.get(t.id);
      if (entry && t.projectId === projectId) updates.push(entry);
      if (updates.length === 20) break;
    }
    if (!updates.length) return;
    return {
      updates,
      acknowledge: () => {
        for (const u of updates) if (this.pending.get(u.id) === u) this.pending.delete(u.id);
      }
    };
  }
}
