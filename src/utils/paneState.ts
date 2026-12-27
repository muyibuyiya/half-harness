import type { HarnessConfig, PaneDescriptor, PaneState, SavedPaneRecord } from '../types';
import { clampEffortForProfile, inferReasoningProfile } from './reasoning';

const LEGACY_PROMPT_ID_MAP: Record<string, string> = {
  'claude-engineer': 'engineering',
  'architect-reviewer': 'code-review',
  'minimal-raw': 'minimal'
};

export function toDescriptor(p: PaneState): PaneDescriptor {
  return {
    id: p.id,
    temporary: p.temporary,
    handle: p.handle,
    title: p.title,
    endpointId: p.endpointId,
    protocol: p.protocol,
    model: p.model,
    reasoningEffort: p.reasoningEffort,
    approvalMode: p.approvalMode,
    executionMode: p.executionMode ?? 'execute',
    contextWindowOverride: p.contextWindowOverride,
    workspaceId: p.workspaceId,
    promptProfileId: p.promptProfileId,
    role: p.role,
    running: p.running
  };
}

export function toSavedPane(p: PaneState): SavedPaneRecord {
  return {
    id: p.id,
    temporary: p.temporary,
    handle: p.handle,
    title: p.title,
    endpointId: p.endpointId,
    protocol: p.protocol,
    model: p.model,
    reasoningEffort: p.reasoningEffort,
    approvalMode: p.approvalMode,
    executionMode: p.executionMode ?? 'execute',
    contextWindowOverride: p.contextWindowOverride,
    workspaceId: p.workspaceId,
    promptProfileId: p.promptProfileId,
    role: p.role,
    messages: p.messages
  };
}

export function normalizePromptProfileId(id: string | undefined, cfg: HarnessConfig): string {
  const mapped = id ? LEGACY_PROMPT_ID_MAP[id] ?? id : '';
  if (mapped && cfg.promptProfiles.some((p) => p.id === mapped)) return mapped;
  return cfg.activePromptProfileId || cfg.promptProfiles[0]?.id || 'engineering';
}

export function fromSavedPane(s: SavedPaneRecord, cfg: HarnessConfig): PaneState {
  return {
    ...s,
    endpointId: s.endpointId ?? cfg.defaultEndpointId,
    protocol: s.protocol ?? 'openai-responses',
    reasoningEffort: s.reasoningEffort ?? cfg.defaultReasoningEffort,
    executionMode: s.executionMode ?? 'execute',
    promptProfileId: s.temporary ? s.promptProfileId : normalizePromptProfileId(s.promptProfileId, cfg),
    running: false,
    focus: null,
    pendingApproval: null,
    hasPausedInbox: false,
    queuedPrompts: [],
    plan: null
  };
}

export function createInitialPane(cfg: HarnessConfig): PaneState {
  const defaultEp =
    cfg.endpoints.find((e) => e.id === cfg.defaultEndpointId && e.enabled) ??
    cfg.endpoints.find((e) => e.enabled && e.models.some((m) => m.enabled)) ??
    null;
  const firstModel =
    (defaultEp?.models.some((m) => m.enabled && m.id === cfg.defaultModel)
      ? cfg.defaultModel
      : defaultEp?.models.find((m) => m.enabled)?.id) ?? '';
  const profile = firstModel
    ? defaultEp?.models.find((m) => m.id === firstModel)?.reasoningProfile ??
      inferReasoningProfile(firstModel, defaultEp?.protocol ?? 'openai-responses')
    : 'none';

  return {
    id: `pane-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    handle: 'lead',
    title: 'Primary',
    endpointId: defaultEp?.id ?? null,
    protocol: defaultEp?.protocol ?? 'openai-responses',
    model: firstModel,
    reasoningEffort: clampEffortForProfile(cfg.defaultReasoningEffort, profile),
    approvalMode: cfg.approvalMode,
    executionMode: 'execute',
    promptProfileId: normalizePromptProfileId(cfg.activePromptProfileId, cfg),
    role: 'standard',
    running: false,
    messages: [],
    focus: null,
    pendingApproval: null,
    hasPausedInbox: false,
    queuedPrompts: [],
    plan: null
  };
}
