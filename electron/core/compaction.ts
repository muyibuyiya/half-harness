import type { LlmMessage } from './types';

export interface PruneResult {
  messages: LlmMessage[];
  prunedCount: number;
  savedChars: number;
}

export interface OffloadResult {
  messages: LlmMessage[];
  offloadedCount: number;
}

/**
 * Level 1a (DSH-inspired Tool Result Pruner):
 * Trims oversized earlier tool outputs outside the active tail window so long
 * multi-step runs reclaim context budget without spending an LLM summary call.
 */
export function pruneOversizedToolResults(
  messages: LlmMessage[],
  opts?: { keepRecentMessages?: number; maxToolChars?: number }
): PruneResult {
  const keepRecent = Math.max(2, opts?.keepRecentMessages ?? 8);
  const maxToolChars = Math.max(400, opts?.maxToolChars ?? 1200);
  const cutoff = Math.max(0, messages.length - keepRecent);
  let prunedCount = 0;
  let savedChars = 0;

  const next = messages.map((m, idx) => {
    if (idx >= cutoff || m.role !== 'tool' || !m.content || m.content.length <= maxToolChars) {
      return m;
    }
    const headLen = Math.floor(maxToolChars * 0.55);
    const tailLen = Math.floor(maxToolChars * 0.3);
    const omitted = m.content.length - headLen - tailLen;
    if (omitted <= 80) return m;
    const prunedContent =
      `${m.content.slice(0, headLen)}\n… [Pruned ${omitted.toLocaleString()} chars of earlier ${m.toolName || 'tool'} output] …\n${m.content.slice(-tailLen)}`;
    prunedCount++;
    savedChars += m.content.length - prunedContent.length;
    return { ...m, content: prunedContent };
  });

  return { messages: next, prunedCount, savedChars };
}

/**
 * Level 1b (DSH-inspired Image Offload):
 * Replaces base64 images on older messages outside the recent working set with
 * lightweight text placeholders to prevent multimodal token blowup.
 */
export function offloadOldImages(
  messages: LlmMessage[],
  keepRecentMessages = 6
): OffloadResult {
  const cutoff = Math.max(0, messages.length - Math.max(2, keepRecentMessages));
  let offloadedCount = 0;

  const next = messages.map((m, idx) => {
    if (idx >= cutoff || !m.images || m.images.length === 0) return m;
    const count = m.images.length;
    offloadedCount += count;
    const note = `[Offloaded ${count} earlier image attachment${count > 1 ? 's' : ''} to save context]`;
    const content = m.content ? `${m.content}\n${note}` : note;
    const { images: _dropped, ...rest } = m;
    return { ...rest, content };
  });

  return { messages: next, offloadedCount };
}

/**
 * Finds a safe split index for retaining a token-budgeted tail while strictly
 * preserving assistant(toolCalls) <-> tool(result) pairing boundaries.
 * Returns 0 if no safe non-empty prefix can be split off.
 */
export function findSafeTailStartIndex(
  messages: LlmMessage[],
  targetTailTokens: number,
  estimateTokens: (msgs: LlmMessage[]) => number,
  minTailMessages = 4
): number {
  if (messages.length <= minTailMessages + 1) return 0;

  let splitIdx = messages.length - minTailMessages;
  // Expand tail backward until we meet targetTailTokens (leaving at least 2 messages to summarize)
  while (splitIdx > 2 && estimateTokens(messages.slice(splitIdx)) < targetTailTokens) {
    splitIdx--;
  }

  // Strictly enforce tool-pairing balance: never start the retained tail on a `tool` message
  while (splitIdx > 0 && messages[splitIdx].role === 'tool') {
    splitIdx--;
  }

  // Also ensure the prefix does not end on an assistant message with dangling toolCalls
  while (
    splitIdx > 0 &&
    messages[splitIdx - 1].role === 'assistant' &&
    Boolean(messages[splitIdx - 1].toolCalls?.length)
  ) {
    splitIdx--;
    while (splitIdx > 0 && messages[splitIdx].role === 'tool') {
      splitIdx--;
    }
  }

  return splitIdx >= 2 ? splitIdx : 0;
}

/**
 * Builds a head+tail preserving transcript for LLM compaction so neither the
 * original user goal (head) nor the most recent discoveries (tail) are truncated away.
 */
export function buildCompactionTranscript(messages: LlmMessage[], maxChars = 48_000): string {
  const formatted = messages
    .map((m) => {
      const role =
        m.role === 'user'
          ? 'User'
          : m.role === 'assistant'
            ? 'Assistant'
            : `Tool(${m.toolName ?? ''})`;
      const toolTag =
        m.role === 'assistant' && m.toolCalls?.length
          ? ` [called: ${m.toolCalls.map((tc) => tc.name).join(', ')}]`
          : '';
      return `[${role}${toolTag}]\n${(m.content || '').slice(0, 2400)}`;
    })
    .join('\n\n');

  if (formatted.length <= maxChars) return formatted;

  const headBudget = Math.floor(maxChars * 0.22);
  const tailBudget = maxChars - headBudget;
  return (
    `${formatted.slice(0, headBudget)}\n\n` +
    `… [${(formatted.length - maxChars).toLocaleString()} chars of middle history omitted] …\n\n` +
    `${formatted.slice(-tailBudget)}`
  );
}
