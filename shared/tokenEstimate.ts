import type { LlmMessage, ToolDefinition } from './types';

const ASCII_CHARS_PER_TOKEN = 4;
const CJK_CHARS_PER_TOKEN = 1.6;
const MESSAGE_ROLE_OVERHEAD = 4;
const BLOCK_OVERHEAD = 4;
const IMAGE_BUDGET_TOKENS = 1200;

/**
 * Bilingual-aware heuristic token estimator:
 * - CJK ideographs & fullwidth punctuation average ~1.6 chars/token across modern BPE tokenizers.
 * - ASCII / code / JSON average ~4 chars/token.
 */
export function estimateTextTokens(text: string | null | undefined): number {
  if (!text) return 0;
  let cjk = 0;
  let other = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (
      (code >= 0x4e00 && code <= 0x9fff) || // CJK Unified Ideographs
      (code >= 0x3400 && code <= 0x4dbf) || // CJK Extension A
      (code >= 0x3000 && code <= 0x30ff) || // CJK Symbols, Hiragana, Katakana
      (code >= 0xff00 && code <= 0xffef) || // Fullwidth Forms
      (code >= 0xac00 && code <= 0xd7af) // Hangul
    ) {
      cjk++;
    } else {
      other++;
    }
  }
  return Math.ceil(cjk / CJK_CHARS_PER_TOKEN + other / ASCII_CHARS_PER_TOKEN);
}

/**
 * Estimates tokens for a single LLM message, including role & tool-call framing overhead.
 */
export function estimateMessageTokens(msg: Pick<LlmMessage, 'content' | 'reasoningContent' | 'images' | 'toolCalls'>): number {
  let tokens = MESSAGE_ROLE_OVERHEAD;
  if (msg.content) {
    tokens += estimateTextTokens(msg.content) + BLOCK_OVERHEAD;
  }
  if (msg.reasoningContent) {
    tokens += estimateTextTokens(msg.reasoningContent) + BLOCK_OVERHEAD;
  }
  if (msg.images?.length) {
    tokens += msg.images.length * IMAGE_BUDGET_TOKENS;
  }
  if (msg.toolCalls?.length) {
    for (const tc of msg.toolCalls) {
      tokens += estimateTextTokens(tc.name) + estimateTextTokens(JSON.stringify(tc.args ?? {})) + BLOCK_OVERHEAD;
    }
  }
  return tokens;
}

export function estimateMessagesTokens(
  messages: ReadonlyArray<Pick<LlmMessage, 'content' | 'reasoningContent' | 'images' | 'toolCalls'>>
): number {
  let total = 0;
  for (const m of messages) {
    total += estimateMessageTokens(m);
  }
  return total;
}

export function estimateToolDefinitionTokens(tool: Pick<ToolDefinition, 'name' | 'description' | 'inputSchema'>): number {
  const payload = JSON.stringify({
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema
  });
  return estimateTextTokens(payload) + BLOCK_OVERHEAD;
}

export function estimateToolsTokens(
  tools: ReadonlyArray<Pick<ToolDefinition, 'name' | 'description' | 'inputSchema'>>
): number {
  if (!tools.length) return 0;
  let total = 0;
  for (const t of tools) {
    total += estimateToolDefinitionTokens(t);
  }
  return total;
}

/**
 * DSH-style anchor + delta context occupancy projection:
 * Uses the latest provider-reported prompt input tokens as the ground-truth anchor
 * and applies only the heuristic surface delta since that sample was taken.
 * Properly drops when messages are pruned/compacted or MCP tools are disabled.
 */
export function projectContextOccupancy(params: {
  currentSurfaceTokens: number;
  anchorInputTokens?: number | null;
  anchorSurfaceTokens?: number | null;
}): number {
  const current = Math.max(0, Math.round(params.currentSurfaceTokens));
  if (
    typeof params.anchorInputTokens === 'number' &&
    params.anchorInputTokens > 0 &&
    typeof params.anchorSurfaceTokens === 'number' &&
    params.anchorSurfaceTokens >= 0
  ) {
    const delta = current - Math.round(params.anchorSurfaceTokens);
    return Math.max(0, Math.round(params.anchorInputTokens + delta));
  }
  return current;
}

/**
 * Computes the effective auto-compaction trigger threshold, keeping both a
 * percentage cap (default 85%) and an output headroom reserve (up to 24K tokens,
 * capped at 25% of smaller context windows).
 */
export function computeCompactionThreshold(contextWindow: number): number {
  const safeWindow = Math.max(4096, Math.round(contextWindow));
  const headroom = Math.min(24_000, Math.floor(safeWindow * 0.25));
  return Math.min(Math.floor(safeWindow * 0.85), safeWindow - headroom);
}
