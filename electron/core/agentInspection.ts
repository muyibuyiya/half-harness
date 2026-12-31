import { allowedModel } from '../../shared/team';
import type { PaneRunContext } from './agent';
import type { ModelCatalog } from './catalog';
import type { HarnessConfig, ToolDefinition } from './types';
import { resolveContextWindow } from '../../shared/contextWindow';
import { estimateTextTokens, estimateToolsTokens } from '../../shared/tokenEstimate';
import { getAllowedEfforts, inferReasoningProfile } from './reasoning';
import { runtimeLimits } from '../../shared/runtimeLimits';
import { leastAuthority } from './policy';

export const maxPanes = 4;

export function workerEndpoint(cfg: HarnessConfig) {
  return (
    cfg.endpoints.find((e) => e.enabled && e.id === cfg.orchestrator.workerEndpointId) ??
    cfg.endpoints.find((e) => e.enabled && e.id === cfg.defaultEndpointId) ??
    cfg.endpoints.find((e) => e.enabled) ??
    null
  );
}

// Keep credentials, endpoint names, addresses, local binary paths and custom prompts out of tool results.
export function availableModels(cfg: HarnessConfig, offset: unknown, catalog?: ModelCatalog) {
  const worker = workerEndpoint(cfg);
  const start = typeof offset === 'number' && Number.isSafeInteger(offset) && offset >= 0 ? offset : 0;
  const entries = cfg.endpoints.flatMap((ep, index) =>
    ep.enabled ? ep.models.filter((m) => m.enabled && m.id.trim() && allowedModel(cfg,ep.id,m.id)).map((m) => ({ ep, index, m })) : []
  );
  const models = entries.slice(start, start + 20).map(({ ep, index, m }) => ({
    endpoint: 'endpoint-' + (index + 1),
    protocol: ep.protocol,
    id: m.id,
    onWorkerEndpoint: ep === worker,
    contextWindow: resolveContextWindow({
      modelContextWindow: m.contextWindow,
      catalogContextWindow: catalog?.lookup(m.id, ep.protocol)?.contextWindow,
      modelId: m.id
    }),
    reasoningEfforts: getAllowedEfforts(m.reasoningProfile ?? inferReasoningProfile(m.id, ep.protocol))
  }));
  return {
    scope: 'authorized invitations only, user confirmation required, connectivity not tested',
    total: entries.length,
    nextOffset: start + models.length < entries.length ? start + models.length : null,
    models
  };
}

export function capabilities(
  ctx: PaneRunContext,
  cfg: HarnessConfig,
  tools: ToolDefinition[],
  paneCount: number,
  model: string,
  hasWorkspace: boolean
) {
  const has = (name: string) => tools.some((t) => t.source === 'collab' && t.name === name);
  const leadBlock =
    ctx.role !== 'orchestrator'
      ? 'not_orchestrator'
      : !cfg.orchestrator.enabled
      ? 'orchestrator_disabled'
      : null;
  const bus = cfg.ensemble;
  const relayBlock = !bus.busEnabled
    ? 'relay_paused'
    : ctx.relayDepth >= bus.maxAutoRelayHops
    ? 'hop_limit'
    : null;
  const plan = ctx.executionMode === 'plan';
  const ceiling = plan ? 'read-only' : ctx.delegationLimit ?? ctx.approvalMode;
  const state = (reason: string | null) => ({ available: !reason, reason });
  return {
    pane: ctx.handle,
    role: ctx.role,
    model,
    taskId: ctx.taskId ?? null,
    workspace: ctx.workspaceId ? 'worktree' : hasWorkspace ? 'shared' : 'scratch',
    approvalMode: ctx.approvalMode,
    executionMode: ctx.executionMode ?? 'execute',
    unattended: !!ctx.unattended,
    delegationLimit: ceiling,
    workerApprovalCeiling: leastAuthority(ceiling, cfg.orchestrator.workerApprovalMode ?? 'read-only'),
    tools: tools.map((t) => t.name),
    capabilities: {
      run_command: plan || ctx.approvalMode === 'read-only' ? 'blocked' : 'subject_to_command_policy',
      autoRelay: state(relayBlock),
      list_tasks: state(has('list_tasks') ? null : 'no_task_board'),
      create_task: state(
        leadBlock ??
          (plan
            ? 'plan_mode'
            : !ctx.conversationId
            ? 'no_conversation'
            : !has('create_task')
            ? 'tool_unavailable'
            : relayBlock)
      ),
      spawnRequiresConfirmation:true,
      spawn_pane: state(
        leadBlock ??
          (!has('spawn_pane') ? 'tool_unavailable' : paneCount >= maxPanes ? 'pane_limit' : null)
      ),
      list_available_models: state(
        leadBlock ?? (has('list_available_models') ? null : 'tool_unavailable')
      )
    },
    limits: {
      paneCount,
      maxPanes,
      relayDepth: ctx.relayDepth,
      maxAutoRelayHops: bus.maxAutoRelayHops,
      concurrency: runtimeLimits(cfg.runtimeLimits)
    }
  };
}

export function contextUsage(
  historyTokens: number,
  systemPrompt: string,
  tools: ToolDefinition[],
  contextWindow: number,
  windowSource: string,
  model: string,
  reportedRunTokens: { inputTokens: number; outputTokens: number; reportedSteps: number } | null
) {
  const systemTokens = estimateTextTokens(systemPrompt);
  const toolTokens = estimateToolsTokens(tools);
  const estimatedTokens = historyTokens + systemTokens + toolTokens;
  return {
    model,
    contextWindow,
    windowSource,
    estimatedTokens,
    estimatedRemainingTokens: Math.max(0, contextWindow - estimatedTokens),
    estimatedPercent: Math.round((estimatedTokens * 1000) / contextWindow) / 10,
    breakdown: { historyTokens, systemTokens, toolTokens },
    reportedRunTokens,
    note: 'Approximate current context before this result, without output reserve. Reported tokens are cumulative for this run where provided, not context occupancy.'
  };
}
