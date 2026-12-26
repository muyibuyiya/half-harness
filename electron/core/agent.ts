import crypto from 'node:crypto';
import path from 'node:path';
import type { ModelCatalog } from './catalog';
import { cliSessionStore } from './cliSessionStore';
import type { McpManager } from './mcp';
import { evaluateToolPolicy } from './policy';
import { buildSystemPrompt, DEFAULT_PROMPT_PROFILES } from './prompts';
import { runProviderTurn } from './providers';
import { clampEffortToProfile, inferReasoningProfile } from './reasoning';
import type { SnapshotStore } from './snapshots';
import { runResearchSubagent } from './subagent';
import { toolRegistry } from './toolRegistry';
import {
  BUILTIN_TOOLS,
  COLLAB_TOOLS,
  executeBuiltinOrMcpTool,
  expandFileMentions,
  ORCHESTRATOR_TOOLS,
  previewToolAction
} from './tools';
import type {
  AgentEvent,
  ApiEndpointConfig,
  ApiProtocol,
  ApprovalDecision,
  ApprovalMode,
  ExecutionMode,
  FileChangeItem,
  HarnessConfig,
  LlmMessage,
  PaneDescriptor,
  PaneRole,
  ReasoningEffort,
  ToolCallRecord,
  ToolDefinition,
  UsageRecord
} from './types';

function estimateMessagesTokens(messages: LlmMessage[]): number {
  let chars = 0;
  for (const m of messages) {
    chars += (m.content?.length ?? 0) + (m.reasoningContent?.length ?? 0);
    if (m.images?.length) chars += m.images.length * 4000; // rough vision token budget
    if (m.toolCalls?.length) chars += JSON.stringify(m.toolCalls).length;
  }
  return Math.round(chars / 3.2);
}

export async function summarizeHistoryForCompaction(opts: {
  endpoint: ApiEndpointConfig;
  model: string;
  messages: LlmMessage[];
  signal: AbortSignal;
}): Promise<string> {
  const transcript = opts.messages
    .map((m) => {
      const role = m.role === 'user' ? 'User' : m.role === 'assistant' ? 'Assistant' : `Tool(${m.toolName ?? ''})`;
      return `[${role}]\n${(m.content || '').slice(0, 2400)}`;
    })
    .join('\n\n')
    .slice(0, 36_000);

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
    const turn = await runProviderTurn({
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
  } catch {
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

const MAX_AGENT_STEPS = 60;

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
  paneId: string;
  handle: string;
  endpointId: string | null;
  protocol: ApiProtocol;
  model: string;
  reasoningEffort: ReasoningEffort;
  approvalMode: ApprovalMode;
  executionMode?: ExecutionMode;
  promptProfileId: string;
  role: PaneRole;
  relayDepth: number;
  userMessageId?: string;
  projectId?: string | null;
  projectName?: string;
  workspaceDir?: string;
  extraDirectories?: string[];
  conversationId?: string | null;
}

export interface CollabCallbacks {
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
  }) => Promise<string>;
  spawnPane: (opts: {
    handle: string;
    title: string;
    model?: string;
    approvalMode?: ApprovalMode;
    promptProfileId?: string;
    initialTask?: string;
    relayDepth: number;
    fromHandle: string;
  }) => Promise<string>;
  readPaneSummary: (targetHandle: string) => string;
}

export class AgentRunner {
  private abortController: AbortController | null = null;
  private pendingApprovals = new Map<string, (decision: ApprovalDecision) => void>();
  private sessionAutoApproved = new Set<string>();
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
    } | null
  ) {}

  private emit(event: AgentEvent): void {
    const convId = this.activeConversationId;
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
    if (this.abortController) this.abort();
    this.activeConversationId = ctx.conversationId ?? null;

    const config = this.getConfig();
    // Pin workspace directory to this conversation's own project so concurrent background chats never cross-contaminate
    let pinnedWorkspaceDir = ctx.workspaceDir !== undefined ? ctx.workspaceDir : config.workspaceDir;

    const endpoint =
      config.endpoints.find((e) => e.id === ctx.endpointId && e.enabled) ??
      config.endpoints.find((e) => e.id === config.defaultEndpointId && e.enabled) ??
      config.endpoints.find((e) => e.enabled && (e.protocol === 'local-cli' || e.apiKey.trim()));

    const runId = crypto.randomUUID();
    const messageId = crypto.randomUUID();

    if (!endpoint) {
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

    const mcpTools = this.mcpManager.getTools();
    const pluginTools = toolRegistry.getDefinitions();
    const collabTools = [
      ...COLLAB_TOOLS,
      ...(ctx.role === 'orchestrator' && config.orchestrator.enabled ? ORCHESTRATOR_TOOLS : [])
    ];
    const allTools: ToolDefinition[] = [...BUILTIN_TOOLS, ...pluginTools, ...collabTools, ...mcpTools];
    const toolMap = new Map(allTools.map((t) => [t.name, t]));

    const systemPrompt = buildSystemPrompt({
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
      extraDirectories: ctx.extraDirectories
    });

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

    let workingMessages: LlmMessage[] = history.map((m, idx) =>
      idx === history.length - 1 && m.role === 'user'
        ? { ...m, content: expandFileMentions(pinnedWorkspaceDir, m.content) }
        : { ...m }
    );

    // P0: Auto-compaction when estimated history reaches 80% of model's context window
    const catalogMeta = this.getCatalog?.()?.lookup(activeModel, endpoint.protocol);
    const contextWindow =
      modelMeta?.contextWindow || catalogMeta?.contextWindow || 200_000;
    const estBefore = estimateMessagesTokens(workingMessages);
    if (workingMessages.length >= 10 && estBefore >= Math.round(contextWindow * 0.8)) {
      this.emit({
        type: 'focus',
        paneId: ctx.paneId,
        focus: '上下文接近上限，正在自动压缩早期对话…'
      });
      const keepTail = 4;
      const toSummarize = workingMessages.slice(0, workingMessages.length - keepTail);
      const tail = workingMessages.slice(workingMessages.length - keepTail);
      const summaryText = await summarizeHistoryForCompaction({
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
      const estAfter = estimateMessagesTokens(workingMessages);
      this.emit({
        type: 'compacted',
        paneId: ctx.paneId,
        summaryText,
        compactedCount: toSummarize.length,
        estimatedBefore: estBefore,
        estimatedAfter: estAfter
      });
    }

    let lastAssistantText = '';
    let totalInputTokens = 0;
    let totalOutputTokens = 0;
    let totalCachedInputTokens = 0;
    let totalCacheWriteTokens = 0;
    let totalSteps = 0;
    let firstTokenAt: number | null = null;
    let reasoningFirstAt: number | null = null;
    let reasoningLastAt: number | null = null;
    let lastToolSig = '';
    let identicalToolRepeats = 0;
    let loopGuardAborted = false;
    const changedFilesMap = new Map<string, FileChangeItem>();
    const snapshotTurnTag = ctx.userMessageId || messageId;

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
        ? cliSessionStore.get(ctx.conversationId, ctx.paneId, endpoint.id)
        : undefined;

    try {
      for (let step = 0; step < MAX_AGENT_STEPS; step++) {
        if (signal.aborted || loopGuardAborted) break;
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

        let turn;
        try {
          turn = await runProviderTurn({
            endpoint,
            model: activeModel,
            reasoningEffort: effectiveEffort,
            systemPrompt,
            messages: workingMessages,
            tools: allTools,
            workspaceDir: pinnedWorkspaceDir || config.defaultScratchDir,
            resumeSessionId: step === 0 ? cliResumeId : undefined,
            onSessionId: (sid) => {
              cliSessionStore.set(ctx.conversationId, ctx.paneId, endpoint.id, sid);
            },
            onRetry: (info) => {
              this.emit({
                type: 'focus',
                paneId: ctx.paneId,
                focus: `${info.reason}，${(info.delayMs / 1000).toFixed(1)}s 后自动重试 (${info.attempt}/${info.maxRetries})…`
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
              stepText += delta;
              lastAssistantText += delta;
              this.emit({ type: 'text_delta', paneId: ctx.paneId, messageId, delta });
            },
            signal
          });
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
              ttftMs: stepFirstTokenAt !== null ? Math.max(1, stepFirstTokenAt - stepStartAt) : undefined,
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
            reasoning: (turn.reasoningContent || stepReasoning) || undefined,
            content: (turn.text || stepText) || undefined,
            toolCallIds: turn.toolCalls.map((tc) => tc.id),
            inputTokens: turn.usage?.inputTokens,
            outputTokens: turn.usage?.outputTokens,
            cachedInputTokens: turn.usage?.cachedInputTokens
          }
        });

        if (turn.usage) {
          totalInputTokens += turn.usage.inputTokens;
          totalOutputTokens += turn.usage.outputTokens;
          if (turn.usage.cachedInputTokens) totalCachedInputTokens += turn.usage.cachedInputTokens;
          if (turn.usage.cacheWriteTokens) totalCacheWriteTokens += turn.usage.cacheWriteTokens;
        }

        workingMessages.push({
          role: 'assistant',
          content: turn.text,
          reasoningContent: turn.reasoningContent,
          toolCalls: turn.toolCalls.length ? turn.toolCalls : undefined
        });

        if (turn.toolCalls.length === 0) break;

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
          repeatCount: number
        ): Promise<LlmMessage> => {
          try {
            const res = isCollabTool
              ? { output: await this.executeCollabTool(ctx, tc.name, tc.args) }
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
                    this.emit({
                      type: 'plan_updated',
                      paneId: ctx.paneId,
                      title,
                      steps
                    });
                  },
                  onRunResearchSubagent: (subOpts) =>
                    runResearchSubagent({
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

            record.status = 'done';
            record.result = res.output;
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
              try {
                const hookRes = await executeBuiltinOrMcpTool({
                  workspaceDir: effectiveWorkspaceDir,
                  paneHandle: ctx.handle,
                  mcpManager: this.mcpManager,
                  snapshotStore: this.snapshotStore,
                  onSnapshotsChanged: () => undefined,
                  name: 'run_command',
                  args: { command: liveConfig.hooks.afterFileEditCommand.trim(), timeout_ms: 20_000 },
                  signal
                });
                record.result = `${record.result ?? ''}\n\n[Hook: after_file_edit]\n${hookRes.output}`;
                res.output = `${res.output}\n\n[Hook: after_file_edit]\n${hookRes.output}`;
              } catch {
                // ignore hook error
              }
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
              content: (res.output || '') + loopWarning
            };
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            record.status = 'error';
            record.result = msg;
            record.finishedAt = Date.now();
            this.emit({ type: 'tool_update', paneId: ctx.paneId, messageId, toolCall: { ...record } });
            return {
              role: 'tool',
              toolCallId: tc.id,
              toolName: tc.name,
              content: `Error: ${msg}`
            };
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
            const canParallelize =
              candRisk === 'read' && !candCollab && candidate.name !== 'update_plan';
            if (!canParallelize) break;

            const candSig = `${candidate.name}:${JSON.stringify(candidate.args ?? {})}`;
            const nextRepeats = candSig === probeLastSig ? probeRepeats + 1 : 1;
            if (nextRepeats >= 5) break; // let serial path handle loop guard cleanly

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
          const risk = def?.risk ?? 'exec';

          // Strategy A: Lazily create a dated project folder inside defaultProjectsDir on first relative write
          let effectiveWorkspaceDir = pinnedWorkspaceDir;
          if (
            !effectiveWorkspaceDir &&
            (tc.name === 'write_file' || tc.name === 'edit_file') &&
            typeof tc.args.path === 'string' &&
            tc.args.path.trim() &&
            !path.isAbsolute(tc.args.path.trim()) &&
            this.onAutoBindProjectForWrite
          ) {
            const bound = this.onAutoBindProjectForWrite(ctx.conversationId ?? null);
            if (bound?.workspaceDir) {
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
            isCollabTool,
            executionMode: ctx.executionMode ?? 'execute',
            approvalMode: ctx.approvalMode,
            config: liveConfig,
            workspaceDir: effectiveWorkspaceDir,
            resolvedFilePath: preview.filePath,
            sessionAutoApproved: this.sessionAutoApproved
          });

          if (policy.action === 'deny') {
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
              summary: policy.warningTag
                ? `${policy.warningTag} ${preview.summary}`
                : preview.summary,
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

          this.emit({ type: 'focus', paneId: ctx.paneId, focus: `正在执行 · ${preview.summary}` });

          const toolResultMsg = await executeOneToolCall(
            tc,
            effectiveWorkspaceDir,
            liveConfig,
            preview,
            record,
            isCollabTool,
            identicalToolRepeats
          );
          workingMessages.push(toolResultMsg);
        }
      }

      // Lifecycle Hook: after_turn (runs once when turn modified workspace files)
      if (
        !signal.aborted &&
        changedFilesMap.size > 0 &&
        config.hooks?.enabled &&
        config.hooks.afterTurnCommand?.trim() &&
        config.workspaceDir
      ) {
        const hookId = `hook-${Date.now()}`;
        const hookRec: ToolCallRecord = {
          id: hookId,
          name: 'hook:after_turn',
          args: { command: config.hooks.afterTurnCommand.trim() },
          status: 'running',
          risk: 'exec',
          startedAt: Date.now()
        };
        this.emit({ type: 'tool_start', paneId: ctx.paneId, messageId, toolCall: { ...hookRec } });
        try {
          const hookRes = await executeBuiltinOrMcpTool({
            workspaceDir: config.workspaceDir,
            paneHandle: ctx.handle,
            mcpManager: this.mcpManager,
            snapshotStore: this.snapshotStore,
            onSnapshotsChanged: () => undefined,
            name: 'run_command',
            args: { command: config.hooks.afterTurnCommand.trim(), timeout_ms: 30_000 },
            signal
          });
          hookRec.status = 'done';
          hookRec.result = hookRes.output;
          hookRec.finishedAt = Date.now();
        } catch (hookErr) {
          hookRec.status = 'error';
          hookRec.result = hookErr instanceof Error ? hookErr.message : String(hookErr);
          hookRec.finishedAt = Date.now();
        }
        this.emit({ type: 'tool_update', paneId: ctx.paneId, messageId, toolCall: { ...hookRec } });
      }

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
          projectName: ctx.projectName || (config.workspaceDir ? path.basename(config.workspaceDir) : '未关联项目'),
          conversationId: ctx.conversationId ?? null,
          endpointName: endpoint.name,
          protocol: endpoint.protocol,
          model: activeModel,
          inputTokens: totalInputTokens,
          outputTokens: totalOutputTokens,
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
          cachedInputTokens: totalCachedInputTokens || undefined,
          cacheWriteTokens: totalCacheWriteTokens || undefined,
          ttftMs,
          durationMs,
          steps: totalSteps,
          tokPerSec,
          estimatedCostUsd
        },
        reasoningDurationMs,
        changedFiles: Array.from(changedFilesMap.values()),
        aborted: signal.aborted
      });
    } catch (err) {
      const aborted = signal.aborted;
      const msg = err instanceof Error ? err.message : String(err);
      // Lifecycle Hook: after_turn (runs once when turn modified workspace files)
      if (
        !signal.aborted &&
        changedFilesMap.size > 0 &&
        config.hooks?.enabled &&
        config.hooks.afterTurnCommand?.trim() &&
        config.workspaceDir
      ) {
        const hookId = `hook-${Date.now()}`;
        const hookRec: ToolCallRecord = {
          id: hookId,
          name: 'hook:after_turn',
          args: { command: config.hooks.afterTurnCommand.trim() },
          status: 'running',
          risk: 'exec',
          startedAt: Date.now()
        };
        this.emit({ type: 'tool_start', paneId: ctx.paneId, messageId, toolCall: { ...hookRec } });
        try {
          const hookRes = await executeBuiltinOrMcpTool({
            workspaceDir: config.workspaceDir,
            paneHandle: ctx.handle,
            mcpManager: this.mcpManager,
            snapshotStore: this.snapshotStore,
            onSnapshotsChanged: () => undefined,
            name: 'run_command',
            args: { command: config.hooks.afterTurnCommand.trim(), timeout_ms: 30_000 },
            signal
          });
          hookRec.status = 'done';
          hookRec.result = hookRes.output;
          hookRec.finishedAt = Date.now();
        } catch (hookErr) {
          hookRec.status = 'error';
          hookRec.result = hookErr instanceof Error ? hookErr.message : String(hookErr);
          hookRec.finishedAt = Date.now();
        }
        this.emit({ type: 'tool_update', paneId: ctx.paneId, messageId, toolCall: { ...hookRec } });
      }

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
      this.snapshotStore.finishTurn(snapshotTurnTag);
      this.abortController = null;
      this.isRunning = false;
    }

    return lastAssistantText;
  }

  private async executeCollabTool(
    ctx: PaneRunContext,
    name: string,
    args: Record<string, unknown>
  ): Promise<string> {
    switch (name) {
      case 'list_panes':
        return JSON.stringify(
          this.collab.listPanes().map((p) => ({
            handle: p.handle,
            title: p.title,
            model: p.model,
            protocol: p.protocol,
            role: p.role,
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
          targetHandle: String(args.target_handle ?? '').replace(/^@/, ''),
          message: String(args.message ?? ''),
          relayDepth: ctx.relayDepth,
          autoTrigger: args.auto_trigger !== false
        });
      case 'spawn_pane':
        return this.collab.spawnPane({
          handle: String(args.handle ?? '').replace(/^@/, ''),
          title: String(args.title ?? 'Worker'),
          model: typeof args.model === 'string' ? args.model : undefined,
          approvalMode:
            args.approval_mode === 'read-only' ||
            args.approval_mode === 'ask' ||
            args.approval_mode === 'auto' ||
            args.approval_mode === 'unrestricted'
              ? args.approval_mode
              : undefined,
          promptProfileId: typeof args.prompt_profile_id === 'string' ? args.prompt_profile_id : undefined,
          initialTask: typeof args.initial_task === 'string' ? args.initial_task : undefined,
          relayDepth: ctx.relayDepth,
          fromHandle: ctx.handle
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
