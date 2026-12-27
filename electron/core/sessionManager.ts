import {allowedModel,invitationText,validateTeam,type JoinRequest} from '../../shared/team';
import type {SavedPaneRecord} from './types';
import { Worktrees } from './worktrees';
import type { WorkspaceAction, WorkspaceResult } from './types';
import {ledger} from './runtimeLedger';
import { eligible,matchPreset } from '../../shared/ensembleSuggestions';
import type { Preset } from '../../shared/ensemblePresets';
import { ContextStore } from './contextStore';
import type { ConversationRecord, NotesAction } from './types';
import { readSavedTasks, TaskBoard, type TaskResult } from './taskBoard';
import type { TaskAction } from './types';
import crypto from 'node:crypto';
import { QuestionBroker } from './questions';
import { AgentRunner, summarizeHistoryForCompaction, workerGuard, WorkerAuthorizationError } from './agent';
import type { ModelCatalog } from './catalog';
import type { McpManager } from './mcp';
import type { VerificationReport, VerifyRequest } from './types';
import { validatePlan, verifyWorkspace, workspaceRevision } from './verification';
import { evaluateToolPolicy, leastAuthority } from './policy';
import type { SnapshotStore } from './snapshots';
import type {
  AgentEvent,
  ApprovalDecision,
  ApprovalMode,
  ChatMessage,
  CollabBusMessage,
  HarnessConfig,
  LlmMessage,
  PaneDescriptor,
  UsageRecord
} from './types';

interface ManagedPane {
  task?: { id: string; inputId: string; result: TaskResult };
  tail?: Promise<void>;
  generation: number;
  descriptor: PaneDescriptor;
  conversationId: string | null;
  runner: AgentRunner;
  history: LlmMessage[];
  lastAssistantText: string;
}

export class SessionManager {
  private panes = new Map<string, ManagedPane>();
  private sharedBoardsByConv = new Map<string, string>();
  private sharedBoard = '';
  private busLog: CollabBusMessage[] = [];

  constructor(
    private getConfig: () => HarnessConfig,
    private mcpManager: McpManager,
    private snapshotStore: SnapshotStore,
    private emit: (event: AgentEvent) => void,
    private getCatalog?: () => ModelCatalog | undefined,
    private onUsageRecord?: (record: UsageRecord) => void,
    private getConversationContextMeta?: (conversationId?: string | null) => {
      projectId: string | null;
      projectName: string;
      workspaceDir: string;
      conversationId: string | null;
      approvalModeOverride?: 'inherit' | ApprovalMode;
      extraDirectories?: string[];
    },
    private onAutoBindProjectForWrite?: (conversationId: string | null) => {
      workspaceDir: string;
    } | null
  ) {}

  private suggestions?: {
    conversation: (id: string) => ConversationRecord | undefined;
    presets: (project: string | null) => Preset[];
  };
  configureSuggestions(source: NonNullable<SessionManager['suggestions']>) {
    this.suggestions = source;
  }

  private contextStore?: ContextStore;

  configureContext(directory: string) {
    this.contextStore = new ContextStore(directory);
  }

  projectNotes(project: string, action: NotesAction, conversations: ConversationRecord[]) {
    if (!this.contextStore) throw Error('项目笔记服务不可用');
    return this.contextStore.overview(
      project,
      action,
      conversations,
      (id) => this.boards.get(id)?.list() ?? (this.taskDir ? readSavedTasks(this.taskDir, id) : [])
    );
  }

  hasProjectNotes(project: string) {
    try {
      const data = this.contextStore?.read(project);
      return Boolean(data?.notes.length || data?.proposals?.length);
    } catch {
      return true;
    }
  }

  removeProjectNotes(project: string) {
    this.contextStore?.removeProject(project);
  }

  notePrompt(project?: string | null) {
    return this.contextStore?.prompt(project) ?? '';
  }

  private joining = new Set<string>();
  async joinTeam(req: JoinRequest, save: (conv: ConversationRecord) => void) {
    const id = req.conversationId;
    if (!id || this.joining.has(id)) throw Error('Team request already pending.');
    this.joining.add(id);
    try {
      const check = () => {
        const conv = this.suggestions?.conversation(id);
        const meta = this.metadata(id);
        const live = this.listPanes(id);
        if (
          !conv ||
          !meta ||
          meta.projectId !== req.projectId ||
          live.length !== conv.panes.length ||
          live.some(
            (p) => !conv.panes.some((x) => x.id === p.id) || p.running || this.panes.get(p.id)?.tail
          )
        )
          throw Error('请等待当前轮次结束，或重新打开方案。');
        const { source, proposal } = validateTeam(
          req,
          conv,
          this.getConfig(),
          meta.approvalModeOverride
        );
        const pane = live.find((p) => p.id === source.id);
        if (
          !pane ||
          pane.approvalMode !== source.approvalMode ||
          (pane.executionMode ?? 'execute') !== (source.executionMode ?? 'execute') ||
          pane.role !== source.role ||
          pane.model !== source.model ||
          pane.endpointId !== source.endpointId ||
          pane.workspaceId !== source.workspaceId
        )
          throw Error('Source changed.');
        return { conv, source, proposal };
      };
      const before = check();
      const groups = new Map<string, string>();
      for (const w of req.workers) {
        const key = w.workspaceId;
        if (!key) continue;
        if (!/^new-[1-4]$/.test(key)) {
          this.metadata(id, key);
          continue;
        }
        if (groups.has(key)) continue;
        const name = 'team-' + crypto.randomUUID().slice(0, 12);
        const result = await this.workspaceAction(id, { type: 'create', name, copy: false });
        const item = result.items.find((i) => i.branch === 'hh/' + name);
        if (!item) throw Error('Worktree unavailable');
        groups.set(key, item.id);
      }
      const { conv, source, proposal } = check();
      if (proposal !== before.proposal && JSON.stringify(proposal) !== JSON.stringify(before.proposal))
        throw Error('Suggestion changed.');
      const cfg = this.getConfig();
      const seats: SavedPaneRecord[] = req.workers.map((w) => {
        const ep = cfg.endpoints.find((e) => e.id === w.endpointId)!;
        const workspaceId = w.workspaceId ? groups.get(w.workspaceId) ?? w.workspaceId : undefined;
        if (workspaceId) this.metadata(id, workspaceId);
        return {
          id: 'pane-' + crypto.randomUUID(),
          temporary: true,
          role: 'standard',
          handle: w.handle,
          title: w.handle,
          model: w.model,
          endpointId: ep.id,
          protocol: ep.protocol,
          reasoningEffort: 'off',
          executionMode: 'execute',
          promptProfileId: w.promptProfileId,
          approvalMode: w.approvalMode,
          workspaceId,
          messages: req.send
            ? [
                {
                  id: 'user-' + crypto.randomUUID(),
                  role: 'user',
                  content: invitationText(w.task, req.context),
                  createdAt: Date.now()
                }
              ]
            : []
        };
      });
      const updated = structuredClone(conv);
      const origin = updated.panes.find((p) => p.id === source.id)!;
      if (req.promote) origin.role = 'orchestrator';
      const marker = origin.messages
        .find((m) => m.id === req.messageId)!
        .toolCalls!.find((t) => t.ensembleSuggestion)!.ensembleSuggestion!;
      marker.joined = true;
      updated.panes.push(...seats);
      save(updated);
      for (const { messages, ...descriptor } of [origin, ...seats])
        this.syncPaneDescriptor({ ...descriptor, running: false }, id);
      return seats;
    } finally {
      this.joining.delete(id);
    }
  }

  private boards = new Map<string, TaskBoard>();
  private taskDir?: string;

  private checks = new Map<TaskBoard, Map<string, AbortController>>();

  private worktrees?: Worktrees;
  private applying = new Set<string>();
  private isApplying(id?: string | null) {
    return this.applying.size > 0 && this.applying.has(this.metadata(id)?.workspaceDir ?? '');
  }

  configureWorktrees(file: string) {
    this.worktrees = new Worktrees(file);
  }

  private metadata(id?: string | null, workspaceId?: string) {
    const meta = this.getConversationContextMeta?.(id);
    if (!workspaceId) return meta;
    if (!id || !meta?.workspaceDir || !this.worktrees) throw Error('隔离工作区不可用');
    const item = this.worktrees.resolve(meta.workspaceDir, id, workspaceId);
    return { ...meta, workspaceDir: item.directory, extraDirectories: [] };
  }

  terminalDirectory(id: string, key: string) {
    if (!key) throw Error('缺少工作区');
    return this.metadata(id, key)!.workspaceDir;
  }

  async workspaceAction(id: string, action: WorkspaceAction): Promise<WorkspaceResult> {
    if (!id) throw Error('请先创建会话');
    const service = this.worktrees;
    if (!service) throw Error('工作区服务未启动');
    const root = this.metadata(id)?.workspaceDir ?? '';
    const items = () => service.list(root, id);
    if (action.type === 'list') return { items: items() };
    if (!root || this.applying.has(root)) throw Error('请绑定项目或等待应用完成');
    if (action.type === 'create') {
      await service.create(root, id, action.name, action.copy === true);
      return { items: items() };
    }
    const key = action.workspaceId;
    const board = this.board(id);
    const guard = () => {
      if (
        this.metadata(id)?.workspaceDir !== root ||
        this.boards.get(id) !== board ||
        [...this.boards].some(
          ([cid, b]) => this.checks.has(b) && this.metadata(cid)?.workspaceDir === root
        ) ||
        [...this.panes.values()].some(
          (p) => p.tail && this.metadata(p.conversationId)?.workspaceDir === root
        )
      )
        throw Error('项目已变化或还有运行中的分屏、验收');
      if (
        board
          .list()
          .some((t) => t.workspaceId === key && ['running', 'reviewing', 'failed'].includes(t.status))
      )
        throw Error('请先验收或取消工作区内的任务');
    };
    if (action.type === 'preview') {
      const review = await service.review(root, id, key);
      if (
        !review.diff &&
        !board
          .list()
          .some(
            (t) =>
              t.workspaceId === key &&
              t.status === 'completed' &&
              !t.integratedAt &&
              t.deliverable !== 'report'
          )
      )
        review.token = undefined;
      return { items: items(), review };
    }
    if (action.type === 'undo') {
      guard();
      const item = service.resolve(root, id, key);
      const undo = item.undo;
      if (!undo || undo.tag !== action.tag) throw Error('检查点已失效');
      const related = board
        .list()
        .filter((t) => t.workspaceId === key && t.integratedAt === undo.at)
        .map((t) => t.id);
      if (
        board
          .list()
          .some(
            (t) =>
              t.workspaceId !== key &&
              t.attempts.length &&
              t.dependencies.some((dep) => related.includes(dep))
          )
      )
        throw Error('后续任务已经执行，请手动核对更改');
      this.applying.add(root);
      try {
        const result = this.snapshotStore.undoByTurnMessages([undo.tag], undo.revision);
        if (!result.ok || !result.count) throw Error(result.message);
        board.unapply(key, undo.at);
        await service.restored(item);
        return { items: items() };
      } finally {
        this.applying.delete(root);
        for (const conversation of this.boards.keys()) this.schedule(conversation);
      }
    }
    if (action.type !== 'apply' || !action.token) throw Error('请先预览');
    guard();
    this.applying.add(root);
    const tag = 'apply-' + crypto.randomUUID();
    try {
      const source = service.resolve(root, id, key);
      const tree = await service.tree(source.directory);
      const pending = board
        .list()
        .filter(
          (t) =>
            t.workspaceId === key &&
            t.status === 'completed' &&
            t.deliverable !== 'report' &&
            !t.integratedAt
        );
      const verified = pending.filter((t) => t.verification);
      const revision = verified.length ? await workspaceRevision(source.directory) : undefined;
      if (
        verified.some((t) => t.attempts.at(-1)?.report?.revision !== revision) ||
        (pending.length && !pending.some((t) => t.acceptedTree === tree))
      ) {
        throw Error('验收后文件发生变化，请对过期任务重新验收');
      }
      const result = await service.review(root, id, key, {
        token: action.token,
        guard,
        checkpoint: () => {
          if (
            !this.snapshotStore.captureTurnCheckpoint({
              workspaceDir: root,
              conversationId: id,
              turnMessageId: tag,
              paneHandle: source.branch,
              running: true
            })
          )
            throw Error('无法创建应用前检查点');
        }
      });
      const at = Date.now();
      if (result.diff) {
        this.snapshotStore.finishTurn(tag);
        const preview = this.snapshotStore.previewTurnRevert([tag]);
        if (preview.revision && preview.files.length)
          service.rememberUndo(source, tag, preview.revision, at);
      }
      board.integrate(key, at);
      return { items: items(), applied: tag };
    } finally {
      this.snapshotStore.finishTurn(tag);
      this.applying.delete(root);
      for (const conversation of this.boards.keys()) this.schedule(conversation);
    }
  }

  async verifyTask(
    id: string,
    request: VerifyRequest,
    confirm?: (cwd: string, cmd: string) => Promise<boolean>
  ) {
    const board = this.board(id);
    if (this.isApplying(id)) throw Error('请等待应用完成');
    const jobs = this.checks.get(board) ?? new Map<string, AbortController>();
    if (request.stop) {
      jobs.get(request.id)?.abort();
      return;
    }
    if (jobs.has(request.id)) throw Error('正在验收');
    const task = board.list().find((t) => t.id === request.id);
    if (!task || task.status !== 'reviewing') throw Error('任务不在验收阶段');
    const meta = this.metadata(id, task.workspaceId);
    if (!meta?.workspaceDir || meta.projectId !== task.projectId)
      throw Error('请检查任务绑定的项目目录');
    const plan = validatePlan(task.verification ?? request.plan!);
    const controller = new AbortController();
    const current = () => {
      const ctx = this.metadata(id, task.workspaceId);
      return (
        this.boards.get(id) === board &&
        ctx?.projectId === task.projectId &&
        ctx?.workspaceDir === meta.workspaceDir
      );
    };
    const report: VerificationReport = {
      id: crypto.randomUUID(),
      startedAt: Date.now(),
      checks: [],
      status: 'running'
    };
    jobs.set(task.id, controller);
    this.checks.set(board, jobs);
    try {
      board.setReport(task.id, report, task.verification ? undefined : plan);
      const result = await verifyWorkspace(
        meta.workspaceDir,
        plan,
        report,
        async (command) => {
          const policy = () => {
            const pane = this.panes.get(task.paneId);
            if (!current() || controller.signal.aborted || !pane || pane.conversationId !== id)
              return 'deny';
            const override = this.getConversationContextMeta?.(id)?.approvalModeOverride;
            const mode = leastAuthority(
              task.ceiling,
              pane.descriptor.approvalMode,
              override && override !== 'inherit' ? override : 'unrestricted'
            );
            return evaluateToolPolicy({
              toolName: 'run_command',
              risk: 'exec',
              isCollabTool: false,
              args: { command },
              config: this.getConfig(),
              workspaceDir: meta.workspaceDir,
              approvalMode: mode,
              executionMode: pane.descriptor.executionMode ?? 'execute',
              sessionAutoApproved: new Set()
            }).action;
          };
          const decision = policy();
          if (decision === 'ask')
            return Boolean(await confirm?.(meta.workspaceDir, command)) && policy() !== 'deny';
          return decision === 'allow';
        },
        controller.signal,
        (partial) => {
          if (this.boards.get(id) === board) board.setReport(task.id, partial);
        }
      );
      if (this.boards.get(id) !== board) return;
      if (!current()) result.status = 'stale';
      board.setReport(task.id, result);
    } finally {
      jobs.delete(task.id);
      if (!jobs.size) {
        this.checks.delete(board);
        if (this.boards.get(id) === board) this.schedule(id);
      }
    }
  }

  async acceptTask(id: string, action: Exclude<TaskAction, { type: 'create' }>) {
    if (action.type !== 'accept') throw Error('无效验收操作');
    const board = this.board(id);
    const task = board.list().find((t) => t.id === action.id);
    if (!task?.verification && !task?.workspaceId) return this.taskAction(id, action);
    if (this.isApplying(id) || !task) throw Error('请稍后重试');
    const target = this.metadata(id, task.workspaceId);
    if (target?.projectId !== task.projectId) throw Error('验收项目已更换');
    const dir = target?.workspaceDir;
    const tree = task.workspaceId && dir ? await this.worktrees!.tree(dir) : undefined;
    if (this.boards.get(id) !== board || this.metadata(id, task.workspaceId)?.workspaceDir !== dir)
      throw Error('工作区已变化');
    if (this.isApplying(id)) throw Error('请等待应用完成');
    if (!task.verification) {
      board.action(action, undefined, undefined, tree);
      this.schedule(id);
      return task.id;
    }
    const report = task.attempts.at(-1)?.report;
    if (!report || report.id !== action.reportId || !['passed', 'failed'].includes(report.status))
      throw Error('请检查最新的验收报告');
    const meta = this.metadata(id, task.workspaceId);
    if (!meta || meta.projectId !== task.projectId) throw Error('验收项目已更换');
    const revision = await workspaceRevision(meta.workspaceDir);
    if (this.isApplying(id)) throw Error('请等待应用完成');
    const live = this.metadata(id, task.workspaceId);
    if (
      this.boards.get(id) !== board ||
      live?.projectId !== task.projectId ||
      live?.workspaceDir !== meta.workspaceDir ||
      board
        .list()
        .find((t) => t.id === task.id)
        ?.attempts.at(-1)?.report?.id !== report.id
    )
      throw Error('任务已变化，请刷新验收报告');
    if (revision !== report.revision) {
      board.setReport(task.id, { ...report, status: 'stale' });
      throw Error('工作区已变化，请重新检查');
    }
    board.action(action, undefined, revision, tree);
    this.schedule(id);
    return task.id;
  }

  configureTasks(directory: string) {
    this.taskDir = directory;
  }

  private board(id: string) {
    if (!id) throw Error('请先创建会话');
    let board = this.boards.get(id);
    if (!board) {
      board = new TaskBoard(this.taskDir, id, (tasks) => {
        this.emit({ type: 'tasks_updated', conversationId: id, tasks });
      });
      this.boards.set(id, board);
    }
    return board;
  }

  listTasks(id: string) {
    return this.board(id).list();
  }

  forgetConversation(id: string) {
    ledger.forget(id);
    const board = this.board(id);
    for (const job of this.checks.get(board)?.values() ?? []) job.abort();
    this.boards.delete(id);
    board.delete();
    for (const pane of this.listPanes(id)) this.removePane(pane.id);
    this.sharedBoardsByConv.delete(id);
  }

  taskAction(id: string, action: TaskAction, limit?: ApprovalMode, depth = 0) {
    const board = this.board(id);
    if (this.isApplying(id)) throw Error('请等待应用完成');
    const projectId = this.getConversationContextMeta?.(id)?.projectId ?? null;
    let taskId: string;
    if (action.type === 'create') {
      if (typeof action.spec?.assignee !== 'string') throw Error('缺少执行分屏');
      const target = this.findPaneByHandle(action.spec.assignee, id);
      if (!target) throw Error('目标分屏不存在');
      const ceiling = leastAuthority(target.descriptor.approvalMode, limit ?? 'unrestricted');
      // Only an explicit user action can enable automatic project scripts.
      const spec = limit === undefined ? action.spec : { ...action.spec, verification: undefined };
      const selected =
        limit === undefined
          ? spec.workspaceId ?? target.descriptor.workspaceId
          : target.descriptor.workspaceId;
      const workspaceId = selected === 'main' ? undefined : selected;
      if (workspaceId) this.metadata(id, workspaceId);
      taskId = board.create(
        { ...spec, workspaceId, deliverable: limit === undefined ? spec.deliverable : 'code' },
        target.descriptor,
        projectId,
        ceiling,
        depth
      );
    } else {
      taskId = action.id;
      const task = board.list().find((t) => t.id === taskId);
      if (!task) throw Error('未找到任务');
      if (task.workspaceId && action.type === 'accept') throw Error('请使用工作区验收');
      if (action.type === 'reopen') {
        if (limit !== undefined) throw Error('仅用户可重新验收');
        board.reopen(task.id);
        return task.id;
      }
      const pane = this.panes.get(task.paneId);
      if (action.type === 'retry') {
        const target = action.assignee ? this.findPaneByHandle(action.assignee, id) : pane;
        if (!target || target.conversationId !== id) throw Error('请重新选择分屏');
        if (task.projectId !== projectId) throw Error('会话项目已更换，无法重试');
        if (action.resumeId) {
          const record = ledger.list(id, projectId).find((r) => r.runId === action.resumeId);
          if (
            limit !== undefined ||
            !record ||
            record.taskId !== task.id ||
            record.workspaceId !== task.workspaceId ||
            record.paneId !== task.paneId ||
            record.paneId !== target.descriptor.id ||
            !['failed', 'paused'].includes(task.status) ||
            record.updatedAt < (task.attempts.at(-1)?.startedAt ?? Infinity)
          )
            throw Error('中断记录与当前任务不匹配');
          this.metadata(id, task.workspaceId);
          const { completed, pending, files } = record;
          board.action(action, target.descriptor, undefined, undefined, { completed, pending, files });
          ledger.list(id, projectId, record.runId);
        } else board.action(action, target.descriptor);
      } else {
        board.action(action);
        if (action.type === 'cancel' && pane?.task?.id === taskId) pane.runner.abort();
      }
    }
    // Collect synchronous submissions before sorting by priority.
    queueMicrotask(() => this.schedule(id));
    return taskId;
  }

  private stopping = false;
  private schedule(id: string) {
    if (this.stopping) return;
    const board = this.boards.get(id);
    if (this.isApplying(id) || !board || this.checks.has(board)) return;
    try {
      for (const task of board.ready()) {
        const pane = this.panes.get(task.paneId);
        const meta = this.getConversationContextMeta?.(id);
        const bus = this.getConfig().ensemble;
        if (
          !pane ||
          pane.conversationId !== id ||
          (meta?.projectId ?? null) !== task.projectId ||
          (task.relayDepth > 0 && (!bus.busEnabled || task.relayDepth > bus.maxAutoRelayHops))
        ) {
          board.pause(task.paneId, task.id);
          continue;
        }
        if (pane.tail || pane.task) continue;
        const message: ChatMessage = {
          id: 'task-' + crypto.randomUUID(),
          role: 'user',
          createdAt: Date.now(),
          content: board.prompt(task),
          relayDepth: task.relayDepth
        };
        board.start(task.id, pane.descriptor.model);
        const active = { id: task.id, inputId: message.id, result: {} as TaskResult };
        pane.task = active;
        this.emit({
          type: 'pane_incoming',
          conversationId: id,
          paneId: task.paneId,
          message,
          autoRun: true
        });
        void this.runPane(
          task.paneId,
          pane.descriptor,
          [...pane.history, { role: 'user', content: message.content }],
          task.relayDepth,
          message.id,
          id,
          task.ceiling,
          task.workspaceId ?? 'main'
        )
          .catch((error) => {
            active.result.error = String(error);
          })
          .finally(() => {
            if (pane.task === active) pane.task = undefined;
            if (this.boards.get(id) !== board) return;
            try {
              board.finish(task.id, active.result);
              if (
                task.verification &&
                board.list().some((t) => t.id === task.id && t.status === 'reviewing')
              ) {
                void this.verifyTask(id, { id: task.id }).catch((error) =>
                  console.error('Verification failed', error)
                );
              }
              this.schedule(id);
            } catch (error) {
              console.error('Failed to persist task outcome', error);
            }
          });
      }
    } catch (error) {
      console.error('Scheduling failed', error);
    }
  }

  syncPaneDescriptor(
    descriptor: PaneDescriptor,
    conversationId?: string | null,
    initialHistory?: LlmMessage[]
  ): void {
    const existing = this.panes.get(descriptor.id);
    if (existing) {
      existing.descriptor = { ...descriptor, running: existing.runner.isRunning };
      // A draft acquires a conversation ID on its first send. Collaboration
      // callbacks capture this ID when the runner is constructed.
      if (conversationId !== undefined && existing.conversationId !== conversationId) {
        this.abortPane(descriptor.id);
        existing.history = [];
        existing.lastAssistantText = '';
        existing.runner = this.createRunner(conversationId);
        existing.conversationId = conversationId;
        existing.descriptor.running = false;
      }
      return;
    }
    const convId = conversationId ?? null;
    const runner = this.createRunner(convId);
    this.panes.set(descriptor.id, {
      generation: 0,
      descriptor: { ...descriptor, running: false },
      conversationId: convId,
      runner,
      history: initialHistory ?? [],
      lastAssistantText: initialHistory?.filter((m) => m.role === 'assistant').at(-1)?.content ?? ''
    });
  }

  removePane(paneId: string): void {
    const pane = this.panes.get(paneId);
    if (!pane) return;
    this.abortPane(paneId);
    this.panes.delete(paneId);
  }

  listPanes(conversationId?: string | null): PaneDescriptor[] {
    return Array.from(this.panes.values())
      .filter((p) => (conversationId === undefined ? true : p.conversationId === conversationId))
      .map((p) => ({
        ...p.descriptor,
        running: p.runner.isRunning
      }));
  }

  getSharedBoard(conversationId?: string | null): string {
    return conversationId ? this.sharedBoardsByConv.get(conversationId) ?? '' : this.sharedBoard;
  }

  setSharedBoard(content: string, conversationId?: string | null, silent = false): void {
    if (conversationId) this.sharedBoardsByConv.set(conversationId, content);
    else this.sharedBoard = content;
    if (!silent) {
      this.emit({ type: 'board_updated', conversationId: conversationId ?? undefined, content });
    }
  }

  async runPane(
    paneId: string,
    descriptor: PaneDescriptor,
    history: LlmMessage[],
    relayDepth = 0,
    userMessageId?: string,
    conversationId?: string | null,
    ceiling?: ApprovalMode,
    selected = descriptor.workspaceId
  ): Promise<void> {
    this.syncPaneDescriptor(descriptor, conversationId);
    const pane = this.panes.get(paneId)!;
    // Reserve a FIFO slot before entering the runner. A relay may arrive while
    // the previous turn is still streaming, so assemble its history at dequeue.
    const { generation, tail } = pane;
    let release!: () => void;
    const slot = new Promise<void>((resolve) => {
      release = resolve;
    });
    pane.tail = slot;
    try {
      if (tail) await tail;
      if (generation !== pane.generation) return;
      const forwarded = ceiling !== undefined || relayDepth > 0;
      const input =
        tail && history.length && pane.history.length && forwarded
          ? [...pane.history, history[history.length - 1]]
          : history;
      let meta;
      const workspaceId = selected === 'main' ? undefined : selected;
      try {
        if (this.isApplying(conversationId ?? pane.conversationId)) throw Error('请等待工作区应用完成');
        if (
          pane.descriptor.temporary &&
          !this.getConfig().promptProfiles.some((p) => p.id === pane.descriptor.promptProfileId)
        )
          throw Error('Worker prompt unavailable.');
        if (
          pane.descriptor.temporary &&
          !allowedModel(this.getConfig(), pane.descriptor.endpointId, pane.descriptor.model)
        )
          throw Error('此临时席位的模型已停用或未授权，请检查协奏模型池。');
        meta = this.metadata(conversationId ?? pane.conversationId, workspaceId);
      } catch (error) {
        if (pane.task && pane.task.inputId === userMessageId) pane.task.result.error = String(error);
        const event = {
          paneId,
          conversationId,
          runId: crypto.randomUUID(),
          messageId: crypto.randomUUID()
        };
        this.emit({
          ...event,
          type: 'run_start',
          endpointId: descriptor.endpointId ?? '',
          protocol: descriptor.protocol,
          model: descriptor.model,
          reasoningEffort: 'off'
        });
        this.emit({ ...event, type: 'run_end', error: String(error) });
        return;
      }
      await this.executePane(
        pane,
        input,
        relayDepth,
        userMessageId,
        conversationId,
        ceiling,
        workspaceId,
        meta
      );
    } finally {
      if (pane.tail === slot) pane.tail = undefined;
      // Detach before the next queued turn can emit events on this pane.
      const wasTask = pane.task && pane.task.inputId === userMessageId;
      if (wasTask) pane.task = undefined;
      release();
      if (pane.conversationId && !wasTask) this.schedule(pane.conversationId);
    }
  }

  private async executePane(
    pane: ManagedPane,
    history: LlmMessage[],
    relayDepth: number,
    userMessageId?: string,
    conversationId?: string | null,
    ceiling?: ApprovalMode,
    workspaceId?: string,
    meta?: ReturnType<SessionManager['metadata']>
  ): Promise<void> {
    const { generation } = pane;
    pane.history = [...history];
    const effectiveConvId = conversationId ?? pane.conversationId;

    const projectMode: ApprovalMode =
      meta?.approvalModeOverride && meta.approvalModeOverride !== 'inherit'
        ? meta.approvalModeOverride
        : pane.descriptor.approvalMode;
    if (pane.descriptor.temporary)
      ceiling = leastAuthority(
        ceiling ?? 'ask',
        this.getConfig().orchestrator.workerApprovalMode ?? 'read-only',
        'ask'
      );
    const effectiveApprovalMode = ceiling
      ? leastAuthority(projectMode, pane.descriptor.approvalMode, ceiling)
      : projectMode;
    const approvalAtSubmit = pane.descriptor.approvalMode;
    const executionAtSubmit = pane.descriptor.executionMode;
    let consumed = 0;
    const text = await pane.runner.run(
      {
        paneId: pane.descriptor.id,
        questions: this.questions,
        localComputer: !ceiling && !!userMessageId && !userMessageId.startsWith('remote-'),
        temporary: pane.descriptor.temporary,
        canInvite: () =>
          !!effectiveConvId && !this.suggestions?.conversation(effectiveConvId)?.muteEnsembleSuggestions,
        taskId: pane.task?.inputId === userMessageId ? pane.task?.id : undefined,
        onInstructions: (assistant, items) => {
          if (pane.generation !== generation) return;
          if (assistant) pane.history.push({ role: 'assistant', content: assistant });
          consumed += assistant.length;
          pane.history.push(...items);
        },
        checkStart: () => {
          const current = this.metadata(effectiveConvId, workspaceId);
          if (
            current?.projectId !== meta?.projectId ||
            current?.workspaceDir !== meta?.workspaceDir ||
            current?.approvalModeOverride !== meta?.approvalModeOverride ||
            pane.descriptor.approvalMode !== approvalAtSubmit ||
            pane.descriptor.executionMode !== executionAtSubmit
          )
            throw Error('排队期间工作区或执行权限发生变化，请检查后重新提交');
        },
        handle: pane.descriptor.handle,
        endpointId: pane.descriptor.endpointId,
        protocol: pane.descriptor.protocol,
        model: pane.descriptor.model,
        reasoningEffort: pane.descriptor.reasoningEffort,
        contextWindowOverride: pane.descriptor.contextWindowOverride,
        approvalMode: effectiveApprovalMode,
        delegationLimit: leastAuthority(pane.descriptor.approvalMode, effectiveApprovalMode),
        executionMode: pane.descriptor.executionMode ?? 'execute',
        promptProfileId: pane.descriptor.promptProfileId,
        role: pane.descriptor.role,
        relayDepth,
        userMessageId,
        projectId: meta?.projectId ?? null,
        projectName: meta?.projectName,
        projectNotes: this.notePrompt(meta?.projectId),
        workspaceId,
        workspaceDir: meta?.workspaceDir,
        extraDirectories: meta?.extraDirectories,
        conversationId: meta?.conversationId ?? effectiveConvId ?? null
      },
      history
    );
    if (pane.task && pane.task.inputId === userMessageId) {
      pane.task.result.output = text;
      if (generation !== pane.generation) pane.task.result.aborted = true;
    }
    if (text && generation === pane.generation) {
      pane.lastAssistantText = text;
      if (text.length > consumed) pane.history.push({ role: 'assistant', content: text.slice(consumed) });
    }
  }

  get committing() {
    return this.applying.size > 0;
  }
  get busy() {
    return (
      this.checks.size > 0 ||
      this.applying.size > 0 ||
      [...this.panes.values()].some((p) => p.tail || p.runner.isRunning)
    );
  }

  shutdown() {
    this.stopping = true;
    for (const pane of this.panes.values()) this.abortPane(pane.descriptor.id);
    for (const checks of this.checks.values()) for (const job of checks.values()) job.abort();
  }

  isCurrentRun(paneId: string, cid: string, run: string): boolean {
    const pane = this.panes.get(paneId);
    return !!pane && pane.conversationId === cid && !!run && pane.runner.currentRunId === run;
  }

  private readonly questions = new QuestionBroker();

  answerQuestions(paneId: string, input: import('../../shared/questions').AnswerInput) {
    return !!input?.cid && this.isCurrentRun(paneId, input.cid, input.run) && this.questions.answer(paneId, input);
  }

  instructPane(paneId: string, input: import('../../shared/types').RunInstruction) {
    if (!input?.cid || !this.isCurrentRun(paneId, input.cid, input.run)) return false;
    const pane = this.panes.get(paneId)!;
    return !pane.descriptor.temporary && pane.runner.instruct(input);
  }

  interruptForPrompt(paneId: string, conversationId: string, expectedRun: string) {
    const pane = this.panes.get(paneId);
    if (!pane || pane.conversationId !== conversationId) return false;
    const current = pane.runner.currentRunId;
    if (current && current !== expectedRun) return false;
    if (current) pane.runner.abort();
    return true;
  }

  abortPane(paneId: string): void {
    const pane = this.panes.get(paneId);
    if (!pane) return;
    if (pane.conversationId) {
      const board = this.boards.get(pane.conversationId);
      if (board) {
        board.pause(paneId);
        for (const task of board.list()) {
          if (task.paneId === paneId) this.checks.get(board)?.get(task.id)?.abort();
        }
      }
    }
    pane.generation++;
    pane.runner.abort();
  }

  clearPaneHistory(paneId: string): void {
    const pane = this.panes.get(paneId);
    if (!pane) return;
    this.abortPane(paneId);
    pane.runner.resetSessionApprovals();
    pane.history = [];
    pane.lastAssistantText = '';
  }

  async compactPane(
    paneId: string,
    descriptor: PaneDescriptor,
    history: LlmMessage[]
  ): Promise<{ ok: boolean; summaryText?: string; compactedCount?: number; error?: string }> {
    if (history.length < 3) {
      return { ok: false, error: '当前对话消息较少，无需压缩。' };
    }
    const cfg = this.getConfig();
    const live = this.panes.get(paneId)?.descriptor;
    const guarded = live?.temporary || descriptor.temporary;
    if (guarded && (!live || descriptor.id !== paneId || live.endpointId !== descriptor.endpointId ||
        live.model !== descriptor.model || !allowedModel(cfg, live.endpointId, live.model))) {
      return { ok: false, error: new WorkerAuthorizationError().message };
    }
    const endpoint =
      cfg.endpoints.find((e) => e.id === descriptor.endpointId && e.enabled) ??
      (guarded ? undefined :
        cfg.endpoints.find((e) => e.id === cfg.defaultEndpointId && e.enabled) ??
        cfg.endpoints.find((e) => e.enabled && e.apiKey.trim()));
    if (!endpoint) {
      return { ok: false, error: '尚未配置可用 API，无法调用模型压缩上下文。' };
    }
    const model = descriptor.model || endpoint.models.find((m) => m.enabled)?.id || cfg.defaultModel;
    if (!model) {
      return { ok: false, error: '未选择可用模型。' };
    }

    const estBefore = Math.round(history.reduce((s, m) => s + (m.content?.length ?? 0), 0) / 3.2);
    const keepTail = Math.min(2, history.length - 1);
    const toSummarize = history.slice(0, history.length - keepTail);
    let summaryText: string;
    try {
      summaryText = await summarizeHistoryForCompaction({
        beforeSend: guarded ? workerGuard(this.getConfig, endpoint, model) : undefined,
        endpoint,
        model,
        messages: toSummarize,
        signal: AbortSignal.timeout(45_000)
      });
    } catch (error) {
      if (error instanceof WorkerAuthorizationError) return { ok: false, error: error.message };
      throw error;
    }
    const estAfter = Math.round(summaryText.length / 3.2);
    this.emit({
      type: 'compacted',
      paneId,
      summaryText,
      compactedCount: toSummarize.length,
      estimatedBefore: estBefore,
      estimatedAfter: estAfter
    });
    return { ok: true, summaryText, compactedCount: toSummarize.length };
  }

  resolveApproval(paneId: string, requestId: string, decision: ApprovalDecision): void {
    this.panes.get(paneId)?.runner.resolveApproval(paneId, requestId, decision);
  }

  async humanForward(opts: {
    fromHandle: string;
    targetPaneId: string;
    content: string;
    autoRun: boolean;
  }): Promise<void> {
    const target = this.panes.get(opts.targetPaneId);
    if (!target) throw new Error('Target pane not found.');

    const busMsg: CollabBusMessage = {
      id: `bus-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      fromHandle: opts.fromHandle,
      toHandle: target.descriptor.handle,
      content: opts.content,
      relayDepth: 0,
      autoTriggered: opts.autoRun,
      createdAt: Date.now()
    };
    this.busLog.push(busMsg);
    this.emit({ type: 'bus_message', conversationId: target.conversationId, message: busMsg });

    const formatted = `[Forwarded from @${opts.fromHandle}]\n${opts.content}`;
    const chatMsg: ChatMessage = {
      id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      role: 'user',
      content: formatted,
      createdAt: Date.now(),
      fromPaneHandle: opts.fromHandle,
      relayDepth: 0
    };

    this.emit({
      type: 'pane_incoming',
      conversationId: target.conversationId,
      paneId: target.descriptor.id,
      message: chatMsg,
      autoRun: opts.autoRun
    });

    if (opts.autoRun) {
      const nextHistory: LlmMessage[] = [...target.history, { role: 'user', content: formatted }];
      void this.runPane(
        target.descriptor.id,
        target.descriptor,
        nextHistory,
        0,
        chatMsg.id,
        target.conversationId,
        target.descriptor.approvalMode
      );
    }
  }

  private createRunner(forConversationId: string | null): AgentRunner {
    return new AgentRunner(
      this.getConfig,
      this.mcpManager,
      this.snapshotStore,
      {
        listPanes: () => this.listPanes(forConversationId),
        recommend: (ctx, request, suggestion) => {
          if (
            !this.suggestions ||
            !forConversationId ||
            forConversationId !== ctx.conversationId ||
            this.listPanes(forConversationId).length !== 1
          )
            return false;
          const conv = this.suggestions.conversation(forConversationId);
          const cfg = this.getConfig();
          if (
            !conv ||
            conv.projectId !== (ctx.projectId ?? null) ||
            conv.panes[0]?.id !== ctx.paneId ||
            !eligible(conv, cfg, request, ctx.userMessageId)
          )
            return false;
          if (suggestion && cfg.ensemble.preferPresets !== false) {
            try {
              suggestion.presetId = matchPreset(
                this.suggestions.presets(conv.projectId),
                conv.projectId,
                request,
                suggestion,
                cfg
              );
            } catch {
              /* A corrupt library must not block the active task. */
            }
          }
          return true;
        },
        memory: (project, name, args, handle, model) => {
          const meta = this.getConversationContextMeta?.(forConversationId);
          if (
            !forConversationId ||
            !this.contextStore ||
            meta?.conversationId !== forConversationId ||
            meta.projectId !== project
          )
            throw Error('Project notes unavailable for this conversation.');
          if (name === 'search_memory') return this.contextStore.search(project, args);
          const added = this.contextStore.propose(project, args, handle, model);
          if (added)
            this.emit({
              type: 'memory_proposed',
              projectId: project,
              conversationId: forConversationId
            });
          return { status: 'pending_human_review', duplicate: !added };
        },
        taskUpdates: (projectId) => {
          if (
            !forConversationId ||
            (this.getConversationContextMeta?.(forConversationId)?.projectId ?? null) !== projectId
          )
            return;
          return this.boards.get(forConversationId)?.pendingUpdates(projectId);
        },
        listTasks: (expectedProject) => {
          if (!forConversationId) return [];
          const projectId = this.getConversationContextMeta?.(forConversationId)?.projectId ?? null;
          if (projectId !== expectedProject) return [];
          return this.listTasks(forConversationId).filter((t) => t.projectId === projectId);
        },
        createTask: (spec, limit, depth) => {
          const bus = this.getConfig().ensemble;
          if (!forConversationId || !bus.busEnabled || depth > bus.maxAutoRelayHops) {
            throw Error(
              'Task delegation requires a conversation and an enabled relay within the hop limit.'
            );
          }
          return this.taskAction(forConversationId, { type: 'create', spec }, limit, depth);
        },
        getSharedBoard: () => this.getSharedBoard(forConversationId),
        updateSharedBoard: (content, mode) => {
          const cur = this.getSharedBoard(forConversationId);
          const next = mode === 'append' && cur.trim() ? `${cur.trimEnd()}\n\n${content}` : content;
          this.setSharedBoard(next, forConversationId);
          return `Shared Board updated (${next.length} chars).`;
        },
        sendToPane: async ({ fromHandle, targetHandle, message, relayDepth, autoTrigger, ceiling }) => {
          const target = this.findPaneByHandle(targetHandle, forConversationId);
          if (!target) {
            const handles = this.listPanes(forConversationId)
              .map((p) => `@${p.handle}`)
              .join(', ');
            throw new Error(`Pane @${targetHandle} not found. Active panes: ${handles}`);
          }

          const cfg = this.getConfig();
          const nextDepth = relayDepth + 1;
          const allowedAuto =
            autoTrigger && cfg.ensemble.busEnabled && nextDepth <= cfg.ensemble.maxAutoRelayHops;
          const blockedByLimit = autoTrigger && !allowedAuto;

          const busMsg: CollabBusMessage = {
            id: `bus-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            fromHandle,
            toHandle: target.descriptor.handle,
            content: message,
            relayDepth: nextDepth,
            autoTriggered: allowedAuto,
            blockedByLimit,
            createdAt: Date.now()
          };
          this.busLog.push(busMsg);
          this.emit({ type: 'bus_message', conversationId: forConversationId, message: busMsg });

          const formatted = `[Message from @${fromHandle} · hop ${nextDepth}/${cfg.ensemble.maxAutoRelayHops}]\n${message}`;
          const chatMsg: ChatMessage = {
            id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            role: 'user',
            content: formatted,
            createdAt: Date.now(),
            fromPaneHandle: fromHandle,
            relayDepth: nextDepth
          };

          this.emit({
            type: 'pane_incoming',
            conversationId: forConversationId,
            paneId: target.descriptor.id,
            message: chatMsg,
            autoRun: allowedAuto
          });

          if (allowedAuto) {
            const queued = Boolean(target.tail);
            const nextHistory: LlmMessage[] = [...target.history, { role: 'user', content: formatted }];
            void this.runPane(
              target.descriptor.id,
              target.descriptor,
              nextHistory,
              nextDepth,
              chatMsg.id,
              forConversationId,
              ceiling
            );
            if (queued) return `Queued message for @${target.descriptor.handle} after its current turn.`;
            return `Delivered message to @${target.descriptor.handle} and triggered execution (hop ${nextDepth}/${cfg.ensemble.maxAutoRelayHops}).`;
          }

          const reason = !cfg.ensemble.busEnabled
            ? 'Ensemble auto-relay bus is paused'
            : `reached max auto-relay hops (${cfg.ensemble.maxAutoRelayHops})`;
          return `Delivered message to @${target.descriptor.handle}'s inbox, paused (${reason}).`;
        },
        readPaneSummary: (targetHandle) => {
          const target = this.findPaneByHandle(targetHandle, forConversationId);
          if (!target) return `Pane @${targetHandle} not found.`;
          const status = target.runner.isRunning ? 'RUNNING' : 'IDLE';
          const text = target.lastAssistantText
            ? target.lastAssistantText.slice(-3000)
            : '(No assistant response yet)';
          return `Pane @${target.descriptor.handle} [${status}] (${target.descriptor.model}):\n${text}`;
        }
      },
      (event) => {
        if (event.type === 'run_end') {
          const pane = this.panes.get(event.paneId);
          if (pane?.task && pane.conversationId === forConversationId) {
            Object.assign(pane.task.result, {
              messageId: event.messageId,
              error: event.error,
              aborted: event.aborted,
              files: event.changedFiles?.map((f) => f.relPath)
            });
          }
        }
        this.emit(event);
      },
      this.getCatalog,
      this.onUsageRecord,
      this.onAutoBindProjectForWrite &&
        ((id) => {
          const result = this.onAutoBindProjectForWrite?.(id) ?? null;
          if (id && result) {
            const projectId = this.getConversationContextMeta?.(id)?.projectId;
            if (projectId) {
              this.boards.get(id)?.bindFirstProject(projectId);
              return { ...result, projectId };
            }
          }
          return result;
        })
    );
  }

  private findPaneByHandle(handle: string, conversationId?: string | null): ManagedPane | undefined {
    const clean = handle.trim().replace(/^@/, '').toLowerCase();
    for (const pane of this.panes.values()) {
      if (
        (conversationId === undefined || pane.conversationId === conversationId) &&
        pane.descriptor.handle.toLowerCase() === clean
      ) {
        return pane;
      }
    }
    return undefined;
  }
}
