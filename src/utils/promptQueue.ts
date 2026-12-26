import type { AgentEvent, ChatMessage, LlmMessage, PaneState } from '../types';

export function paneHistory(pane: PaneState): LlmMessage[] {
  return pane.messages
    .filter((m) => m.content.trim().length > 0 || (m.images && m.images.length > 0))
    .map((m) => ({
      role: m.isCompactionSummary ? 'user' : m.role,
      content: m.isCompactionSummary ? `[Compacted Context Summary]\n${m.content}` : m.content,
      images: m.images
    }));
}

export function takeQueuedPrompt(
  pane: PaneState,
  event: Extract<AgentEvent, { type: 'run_end' }>
): PaneState {
  const next = pane.queuedPrompts[0];
  if (!next || event.aborted || event.error || pane.id !== event.paneId ||
      pane.messages.at(-1)?.id !== event.messageId) return pane;

  const message: ChatMessage = {
    id: 'user-' + crypto.randomUUID(),
    role: 'user',
    content: next.text,
    images: next.images,
    createdAt: Date.now()
  };
  return {
    ...pane, running: true, hasPausedInbox: false,
    queuedPrompts: pane.queuedPrompts.slice(1),
    messages: [...pane.messages, message]
  };
}

export function returnQueuedPrompt(pane: PaneState, message: ChatMessage): PaneState {
  if (pane.messages.at(-1)?.id !== message.id) return pane;
  return {
    ...pane, running: false, messages: pane.messages.slice(0, -1),
    queuedPrompts: [{ text: message.content, images: message.images }, ...pane.queuedPrompts]
  };
}
