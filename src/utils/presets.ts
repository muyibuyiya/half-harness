import { models, cleanPreset, problems, type Seat, type Preset } from '../../shared/ensemblePresets';
import type { HarnessConfig, ConversationRecord } from '../types';
import { clampEffortForProfile, inferReasoningProfile } from './reasoning';

export function choices(cfg: HarnessConfig) {
  return models(cfg).map(({ ep, m }) => ({
    ep,
    m,
    profile: m.reasoningProfile ?? inferReasoningProfile(m.id, ep.protocol)
  }));
}
export function makeSeat(
  cfg: HarnessConfig,
  i: number,
  handle: string,
  writer = false,
  lead = false
): Seat {
  const pool = choices(cfg);
  const first = pool.findIndex(
    ({ ep, m }) => ep.id === cfg.defaultEndpointId && m.id === cfg.defaultModel
  );
  const selected = lead
    ? pool.find(({ ep }) => ep.protocol !== 'local-cli')
    : pool[(Math.max(0, first) + i) % pool.length];
  const preferred = writer || lead ? 'engineering' : 'code-review';
  return {
    handle,
    title: handle,
    endpointId: selected?.ep.id ?? null,
    model: selected?.m.id ?? '',
    reasoningEffort: clampEffortForProfile(cfg.defaultReasoningEffort, selected?.profile ?? 'none'),
    approvalMode: writer || lead ? 'ask' : 'read-only',
    role: lead ? 'orchestrator' : 'standard',
    executionMode: 'execute',
    isolation: 0,
    promptProfileId: cfg.promptProfiles.find((p) => p.id === preferred)?.id ?? cfg.activePromptProfileId
  };
}
export function template(cfg: HarnessConfig, index: number, name: string, description: string): Preset {
  const handles = [
    ['alpha', 'beta'],
    ['build', 'review'],
    ['lead', 'build', 'review'],
    ['review1', 'review2', 'review3']
  ][index];
  return {
    id: crypto.randomUUID(),
    projectId: null,
    name,
    description,
    unified: index === 0 || index === 3,
    seats: handles.map((h, i) => makeSeat(cfg, i, h, h === 'build', h === 'lead'))
  };
}
export function newEnsemble(
  input: Preset,
  cfg: HarnessConfig,
  projectId: string | null
): ConversationRecord {
  const p = cleanPreset(input);
  if ((p.projectId && p.projectId !== projectId) || problems(p, cfg).length)
    throw Error('Invalid preset or unavailable model');
  const now = Date.now();
  return {
    id: crypto.randomUUID(),
    createdAt: now,
    updatedAt: now,
    title: p.name,
    sharedBoard: '',
    projectId,
    panes: p.seats.map(({ isolation, ...s }) => {
      const selected = choices(cfg).find(({ ep, m }) => ep.id === s.endpointId && m.id === s.model)!;
      return {
        ...s,
        id: 'pane-' + crypto.randomUUID(),
        messages: [],
        protocol: selected.ep.protocol,
        reasoningEffort: clampEffortForProfile(s.reasoningEffort, selected.profile),
        workspaceId: isolation ? 'unbound-' + isolation : undefined
      };
    })
  };
}

// Save the owner before requesting worktrees. An unbound group never resolves to the shared root.
export async function provisionGroups(
  conv: ConversationRecord,
  persist: () => Promise<void>,
  create: (name: string) => Promise<{ items: { id: string; branch: string }[] }>
) {
  const groups = [
    ...new Set(conv.panes.map((p) => p.workspaceId).filter((key): key is string => !!key))
  ];
  await persist();
  for (const group of groups) {
    const name = 'team-' + conv.id.slice(0, 8) + '-' + group.slice('unbound-'.length);
    const result = await create(name);
    const item = result.items.find((x) => x.branch === 'hh/' + name);
    if (!item) throw Error('Workspace unavailable');
    conv.panes.forEach((pane) => {
      if (pane.workspaceId === group) pane.workspaceId = item.id;
    });
    await persist();
  }
}
