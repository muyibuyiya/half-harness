import type { HarnessConfig, SavedPaneRecord, ApprovalMode, ReasoningEffort } from './types';

export interface Seat
  extends Pick<
    SavedPaneRecord,
    | 'handle'
    | 'title'
    | 'endpointId'
    | 'model'
    | 'role'
    | 'approvalMode'
    | 'promptProfileId'
    | 'reasoningEffort'
  > {
  executionMode: 'plan' | 'execute';
  isolation: number;
}
export interface Preset {
  recommendable?: boolean;
  id: string;
  name: string;
  description: string;
  projectId: string | null;
  unified: boolean;
  seats: Seat[];
}
export type PresetAction =
  | { type: 'list' }
  | { type: 'save'; preset: Preset; revision: number }
  | { type: 'delete'; id: string; revision: number };
export type Library = { revision: number; items: Preset[] };
export type PresetAPI = (project: string | null, action: PresetAction) => Promise<Library>;
export const approvals: ApprovalMode[] = ['read-only', 'ask', 'auto', 'unrestricted'];
const efforts: ReasoningEffort[] = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
export function models(config: HarnessConfig) {
  return config.endpoints
    .filter((e) => e.enabled)
    .flatMap((ep) => ep.models.filter((m) => m.enabled && m.id.trim()).map((m) => ({ ep, m })));
}
export function problems(p: Preset, cfg?: HarnessConfig) {
  const errors = new Set<'name' | 'seats' | 'handle' | 'lead' | 'model' | 'profile' | 'invalid'>();
  if (!p.name.trim() || p.name.length > 64 || p.description.length > 400) errors.add('name');
  if (p.seats.length < 2 || p.seats.length > 4) errors.add('seats');
  if (p.seats.filter((s) => s.role === 'orchestrator').length > 1) errors.add('lead');
  const handles = new Set<string>();
  for (const s of p.seats) {
    if (!/^[a-zA-Z0-9_-]{1,48}$/.test(s.handle) || handles.has(s.handle.toLowerCase()))
      errors.add('handle');
    handles.add(s.handle.toLowerCase());
    if (
      !s.title.trim() ||
      s.title.length > 100 ||
      !approvals.includes(s.approvalMode) ||
      !efforts.includes(s.reasoningEffort) ||
      !['execute', 'plan'].includes(s.executionMode) ||
      !['standard', 'orchestrator'].includes(s.role) ||
      !Number.isInteger(s.isolation) ||
      s.isolation < 0 ||
      s.isolation > 4
    )
      errors.add('invalid');
    if (
      !s.model ||
      !s.endpointId ||
      (cfg &&
        !cfg.endpoints.some(
          (e) =>
            e.id === s.endpointId && e.enabled && e.models.some((m) => m.enabled && m.id === s.model)
        ))
    )
      errors.add('model');
    if (!s.promptProfileId || (cfg && !cfg.promptProfiles.some((x) => x.id === s.promptProfileId)))
      errors.add('profile');
    if (
      cfg &&
      s.role === 'orchestrator' &&
      (!cfg.orchestrator.enabled ||
        cfg.endpoints.find((e) => e.id === s.endpointId)?.protocol === 'local-cli')
    )
      errors.add('lead');
  }
  return [...errors];
}

// Never persist a pane, endpoint or prompt object. Only explicitly selected fields cross the storage boundary.
export function cleanPreset(p: Preset): Preset {
  if (
    !p ||
    typeof p.name !== 'string' ||
    typeof p.description !== 'string' ||
    typeof p.unified !== 'boolean' ||
    typeof p.id !== 'string' ||
    !p.id ||
    !(p.projectId === null || (typeof p.projectId === 'string' && p.projectId)) ||
    !Array.isArray(p.seats) ||
    p.seats.some(
      (s) =>
        !s ||
        [s.title, s.handle, s.model, s.endpointId, s.promptProfileId].some((v) => typeof v !== 'string')
    ) ||
    problems(p).length
  )
    throw Error('Invalid ensemble preset');
  return {
    id: p.id,
    projectId: p.projectId,
    name: p.name.trim(),
    recommendable: p.recommendable === true,
    description: p.description.trim(),
    unified: p.unified,
    seats: p.seats.map(
      ({
        handle,
        title,
        endpointId,
        model,
        role,
        approvalMode,
        promptProfileId,
        reasoningEffort,
        executionMode,
        isolation
      }) => ({
        handle,
        title: title.trim(),
        endpointId,
        model,
        role,
        approvalMode,
        promptProfileId,
        reasoningEffort,
        executionMode,
        isolation
      })
    )
  };
}
export function capture(panes: SavedPaneRecord[]): Seat[] {
  const groups = [...new Set(panes.map((x) => x.workspaceId).filter(Boolean))];
  return panes.map(
    ({
      handle,
      title,
      endpointId,
      model,
      role,
      approvalMode,
      promptProfileId,
      reasoningEffort,
      executionMode,
      workspaceId
    }) => ({
      handle,
      title: title || handle,
      endpointId,
      model,
      role,
      approvalMode,
      promptProfileId,
      reasoningEffort,
      executionMode: executionMode ?? 'execute',
      isolation: workspaceId ? groups.indexOf(workspaceId) + 1 : 0
    })
  );
}
