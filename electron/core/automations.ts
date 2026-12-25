import crypto from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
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

function matchCronField(expr: string, value: number): boolean {
  const parts = expr.split(',');
  for (const part of parts) {
    const p = part.trim();
    if (p === '*') return true;
    if (p.startsWith('*/')) {
      const step = Number(p.slice(2));
      if (step > 0 && value % step === 0) return true;
      continue;
    }
    if (p.includes('-')) {
      const [a, b] = p.split('-').map(Number);
      if (!Number.isNaN(a) && !Number.isNaN(b) && value >= a && value <= b) return true;
      continue;
    }
    if (Number(p) === value) return true;
  }
  return false;
}

export function computeNextRunAt(task: AutomationTask, fromTs = Date.now()): number | undefined {
  if (task.status !== 'active') return undefined;

  if (task.scheduleKind === 'interval') {
    const hrs = Math.max(0.25, Number(task.intervalHours) || 6);
    const base = task.lastRunAt && task.lastRunAt > fromTs - hrs * 3600_000 ? task.lastRunAt : fromTs;
    return base + Math.round(hrs * 3600_000);
  }

  if (task.scheduleKind === 'cron' && task.cronExpression?.trim()) {
    const fields = task.cronExpression.trim().split(/\s+/);
    if (fields.length === 5) {
      const [fMin, fHr, fDom, fMon, fDow] = fields;
      const d = new Date(fromTs);
      d.setSeconds(0, 0);
      d.setMinutes(d.getMinutes() + 1);
      // Scan up to 14 days minute-by-minute (20,160 steps — <3ms)
      for (let i = 0; i < 14 * 24 * 60; i++) {
        if (
          matchCronField(fMin, d.getMinutes()) &&
          matchCronField(fHr, d.getHours()) &&
          matchCronField(fDom, d.getDate()) &&
          matchCronField(fMon, d.getMonth() + 1) &&
          matchCronField(fDow, d.getDay())
        ) {
          return d.getTime();
        }
        d.setMinutes(d.getMinutes() + 1);
      }
    }
    return fromTs + 3600_000;
  }

  // daily / weekdays / weekly based on HH:MM
  const [hhRaw, mmRaw] = (task.timeOfDay || '09:00').split(':');
  const hh = Math.min(23, Math.max(0, Number(hhRaw) || 9));
  const mm = Math.min(59, Math.max(0, Number(mmRaw) || 0));

  const candidate = new Date(fromTs);
  candidate.setHours(hh, mm, 0, 0);
  if (candidate.getTime() <= fromTs + 15_000) {
    candidate.setDate(candidate.getDate() + 1);
  }

  if (task.scheduleKind === 'weekdays') {
    while (candidate.getDay() === 0 || candidate.getDay() === 6) {
      candidate.setDate(candidate.getDate() + 1);
    }
  } else if (task.scheduleKind === 'weekly') {
    const targetDow = typeof task.dayOfWeek === 'number' ? task.dayOfWeek : 5; // default Friday
    let guard = 0;
    while (candidate.getDay() !== targetDow && guard++ < 8) {
      candidate.setDate(candidate.getDate() + 1);
    }
  }

  return candidate.getTime();
}

export class AutomationManager {
  private tasks: AutomationTask[] = [];
  private timer: NodeJS.Timeout | null = null;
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
        this.tasks = parsed.map((t: AutomationTask) => ({
          ...t,
          nextRunAt: t.status === 'active' ? t.nextRunAt ?? computeNextRunAt(t) : undefined
        }));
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
    normalized.nextRunAt =
      normalized.status === 'active' ? computeNextRunAt(normalized, now) : undefined;

    const idx = this.tasks.findIndex((t) => t.id === normalized.id);
    if (idx === -1) this.tasks = [normalized, ...this.tasks];
    else this.tasks[idx] = normalized;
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
      task.status = status;
      task.updatedAt = Date.now();
      task.nextRunAt = status === 'active' ? computeNextRunAt(task) : undefined;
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
    task.nextRunAt = task.status === 'active' ? computeNextRunAt(task, Date.now() + 60_000) : undefined;
    this.persist();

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
        spawnPane: async () => 'Spawning panes unavailable in headless automation.',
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
          asstMsg.error = ev.error;
        }
      },
      this.getCatalog,
      this.onUsageRecord
    );

    try {
      await runner.run(
        {
          paneId,
          handle: 'automation',
          endpointId: ep.id,
          protocol: ep.protocol,
          model,
          reasoningEffort: cfg.defaultReasoningEffort,
          approvalMode: task.approvalMode === 'ask' ? 'read-only' : task.approvalMode,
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
      const updatedStore = store.saveConversation(conv);

      runLog.finishedAt = Date.now();
      runLog.status = asstMsg.error ? 'error' : 'done';
      runLog.conversationId = convId;
      runLog.summary = (asstMsg.content || asstMsg.error || '').replace(/\s+/g, ' ').slice(0, 140);
      runLog.error = asstMsg.error;
      this.persist();

      this.emit({
        type: 'automation_triggered',
        taskId: task.id,
        conversationId: convId,
        store: updatedStore
      });
      this.notifyDesktop(
        `Half Harness · 自动化「${task.name}」已完成`,
        runLog.summary || '点击查看执行结果会话'
      );

      return { ok: !asstMsg.error, conversationId: convId, error: asstMsg.error };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      runLog.finishedAt = Date.now();
      runLog.status = 'error';
      runLog.error = msg;
      this.persist();
      return { ok: false, error: msg };
    } finally {
      this.runningIds.delete(id);
    }
  }
}
