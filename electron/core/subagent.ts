import type { McpManager } from './mcp';
import { singleInference } from './runtimeHost';
import type { SnapshotStore } from './snapshots';
import { checkWorktreePath, BUILTIN_TOOLS, executeBuiltinOrMcpTool, previewToolAction } from './tools';
import type { ApiEndpointConfig, HarnessConfig, LlmMessage, ToolDefinition } from './types';

const RESEARCH_TOOL_NAMES = new Set([
  'read_file',
  'list_files',
  'search_in_files',
  'web_search',
  'fetch_url',
  'load_skill'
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
