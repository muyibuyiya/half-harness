import { computerTasks, computerTool } from './computerTask';
import { askUserTool, type QuestionSet } from '../../shared/questions';
import crypto from 'node:crypto';
import path from 'node:path';
import { parseSuggestion,proposalTool } from '../../shared/ensembleSuggestions';
import type {EnsembleSuggestion} from './types';
import { taskSummary, taskResult, type TaskDelivery } from './taskUpdates';
import { availableModels, capabilities, contextUsage } from './agentInspection';
import type { ModelCatalog } from './catalog';
import { cliSessionStore } from './cliSessionStore';
import type { McpManager } from './mcp';
import { resolveContextWindow } from '../../shared/contextWindow';
import { allowedModel, validWorkerPool, workerLimit } from '../../shared/team';
import type { RunInstruction } from '../../shared/types';
import { evaluateToolPolicy, leastAuthority } from './policy';
import { buildSystemPrompt, DEFAULT_PROMPT_PROFILES } from './prompts';
import {
  buildCompactionTranscript,
  findSafeTailStartIndex,
  offloadOldImages,
  pruneOversizedToolResults
} from './compaction';
import { InferenceRun, singleInference } from './runtimeHost';
import { scheduler } from './scheduler';
import { MAX_STEPS } from './runtimeProtocol';
import { ledger } from './runtimeLedger';
import { clampEffortToProfile, inferReasoningProfile } from './reasoning';
import type { SnapshotStore } from './snapshots';
import { runHeadlessSubagent, runResearchSubagent } from './subagent';
import { toolRegistry } from './toolRegistry';
import {
  BUILTIN_TOOLS,
  COLLAB_TOOLS,
  executeBuiltinOrMcpTool,
  checkWorktreePath,
  expandFileMentions,
  ORCHESTRATOR_TOOLS,
  taskToolsFor,
  MEMORY_TOOLS,
  previewToolAction
} from './tools';
import type {
  AgentEvent,
  AgentTask,
  TaskSpec,
  ApiEndpointConfig,
  ApiProtocol,
  ApprovalDecision,
  ApprovalMode,
  ExecutionMode,
  FileChangeItem,
  HarnessConfig,
  ImageAttachment,
  LlmMessage,
  PaneDescriptor,
  PaneRole,
  ReasoningEffort,
  ToolCallRecord,
  ToolDefinition,
  UsageRecord
} from './types';

function makeToolThumbnails(images: ImageAttachment[]): ImageAttachment[] {
  const limited = images.slice(0, 4);
  let nativeImage: typeof import('electron').nativeImage | null = null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    nativeImage = require('electron')?.nativeImage ?? null;
  } catch {
    nativeImage = null;
  }
  return limited.map((img) => {
    if (!nativeImage || !img.dataUrl?.startsWith('data:image/')) return img;
    try {
      const parsed = nativeImage.createFromDataURL(img.dataUrl);
      if (parsed.isEmpty()) return img;
      const { width } = parsed.getSize();
      if (width <= 480 && img.dataUrl.length <= 60_000) return img;
      const resized = width > 480 ? parsed.resize({ width: 480, quality: 'good' }) : parsed;
      const jpegBuf = resized.toJPEG(78);
      return {
        ...img,
        mimeType: 'image/jpeg',
        dataUrl: `data:image/jpeg;base64,${jpegBuf.toString('base64')}`
      };
    } catch {
      return img;
    }
  });
}

import {
  computeCompactionThreshold,
  estimateMessagesTokens,
  estimateTextTokens,
  estimateToolsTokens,
  projectContextOccupancy
} from '../../shared/tokenEstimate';

export class WorkerAuthorizationError extends Error {
  constructor() {
    super('临时席位的模型授权或端点已变更，请检查协奏模型池。');
  }
}

export function workerGuard(getConfig: () => HarnessConfig, endpoint: ApiEndpointConfig, model: string) {
  const { id, protocol, baseUrl } = endpoint;
  return () => {
    const current = getConfig();
    const live = current.endpoints.find(e => e.id === id);
    if (!live || live.protocol !== protocol || live.baseUrl !== baseUrl || !allowedModel(current, id, model))
      throw new WorkerAuthorizationError();
  };
}

export async function summarizeHistoryForCompaction(opts: {
  beforeSend?: () => void;
  endpoint: ApiEndpointConfig;
  model: string;
  messages: LlmMessage[];
  signal: AbortSignal;
}): Promise<string> {
  const transcript = buildCompactionTranscript(opts.messages, 48_000);

  const systemPrompt =
    'You are a context compaction assistant. Summarize the prior conversation concisely in Markdown so an engineering coding agent can continue seamlessly without losing any critical facts.';
  const userPrompt = [
    'Summarize the conversation above into structured sections:',
    '1. User Goals & Requirements',
    '2. Key Decisions & Constraints',
    '3. Modified / Inspected Files & Concrete Technical State',
    '4. Pending Tasks / Next Steps',
    '',
    'Conversation transcript:',
    transcript
  ].join('\n');

  try {
    const turn = await singleInference({
      beforeSend: opts.beforeSend,
      endpoint: opts.endpoint,
      model: opts.model,
      reasoningEffort: 'off',
      systemPrompt,
      messages: [{ role: 'user', content: userPrompt }],
      tools: [],
      onTextDelta: () => undefined,
      signal: opts.signal
    });
    if (turn.text.trim()) return turn.text.trim();
  } catch (error) {
    if (error instanceof WorkerAuthorizationError) throw error;
    // Graceful local summary fallback if API call fails
  }

  const fallbackLines = opts.messages
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .slice(-12)
    .map((m) => `- **${m.role === 'user' ? '用户' : '助手'}**: ${m.content.replace(/\s+/g, ' ').slice(0, 200)}`);
  return `### 上下文压缩摘要（本地回退）\n${fallbackLines.join('\n')}`;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Command-boundary-aware high-risk command matcher.
 * Avoids false positives like PowerShell `Format-List` / `Format-Table` matching disk `format c:`.
 */
export function matchDenyPattern(cmdStr: string, patterns: string[]): string | null {
  const normalized = cmdStr.trim();
  if (!normalized || !patterns.length) return null;

  // Strip quoted strings when checking standalone dangerous commands so echo/regex args don't trigger
  const unquoted = normalized
    .replace(/"(?:\\.|[^"\\])*"/g, '""')
    .replace(/'(?:''|[^'])*'/g, "''");

  for (const rawPat of patterns) {
    const pat = rawPat.trim();
    if (!pat) continue;
    const patLower = pat.toLowerCase();

    // Special handling for legacy `format` / `format ` rules:
    // Only flag actual disk formatting commands (e.g. `format c:`, `format.com d:`, `format /fs:ntfs`)
    if (patLower === 'format') {
      if (/(?:^|[;&|\r\n]\s*)format(?:\.com|\.exe)?\s+(?:[a-z]:|\/[a-z])/i.test(unquoted)) {
        return rawPat;
      }
      continue;
    }

    // Multi-token patterns (e.g. `rm -rf`, `del /s /q`, `Remove-Item -Recurse -Force`, `format c:`)
    if (/\s/.test(pat)) {
      const tokens = pat.split(/\s+/).map(escapeRegex).join('\\s+');
      const re = new RegExp(`(?:^|[;&|\\r\\n\\s(])${tokens}(?:$|[;&|\\r\\n\\s)/\\\\])`, 'i');
      if (re.test(unquoted)) return rawPat;
      continue;
    }

    // Single-token command (e.g. `shutdown`, `diskpart`, `mkfs`):
    // Must appear as a standalone command token, NOT inside a hyphenated cmdlet (like Format-List) or flag (--format)
    const escaped = escapeRegex(pat);
    const re = new RegExp(
      `(?:^|[;&|\\r\\n]\\s*)(?:[a-z]:\\\\[^\\s]*\\\\)?${escaped}(?:\\.exe|\\.com|\\.bat|\\.cmd)?(?:$|\\s|[;&|\\r\\n])`,
      'i'
    );
    if (re.test(unquoted)) return rawPat;
  }

  return null;
}



function countDiffStats(diff: string): { additions: number; deletions: number } {
  let additions = 0;
  let deletions = 0;
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++') || line.startsWith('---')) continue;
    if (line.startsWith('+')) additions++;
    else if (line.startsWith('-')) deletions++;
  }
  return { additions, deletions };
}

export interface PaneRunContext {
  localComputer?: boolean;
  questions?: import('./questions').QuestionBroker;
  paneId: string;
  handle: string;
  endpointId: string | null;
  protocol: ApiProtocol;
  model: string;
  reasoningEffort: ReasoningEffort;
  contextWindowOverride?: number;
  approvalMode: ApprovalMode;
  executionMode?: ExecutionMode;
  delegationLimit?: ApprovalMode;
  unattended?: boolean;
  temporary?:boolean;
  canInvite?:()=>boolean;
  taskId?:string;
  checkStart?:()=>void;
  onInstructions?: (assistant: string, items: LlmMessage[]) => void;
  promptProfileId: string;
  role: PaneRole;
  relayDepth: number;
  userMessageId?: string;
  projectId?: string | null;
  projectName?: string;
  projectNotes?: string;
  workspaceId?: string;
  workspaceDir?: string;
  extraDirectories?: string[];
  conversationId?: string | null;
}

export interface CollabCallbacks {
  recommend?:(ctx:PaneRunContext,request:string,suggestion?:EnsembleSuggestion)=>boolean;
  memory?: (project: string, name: 'search_memory' | 'propose_memory', args: Record<string,unknown>, handle: string, model: string) => unknown;
  listTasks?: (projectId: string | null) => AgentTask[];
  taskUpdates?: (projectId: string | null) => TaskDelivery | undefined;
  createTask?: (spec: TaskSpec, limit: ApprovalMode, depth: number) => string;
  listPanes: () => PaneDescriptor[];
  getSharedBoard: () => string;
  updateSharedBoard: (content: string, mode: 'replace' | 'append') => string;
  sendToPane: (opts: {
    fromPaneId: string;
    fromHandle: string;
    targetHandle: string;
    message: string;
    relayDepth: number;
    autoTrigger: boolean;
    ceiling: ApprovalMode;
  }) => Promise<string>;
  readPaneSummary: (targetHandle: string) => string;
}

export class AgentRunner {
  private abortController: AbortController | null = null;
  private pendingApprovals = new Map<string, (decision: ApprovalDecision) => void>();
  private approvalDirectory?: string;
  private sessionAutoApproved = new Set<string>();
  get currentRunId(){return this.isRunning ? this.activeRun?.id : undefined}
  private instructions?: Map<string, RunInstruction>;

  instruct(input: RunInstruction): boolean {
    const pending = this.instructions;
    if (!pending || this.abortController?.signal.aborted || !input.id ||
        input.run !== this.currentRunId || input.cid !== this.activeConversationId) return false;
    if (/^(remote-)?answer-/.test(input.id)) return false;
    if (input.text === undefined) return pending.delete(input.id);
    if (pending.size >= 20 || pending.has(input.id) ||
        (!input.text.trim() && !input.images?.length)) return false;
    pending.set(input.id, input);
    return true;
  }

  private activeRun?: { id: string; sequence: number; taskId?: string };
  private activeConversationId: string | null = null;
  public isRunning = false;

  constructor(
    private getConfig: () => HarnessConfig,
    private mcpManager: McpManager,
    private snapshotStore: SnapshotStore,
    private collab: CollabCallbacks,
    private rawEmit: (event: AgentEvent) => void,
    private getCatalog?: () => ModelCatalog | undefined,
    private onUsageRecord?: (record: UsageRecord) => void,
    private onAutoBindProjectForWrite?: (conversationId: string | null) => {
      workspaceDir: string;
      projectId?:string;
    } | null
  ) {}

  private emit(event: AgentEvent): void {
    const convId = this.activeConversationId;
    if (this.activeRun) {
      const { id, taskId } = this.activeRun;
      const sequence = ++this.activeRun.sequence;
      event = {
        ...event,
        stamp: {
          runId: id,
          taskId,
          sequence,
          runtimeId: ledger.id,
          eventId: id + '/' + sequence,
          timestamp: Date.now()
        }
      };
      ledger.event(id, event);
    }
    if (convId && 'paneId' in event && event.conversationId === undefined) {
      this.rawEmit({ ...event, conversationId: convId } as AgentEvent);
      return;
    }
    this.rawEmit(event);
  }

  resetSessionApprovals(): void {
    this.sessionAutoApproved.clear();
  }

  abort(): void {
    this.abortController?.abort();
    for (const [id, resolve] of this.pendingApprovals) {
      resolve('reject');
      this.pendingApprovals.delete(id);
    }
  }

  resolveApproval(paneId: string, requestId: string, decision: ApprovalDecision): void {
    const resolver = this.pendingApprovals.get(requestId);
    if (resolver) {
      this.pendingApprovals.delete(requestId);
      resolver(decision);
      this.emit({ type: 'approval_resolved', paneId, requestId, decision });
    }
  }

  async run(ctx: PaneRunContext, history: LlmMessage[]): Promise<string> {
    if (this.abortController) throw new Error('Agent runner is already active');
    this.activeConversationId = ctx.conversationId ?? null;

    const config = this.getConfig();
    // Pin workspace directory to this conversation's own project so concurrent background chats never cross-contaminate
    let pinnedWorkspaceDir = ctx.workspaceDir !== undefined ? ctx.workspaceDir : config.workspaceDir;

    if (this.approvalDirectory !== pinnedWorkspaceDir) {
      this.resetSessionApprovals();
      this.approvalDirectory = pinnedWorkspaceDir;
    }
    const endpoint =
      config.endpoints.find((e) => e.id === ctx.endpointId && e.enabled) ??
      config.endpoints.find((e) => e.id === config.defaultEndpointId && e.enabled) ??
      config.endpoints.find((e) => e.enabled && (e.protocol === 'local-cli' || e.apiKey.trim()));

    const runId = crypto.randomUUID();
    this.activeRun = { id: runId, sequence: 0, taskId: ctx.taskId };
    let messageId = crypto.randomUUID();

    if (!endpoint || (ctx.temporary && endpoint.id !== ctx.endpointId)) {
      this.emit({
        type: 'run_start',
        paneId: ctx.paneId,
        runId,
        messageId,
        endpointId: '',
        protocol: ctx.protocol,
        model: ctx.model || '(未配置)',
        reasoningEffort: 'off'
      });
      this.emit({
        type: 'run_end',
        paneId: ctx.paneId,
        runId,
        messageId,
        error: '尚未配置可用的 API 提供商。请在「设置 → 模型与 API」中添加提供商并启用模型。'
      });
      return '';
    }

    const enabledModels = endpoint.models.filter((m) => m.enabled);
    const activeModel = ctx.model || enabledModels[0]?.id || config.defaultModel;
    if (!activeModel) {
      this.emit({
        type: 'run_start',
        paneId: ctx.paneId,
        runId,
        messageId,
        endpointId: endpoint.id,
        protocol: endpoint.protocol,
        model: '(未选择模型)',
        reasoningEffort: 'off'
      });
      this.emit({
        type: 'run_end',
        paneId: ctx.paneId,
        runId,
        messageId,
        error: `提供商「${endpoint.name}」尚未启用任何模型，请点击编辑添加或勾选模型。`
      });
      return '';
    }

    const beforeSend = ctx.temporary ? workerGuard(this.getConfig, endpoint, activeModel) : undefined;
    const modelMeta = endpoint.models.find((m) => m.id === activeModel);
    const reasoningProfile =
      modelMeta?.reasoningProfile ?? inferReasoningProfile(activeModel, endpoint.protocol);
    const effectiveEffort = clampEffortToProfile(ctx.reasoningEffort, reasoningProfile);

    const promptProfile =
      config.promptProfiles.find((p) => p.id === ctx.promptProfileId) ??
      config.promptProfiles.find((p) => p.id === config.activePromptProfileId) ??
      config.promptProfiles[0] ??
      DEFAULT_PROMPT_PROFILES[0];

    const startedAt = Date.now();
    this.abortController = new AbortController();
    this.isRunning = true;
    const signal = this.abortController.signal;
    const inference = new InferenceRun(runId, () => {
      ledger.interrupt(runId);
      this.resetSessionApprovals();
      this.abort();
    });
    const priority = ctx.unattended ? 3 : ctx.relayDepth > 0 ? 2 : ctx.taskId ? 1 : 0;
    let release: (() => void) | undefined;
    const pending = new Map<string, RunInstruction>();
    if (endpoint.protocol !== 'local-cli' && !ctx.temporary && !ctx.unattended)
      this.instructions = pending;
    const broker = this.instructions && ctx.conversationId ? ctx.questions : undefined;
    const outstanding = new Map<string, { set: QuestionSet; done: Promise<void> }>();
    const reportQuestions = () => this.emit({ type: 'questions', paneId: ctx.paneId,
      questions: [...outstanding.values()].map(item => item.set) });
    const clearQuestions = () => broker?.cancel(runId);
    signal.addEventListener('abort', clearQuestions, { once: true });
    const acquire = () => scheduler.acquire({
      type: 'agent', automation: ctx.unattended,
      group: ctx.relayDepth > 0 ? ctx.conversationId ?? 'draft' : undefined
    }, signal, priority);
    class DecisionResumeError extends Error {}
    const waitForAnswer = async (done: Promise<unknown>) => {
      // Waiting on a person must not consume an agent slot.
      release?.();
      release = undefined;
      await done;
      signal.throwIfAborted();
      this.emit({ type: 'focus', paneId: ctx.paneId, focus: '等待执行名额' });
      try {
        release = await acquire();
        signal.throwIfAborted();
        ctx.checkStart?.();
      } catch (error) {
        throw new DecisionResumeError(error instanceof Error ? error.message : String(error));
      }
    };
    ledger.begin(runId, ctx);

    this.emit({
      type: 'run_start',
      paneId: ctx.paneId,
      runId,
      messageId,
      endpointId: endpoint.id,
      protocol: endpoint.protocol,
      model: activeModel,
      reasoningEffort: effectiveEffort
    });

    let lastAssistantText = '';
    let totalInputTokens = 0;
    let totalOutputTokens = 0;
    let reportedSteps = 0;
    let totalCachedInputTokens = 0;
    let totalCacheWriteTokens = 0;
    let hasReportedCache = false;
    let hasReportedCacheWrite = false;
    let totalSteps = 0;
    let firstTokenAt: number | null = null;
    let reasoningFirstAt: number | null = null;
    let reasoningLastAt: number | null = null;
    let lastToolSig = '';
    let identicalToolRepeats = 0;
    let loopGuardAborted = false;
    const changedFilesMap = new Map<string, FileChangeItem>();
    const snapshotTurnTag = ctx.userMessageId || messageId;

    const hookContext = () => ({
      runId,
      paneId: ctx.paneId,
      paneHandle: ctx.handle,
      conversationId: ctx.conversationId,
      workspaceDir: pinnedWorkspaceDir,
      turnMessageId: snapshotTurnTag
    });
    const reportNotes = (notes: string[]) => {
      if (notes.length)
        this.emit({
          type: 'artifact',
          paneId: ctx.paneId,
          title: 'Plugin hooks',
          kind: 'output',
          content: notes.join('\n')
        });
    };
    const runCommandHook = async (name: 'after_file_edit' | 'after_turn', command: string) => {
      const hook: ToolCallRecord = {
        id: crypto.randomUUID(),
        name: 'hook:' + name,
        args: { command },
        status: 'running',
        risk: 'exec',
        startedAt: Date.now()
      };
      this.emit({ type: 'tool_start', paneId: ctx.paneId, messageId, toolCall: { ...hook } });
      try {
        const result = await executeBuiltinOrMcpTool({
          workspaceDir: pinnedWorkspaceDir,
          paneHandle: ctx.handle,
          mcpManager: this.mcpManager,
          snapshotStore: this.snapshotStore,
          onSnapshotsChanged: () => undefined,
          name: 'run_command',
          args: { command, timeout_ms: name === 'after_turn' ? 30_000 : 20_000 },
          signal
        });
        hook.commandResult = result.commandResult;
        hook.status = result.commandResult?.exitCode === 0 ? 'done' : 'error';
        hook.result = result.output;
      } catch (error) {
        hook.status = 'error';
        hook.result = error instanceof Error ? error.message : String(error);
      }
      hook.finishedAt = Date.now();
      this.emit({ type: 'tool_update', paneId: ctx.paneId, messageId, toolCall: hook });
      return hook;
    };
    let finalized = false;
    let verificationError: string | undefined;
    const finishHooks = async (error?: string) => {
      if (finalized || !release) return;
      finalized = true;
      if (
        !signal.aborted &&
        changedFilesMap.size &&
        pinnedWorkspaceDir &&
        config.hooks?.enabled &&
        config.hooks.afterTurnCommand?.trim()
      ) {
        const result = await runCommandHook('after_turn', config.hooks.afterTurnCommand.trim());
        if (result.status === 'error') verificationError = 'after_turn: ' + result.result;
      }
      const hooks = await toolRegistry.runHooks('afterTurn', {
        ...hookContext(),
        aborted: signal.aborted,
        error: error ?? verificationError,
        changedFiles: Array.from(changedFilesMap.keys())
      });
      reportNotes(hooks.notes);
    };

    try {
      this.emit({ type: 'focus', paneId: ctx.paneId, focus: '等待执行名额' });
      release = await acquire();
      signal.throwIfAborted();
      ctx.checkStart?.();
      beforeSend?.();
      const mcpTools = this.mcpManager.getTools();
      const pluginTools = toolRegistry.getDefinitions();
      const request=history.at(-1)?.role==='user'?history.at(-1)!.content:'';
      let proposed=false;
      const offer = !ctx.temporary && !ctx.taskId && !ctx.unattended && !ctx.relayDepth && !!ctx.userMessageId &&
        endpoint.protocol!=='local-cli' && this.collab.recommend?.(ctx,request);
      let allowComputer = !!(computerTasks.host && ctx.localComputer && ctx.conversationId &&
        !ctx.temporary && !ctx.taskId && !ctx.unattended && !ctx.relayDepth && ctx.executionMode === 'execute' &&
        ctx.approvalMode !== 'read-only' && ctx.delegationLimit !== 'read-only' && endpoint.protocol !== 'local-cli');
      const collabTools = [
        ...(allowComputer ? [computerTool] : []),
        ...(offer?[proposalTool]:[]),
        ...COLLAB_TOOLS,
        ...(broker ? [askUserTool] : []),
        ...(ctx.projectId && ctx.conversationId && !ctx.unattended && endpoint.protocol !== 'local-cli' &&
            promptProfile.includeWorkspaceRules && this.collab.memory ? MEMORY_TOOLS : []),
        ...(this.collab.listTasks && ctx.conversationId
          ? taskToolsFor(ctx.role === 'orchestrator' && config.orchestrator.enabled && ctx.executionMode !== 'plan')
          : []),
        ...(ctx.role === 'orchestrator' && config.orchestrator.enabled ? ORCHESTRATOR_TOOLS : [])
      ];
      const allTools: ToolDefinition[] = [...BUILTIN_TOOLS, ...pluginTools, ...collabTools, ...mcpTools];
      const toolMap = new Map(allTools.map((t) => [t.name, t]));

      const makeBasePrompt = () => buildSystemPrompt({
        profile: promptProfile,
        workspaceDir: pinnedWorkspaceDir,
        defaultScratchDir: config.defaultScratchDir,
        approvalMode: ctx.approvalMode,
        executionMode: ctx.executionMode ?? 'execute',
        paneHandle: ctx.handle,
        paneRole: ctx.role,
        peers: this.collab.listPanes(),
        sharedBoard: this.collab.getSharedBoard(),
        ensemble: config.ensemble,
        orchestrator: config.orchestrator,
        tools: allTools,
        activeModel,
        providerName: endpoint.name,
        protocol: endpoint.protocol,
        reasoningEffort: effectiveEffort,
        extraDirectories: ctx.extraDirectories,
        projectNotes: ctx.projectNotes,
        isolated: !!ctx.workspaceId
      });

      let basePrompt = makeBasePrompt();
      let segmentStart = 0;
      let workingMessages: LlmMessage[] = history.map((m, idx) =>
        idx === history.length - 1 && m.role === 'user'
          ? { ...m, content: expandFileMentions(pinnedWorkspaceDir, m.content, !!ctx.workspaceId) }
          : { ...m }
      );

      // Compaction 2.0 (DSH-inspired two-stage compaction: Pruner + Image Offload -> Safe-Boundary LLM Summary)
      const catalogMeta = this.getCatalog?.()?.lookup(activeModel, endpoint.protocol);
      const sessionOverride =
        typeof ctx.contextWindowOverride === 'number' && ctx.contextWindowOverride > 0
          ? ctx.contextWindowOverride
          : undefined;
      const contextWindow = resolveContextWindow({
        sessionOverride,
        modelContextWindow: modelMeta?.contextWindow,
        catalogContextWindow: catalogMeta?.contextWindow,
        modelId: activeModel
      });
      const compactionThreshold = computeCompactionThreshold(contextWindow);
      let anchorInputTokens: number | null = null;
      let anchorSurfaceTokens: number | null = null;
      const estimateCurrentSurfaceTokens = () =>
        estimateMessagesTokens(workingMessages) +
        estimateTextTokens(basePrompt) +
        estimateToolsTokens(allTools);
      const getProjectedContextTokens = () =>
        projectContextOccupancy({
          currentSurfaceTokens: estimateCurrentSurfaceTokens(),
          anchorInputTokens,
          anchorSurfaceTokens
        });
      let messagesReplaced = false;
      const runAutoCompactionIfNeeded = async (inLoop: boolean) => {
        if (endpoint.protocol === 'local-cli') return;
        const estBefore = getProjectedContextTokens();
        if (estBefore <= compactionThreshold || workingMessages.length <= 6) return;

        // Stage 1: Zero-cost lossless pruning of oversized older tool outputs + image offload
        const pruned = pruneOversizedToolResults(workingMessages, {
          keepRecentMessages: inLoop ? 6 : 8,
          maxToolChars: 1200
        });
        const offloaded = offloadOldImages(pruned.messages, 6);
        if (pruned.prunedCount > 0 || offloaded.offloadedCount > 0) {
          workingMessages = offloaded.messages;
          if (inLoop) messagesReplaced = true;
          const estAfterPrune = getProjectedContextTokens();
          if (estAfterPrune <= Math.floor(compactionThreshold * 0.92)) {
            this.emit({
              type: 'focus',
              paneId: ctx.paneId,
              focus: `已自动精简早期工具输出与图片，释放上下文空间…`
            });
            if (inLoop) {
              this.emit({
                type: 'compacted',
                paneId: ctx.paneId,
                messageId,
                stepIndex: totalSteps,
                stage: 'prune',
                inLoop: true,
                summaryText: '',
                compactedCount: pruned.prunedCount + offloaded.offloadedCount,
                estimatedBefore: estBefore,
                estimatedAfter: estAfterPrune
              });
            }
            return;
          }
        }

        // Stage 2: Safe-boundary token-ratio LLM summary
        const targetTailTokens = Math.max(4000, Math.floor(contextWindow * 0.2));
        const splitIdx = findSafeTailStartIndex(
          workingMessages,
          targetTailTokens,
          estimateMessagesTokens,
          4
        );
        if (splitIdx <= 0) return;

        this.emit({
          type: 'focus',
          paneId: ctx.paneId,
          focus: `上下文已达 ${Math.round((estBefore / contextWindow) * 100)}%，正在自动压缩早期历史…`
        });
        const toSummarize = workingMessages.slice(0, splitIdx);
        const tail = workingMessages.slice(splitIdx);
        const summaryText = await summarizeHistoryForCompaction({
          beforeSend,
          endpoint,
          model: activeModel,
          messages: toSummarize,
          signal
        });
        workingMessages = [
          {
            role: 'user',
            content: `[Auto-Compacted Earlier Context (${toSummarize.length} messages)]\n${summaryText}`
          },
          ...tail
        ];
        if (inLoop) messagesReplaced = true;
        const estAfter = getProjectedContextTokens();
        this.emit({
          type: 'compacted',
          paneId: ctx.paneId,
          messageId,
          stepIndex: totalSteps,
          stage: 'summary',
          inLoop,
          summaryText,
          compactedCount: toSummarize.length,
          estimatedBefore: estBefore,
          estimatedAfter: estAfter
        });
      };

      const needsAutoCompaction = () =>
        endpoint.protocol !== 'local-cli' &&
        workingMessages.length > 6 &&
        getProjectedContextTokens() > compactionThreshold;

      if (needsAutoCompaction()) {
        await runAutoCompactionIfNeeded(false);
      }
      let systemPrompt = basePrompt;
      const inspect = (name: string, args: Record<string, unknown>) => {
        const live = this.getConfig();
        switch (name) {
          case 'search_memory':
          case 'propose_memory': {
            const current = live.promptProfiles.find(p => p.id === promptProfile.id)
              ?? DEFAULT_PROMPT_PROFILES.find(p => p.id === promptProfile.id);
            if (!ctx.projectId || !ctx.conversationId || ctx.unattended || !this.collab.memory ||
                !promptProfile.includeWorkspaceRules || !current?.includeWorkspaceRules)
              throw Error('Project notes unavailable.');
            return this.collab.memory(ctx.projectId, name, args, ctx.handle, activeModel);
          }
          case 'get_capabilities':
            return capabilities(ctx, live, allTools, this.collab.listPanes().length, activeModel, !!pinnedWorkspaceDir);
          case 'list_available_models':
            if (ctx.role !== 'orchestrator' || !live.orchestrator.enabled) {
              throw Error('Model discovery requires an enabled orchestrator.');
            }
            return availableModels(live, args.offset, this.getCatalog?.());
          case 'get_context_usage':
            return contextUsage(
              estimateMessagesTokens(workingMessages), systemPrompt, allTools, contextWindow,
              sessionOverride
                ? 'session-override'
                : modelMeta?.contextWindow
                  ? 'configured'
                  : catalogMeta?.contextWindow
                    ? 'catalog'
                    : 'fallback',
              activeModel, reportedSteps ? { inputTokens: totalInputTokens, outputTokens: totalOutputTokens, reportedSteps } : null
            );
        }
      };
      signal.throwIfAborted();
      // P2: Capture a persistent workspace checkpoint before any tool / CLI modifies files
      if (pinnedWorkspaceDir) {
        this.snapshotStore.captureTurnCheckpoint({
          running: true,
          workspaceDir: pinnedWorkspaceDir,
          conversationId: ctx.conversationId,
          turnMessageId: snapshotTurnTag,
          paneHandle: ctx.handle
        });
      }

      const cliResumeId =
        endpoint.protocol === 'local-cli'
          ? cliSessionStore.get(
              ctx.conversationId,
              ctx.paneId,
              ctx.workspaceId ? endpoint.id + '/' + ctx.workspaceId : endpoint.id
            )
          : undefined;

      const effectiveMaxSteps =
        config.maxStepsPerTurn === 0
          ? 10_000
          : Math.max(10, config.maxStepsPerTurn ?? MAX_STEPS);
      const promptCacheKey = ctx.conversationId
        ? `hh:${ctx.conversationId}:${ctx.paneId}`
        : `hh:draft:${ctx.paneId}`;
      let pausedAtStepLimit = false;
      const planTracker: { state: { total: number; done: number; lastUpdatedStep: number } | null } = {
        state: null
      };

      for (let step = 0; step < effectiveMaxSteps; step++) {
        if (signal.aborted || loopGuardAborted) break;
        if (step > 0 && needsAutoCompaction()) {
          await runAutoCompactionIfNeeded(true);
        }
        beforeSend?.();
        // Never insert user content between a tool call and its results. Split the
        // visible answer, retaining one run, step budget, usage and checkpoint.
        if (pending.size) {
          const batch = [...pending.values()];
          if (batch.some(i => /^(remote-)?answer-/.test(i.id))) ctx.checkStart?.();
          pending.clear();
          if (batch.some(i => i.id.startsWith('remote-'))) {
            allowComputer = false;
            ctx.approvalMode = leastAuthority(ctx.approvalMode, ctx.delegationLimit ?? 'ask', 'ask');
            ctx.delegationLimit = ctx.approvalMode;
            this.resetSessionApprovals();
            basePrompt = makeBasePrompt();
          }
          const items = batch.map(i => ({
            id: i.id, instructionFor: snapshotTurnTag, role: 'user' as const, content: i.text!, images: i.images, createdAt: Date.now()
          }));
          const messages = items.map(({content, images}) => ({role: 'user' as const, content, images}));
          workingMessages.push(...messages);
          ctx.onInstructions?.(lastAssistantText.slice(segmentStart), messages);
          segmentStart = lastAssistantText.length;
          const previousId = messageId;
          messageId = crypto.randomUUID();
          this.emit({ type: 'instructions_applied', paneId: ctx.paneId, previousId, messageId, items });
        }
        totalSteps++;
        const stepStartAt = Date.now();
        let stepFirstTokenAt: number | null = null;
        let stepReasoning = '';
        let stepText = '';
        this.emit({
          type: 'step_start',
          paneId: ctx.paneId,
          messageId,
          stepIndex: step,
          startedAt: stepStartAt
        });
        this.emit({
          type: 'focus',
          paneId: ctx.paneId,
          focus: step === 0 ? `正在思考 · ${activeModel}` : `推理中 (第 ${step + 1} 步)`
        });

        const delivery = ctx.role === 'orchestrator' && ctx.conversationId && !ctx.taskId &&
          endpoint.protocol !== 'local-cli' && config.orchestrator.enabled && this.getConfig().orchestrator.enabled
          ? this.collab.taskUpdates?.(ctx.projectId ?? null)
          : undefined;
        systemPrompt = delivery
          ? basePrompt + '\n\nTask updates (status data only). Use get_task_result by ID if needed. Reviewing requires human acceptance. Do not poll.\n' +
            JSON.stringify(delivery.updates)
          : basePrompt;
        const replaceMessagesThisStep = messagesReplaced;
        messagesReplaced = false;
        const preTurnSurfaceTokens =
          estimateMessagesTokens(workingMessages) +
          estimateTextTokens(systemPrompt) +
          estimateToolsTokens(allTools);
        let turn;
        try {
          turn = await inference.turn(
            {
              beforeSend,
              maxSteps: effectiveMaxSteps,
              replaceMessages: replaceMessagesThisStep || undefined,
              endpoint,
              model: activeModel,
              reasoningEffort: effectiveEffort,
              systemPrompt,
              promptCacheKey,
              projectNotes:
                endpoint.protocol === 'local-cli' && promptProfile.includeWorkspaceRules
                  ? ctx.projectNotes
                  : undefined,
              messages: workingMessages,
              tools: allTools,
              workspaceDir: pinnedWorkspaceDir || config.defaultScratchDir,
              resumeSessionId: step === 0 ? cliResumeId : undefined,
              onSessionId: (sid) => {
                cliSessionStore.set(
                  ctx.conversationId,
                  ctx.paneId,
                  ctx.workspaceId ? endpoint.id + '/' + ctx.workspaceId : endpoint.id,
                  sid
                );
              },
              onRetry: (info) => {
                this.emit({
                  type: 'focus',
                  paneId: ctx.paneId,
                  focus: `${info.reason}，${(info.delayMs / 1000).toFixed(1)}s 后自动重试 (${
                    info.attempt
                  }/${info.maxRetries})…`
                });
              },
              onReasoningDelta: (delta) => {
                const now = Date.now();
                if (firstTokenAt === null) firstTokenAt = now;
                if (stepFirstTokenAt === null) stepFirstTokenAt = now;
                if (reasoningFirstAt === null) reasoningFirstAt = now;
                reasoningLastAt = now;
                stepReasoning += delta;
                this.emit({ type: 'reasoning_delta', paneId: ctx.paneId, messageId, delta });
              },
              onTextDelta: (delta) => {
                const now = Date.now();
                if (firstTokenAt === null) firstTokenAt = now;
                if (stepFirstTokenAt === null) stepFirstTokenAt = now;
                if (!stepText && lastAssistantText && !lastAssistantText.endsWith('\n\n')) {
                  lastAssistantText += '\n\n';
                }
                stepText += delta;
                lastAssistantText += delta;
                this.emit({ type: 'text_delta', paneId: ctx.paneId, messageId, delta });
              },
              signal
            },
            priority
          );
          // Do not retain previous MCP screenshots through many tool iterations.
          for (const m of workingMessages) if (m.role === 'tool' && m.images) delete m.images;
          if (!signal.aborted) delivery?.acknowledge();
        } catch (stepErr) {
          const stepFailedAt = Date.now();
          this.emit({
            type: 'step_end',
            paneId: ctx.paneId,
            messageId,
            step: {
              stepIndex: step,
              startedAt: stepStartAt,
              firstTokenAt: stepFirstTokenAt ?? undefined,
              completedAt: stepFailedAt,
              ttftMs:
                stepFirstTokenAt !== null ? Math.max(1, stepFirstTokenAt - stepStartAt) : undefined,
              decodingMs:
                stepFirstTokenAt !== null ? Math.max(1, stepFailedAt - stepFirstTokenAt) : undefined,
              reasoning: stepReasoning || undefined,
              content: stepText || undefined,
              toolCallIds: [],
              error: stepErr instanceof Error ? stepErr.message : String(stepErr)
            }
          });
          throw stepErr;
        }

        const stepCompletedAt = Date.now();
        const resolvedFirstToken = stepFirstTokenAt ?? stepCompletedAt;
        this.emit({
          type: 'step_end',
          paneId: ctx.paneId,
          messageId,
          step: {
            stepIndex: step,
            startedAt: stepStartAt,
            firstTokenAt: resolvedFirstToken,
            completedAt: stepCompletedAt,
            ttftMs: Math.max(1, resolvedFirstToken - stepStartAt),
            decodingMs: Math.max(1, stepCompletedAt - resolvedFirstToken),
            reasoning: turn.reasoningContent || stepReasoning || undefined,
            content: turn.text || stepText || undefined,
            toolCallIds: turn.toolCalls.map((tc) => tc.id),
            inputTokens: turn.usage?.inputTokens,
            outputTokens: turn.usage?.outputTokens,
            cachedInputTokens: turn.usage?.cachedInputTokens
          }
        });

        if (turn.usage) {
          reportedSteps++;
          if (turn.usage.inputTokens > 0) {
            anchorInputTokens = turn.usage.inputTokens;
            anchorSurfaceTokens = preTurnSurfaceTokens;
          }
          totalInputTokens += turn.usage.inputTokens;
          totalOutputTokens += turn.usage.outputTokens;
          if (typeof turn.usage.cachedInputTokens === 'number') {
            hasReportedCache = true;
            totalCachedInputTokens += turn.usage.cachedInputTokens;
          }
          if (typeof turn.usage.cacheWriteTokens === 'number') {
            hasReportedCacheWrite = true;
            totalCacheWriteTokens += turn.usage.cacheWriteTokens;
          }
        }

        workingMessages.push({
          role: 'assistant',
          content: turn.text,
          reasoningContent: turn.reasoningContent,
          toolCalls: turn.toolCalls.length ? turn.toolCalls : undefined
        });

        if (turn.toolCalls.length === 0) {
          // Some adapters return final text without streaming deltas.
          if (!stepText && turn.text) {
            lastAssistantText += turn.text;
            this.emit({ type: 'text_delta', paneId: ctx.paneId, messageId, delta: turn.text });
          }
          if (!pending.size && outstanding.size) {
            this.emit({ type: 'focus', paneId: ctx.paneId, focus: '等待你的回答' });
            await waitForAnswer(Promise.race([...outstanding.values()].map(v => v.done)));
          }
          if (pending.size && step + 1 < effectiveMaxSteps) continue;
          if (outstanding.size || pending.size) {
            pausedAtStepLimit = true;
            break;
          }
          break;
        }

        // Read-Parallel Execution Barrier:
        // Group consecutive policy-allowed read-only tools for concurrent `Promise.all` execution,
        // while keeping writes, commands, approvals, and collab calls strictly ordered at barriers.
        const executeOneToolCall = async (
          tc: (typeof turn.toolCalls)[number],
          effectiveWorkspaceDir: string,
          liveConfig: HarnessConfig,
          preview: ReturnType<typeof previewToolAction>,
          record: ToolCallRecord,
          isCollabTool: boolean,
          repeatCount: number,
          approvedSubagentExecute = false
        ): Promise<LlmMessage> => {
          try {
            if (typeof tc.args?._raw === 'string' && Object.keys(tc.args).length === 1) {
              const rawSnippet = tc.args._raw.slice(0, 180);
              throw new Error(
                `Invalid or truncated JSON arguments for tool "${tc.name}". Please retry with valid JSON arguments. Raw snippet: ${rawSnippet}`
              );
            }
            const before = await toolRegistry.runHooks('beforeTool', {
              ...hookContext(),
              toolName: tc.name,
              toolCallId: tc.id,
              args: tc.args
            });
            reportNotes(before.notes);
            if (before.blocked) {
              record.status = 'rejected';
              record.result = before.reason ?? 'Blocked by plugin';
              if (ctx.unattended) verificationError = record.result;
              record.finishedAt = Date.now();
              this.emit({ type: 'tool_update', paneId: ctx.paneId, messageId, toolCall: { ...record } });
              return { role: 'tool', toolCallId: tc.id, toolName: tc.name, content: record.result };
            }
            signal.throwIfAborted();
            if (ctx.workspaceId && tc.args.path !== undefined)
              checkWorktreePath(effectiveWorkspaceDir, tc.args.path);
            let inspection: unknown;
            if (isCollabTool && tc.name === 'computer_use') {
              if (!allowComputer || !ctx.conversationId || step + 1 >= effectiveMaxSteps) throw Error('Desktop proposal unavailable');
              allowComputer = false;
              ctx.checkStart?.();
              const report = await computerTasks.propose(ctx.conversationId, ctx.paneId, tc.args.goal, signal);
              signal.throwIfAborted();
              inspection = { ...report, instruction: 'Only the local user can verify completion. Do not retry or assume success.' };
            } else if (isCollabTool && tc.name === 'ask_user') {
              if (!broker || !ctx.conversationId || step + 1 >= effectiveMaxSteps) throw Error('Question unavailable');
              let settle!: () => void;
              const done = new Promise<void>(resolve => { settle = resolve; });
              const set = broker.ask(ctx.conversationId, runId, tc.args.questions, {
                pane: ctx.paneId,
                deliver: (text, remote) => {
                  outstanding.delete(set.id);
                  if (text) {
                    const id = (remote ? 'remote-answer-' : 'answer-') + set.id;
                    pending.set(id, { cid: ctx.conversationId!, run: runId, id, text });
                  }
                  reportQuestions();
                  settle();
                }
              });
              if (!outstanding.has(set.id)) {
                outstanding.set(set.id, { set, done });
                reportQuestions();
              }
              if (tc.args.wait !== false) {
                this.emit({ type: 'focus', paneId: ctx.paneId, focus: '等待你的回答' });
                await waitForAnswer(outstanding.get(set.id)!.done);
              }
              inspection = outstanding.has(set.id)
                ? { status: 'pending', instruction: 'Continue independent work. Do not ask again.' }
                : { status: 'answered', instruction: 'See the following user message. Tool permissions are unchanged.' };
            } else if (
              isCollabTool &&
              tc.name === 'spawn_pane' &&
              (proposed || turn.toolCalls.some((c) => c.name === 'propose_ensemble'))
            ) {
              inspection = {
                status: 'blocked',
                instruction: 'A suggestion does not authorize creating a pane. Continue independently.'
              };
            } else if (isCollabTool && tc.name === 'spawn_pane') {
              const cfg = this.getConfig();
              if (
                ctx.role !== 'orchestrator' ||
                ctx.temporary ||
                ctx.taskId ||
                ctx.unattended ||
                ctx.relayDepth ||
                !ctx.conversationId ||
                !cfg.orchestrator.enabled ||
                cfg.ensemble.suggestions === 'off' ||
                this.collab.listPanes().length >= 4 ||
                ctx.canInvite?.() === false
              ) {
                throw Error('Worker invitations unavailable.');
              }
              const a = tc.args;
              const task = String(a.initial_task ?? a.title ?? '')
                .trim()
                .slice(0, 4000);
              const model =
                typeof a.model === 'string' &&
                validWorkerPool(cfg.ensemble.workerPool) &&
                cfg.ensemble.workerPool.some(
                  (x) => x.model === a.model && allowedModel(cfg, x.endpointId, x.model)
                )
                  ? a.model
                  : undefined;
              record.ensembleSuggestion = {
                template: 'development_review',
                reason: String(a.title || 'Worker').slice(0, 160),
                workers: [ctx.handle, task],
                invite: {
                  handle: String(a.handle ?? 'worker')
                    .replace(/^@/, '')
                    .slice(0, 48),
                  model,
                  profile: typeof a.prompt_profile_id === 'string' ? a.prompt_profile_id : undefined,
                  approval:
                    a.approval_mode === 'read-only'
                      ? 'read-only'
                      : workerLimit(
                          { ...ctx, approvalMode: ctx.delegationLimit ?? ctx.approvalMode },
                          cfg
                        )
                }
              };
              proposed = true;
              inspection = {
                status: 'pending_user_confirmation',
                instruction:
                  'Invitation only. The pane does not exist yet. Do not retry, delegate or wait. Continue independently.'
              };
            } else if (isCollabTool && tc.name === 'propose_ensemble') {
              const prefs = this.getConfig().ensemble;
              const suggestion = parseSuggestion(tc.args);
              const review =
                suggestion.template === 'cross_review' || suggestion.template === 'development_review';
              if (
                !offer ||
                proposed ||
                (step > 0 && prefs.suggestDuringWork === false) ||
                (review && prefs.suggestReview === false) ||
                (suggestion.template === 'team' && !this.getConfig().orchestrator.enabled) ||
                !this.collab.recommend?.(ctx, request, suggestion)
              ) {
                inspection = {
                  status: 'suppressed',
                  instruction: 'Continue independently. Do not propose again.'
                };
              } else {
                proposed = true;
                record.ensembleSuggestion = suggestion;
                inspection = {
                  status: 'suggested_only',
                  instruction:
                    'No permission was granted. Continue independently without waiting or creating any panes.'
                };
              }
            } else if (tc.name === 'delegate_subagent') {
              const live = this.getConfig();
              if (ctx.role !== 'orchestrator' || !live.orchestrator.enabled) {
                throw new Error('delegate_subagent requires an enabled Orchestrator pane.');
              }
              const subResult = await runHeadlessSubagent({
                beforeSend,
                isolated: !!ctx.workspaceId,
                role: String(tc.args.role ?? 'Subagent'),
                task: String(tc.args.task ?? ''),
                mode: tc.args.mode === 'execute' ? 'execute' : 'read-only',
                approvedExecute: approvedSubagentExecute,
                requestedModel: typeof tc.args.model === 'string' ? tc.args.model : undefined,
                scopeHint: typeof tc.args.scope_hint === 'string' ? tc.args.scope_hint : undefined,
                maxSteps: typeof tc.args.max_steps === 'number' ? tc.args.max_steps : undefined,
                parentApprovalMode: ctx.approvalMode,
                parentExecutionMode: ctx.executionMode ?? 'execute',
                turnMessageId: snapshotTurnTag,
                config: live,
                fallbackEndpoint: endpoint,
                fallbackModel: activeModel,
                workspaceDir: effectiveWorkspaceDir,
                defaultScratchDir: live.defaultScratchDir,
                mcpManager: this.mcpManager,
                snapshotStore: this.snapshotStore,
                onSnapshotsChanged: () =>
                  this.emit({ type: 'snapshots_updated', snapshots: this.snapshotStore.list() }),
                onProgress: (partial) => {
                  record.result = partial;
                  this.emit({
                    type: 'tool_update',
                    paneId: ctx.paneId,
                    messageId,
                    toolCall: { ...record }
                  });
                },
                signal
              });
              for (const cf of subResult.changedFiles) {
                const stats = countDiffStats(cf.diff);
                const relPath = effectiveWorkspaceDir
                  ? path.relative(effectiveWorkspaceDir, cf.filePath).replace(/\\/g, '/')
                  : cf.filePath;
                changedFilesMap.set(cf.filePath, {
                  projectId: ctx.projectId,
                  workspaceId: ctx.workspaceId,
                  filePath: cf.filePath,
                  relPath,
                  additions: stats.additions,
                  deletions: stats.deletions,
                  diff: cf.diff
                });
              }
              record.status = 'done';
              record.result = subResult.output;
              record.finishedAt = Date.now();
              this.emit({ type: 'tool_update', paneId: ctx.paneId, messageId, toolCall: { ...record } });
              return {
                role: 'tool',
                toolCallId: tc.id,
                toolName: tc.name,
                content: subResult.output
              };
            } else if (isCollabTool) inspection = inspect(tc.name, tc.args);
            const res = isCollabTool
              ? { output: inspection ? JSON.stringify(inspection) : await this.executeCollabTool(ctx, tc.name, tc.args) }
              : await executeBuiltinOrMcpTool({
                  workspaceDir: effectiveWorkspaceDir,
                  defaultScratchDir: liveConfig.defaultScratchDir,
                  paneHandle: ctx.handle,
                  turnMessageId: snapshotTurnTag,
                  mcpManager: this.mcpManager,
                  snapshotStore: this.snapshotStore,
                  onSnapshotsChanged: () =>
                    this.emit({ type: 'snapshots_updated', snapshots: this.snapshotStore.list() }),
                  onStreamOutput: (partial) => {
                    record.result = partial;
                    this.emit({
                      type: 'tool_update',
                      paneId: ctx.paneId,
                      messageId,
                      toolCall: { ...record }
                    });
                  },
                  onPlanUpdated: (title, steps) => {
                    const doneCount = steps.filter((s) => s.status === 'done' || s.status === 'skipped').length;
                    planTracker.state =
                      steps.length > 0 && doneCount < steps.length
                        ? { total: steps.length, done: doneCount, lastUpdatedStep: totalSteps }
                        : null;
                    this.emit({
                      type: 'plan_updated',
                      paneId: ctx.paneId,
                      title,
                      steps
                    });
                  },
                  onRunResearchSubagent: (subOpts) =>
                    runResearchSubagent({
                      beforeSend,
                      isolated: !!ctx.workspaceId,
                      goal: subOpts.goal,
                      scopeHint: subOpts.scopeHint,
                      maxSteps: subOpts.maxSteps,
                      config: liveConfig,
                      fallbackEndpoint: endpoint,
                      fallbackModel: activeModel,
                      workspaceDir: effectiveWorkspaceDir,
                      defaultScratchDir: liveConfig.defaultScratchDir,
                      mcpManager: this.mcpManager,
                      snapshotStore: this.snapshotStore,
                      onProgress: subOpts.onProgress,
                      signal
                    }),
                  name: tc.name,
                  args: tc.args,
                  signal
                });

            record.commandResult = 'commandResult' in res ? res.commandResult : undefined;
            record.status =
              record.commandResult && record.commandResult.exitCode !== 0 ? 'error' : 'done';
            record.result = res.output;
            if (ctx.unattended && record.status === 'error') verificationError = record.result;
            record.diff = 'diff' in res ? res.diff ?? record.diff : record.diff;
            record.filePath = 'filePath' in res ? res.filePath ?? record.filePath : record.filePath;
            record.finishedAt = Date.now();

            if (record.diff && record.filePath) {
              const stats = countDiffStats(record.diff);
              record.additions = stats.additions;
              record.deletions = stats.deletions;
              const relPath = effectiveWorkspaceDir
                ? path.relative(effectiveWorkspaceDir, record.filePath).replace(/\\/g, '/')
                : record.filePath;
              changedFilesMap.set(record.filePath, {
                projectId: ctx.projectId,
                workspaceId: ctx.workspaceId,
                filePath: record.filePath,
                relPath,
                additions: stats.additions,
                deletions: stats.deletions,
                diff: record.diff
              });
            }

            // Lifecycle Hook: after_file_edit
            if (
              liveConfig.hooks?.enabled &&
              liveConfig.hooks.afterFileEditCommand?.trim() &&
              (tc.name === 'edit_file' || tc.name === 'write_file') &&
              effectiveWorkspaceDir
            ) {
              const hook = await runCommandHook(
                'after_file_edit',
                liveConfig.hooks.afterFileEditCommand.trim()
              );
              const feedback = '\n\n[Hook: after_file_edit]\n' + hook.result;
              record.result += feedback;
              res.output += feedback;
              if (hook.status === 'error') verificationError = 'after_file_edit: ' + hook.result;
            }

            if ('images' in res && Array.isArray(res.images) && res.images.length > 0) {
              record.images = makeToolThumbnails(res.images);
            }

            this.emit({ type: 'tool_update', paneId: ctx.paneId, messageId, toolCall: { ...record } });

            if ('diff' in res && res.diff) {
              this.emit({
                type: 'artifact',
                paneId: ctx.paneId,
                title: preview.summary,
                kind: 'diff',
                content: res.diff,
                filePath: res.filePath
              });
            }

            const loopWarning =
              repeatCount >= 3
                ? `\n\n[Loop Guard Warning] You have called ${tc.name} with identical arguments ${repeatCount} times in a row. Analyze why it is repeating and try a different approach or report the blocker to the user.`
                : '';
            return {
              role: 'tool',
              toolCallId: tc.id,
              toolName: tc.name,
              images: 'images' in res ? res.images : undefined,
              content: (res.output || '') + loopWarning
            };
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            record.status = 'error';
            record.result = msg;
            if (ctx.unattended) verificationError = msg;
            record.finishedAt = Date.now();
            this.emit({ type: 'tool_update', paneId: ctx.paneId, messageId, toolCall: { ...record } });
            if (err instanceof DecisionResumeError) throw err;
            return {
              role: 'tool',
              toolCallId: tc.id,
              toolName: tc.name,
              content: `Error: ${msg}`
            };
          } finally {
            if (record.status === 'done' || record.status === 'error') {
              const after = await toolRegistry.runHooks('afterTool', {
                ...hookContext(),
                toolCallId: tc.id,
                toolName: tc.name,
                status: record.status,
                commandResult: record.commandResult ? { ...record.commandResult } : undefined
              });
              reportNotes(after.notes);
            }
          }
        };

        let callIdx = 0;
        while (callIdx < turn.toolCalls.length && !signal.aborted && !loopGuardAborted) {
          // Probe whether a contiguous run of >= 2 pure read-only, policy-allowed calls can run in parallel
          const liveConfigBatch = this.getConfig();
          const parallelQueue: Array<{
            tc: (typeof turn.toolCalls)[number];
            preview: ReturnType<typeof previewToolAction>;
            record: ToolCallRecord;
            repeatCount: number;
          }> = [];

          let probeIdx = callIdx;
          let probeLastSig = lastToolSig;
          let probeRepeats = identicalToolRepeats;
          while (probeIdx < turn.toolCalls.length) {
            const candidate = turn.toolCalls[probeIdx];
            const candDef = toolMap.get(candidate.name);
            const candRisk = candDef?.risk ?? 'exec';
            const candCollab = candDef?.source === 'collab';
            const isParallelSubagent =
              candidate.name === 'delegate_subagent' && candidate.args?.mode !== 'execute';
            const canParallelize =
              (candRisk === 'read' && !candCollab && candidate.name !== 'update_plan') ||
              isParallelSubagent;
            if (!canParallelize) break;

            const candSig = `${candidate.name}:${JSON.stringify(candidate.args ?? {})}`;
            const nextRepeats = candSig === probeLastSig ? probeRepeats + 1 : 1;
            if (nextRepeats >= 5) break; // let serial path handle loop guard cleanly

            if (ctx.workspaceId && candidate.args.path !== undefined) {
              try {
                checkWorktreePath(pinnedWorkspaceDir, candidate.args.path);
              } catch {
                break; // let serial path surface a clean per-tool error
              }
            }
            const candPreview = previewToolAction(
              pinnedWorkspaceDir,
              candidate.name,
              candidate.args,
              liveConfigBatch.defaultScratchDir
            );
            const candPolicy = evaluateToolPolicy({
              toolName: candidate.name,
              args: candidate.args,
              risk: candRisk,
              isCollabTool: false,
              executionMode: ctx.executionMode ?? 'execute',
              approvalMode: ctx.approvalMode,
              config: liveConfigBatch,
              workspaceDir: pinnedWorkspaceDir,
              resolvedFilePath: candPreview.filePath,
              sessionAutoApproved: this.sessionAutoApproved
            });
            if (candPolicy.action !== 'allow') break;

            probeLastSig = candSig;
            probeRepeats = nextRepeats;
            parallelQueue.push({
              tc: candidate,
              preview: candPreview,
              record: {
                id: candidate.id,
                name: candidate.name,
                args: candidate.args,
                status: 'running',
                risk: candRisk,
                diff: candPreview.diff,
                filePath: candPreview.filePath,
                startedAt: Date.now()
              },
              repeatCount: nextRepeats
            });
            probeIdx++;
          }

          if (parallelQueue.length >= 2) {
            lastToolSig = probeLastSig;
            identicalToolRepeats = probeRepeats;
            this.emit({
              type: 'focus',
              paneId: ctx.paneId,
              focus: `正在并发执行 ${parallelQueue.length} 个只读工具…`
            });
            for (const item of parallelQueue) {
              this.emit({
                type: 'tool_start',
                paneId: ctx.paneId,
                messageId,
                toolCall: { ...item.record }
              });
            }
            const results = await Promise.all(
              parallelQueue.map((item) =>
                executeOneToolCall(
                  item.tc,
                  pinnedWorkspaceDir,
                  liveConfigBatch,
                  item.preview,
                  item.record,
                  false,
                  item.repeatCount
                )
              )
            );
            workingMessages.push(...results);
            callIdx += parallelQueue.length;
            continue;
          }

          // Serial barrier execution (single read or write/exec/collab/policy-gated call)
          const tc = turn.toolCalls[callIdx++];
          const liveConfig = this.getConfig();
          const def = toolMap.get(tc.name);
          const isSubagentExec = tc.name === 'delegate_subagent' && tc.args.mode === 'execute';
          const risk = isSubagentExec ? 'write' : (def?.risk ?? 'exec');

          // Strategy A: Lazily allocate a dated per-conversation scratch folder on first
          // relative write or shell command so unassigned chats stay isolated under YYYY-MM-DD/<slug>.
          let effectiveWorkspaceDir = pinnedWorkspaceDir;
          const needsLazyScratch =
            ((tc.name === 'write_file' || tc.name === 'edit_file') &&
              typeof tc.args.path === 'string' &&
              tc.args.path.trim() &&
              !path.isAbsolute(tc.args.path.trim())) ||
            tc.name === 'run_command';
          if (
            ctx.executionMode !== 'plan' &&
            ctx.approvalMode !== 'read-only' &&
            !effectiveWorkspaceDir &&
            needsLazyScratch &&
            this.onAutoBindProjectForWrite
          ) {
            const bound = this.onAutoBindProjectForWrite(ctx.conversationId ?? null);
            if (bound?.workspaceDir) {
              if(bound.projectId){
                ctx.projectId=bound.projectId;
                ledger.bindProject(runId,bound.projectId,bound.workspaceDir);
              }
              pinnedWorkspaceDir = bound.workspaceDir;
              effectiveWorkspaceDir = bound.workspaceDir;
              this.snapshotStore.captureTurnCheckpoint({
                running: true,
                workspaceDir: pinnedWorkspaceDir,
                conversationId: ctx.conversationId,
                turnMessageId: snapshotTurnTag,
                paneHandle: ctx.handle
              });
            }
          }

          // Loop / stall guard: prevent infinite identical tool loops across 60-step runs
          const toolSig = `${tc.name}:${JSON.stringify(tc.args ?? {})}`;
          if (toolSig === lastToolSig) {
            identicalToolRepeats++;
          } else {
            lastToolSig = toolSig;
            identicalToolRepeats = 1;
          }
          if (identicalToolRepeats >= 5) {
            loopGuardAborted = true;
            const guardMsg = `[Loop Guard] 检测到连续 ${identicalToolRepeats} 次重复执行完全相同的工具调用 (${tc.name})，已自动中止循环以防止无效消耗。`;
            workingMessages.push({
              role: 'tool',
              toolCallId: tc.id,
              toolName: tc.name,
              content: guardMsg
            });
            lastAssistantText += `\n\n${guardMsg}`;
            this.emit({
              type: 'text_delta',
              paneId: ctx.paneId,
              messageId,
              delta: `\n\n${guardMsg}`
            });
            break;
          }

          if (ctx.workspaceId && tc.args.path !== undefined) {
            try {
              checkWorktreePath(effectiveWorkspaceDir, tc.args.path);
            } catch (wtErr) {
              const wtMsg = wtErr instanceof Error ? wtErr.message : String(wtErr);
              const errRecord: ToolCallRecord = {
                id: tc.id,
                name: tc.name,
                args: tc.args,
                status: 'error',
                risk,
                result: wtMsg,
                startedAt: Date.now(),
                finishedAt: Date.now()
              };
              this.emit({ type: 'tool_start', paneId: ctx.paneId, messageId, toolCall: { ...errRecord } });
              workingMessages.push({
                role: 'tool',
                toolCallId: tc.id,
                toolName: tc.name,
                content: `Error: ${wtMsg}`
              });
              continue;
            }
          }
          const preview = previewToolAction(
            effectiveWorkspaceDir,
            tc.name,
            tc.args,
            liveConfig.defaultScratchDir
          );

          const record: ToolCallRecord = {
            id: tc.id,
            name: tc.name,
            args: tc.args,
            status: 'running',
            risk,
            diff: preview.diff,
            filePath: preview.filePath,
            startedAt: Date.now()
          };

          const isCollabTool = def?.source === 'collab';

          const policy = evaluateToolPolicy({
            toolName: tc.name,
            args: tc.args,
            risk,
            isCollabTool: isCollabTool && !isSubagentExec,
            executionMode: ctx.executionMode ?? 'execute',
            approvalMode: ctx.approvalMode,
            config: liveConfig,
            workspaceDir: effectiveWorkspaceDir,
            resolvedFilePath: preview.filePath,
            sessionAutoApproved: this.sessionAutoApproved
          });

          if (policy.action === 'ask' && ctx.unattended) {
            policy.action = 'deny';
            policy.reason = '后台任务无法请求交互审批，已跳过该操作。';
          }
          if (policy.action === 'deny') {
            if (ctx.unattended) verificationError = policy.reason ?? '后台任务操作被拒绝。';
            record.status = 'rejected';
            record.result = policy.reason ?? '已按当前策略拦截本次工具调用。';
            record.finishedAt = Date.now();
            this.emit({ type: 'tool_start', paneId: ctx.paneId, messageId, toolCall: { ...record } });
            workingMessages.push({
              role: 'tool',
              toolCallId: tc.id,
              toolName: tc.name,
              content: record.result
            });
            continue;
          }

          if (policy.action === 'ask') {
            record.status = 'pending_approval';
            this.emit({ type: 'tool_start', paneId: ctx.paneId, messageId, toolCall: { ...record } });
            this.emit({
              type: 'focus',
              paneId: ctx.paneId,
              focus: policy.warningTag
                ? `${policy.warningTag} · ${preview.summary}`
                : `等待审批 · ${preview.summary}`
            });

            const decision = await this.waitForApproval({
              requestId: crypto.randomUUID(),
              paneId: ctx.paneId,
              toolCallId: tc.id,
              toolName: tc.name,
              risk,
              summary: policy.warningTag ? `${policy.warningTag} ${preview.summary}` : preview.summary,
              matchedDenyRule: policy.matchedDenyRule,
              args: tc.args,
              diff: preview.diff,
              filePath: preview.filePath
            });

            if (decision === 'reject') {
              record.status = 'rejected';
              record.result = '用户已拒绝本次执行。';
              record.finishedAt = Date.now();
              this.emit({ type: 'tool_update', paneId: ctx.paneId, messageId, toolCall: { ...record } });
              workingMessages.push({
                role: 'tool',
                toolCallId: tc.id,
                toolName: tc.name,
                content: 'Tool execution was rejected by the user.'
              });
              continue;
            }
            if (decision === 'approve_session' && policy.canRememberSession) {
              this.sessionAutoApproved.add(tc.name);
            }
            record.status = 'running';
            this.emit({ type: 'tool_update', paneId: ctx.paneId, messageId, toolCall: { ...record } });
          } else {
            this.emit({ type: 'tool_start', paneId: ctx.paneId, messageId, toolCall: { ...record } });
          }

          const shortFocus =
            preview.summary.length > 64 ? `${preview.summary.slice(0, 64)}…` : preview.summary;
          this.emit({ type: 'focus', paneId: ctx.paneId, focus: `正在执行 · ${shortFocus}` });

          const toolResultMsg = await executeOneToolCall(
            tc,
            effectiveWorkspaceDir,
            liveConfig,
            preview,
            record,
            isCollabTool,
            identicalToolRepeats,
            isSubagentExec && policy.action === 'ask'
          );
          workingMessages.push(toolResultMsg);
        }

        const planState = planTracker.state;
        if (planState && totalSteps - planState.lastUpdatedStep >= 12) {
          const lastMsg = workingMessages[workingMessages.length - 1];
          if (lastMsg && lastMsg.role === 'tool' && typeof lastMsg.content === 'string') {
            lastMsg.content += `\n\n[System reminder: Active checklist is at ${planState.done}/${planState.total} done and has not been updated for ${totalSteps - planState.lastUpdatedStep} steps. Call update_plan to mark completed steps as done and advance the current step.]`;
            planState.lastUpdatedStep = totalSteps;
          }
        }
      }

      this.instructions = undefined;
      if (inference.interruption) throw inference.interruption;
      inference.close();
      if (!signal.aborted && loopGuardAborted) {
        throw new Error('重复工具调用已停止。');
      }
      if (!signal.aborted && workingMessages.at(-1)?.role === 'tool') {
        pausedAtStepLimit = true;
      }
      await finishHooks();
      const durationMs = Math.max(1, Date.now() - startedAt);
      const ttftMs = firstTokenAt !== null ? Math.max(1, firstTokenAt - startedAt) : undefined;
      const tokPerSec = Math.round((totalOutputTokens / (durationMs / 1000)) * 10) / 10;
      const estimatedCostUsd = this.getCatalog?.()?.estimateCost(
        activeModel,
        endpoint.protocol,
        totalInputTokens,
        totalOutputTokens
      );
      const reasoningDurationMs =
        reasoningFirstAt !== null && reasoningLastAt !== null
          ? Math.max(200, reasoningLastAt - reasoningFirstAt)
          : undefined;

      if (totalInputTokens > 0 || totalOutputTokens > 0) {
        this.onUsageRecord?.({
          id: runId,
          timestamp: Date.now(),
          projectId: ctx.projectId ?? null,
          projectName:
            ctx.projectName || (pinnedWorkspaceDir ? path.basename(pinnedWorkspaceDir) : '未关联项目'),
          conversationId: ctx.conversationId ?? null,
          endpointName: endpoint.name,
          protocol: endpoint.protocol,
          model: activeModel,
          inputTokens: totalInputTokens,
          outputTokens: totalOutputTokens,
          cachedInputTokens: hasReportedCache ? totalCachedInputTokens : undefined,
          cacheWriteTokens: hasReportedCacheWrite ? totalCacheWriteTokens : undefined,
          steps: totalSteps || undefined,
          ttftMs,
          durationMs,
          tokPerSec,
          estimatedCostUsd
        });
      }

      this.emit({
        type: 'run_end',
        paneId: ctx.paneId,
        runId,
        messageId,
        usage: {
          inputTokens: totalInputTokens,
          outputTokens: totalOutputTokens,
          cachedInputTokens: hasReportedCache ? totalCachedInputTokens : undefined,
          cacheWriteTokens: hasReportedCacheWrite ? totalCacheWriteTokens : undefined,
          ttftMs,
          durationMs,
          steps: totalSteps,
          tokPerSec,
          estimatedCostUsd
        },
        reasoningDurationMs,
        changedFiles: Array.from(changedFilesMap.values()),
        aborted: signal.aborted,
        pausedAtStepLimit: pausedAtStepLimit || undefined,
        error: signal.aborted ? undefined : verificationError
      });
    } catch (err) {
      this.instructions = undefined;
      const failed = inference.interruption;
      const aborted = signal.aborted && !failed;
      const msg = failed?.message ?? (err instanceof Error ? err.message : String(err));
      if (failed) ledger.interrupt(runId);
      await finishHooks(msg);
      const durationMs = Math.max(1, Date.now() - startedAt);
      this.emit({
        type: 'run_end',
        paneId: ctx.paneId,
        runId,
        messageId,
        usage: {
          inputTokens: totalInputTokens,
          outputTokens: totalOutputTokens,
          durationMs,
          steps: totalSteps,
          tokPerSec: 0
        },
        changedFiles: Array.from(changedFilesMap.values()),
        aborted,
        error: aborted ? undefined : msg
      });
    } finally {
      signal.removeEventListener('abort', clearQuestions);
      clearQuestions();
      inference.close();
      release?.();
      ledger.finish(runId);
      this.activeRun = undefined;
      this.abortController = null;
      this.isRunning = false;
      this.snapshotStore.finishTurn(snapshotTurnTag);
    }

    return lastAssistantText;
  }

  private async executeCollabTool(
    ctx: PaneRunContext,
    name: string,
    args: Record<string, unknown>
  ): Promise<string> {
    switch (name) {
      case 'get_task_result':
        return JSON.stringify(taskResult(this.collab.listTasks?.(ctx.projectId ?? null) ?? [], args));
      case 'list_tasks': {
        const rows = this.collab.listTasks?.(ctx.projectId ?? null) ?? [];
        const start = Math.max(0, Number(args.offset) || 0);
        return JSON.stringify({
          total: rows.length,
          tasks: rows.slice(start, start + 10).map(taskSummary)
        });
      }
      case 'create_task': {
        if (
          !this.collab.createTask ||
          ctx.role !== 'orchestrator' ||
          ctx.executionMode === 'plan' ||
          !this.getConfig().orchestrator.enabled
        )
          throw Error('Task delegation unavailable');
        const id = this.collab.createTask(
          args as unknown as TaskSpec,
          ctx.delegationLimit ?? ctx.approvalMode,
          ctx.relayDepth + 1
        );
        return 'Created ' + id + '. Await human acceptance. Do not poll or repeat this assignment.';
      }
      case 'list_panes':
        return JSON.stringify(
          this.collab.listPanes().map((p) => ({
            handle: p.handle,
            title: p.title,
            model: p.model,
            protocol: p.protocol,
            role: p.role,
            workspace: p.workspaceId ?? 'shared',
            approvalMode: p.approvalMode,
            running: p.running
          })),
          null,
          2
        );
      case 'read_shared_board':
        return this.collab.getSharedBoard() || '(Shared Board is currently empty)';
      case 'update_shared_board': {
        const content = String(args.content ?? '');
        const mode = args.mode === 'append' ? 'append' : 'replace';
        return this.collab.updateSharedBoard(content, mode);
      }
      case 'send_to_pane':
        return this.collab.sendToPane({
          fromPaneId: ctx.paneId,
          fromHandle: ctx.handle,
          ceiling: ctx.executionMode === 'plan' ? 'read-only' : ctx.delegationLimit ?? ctx.approvalMode,
          targetHandle: String(args.target_handle ?? '').replace(/^@/, ''),
          message: String(args.message ?? ''),
          relayDepth: ctx.relayDepth,
          autoTrigger: args.auto_trigger !== false
        });
      case 'read_pane_summary':
        return this.collab.readPaneSummary(String(args.target_handle ?? '').replace(/^@/, ''));
      default:
        throw new Error(`Unknown collaboration tool: ${name}`);
    }
  }

  private waitForApproval(request: {
    requestId: string;
    paneId: string;
    toolCallId: string;
    toolName: string;
    risk: ToolCallRecord['risk'];
    summary: string;
    matchedDenyRule?: string;
    args: Record<string, unknown>;
    diff?: string;
    filePath?: string;
  }): Promise<ApprovalDecision> {
    return new Promise((resolve) => {
      this.pendingApprovals.set(request.requestId, resolve);
      this.emit({ type: 'approval_request', paneId: request.paneId, request });
    });
  }
}
