import crypto from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { leastAuthority } from './policy';
import { AgentRunner } from './agent';
import type { ModelCatalog } from './catalog';
import type { McpManager } from './mcp';
import type { SnapshotStore } from './snapshots';
import type { WorkspaceStore } from './store';
import type {
  AgentEvent,
  AutomationRunLog,
  AutomationStatus,
  AutomationTask,
  ChatMessage,
  ConversationRecord,
  HarnessConfig,
  ToolCallRecord,
  UsageRecord
} from './types';

// Numeric five-field Cron. Keep the existing rule that day and weekday must both match.
function cronValues(expr: string, min: number, max: number): number[] {
  const values = new Set<number>();
  for (const part of expr.split(',')) {
    const match = /^(\*|\d+)(?:-(\d+))?(?:\/(\d+))?$/.exec(part);
    if (!match || (match[1] === '*' && match[2])) return [];
    const start = match[1] === '*' ? min : Number(match[1]);
    const end = match[2] ? Number(match[2]) : match[1] === '*' || match[3] ? max : start;
    const step = Number(match[3] ?? '1');
    if (start < min || end > max || start > end || !Number.isSafeInteger(step) || step < 1) return [];
    for (let n = start; n <= end; n += step) values.add(n);
  }
  return [...values].sort((a, b) => a - b);
}

function nextCron(expr: string, fromTs: number): number | undefined {
  const fields = expr.trim().split(/\s+/);
  if (fields.length !== 5) return undefined;
  const minutes = cronValues(fields[0], 0, 59);
  const hours = cronValues(fields[1], 0, 23);
  const days = cronValues(fields[2], 1, 31);
  const months = cronValues(fields[3], 1, 12);
  const weekdays = cronValues(fields[4], 0, 7).map(n => n % 7);
  if (![minutes, hours, days, months, weekdays].every(field => field.length)) return undefined;

  // Visit only candidate calendar dates. Even leap-day/weekday combinations
  // repeat within one Gregorian cycle. Never invent a fallback execution time.
  const from = new Date(fromTs);
  const today = new Date(from.getFullYear(), from.getMonth(), from.getDate()).getTime();
  for (let year = from.getFullYear(); year <= from.getFullYear() + 400; year++) {
    for (const month of months) {
      for (const day of days) {
        const date = new Date(year, month - 1, day);
        if (date.getMonth() !== month - 1 || date.getTime() < today || !weekdays.includes(date.getDay())) continue;
        for (const hour of hours) {
          if (date.getTime() === today && hour < from.getHours()) continue;
          for (const minute of minutes) {
            const candidate = new Date(year, month - 1, day, hour, minute);
            if (candidate.getHours() === hour && candidate.getMinutes() === minute &&
                candidate.getTime() > fromTs) return candidate.getTime();
          }
        }
      }
    }
  }
  return undefined;
}

export function computeNextRunAt(task: AutomationTask, fromTs = Date.now()): number | undefined {
  if (task.status !== 'active') return undefined;

  if (task.scheduleKind === 'interval') {
    const hrs = Math.max(0.25, Number(task.intervalHours) || 6);
    const base = task.lastRunAt && task.lastRunAt > fromTs - hrs * 3600_000 ? task.lastRunAt : fromTs;
    return base + Math.round(hrs * 3600_000);
  }

  if (task.scheduleKind === 'cron') {
    return nextCron(task.cronExpression ?? '', fromTs);
  }

  const time = task.timeOfDay ?? '09:00';
  if (!/^(?:[01]?\d|2[0-3]):[0-5]\d$/.test(time)) return undefined;
  const [hh, mm] = time.split(':').map(Number);
  const candidate = new Date(fromTs);
  candidate.setHours(hh, mm, 0, 0);
  if (candidate.getTime() <= fromTs) {
    candidate.setDate(candidate.getDate() + 1);
  }

  if (task.scheduleKind === 'weekdays') {
    while (candidate.getDay() === 0 || candidate.getDay() === 6) {
      candidate.setDate(candidate.getDate() + 1);
    }
  } else if (task.scheduleKind === 'weekly') {
    const targetDow = typeof task.dayOfWeek === 'number' ? task.dayOfWeek : 5; // default Friday
    if (!Number.isInteger(targetDow) || targetDow < 0 || targetDow > 6) return undefined;
    let guard = 0;
    while (candidate.getDay() !== targetDow && guard++ < 8) {
      candidate.setDate(candidate.getDate() + 1);
    }
  }

  return candidate.getTime();
}

function validatedNextRun(task: AutomationTask, now: number): number {
  const next = computeNextRunAt({ ...task, status: 'active' }, now);
  if (next === undefined) {
    throw new Error(task.scheduleKind === 'cron'
      ? 'Cron 表达式无效或没有可执行日期，请检查分、时、日、月、星期五个字段。'
      : '计划时间无效，请检查执行时间和星期。');
  }
  return next;
}

function restoreSchedule(task: AutomationTask, now: number): AutomationTask {
  if (task.status !== 'active') return { ...task, nextRunAt: undefined };
  // Preserve valid missed runs, but discard old 09:xx replacements and hourly fallbacks.
  const saved = task.nextRunAt;
  if (saved && (task.scheduleKind === 'interval' ||
      (saved <= now && computeNextRunAt(task, saved - 1) === saved))) return task;
  return { ...task, nextRunAt: computeNextRunAt(task, now) };
}

export class AutomationManager {
  private tasks: AutomationTask[] = [];
  private timer: NodeJS.Timeout | null = null;
  private runners=new Set<AgentRunner>();
  get busy(){return this.runningIds.size>0}
  shutdown(){this.stop();for(const runner of this.runners)runner.abort()}

  private runningIds = new Set<string>();

  constructor(
    private filePath: string,
    private getConfig: () => HarnessConfig,
    private getStore: () => WorkspaceStore,
    private mcpManager: McpManager,
    private snapshotStore: SnapshotStore,
    private getCatalog: () => ModelCatalog | undefined,
    private onUsageRecord: (record: UsageRecord) => void,
    private emit: (event: AgentEvent) => void,
    private notifyDesktop: (title: string, body: string) => void
  ) {
    this.load();
  }

  private load(): void {
    if (!existsSync(this.filePath)) return;
    try {
      const parsed = JSON.parse(readFileSync(this.filePath, 'utf8'));
      if (Array.isArray(parsed)) {
        const now = Date.now();
        this.tasks = parsed.map((t: AutomationTask) => {
          const history = Array.isArray(t.runHistory) ? t.runHistory : [];
          const interrupted = history.some(run => run.status === 'running');
          const runHistory = history.map(run => run.status === 'running'
            ? { ...run, status: 'error' as const, finishedAt: now, error: '上次运行中断，未自动重试。请核对已完成的操作。' }
            : run);
          // Never replay an interrupted occurrence. Retain future scheduled runs.
          const nextRunAt = interrupted && (!t.nextRunAt || t.nextRunAt <= now)
            ? computeNextRunAt(t, now) : t.nextRunAt;
          return restoreSchedule({ ...t, runHistory, nextRunAt }, now);
        });
      }
    } catch {
      this.tasks = [];
    }
  }

  private persist(): void {
    mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.tasks, null, 2), 'utf8');
    renameSync(tmp, this.filePath);
    this.emit({ type: 'automations_updated', tasks: this.list() });
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      const now = Date.now();
      for (const task of this.tasks) {
        if (
          task.status === 'active' &&
          task.nextRunAt &&
          task.nextRunAt <= now &&
          !this.runningIds.has(task.id)
        ) {
          void this.runNow(task.id);
        }
      }
    }, 30_000);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  list(): AutomationTask[] {
    return [...this.tasks].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  save(task: AutomationTask): AutomationTask[] {
    const now = Date.now();
    const normalized: AutomationTask = {
      ...task,
      id: task.id || `auto-${now}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: task.createdAt || now,
      updatedAt: now,
      runHistory: Array.isArray(task.runHistory) ? task.runHistory : []
    };
    const next = validatedNextRun(normalized, now);
    normalized.nextRunAt = normalized.status === 'active' ? next : undefined;

    const idx = this.tasks.findIndex((t) => t.id === normalized.id);
    if (idx === -1) this.tasks = [normalized, ...this.tasks];
    else {
      // The executing run owns its log even if the UI sends a stale task copy.
      normalized.runHistory = this.tasks[idx].runHistory;
      this.tasks[idx] = normalized;
    }
    this.persist();
    return this.list();
  }

  delete(id: string): AutomationTask[] {
    this.tasks = this.tasks.filter((t) => t.id !== id);
    this.persist();
    return this.list();
  }

  toggle(id: string, status: AutomationStatus): AutomationTask[] {
    const task = this.tasks.find((t) => t.id === id);
    if (task) {
      const now = Date.now();
      task.nextRunAt = status === 'active' ? validatedNextRun(task, now) : undefined;
      task.status = status;
      task.updatedAt = now;
      this.persist();
    }
    return this.list();
  }

  async runNow(id: string): Promise<{ ok: boolean; conversationId?: string; error?: string }> {
    const task = this.tasks.find((t) => t.id === id);
    if (!task) return { ok: false, error: '未找到该自动化任务。' };
    if (this.runningIds.has(id)) return { ok: false, error: '该任务正在后台运行中。' };

    const cfg = this.getConfig();
    const store = this.getStore();
    const storeData = store.getData();
    const proj = task.projectId
      ? storeData.projects.find((p) => p.id === task.projectId)
      : storeData.projects.find((p) => p.id === storeData.activeProjectId);

    if (task.projectId && (!proj?.path || !existsSync(proj.path))) {
      return { ok: false, error: '自动化任务绑定的项目已不存在，请重新选择项目。' };
    }
    const override = proj?.approvalModeOverride;
    const mode = override && override !== 'inherit'
      ? leastAuthority(task.approvalMode, override) : task.approvalMode;
    const ep =
      cfg.endpoints.find((e) => e.id === task.endpointId && e.enabled) ??
      cfg.endpoints.find((e) => e.id === cfg.defaultEndpointId && e.enabled) ??
      cfg.endpoints.find((e) => e.enabled && e.apiKey.trim());
    if (!ep) {
      return { ok: false, error: '尚未配置可用 API 提供商，无法执行自动化任务。' };
    }
    const model =
      task.model || ep.models.find((m) => m.enabled)?.id || cfg.defaultModel;
    if (!model) {
      return { ok: false, error: '尚未选择可用模型。' };
    }

    this.runningIds.add(id);
    const runLog: AutomationRunLog = {
      id: `run-${Date.now()}`,
      startedAt: Date.now(),
      status: 'running'
    };
    task.runHistory = [runLog, ...task.runHistory].slice(0, 20);
    task.lastRunAt = runLog.startedAt;
    task.nextRunAt = computeNextRunAt(task, runLog.startedAt);
    try {
      this.persist();
    } catch (error) {
      this.runningIds.delete(id);
      runLog.status = 'error';
      runLog.finishedAt = Date.now();
      runLog.error = String(error);
      return { ok: false, error: runLog.error };
    }

    const now = new Date();
    const stamp = `${String(now.getMonth() + 1).padStart(2, '0')}/${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const convId = `conv-auto-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const paneId = `pane-auto-${crypto.randomUUID().slice(0, 8)}`;

    const userMsg: ChatMessage = {
      id: `user-auto-${Date.now()}`,
      role: 'user',
      content: task.prompt,
      createdAt: Date.now()
    };
    const asstMsg: ChatMessage = {
      id: `asst-auto-${Date.now()}`,
      role: 'assistant',
      content: '',
      toolCalls: [],
      createdAt: Date.now(),
      endpointId: ep.id,
      protocol: ep.protocol,
      model
    };

    const scopedCfg: HarnessConfig = {
      ...cfg,
      workspaceDir: proj?.path ?? cfg.workspaceDir
    };

    const runner = new AgentRunner(
      () => scopedCfg,
      this.mcpManager,
      this.snapshotStore,
      {
        listPanes: () => [],
        getSharedBoard: () => '',
        updateSharedBoard: () => 'Shared board unavailable in headless automation.',
        sendToPane: async () => 'Peer panes unavailable in headless automation.',
        readPaneSummary: () => 'Unavailable in headless automation.'
      },
      (ev) => {
        if (ev.type === 'text_delta') asstMsg.content += ev.delta;
        else if (ev.type === 'reasoning_delta') asstMsg.reasoning = (asstMsg.reasoning ?? '') + ev.delta;
        else if (ev.type === 'tool_start') {
          asstMsg.toolCalls = [...(asstMsg.toolCalls ?? []), ev.toolCall];
        } else if (ev.type === 'tool_update') {
          asstMsg.toolCalls = (asstMsg.toolCalls ?? []).map((tc: ToolCallRecord) =>
            tc.id === ev.toolCall.id ? ev.toolCall : tc
          );
        } else if (ev.type === 'run_end') {
          asstMsg.usage = ev.usage;
          asstMsg.reasoningDurationMs = ev.reasoningDurationMs;
          asstMsg.changedFiles = ev.changedFiles;
          asstMsg.error = ev.error ?? (ev.aborted?'自动化执行中断':undefined);
        }
      },
      this.getCatalog,
      this.onUsageRecord
    );

    this.runners.add(runner);
    try {
      await runner.run(
        {
          paneId,
          handle: 'automation',
          endpointId: ep.id,
          protocol: ep.protocol,
          model,
          reasoningEffort: cfg.defaultReasoningEffort,
          approvalMode: mode === 'ask' ? 'read-only' : mode,
          unattended: true,
          checkStart:()=>{
            if(!proj)return;
            const current=this.getStore().getData().projects.find(p=>p.id===proj.id)
            if(!current || current.path!==proj.path || current.approvalModeOverride!==override ||
              (task.projectId && !existsSync(current.path)))throw Error('排队期间自动化项目或权限发生变化');
          },
          executionMode: 'execute',
          promptProfileId: cfg.activePromptProfileId || 'engineering',
          role: 'standard',
          relayDepth: 0,
          projectId: proj?.id ?? null,
          projectName: proj?.name ?? '自动化任务',
          conversationId: convId
        },
        [{ role: 'user', content: task.prompt }]
      );

      const conv: ConversationRecord = {
        id: convId,
        projectId: proj?.id ?? null,
        title: `[自动] ${task.name} · ${stamp}`,
        createdAt: runLog.startedAt,
        updatedAt: Date.now(),
        sharedBoard: '',
        panes: [
          {
            id: paneId,
            handle: 'lead',
            title: task.name,
            endpointId: ep.id,
            protocol: ep.protocol,
            model,
            reasoningEffort: cfg.defaultReasoningEffort,
            approvalMode: task.approvalMode,
            executionMode: 'execute',
            promptProfileId: cfg.activePromptProfileId || 'engineering',
            role: 'standard',
            messages: [userMsg, asstMsg]
          }
        ]
      };
      const updatedStore = store.saveConversation(conv, { keepActive: true });

      runLog.finishedAt = Date.now();
      runLog.status = asstMsg.error ? 'error' : 'done';
      runLog.conversationId = convId;
      runLog.summary = (asstMsg.error || asstMsg.content || '').replace(/\s+/g, ' ').slice(0, 140);
      runLog.error = asstMsg.error;
      this.persist();

      this.emit({
        type: 'automation_triggered',
        taskId: task.id,
        conversationId: convId,
        store: updatedStore
      });
      this.notifyDesktop(
        `Half Harness · 自动化「${task.name}」${asstMsg.error ? '执行失败' : '已完成'}`,
        runLog.summary || '点击查看执行结果会话'
      );

      return { ok: !asstMsg.error, conversationId: convId, error: asstMsg.error };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      runLog.finishedAt = Date.now();
      runLog.status = 'error';
      runLog.error = msg;
      try {
        this.persist();
      } catch (saveError) {
        return { ok: false, error: msg + ' / ' + String(saveError) };
      }
      return { ok: false, error: msg };
    } finally {
      this.runners.delete(runner);
      this.runningIds.delete(id);
    }
  }
}
