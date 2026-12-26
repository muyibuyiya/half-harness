import type {
  ApprovalMode,
  ChatMessage,
  ConversationRecord,
  HarnessConfig,
  PaneDescriptor,
  SavedPaneRecord
} from './types';

export interface Invite {
  handle: string;
  endpointId: string;
  model: string;
  promptProfileId: string;
  approvalMode: 'ask' | 'read-only';
  workspaceId?: string;
  task: string;
}
export interface JoinRequest {
  conversationId: string;
  projectId: string | null;
  source: string;
  messageId: string;
  workers: Invite[];
  context: string;
  promote: boolean;
  send: boolean;
}
export type JoinAPI = (request: JoinRequest) => Promise<SavedPaneRecord[]>;
type WorkerPool = NonNullable<HarnessConfig['ensemble']['workerPool']>;
export function validWorkerPool(value: unknown): value is WorkerPool {
  return (
    Array.isArray(value) &&
    value.every(
      (entry) =>
        entry &&
        typeof entry.endpointId === 'string' &&
        entry.endpointId.trim() &&
        typeof entry.model === 'string' &&
        entry.model.trim()
    )
  );
}

export function allowedModel(cfg: HarnessConfig, endpointId: string | null, model: string) {
  return (
    validWorkerPool(cfg.ensemble.workerPool) &&
    cfg.ensemble.workerPool.some((x) => x.endpointId === endpointId && x.model === model) &&
    cfg.endpoints.some(
      (e) =>
        e.enabled &&
        e.protocol !== 'local-cli' &&
        e.id === endpointId &&
        e.models.some((m) => m.id === model && m.enabled)
    )
  );
}
export function workerLimit(
  source: Pick<PaneDescriptor, 'executionMode' | 'approvalMode'>,
  cfg: HarnessConfig,
  override?: ApprovalMode | 'inherit'
) {
  return source.executionMode === 'plan' ||
    [source.approvalMode, override, cfg.orchestrator.workerApprovalMode ?? 'read-only'].includes(
      'read-only'
    )
    ? 'read-only'
    : 'ask';
}
export function shareText(
  messages: ChatMessage[],
  mode: 'task' | 'summary' | 'full',
  proposalId?: string
) {
  const end =
    proposalId === undefined ? messages.length : messages.findIndex((m) => m.id === proposalId) + 1;
  const history = messages.slice(0, end).filter((m) => m.content.trim() && !m.fromPaneHandle);
  const task = history.filter((m) => m.role === 'user' && !m.isCompactionSummary).at(-1);
  if (mode === 'task') return task?.content ?? '';
  if (mode === 'full') return history.map((m) => m.role + '\n' + m.content).join('\n\n');
  const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n) + '…' : s);
  return [
    task && clip(task.content, 1200),
    ...history
      .filter((m) => m.role === 'assistant' || m.isCompactionSummary)
      .slice(-2)
      .map((m) => clip(m.content, 600))
  ]
    .filter(Boolean)
    .join('\n\n');
}
export function invitationText(task: string, context: string) {
  return [task.trim(), context.trim()].filter(Boolean).join('\n\n---\n\n');
}
export function validateTeam(
  req: JoinRequest,
  conv: ConversationRecord | undefined,
  cfg: HarnessConfig,
  override?: ApprovalMode | 'inherit'
) {
  if (
    !conv ||
    conv.id !== req.conversationId ||
    conv.projectId !== req.projectId ||
    conv.muteEnsembleSuggestions ||
    cfg.ensemble.suggestions === 'off'
  )
    throw Error('Conversation changed or suggestions disabled.');
  const source = conv.panes.find((p) => p.id === req.source);
  const proposal = source?.messages
    .find((m) => m.id === req.messageId)
    ?.toolCalls?.find(
      (t) =>
        (t.name === 'propose_ensemble' || t.name === 'spawn_pane') &&
        t.status === 'done' &&
        t.ensembleSuggestion
    )?.ensembleSuggestion;
  if (
    !source ||
    source.temporary ||
    source.protocol === 'local-cli' ||
    !proposal ||
    proposal.joined ||
    proposal.dismissed
  )
    throw Error('Suggestion unavailable.');
  if (proposal.invite && (source.role !== 'orchestrator' || !cfg.orchestrator.enabled))
    throw Error('Orchestrator disabled.');
  if (
    req.promote &&
    (!cfg.orchestrator.enabled ||
      conv.panes.some((p) => p.role === 'orchestrator' && p.id !== source.id))
  )
    throw Error('Lead unavailable.');
  if (!Array.isArray(req.workers) || !req.workers.length || req.workers.length + conv.panes.length > 4)
    throw Error('Maximum four seats per conversation.');
  if (
    typeof req.context !== 'string' ||
    req.context.length > 64000 ||
    typeof req.send !== 'boolean' ||
    typeof req.promote !== 'boolean'
  )
    throw Error('Invalid sharing settings.');
  const used = new Set(conv.panes.map((p) => p.handle.toLowerCase()));
  for (const w of req.workers) {
    if (
      typeof w.handle !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,48}$/.test(w.handle) ||
      used.has(w.handle.toLowerCase())
    )
      throw Error('Invalid or duplicate handle.');
    used.add(w.handle.toLowerCase());
    if (
      !allowedModel(cfg, w.endpointId, w.model) ||
      !cfg.promptProfiles.some((p) => p.id === w.promptProfileId)
    )
      throw Error('Model or prompt is unavailable.');
    if (
      w.approvalMode !== 'read-only' &&
      (w.approvalMode !== 'ask' ||
        proposal.invite?.approval === 'read-only' ||
        workerLimit(source, cfg, override) === 'read-only')
    )
      throw Error('Permission exceeds worker limit.');
    if (typeof w.task !== 'string' || w.task.length > 4000 || (req.send && !w.task.trim()))
      throw Error('Check worker task.');
    if (w.workspaceId !== undefined && (typeof w.workspaceId !== 'string' || !w.workspaceId))
      throw Error('Invalid workspace.');
  }
  return { source, proposal };
}
