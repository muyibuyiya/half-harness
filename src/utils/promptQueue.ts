import type {
  ImageAttachment,
  TextFileAttachment,
  AgentEvent,
  ChatMessage,
  LlmMessage,
  PaneState,
  QueuedPrompt
} from '../types';

export function configurationLocked(p: PaneState) {
  return !!(p.running || p.activeRunId || p.dispatching || p.pendingApproval ||
    p.queuedPrompts.length || p.temporary);
}

export function paneHistory(pane: PaneState): LlmMessage[] {
  return pane.messages
    .filter((m) => m.content.trim().length > 0 || (m.images && m.images.length > 0))
    .map((m) => ({
      role: m.isCompactionSummary ? 'user' : m.role,
      content: m.isCompactionSummary ? `[Compacted Context Summary]\n${m.content}` : m.content,
      images: m.images
    }));
}

export function applyInstructions(
  pane: PaneState,
  event: Extract<AgentEvent, { type: 'instructions_applied' }>
): PaneState {
  const prev = pane.messages.find(m => m.id === event.previousId);
  if (pane.id !== event.paneId || !prev || pane.messages.some(m => m.id === event.messageId))
    return pane;
  const ids = new Set(event.items.map(i => i.id));
  const messages = prev.content || prev.reasoning || prev.toolCalls?.length || prev.traceSteps?.length
    ? pane.messages : pane.messages.filter(m => m !== prev);
  return {
    ...pane,
    queuedPrompts: pane.queuedPrompts.filter(q => !ids.has(q.id)),
    messages: [...messages, ...event.items, {
      id: event.messageId, role: 'assistant', content: '', toolCalls: [], createdAt: Date.now(),
      endpointId: prev.endpointId, protocol: prev.protocol, model: prev.model,
      reasoningEffort: prev.reasoningEffort
    }]
  };
}

export function takeQueuedPrompt(
  pane: PaneState,
  event: Extract<AgentEvent, { type: 'run_end' }>
): PaneState {
  const next = pane.queuedPrompts[0];
  if (
    !next ||
    event.aborted ||
    event.error ||
    pane.id !== event.paneId ||
    pane.messages.at(-1)?.id !== event.messageId
  )
    return pane;

  return dispatchPrompt(pane, next);
}

export function dispatchPrompt(pane: PaneState, next: QueuedPrompt): PaneState {
  if (pane.dispatching || !pane.queuedPrompts.includes(next)) return pane;
  const message: ChatMessage = {
    id: 'user-' + crypto.randomUUID(),
    role: 'user',
    content: next.text,
    images: next.images,
    createdAt: Date.now()
  };
  return {
    ...pane,
    running: true,
    dispatching: message.id,
    queuedPrompts: pane.queuedPrompts.filter((q) => q !== next),
    messages: [...pane.messages, message]
  };
}

export function recallDraft(
  prev: { text: string; images: ImageAttachment[]; attachedFiles: TextFileAttachment[] },
  q: QueuedPrompt
) {
  return {
    text: [prev.text, q.draft?.text ?? q.text].filter(Boolean).join('\n'),
    images: [...prev.images, ...(q.images ?? [])],
    attachedFiles: [...prev.attachedFiles, ...(q.draft?.attachedFiles ?? [])]
  };
}

export function returnQueuedPrompt(
  pane: PaneState,
  message: ChatMessage,
  original?: QueuedPrompt,
  index = 0
): PaneState {
  if (!pane.messages.some((m) => m.id === message.id)) return pane;
  // A different run can start before the rejection reaches the renderer.
  const dispatching = pane.dispatching === message.id ? undefined : pane.dispatching;
  const queuedPrompts = pane.queuedPrompts.slice();
  queuedPrompts.splice(
    index,
    0,
    original ?? { id: message.id, text: message.content, images: message.images }
  );
  return {
    ...pane,
    dispatching,
    running: !!pane.activeRunId || !!dispatching,
    messages: pane.messages.filter((m) => m.id !== message.id),
    queuedPrompts
  };
}
