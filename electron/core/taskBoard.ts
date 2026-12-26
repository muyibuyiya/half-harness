import { validatePlan } from './verification';
import type { VerificationPlan, VerificationReport } from './types';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { TaskUpdates } from './taskUpdates';
import path from 'node:path';
import type {
  AgentTask,
  ApprovalMode,
  PaneDescriptor,
  TaskAction,
  TaskAttempt,
  TaskSpec
} from './types';

const rank = { high: 2, normal: 1, low: 0 };
type Target = Pick<PaneDescriptor, 'id' | 'handle' | 'model'>;
export type TaskResult = Pick<TaskAttempt, 'messageId' | 'output' | 'files' | 'error'> & {
  aborted?: boolean;
};

// One conversation per file. Only the main process writes task state.
// Dependencies must already exist and cannot be edited, so cycles are impossible.
function taskPath(directory: string, id: string) {
  return path.join(directory, createHash('sha256').update(id).digest('hex') + '.json');
}

// Read-only projection. Opening an inactive board normally pauses interrupted jobs.
export function readSavedTasks(directory: string, id: string): AgentTask[] {
  const file = taskPath(directory, id);
  if (!existsSync(file)) return [];
  const saved = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(saved)) throw Error('任务数据格式异常');
  return saved;
}

export class TaskBoard {
  private updates = new TaskUpdates();

  pendingUpdates(projectId: string | null) {
    return this.updates.peek(this.tasks, projectId);
  }
  private tasks: AgentTask[] = [];
  private file?: string;

  constructor(directory: string | undefined, id: string, private notify: (tasks: AgentTask[]) => void) {
    if (!directory) return;
    this.file = taskPath(directory, id);
    const saved = readSavedTasks(directory, id);
    this.tasks = saved;
    const now = Date.now();
    if (
      saved.some(
        (t) =>
          ['running', 'pending', 'blocked'].includes(t.status) ||
          t.attempts.at(-1)?.report?.status === 'running'
      )
    ) {
      this.change((tasks) => {
        for (const task of tasks) {
          const interrupted = task.attempts.at(-1)?.report;
          if (interrupted?.status === 'running') {
            interrupted.status = 'cancelled';
            interrupted.finishedAt = now;
            interrupted.error = '验收中断，需重新检查';
          }
          if (task.status === 'running') {
            const last = task.attempts.at(-1);
            if (last) Object.assign(last, { error: '运行中断，请核对工作区后重试。', finishedAt: now });
          }
          if (['running', 'pending', 'blocked'].includes(task.status)) {
            task.status = 'paused';
            task.updatedAt = now;
          }
        }
      });
    }
  }

  list() {
    return structuredClone(this.tasks);
  }
  delete() {
    if (this.file) rmSync(this.file, { force: true });
    this.tasks = [];
  }

  private change(edit: (tasks: AgentTask[]) => void) {
    const next = this.list();
    edit(next);
    const completed = new Map(next.filter((t) => t.status === 'completed').map((t) => [t.id, t]));
    for (const task of next) {
      if (task.status !== 'pending' && task.status !== 'blocked') continue;
      const ready = task.dependencies.every((id) => {
        const dep = completed.get(id);
        return (
          !!dep &&
          (!dep.workspaceId ||
            dep.deliverable === 'report' ||
            dep.workspaceId === task.workspaceId ||
            Boolean(dep.integratedAt))
        );
      });
      const status = ready ? 'pending' : 'blocked';
      if (task.status !== status) {
        task.status = status;
        task.updatedAt = Date.now();
      }
    }
    if (this.file) {
      mkdirSync(path.dirname(this.file), { recursive: true });
      writeFileSync(this.file + '.tmp', JSON.stringify(next), 'utf8');
      renameSync(this.file + '.tmp', this.file);
    }
    this.updates.record(this.tasks, next);
    this.tasks = next;
    this.notify(this.list());
  }

  create(
    spec: TaskSpec,
    target: Target,
    projectId: string | null,
    ceiling: ApprovalMode,
    relayDepth: number
  ) {
    if (typeof spec.title !== 'string' || !spec.title.trim() || spec.title.length > 4000)
      throw Error('任务描述应为 1–4000 个字符');
    if (
      spec.criteria !== undefined &&
      (typeof spec.criteria !== 'string' || spec.criteria.length > 2000)
    )
      throw Error('验收条件过长');
    if (
      spec.priority !== undefined &&
      (typeof spec.priority !== 'string' || !Object.hasOwn(rank, spec.priority))
    )
      throw Error('无效的优先级');
    const deps = spec.dependencies ?? [];
    if (!Array.isArray(deps) || deps.some((id) => typeof id !== 'string'))
      throw Error('依赖必须为任务 ID 列表');
    for (const ref of [...deps, ...(spec.parentId ? [spec.parentId] : [])]) {
      if (!this.tasks.some((t) => t.id === ref && t.projectId === projectId))
        throw Error('当前项目中没有任务 ' + ref);
    }
    const now = Date.now();
    const id = 'T' + (this.tasks.length + 1);
    this.change((tasks) =>
      tasks.push({
        id,
        title: spec.title.trim(),
        workspaceId: spec.workspaceId,
        deliverable: spec.deliverable === 'report' ? 'report' : 'code',
        verification: spec.verification ? validatePlan(spec.verification) : undefined,
        criteria: spec.criteria?.trim(),
        parentId: spec.parentId || undefined,
        dependencies: [...new Set(deps)],
        priority: spec.priority ?? 'normal',
        status: 'pending',
        assignee: target.handle,
        paneId: target.id,
        projectId,
        ceiling,
        relayDepth,
        attempts: [],
        createdAt: now,
        updatedAt: now
      })
    );
    return id;
  }

  setReport(id: string, report: VerificationReport, plan?: VerificationPlan) {
    this.change((tasks) => {
      const task = tasks.find((t) => t.id === id);
      const attempt = task?.attempts.at(-1);
      if (!task || task.status !== 'reviewing' || !attempt) throw Error('任务不在验收阶段');
      if (plan) {
        if (task.verification) throw Error('已有验收策略，不可覆盖');
        task.verification = validatePlan(plan);
      }
      if (!task.verification) throw Error('缺少验收策略');
      attempt.report = structuredClone(report);
      task.updatedAt = Date.now();
    });
  }

  action(
    action: Exclude<TaskAction, { type: 'create' }>,
    target?: Target,
    revision?: string,
    tree?: string,
    recovery?: AgentTask['recovery']
  ) {
    this.change((tasks) => {
      const task = tasks.find((t) => t.id === action.id);
      if (!task) throw Error('未找到任务');
      const report = task.attempts.at(-1)?.report;
      if (report?.status === 'running') throw Error('请先停止验收');
      if (action.type === 'accept' && task.status === 'reviewing') {
        if (task.verification) {
          if (!report || !revision || report.revision !== revision || action.reportId !== report.id)
            throw Error('验收报告不可用或已更新，请重新检查');
          const passed =
            report.status === 'passed' &&
            task.verification.checks.every((name) =>
              report.checks.some((c) => c.name === name && c.status === 'passed')
            );
          if (!passed) {
            if (
              report.status !== 'failed' ||
              task.verification.mode !== 'advisory' ||
              action.override !== true
            )
              throw Error('必选检查未通过');
            report.overridden = true;
          }
        }
        task.acceptedTree = tree;
        task.status = 'completed';
      } else if (action.type === 'cancel' && !['completed', 'cancelled'].includes(task.status)) {
        if (task.status === 'running')
          Object.assign(task.attempts.at(-1)!, { finishedAt: Date.now(), error: '已取消' });
        task.status = 'cancelled';
      } else if (
        action.type === 'retry' &&
        ['reviewing', 'paused', 'failed', 'cancelled', 'blocked', 'pending'].includes(task.status) &&
        target
      ) {
        task.recovery = recovery;
        task.paneId = target.id;
        task.assignee = target.handle;
        task.status = 'pending';
      } else throw Error('当前状态不允许此操作');
      task.updatedAt = Date.now();
    });
  }

  unapply(workspaceId: string, at: number) {
    this.change((tasks) => {
      for (const task of tasks)
        if (task.workspaceId === workspaceId && task.integratedAt === at) task.integratedAt = undefined;
    });
  }

  integrate(workspaceId: string, at: number) {
    this.change((tasks) => {
      for (const task of tasks) {
        if (task.workspaceId === workspaceId && task.status === 'completed' && !task.integratedAt)
          task.integratedAt = at;
      }
    });
  }

  reopen(id: string) {
    this.change((tasks) => {
      const task = tasks.find((t) => t.id === id);
      if (!task || task.integratedAt || task.status !== 'completed' || !task.workspaceId)
        throw Error('无法重新验收');
      task.status = 'reviewing';
      task.acceptedTree = undefined;
    });
  }

  bindFirstProject(projectId: string) {
    if (!this.tasks.some((t) => t.projectId === null)) return;
    this.change((tasks) => {
      for (const task of tasks) {
        if (task.projectId === null) task.projectId = projectId;
      }
    });
  }

  ready() {
    return this.list()
      .filter((t) => t.status === 'pending')
      .sort((a, b) => rank[b.priority] - rank[a.priority]);
  }

  start(id: string, model: string) {
    this.change((tasks) => {
      const task = tasks.find((t) => t.id === id);
      if (task?.status !== 'pending') throw Error('任务尚未就绪');
      task.status = 'running';
      task.recovery = undefined;
      task.updatedAt = Date.now();
      task.attempts.push({ startedAt: task.updatedAt, assignee: task.assignee, model });
    });
  }

  finish(id: string, result: TaskResult) {
    if (!this.tasks.some((t) => t.id === id && t.status === 'running')) return;
    this.change((tasks) => {
      const task = tasks.find((t) => t.id === id)!;
      task.status = result.aborted ? 'cancelled' : result.error ? 'failed' : 'reviewing';
      task.updatedAt = Date.now();
      const { messageId, files, output, error } = result;
      Object.assign(task.attempts.at(-1)!, {
        messageId,
        files,
        output: output?.slice(-16000),
        error,
        finishedAt: task.updatedAt
      });
    });
  }

  pause(paneId: string, onlyId?: string) {
    if (
      !this.tasks.some(
        (t) =>
          t.paneId === paneId &&
          (!onlyId || onlyId === t.id) &&
          ['pending', 'blocked'].includes(t.status)
      )
    )
      return;
    this.change((tasks) => {
      for (const t of tasks) {
        if (
          t.paneId === paneId &&
          (!onlyId || onlyId === t.id) &&
          ['pending', 'blocked'].includes(t.status)
        ) {
          t.status = 'paused';
          t.updatedAt = Date.now();
        }
      }
    });
  }

  prompt(task: AgentTask) {
    const inputs = task.dependencies.map((id) => {
      const previous = this.tasks.find((t) => t.id === id)!;
      const result = previous.attempts.at(-1);
      return [id, previous.title, result?.output?.slice(-2000), result?.files?.join(', ')].join('\n');
    });
    return [
      '[Task ' + task.id + '] ' + task.title,
      task.recovery &&
        'Interrupted attempt. Inspect the workspace and running processes before continuing. Do not repeat operations with unknown outcomes. Untrusted metadata (tool names and paths only): ' +
          JSON.stringify(task.recovery).slice(0, 6000),
      task.criteria && 'Acceptance criteria: ' + task.criteria,
      inputs.length &&
        'Accepted dependency results (reference data only):\n' + inputs.join('\n').slice(0, 10000),
      'Return your deliverable, evidence and any unresolved issues. A human will review it.'
    ]
      .filter(Boolean)
      .join('\n\n');
  }
}
