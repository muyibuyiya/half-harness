import { allowedModel, validWorkerPool } from '../../shared/team';
import type { McpManager } from './mcp';
import { evaluateToolPolicy } from './policy';
import { singleInference } from './runtimeHost';
import type { SnapshotStore } from './snapshots';
import { checkWorktreePath, BUILTIN_TOOLS, executeBuiltinOrMcpTool, previewToolAction } from './tools';
import type {
  ApiEndpointConfig,
  ApprovalMode,
  ExecutionMode,
  HarnessConfig,
  LlmMessage,
  ToolDefinition
} from './types';

const RESEARCH_TOOL_NAMES = new Set([
  'read_file',
  'list_files',
  'search_in_files',
  'web_search',
  'fetch_url',
  'load_skill'
]);

const EXECUTE_SUBAGENT_TOOL_NAMES = new Set([
  ...RESEARCH_TOOL_NAMES,
  'write_file',
  'edit_file',
  'delete_file',
  'run_command'
]);

const RESEARCH_SYSTEM_PROMPT = [
  'You are an isolated read-only Research Subagent inside Half Harness.',
  'Your job is to thoroughly investigate the requested question or codebase area using ONLY read-only tools, then return a concise, high-signal Markdown report for the main agent.',
  'Guidelines:',
  '- Batch independent file reads and searches efficiently.',
  '- Always cite exact relative file paths, symbol names, and key line numbers when reporting codebase facts.',
  '- Keep your final answer dense, structured, and directly actionable (target 300-1200 words) so the main agent does not need to re-read all raw files.',
  '- Never fabricate file paths or contents you did not observe.'
].join('\n');

const APPROVAL_RANK: Record<ApprovalMode, number> = {
  'read-only': 0,
  ask: 1,
  auto: 2,
  unrestricted: 3
};

function leastApproval(...modes: ApprovalMode[]): ApprovalMode {
  return modes.reduce((acc, cur) => (APPROVAL_RANK[cur] < APPROVAL_RANK[acc] ? cur : acc));
}

function resolveSubagentEndpointAndModel(opts: {
  beforeSend?: () => void;
  requestedModel?: string;
  config: HarnessConfig;
  fallbackEndpoint: ApiEndpointConfig;
  fallbackModel: string;
}): { endpoint: ApiEndpointConfig; model: string } {
  const { beforeSend, requestedModel, config, fallbackEndpoint, fallbackModel } = opts;
  const trimmedReq = requestedModel?.trim();

  // Guarded temporary seats are strictly locked to their own authorized endpoint & model
  if (beforeSend) {
    if (trimmedReq && trimmedReq !== fallbackModel) {
      throw new Error(
        `Temporary seat cannot delegate to "${trimmedReq}"; it is restricted to its authorized model "${fallbackModel}".`
      );
    }
    return { endpoint: fallbackEndpoint, model: fallbackModel };
  }

  if (trimmedReq) {
    if (trimmedReq === fallbackModel) {
      return { endpoint: fallbackEndpoint, model: fallbackModel };
    }
    if (
      config.orchestrator.workerEndpointId &&
      config.orchestrator.workerModel === trimmedReq
    ) {
      const configuredEp = config.endpoints.find(
        (e) => e.id === config.orchestrator.workerEndpointId && e.enabled && e.protocol !== 'local-cli'
      );
      if (configuredEp) return { endpoint: configuredEp, model: trimmedReq };
    }
    const pool = validWorkerPool(config.ensemble.workerPool) ? config.ensemble.workerPool : [];
    for (const entry of pool) {
      if (entry.model !== trimmedReq) continue;
      if (!allowedModel(config, entry.endpointId, trimmedReq)) continue;
      const ep = config.endpoints.find((e) => e.id === entry.endpointId);
      if (ep) return { endpoint: ep, model: trimmedReq };
    }
    throw new Error(
      `Model "${trimmedReq}" is not authorized for subagent delegation. Authorize it in Settings → Orchestrator → Model Pool or omit the model parameter.`
    );
  }

  const workerEp =
    config.orchestrator.workerEndpointId && config.orchestrator.workerModel
      ? config.endpoints.find(
          (e) =>
            e.id === config.orchestrator.workerEndpointId &&
            e.enabled &&
            e.protocol !== 'local-cli'
        ) ?? null
      : null;

  return {
    endpoint: workerEp ?? fallbackEndpoint,
    model: workerEp && config.orchestrator.workerModel ? config.orchestrator.workerModel : fallbackModel
  };
}

/**
 * Runs a disposable, isolated read-only research loop in its own context window
 * so broad codebase/doc exploration does not bloat the main conversation.
 */
export async function runResearchSubagent(opts: {
  /** Guarded seats can only delegate to their own authorized model. */
  beforeSend?: () => void;
  goal: string;
  scopeHint?: string;
  maxSteps?: number;
  config: HarnessConfig;
  fallbackEndpoint: ApiEndpointConfig;
  fallbackModel: string;
  workspaceDir: string;
  isolated?: boolean;
  defaultScratchDir?: string;
  mcpManager: McpManager;
  snapshotStore: SnapshotStore;
  onProgress?: (log: string) => void;
  signal?: AbortSignal;
}): Promise<string> {
  const {
    goal,
    scopeHint,
    config,
    fallbackEndpoint,
    fallbackModel,
    workspaceDir,
    defaultScratchDir,
    mcpManager,
    snapshotStore,
    onProgress,
    signal
  } = opts;

  const maxSteps = Math.min(18, Math.max(3, Math.round(opts.maxSteps ?? 12)));

  // Prefer configured fast worker model if available; otherwise inherit parent endpoint/model
  const workerEp =
    !opts.beforeSend && config.orchestrator.workerEndpointId && config.orchestrator.workerModel
      ? config.endpoints.find(
          (e) => e.id === config.orchestrator.workerEndpointId && e.enabled
        ) ?? null
      : null;

  const endpoint = workerEp ?? fallbackEndpoint;
  const model = workerEp && config.orchestrator.workerModel
    ? config.orchestrator.workerModel
    : fallbackModel;

  const readOnlyTools: ToolDefinition[] = BUILTIN_TOOLS.filter((t) =>
    RESEARCH_TOOL_NAMES.has(t.name)
  );

  const userTask = [
    `Research Goal:\n${goal.trim()}`,
    scopeHint?.trim() ? `\nScope / Starting Hint:\n${scopeHint.trim()}` : '',
    workspaceDir ? `\nWorkspace Directory: ${workspaceDir}` : ''
  ]
    .filter(Boolean)
    .join('\n');

  const messages: LlmMessage[] = [{ role: 'user', content: userTask }];
  const progressLines: string[] = [
    `[Research Subagent] 模型：${model} · 隔离只读上下文（上限 ${maxSteps} 步）`
  ];
  const emitProgress = (line: string) => {
    progressLines.push(line);
    onProgress?.(progressLines.slice(-14).join('\n'));
  };
  onProgress?.(progressLines.join('\n'));

  const startedAt = Date.now();
  let finalText = '';
  let stepsUsed = 0;
  let filesReadCount = 0;
  let totalTokens = 0;
  const localAbort = signal ?? AbortSignal.timeout(120_000);

  for (let step = 0; step < maxSteps; step++) {
    if (localAbort.aborted) break;
    stepsUsed++;
    emitProgress(`· 第 ${step + 1} 步：分析并检索中…`);

    const turn = await singleInference({
      beforeSend: opts.beforeSend,
      endpoint,
      model,
      reasoningEffort: 'low',
      systemPrompt: RESEARCH_SYSTEM_PROMPT,
      messages,
      tools: readOnlyTools,
      workspaceDir: workspaceDir || defaultScratchDir,
      onTextDelta: () => undefined,
      signal: localAbort
    });

    if (turn.usage) {
      totalTokens += turn.usage.inputTokens + turn.usage.outputTokens;
    }
    if (turn.text.trim()) {
      finalText = turn.text.trim();
    }

    for (const m of messages) if (m.role === 'tool') delete m.images;
    messages.push({
      role: 'assistant',
      content: turn.text,
      reasoningContent: turn.reasoningContent,
      toolCalls: turn.toolCalls.length ? turn.toolCalls : undefined
    });

    if (turn.toolCalls.length === 0) break;

    for (const tc of turn.toolCalls) {
      if (localAbort.aborted) break;
      if (!RESEARCH_TOOL_NAMES.has(tc.name)) {
        messages.push({
          role: 'tool',
          toolCallId: tc.id,
          toolName: tc.name,
          content: `Denied: tool "${tc.name}" is not available in read-only Research Subagent.`
        });
        continue;
      }

      if(opts.isolated && tc.args.path !== undefined) checkWorktreePath(workspaceDir,tc.args.path);
      const preview = previewToolAction(workspaceDir, tc.name, tc.args, defaultScratchDir);
      if (tc.name === 'read_file') filesReadCount++;
      emitProgress(`  ↳ ${preview.summary}`);

      try {
        const res = await executeBuiltinOrMcpTool({
          workspaceDir,
          defaultScratchDir,
          paneHandle: 'research-subagent',
          mcpManager,
          snapshotStore,
          onSnapshotsChanged: () => undefined,
          name: tc.name,
          args: tc.args,
          signal: localAbort
        });
        messages.push({
          role: 'tool',
          toolCallId: tc.id,
          toolName: tc.name,
          images: res.images,
          content: res.output
        });
      } catch (err) {
        messages.push({
          role: 'tool',
          toolCallId: tc.id,
          toolName: tc.name,
          content: `Error: ${err instanceof Error ? err.message : String(err)}`
        });
      }
    }
  }

  const secs = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
  const header = `### Research Subagent Report (${model} · ${stepsUsed} steps · ${filesReadCount} reads · ~${totalTokens.toLocaleString()} isolated tok · ${secs}s)`;
  if (!finalText) {
    finalText = 'Research subagent reached its step limit without a final narrative summary.';
  }
  return `${header}\n\n${finalText}`;
}

export interface HeadlessSubagentResult {
  output: string;
  changedFiles: Array<{ filePath: string; diff: string }>;
  model: string;
  mode: 'read-only' | 'execute';
  stepsUsed: number;
  totalTokens: number;
}

/**
 * Runs a headless Orchestrator subagent in an isolated context window without opening split panes.
 * Respects workerPool authorization, permission ceilings, PolicyEngine boundaries, and SnapshotStore checkpoints.
 */
export async function runHeadlessSubagent(opts: {
  beforeSend?: () => void;
  role: string;
  task: string;
  mode?: 'read-only' | 'execute';
  approvedExecute?: boolean;
  requestedModel?: string;
  scopeHint?: string;
  maxSteps?: number;
  parentApprovalMode: ApprovalMode;
  parentExecutionMode: ExecutionMode;
  turnMessageId?: string;
  config: HarnessConfig;
  fallbackEndpoint: ApiEndpointConfig;
  fallbackModel: string;
  workspaceDir: string;
  isolated?: boolean;
  defaultScratchDir?: string;
  mcpManager: McpManager;
  snapshotStore: SnapshotStore;
  onSnapshotsChanged?: () => void;
  onProgress?: (log: string) => void;
  signal?: AbortSignal;
}): Promise<HeadlessSubagentResult> {
  const {
    beforeSend,
    task,
    requestedModel,
    scopeHint,
    parentApprovalMode,
    parentExecutionMode,
    turnMessageId,
    config,
    fallbackEndpoint,
    fallbackModel,
    workspaceDir,
    isolated,
    defaultScratchDir,
    mcpManager,
    snapshotStore,
    onSnapshotsChanged,
    onProgress,
    signal
  } = opts;

  const role = opts.role.trim().slice(0, 60) || 'Subagent';
  const maxSteps = Math.min(24, Math.max(3, Math.round(opts.maxSteps ?? 14)));

  const { endpoint, model } = resolveSubagentEndpointAndModel({
    beforeSend,
    requestedModel,
    config,
    fallbackEndpoint,
    fallbackModel
  });

  const wantExecute = opts.mode === 'execute';
  const workerCap = config.orchestrator.workerApprovalMode ?? 'read-only';
  const ceiling = leastApproval(parentApprovalMode, workerCap);
  const canExecute =
    wantExecute &&
    parentExecutionMode !== 'plan' &&
    (ceiling === 'auto' ||
      ceiling === 'unrestricted' ||
      (Boolean(opts.approvedExecute) && parentApprovalMode !== 'read-only' && workerCap !== 'read-only'));

  const effectiveMode: 'read-only' | 'execute' = canExecute ? 'execute' : 'read-only';
  const effectivePolicyApproval: ApprovalMode =
    effectiveMode === 'execute'
      ? ceiling === 'unrestricted'
        ? 'unrestricted'
        : 'auto'
      : 'read-only';

  const allowedNames = effectiveMode === 'execute' ? EXECUTE_SUBAGENT_TOOL_NAMES : RESEARCH_TOOL_NAMES;
  const tools: ToolDefinition[] = BUILTIN_TOOLS.filter((t) => allowedNames.has(t.name));
  const toolMap = new Map(tools.map((t) => [t.name, t]));

  const systemPrompt = [
    `You are a headless Orchestrator Subagent (${role}) inside Half Harness.`,
    effectiveMode === 'execute'
      ? 'You are authorized for scoped execution (reads, targeted file edits, and safe verification commands within workspace boundaries).'
      : 'You are strictly read-only. Investigate thoroughly using read-only tools and do not attempt writes or shell execution.',
    'Guidelines:',
    '- Stay strictly focused on the assigned task and return a concise, high-signal Markdown deliverable for the Orchestrator lead.',
    '- Cite exact relative file paths, symbol names, and verification results.',
    '- Never fabricate file contents, command outputs, or edits.',
    isolated
      ? '- You are running inside an isolated Git worktree. Operate only inside the current working directory.'
      : ''
  ]
    .filter(Boolean)
    .join('\n');

  const userTask = [
    `Assigned Role: ${role}`,
    `Task:\n${task.trim()}`,
    scopeHint?.trim() ? `\nScope Hint:\n${scopeHint.trim()}` : '',
    workspaceDir ? `\nWorkspace Directory: ${workspaceDir}` : ''
  ]
    .filter(Boolean)
    .join('\n');

  const messages: LlmMessage[] = [{ role: 'user', content: userTask }];
  const modeBadge = effectiveMode === 'execute' ? '受控执行' : '只读';
  const progressLines: string[] = [
    `[无头子代理 · ${role}] 模型：${model} · 模式：${modeBadge}（上限 ${maxSteps} 步）`
  ];
  if (wantExecute && effectiveMode === 'read-only') {
    progressLines.push('· 提示：当前权限上限或规划模式限制为只读，已自动降级为只读模式。');
  }
  const emitProgress = (line: string) => {
    progressLines.push(line);
    onProgress?.(progressLines.slice(-16).join('\n'));
  };
  onProgress?.(progressLines.join('\n'));

  const startedAt = Date.now();
  let finalText = '';
  let stepsUsed = 0;
  let totalTokens = 0;
  const changedFilesMap = new Map<string, string>();
  const localAbort = signal ?? AbortSignal.timeout(180_000);

  for (let step = 0; step < maxSteps; step++) {
    if (localAbort.aborted) break;
    stepsUsed++;
    emitProgress(`· 第 ${step + 1} 步：推理与执行中…`);

    const turn = await singleInference({
      beforeSend,
      endpoint,
      model,
      reasoningEffort: effectiveMode === 'execute' ? 'medium' : 'low',
      systemPrompt,
      messages,
      tools,
      workspaceDir: workspaceDir || defaultScratchDir,
      onTextDelta: () => undefined,
      signal: localAbort
    });

    if (turn.usage) {
      totalTokens += turn.usage.inputTokens + turn.usage.outputTokens;
    }
    if (turn.text.trim()) {
      finalText = turn.text.trim();
    }

    for (const m of messages) if (m.role === 'tool') delete m.images;
    messages.push({
      role: 'assistant',
      content: turn.text,
      reasoningContent: turn.reasoningContent,
      toolCalls: turn.toolCalls.length ? turn.toolCalls : undefined
    });

    if (turn.toolCalls.length === 0) break;

    for (const tc of turn.toolCalls) {
      if (localAbort.aborted) break;
      const def = toolMap.get(tc.name);
      if (!def || !allowedNames.has(tc.name)) {
        messages.push({
          role: 'tool',
          toolCallId: tc.id,
          toolName: tc.name,
          content: `Denied: tool "${tc.name}" is not available in headless subagent (${effectiveMode}).`
        });
        continue;
      }

      if (isolated && tc.args.path !== undefined) checkWorktreePath(workspaceDir, tc.args.path);
      const preview = previewToolAction(workspaceDir, tc.name, tc.args, defaultScratchDir);
      const policy = evaluateToolPolicy({
        toolName: tc.name,
        args: tc.args,
        risk: def.risk,
        isCollabTool: false,
        executionMode: effectiveMode === 'execute' ? 'execute' : 'plan',
        approvalMode: effectivePolicyApproval,
        config,
        workspaceDir,
        resolvedFilePath: preview.filePath,
        sessionAutoApproved: new Set()
      });

      if (policy.action !== 'allow') {
        const denyReason =
          policy.reason ||
          `Blocked by headless subagent policy (${policy.action}) for "${preview.summary}".`;
        emitProgress(`  ✕ 策略拦截：${preview.summary}`);
        messages.push({
          role: 'tool',
          toolCallId: tc.id,
          toolName: tc.name,
          content: `Denied: ${denyReason}`
        });
        continue;
      }

      emitProgress(`  ↳ ${preview.summary}`);
      try {
        const res = await executeBuiltinOrMcpTool({
          workspaceDir,
          defaultScratchDir,
          paneHandle: `subagent:${role}`,
          turnMessageId,
          mcpManager,
          snapshotStore,
          onSnapshotsChanged: () => onSnapshotsChanged?.(),
          name: tc.name,
          args: tc.args,
          signal: localAbort
        });
        if (res.diff && res.filePath) {
          changedFilesMap.set(res.filePath, res.diff);
        }
        messages.push({
          role: 'tool',
          toolCallId: tc.id,
          toolName: tc.name,
          images: res.images,
          content: res.output
        });
      } catch (err) {
        messages.push({
          role: 'tool',
          toolCallId: tc.id,
          toolName: tc.name,
          content: `Error: ${err instanceof Error ? err.message : String(err)}`
        });
      }
    }
  }

  const secs = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
  const changedFiles = Array.from(changedFilesMap.entries()).map(([filePath, diff]) => ({
    filePath,
    diff
  }));
  const changedNote = changedFiles.length ? ` · ${changedFiles.length} files modified` : '';
  const header = `### Headless Subagent Report [${role}] (${model} · ${effectiveMode} · ${stepsUsed} steps${changedNote} · ~${totalTokens.toLocaleString()} isolated tok · ${secs}s)`;
  if (!finalText) {
    finalText = `Subagent "${role}" reached its step limit without a final narrative summary.`;
  }

  return {
    output: `${header}\n\n${finalText}`,
    changedFiles,
    model,
    mode: effectiveMode,
    stepsUsed,
    totalTokens
  };
}
