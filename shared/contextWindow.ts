export const CONTEXT_WINDOW_PRESETS = [
  200_000,
  256_000,
  400_000,
  800_000,
  1_000_000
] as const;

export const DEFAULT_CONTEXT_WINDOW = 200_000;
export const MIN_CONTEXT_WINDOW = 4_000;
export const MAX_CONTEXT_WINDOW = 10_000_000;

export function formatContextWindow(tokens?: number): string | null {
  if (!tokens || !Number.isFinite(tokens) || tokens <= 0) return null;
  if (tokens >= 1_000_000) {
    const m = Math.round((tokens / 1_000_000) * 10) / 10;
    return Number.isInteger(m) ? `${m}M` : `${m.toFixed(1)}M`;
  }
  if (tokens >= 1_000) {
    return `${Math.round(tokens / 1_000)}K`;
  }
  return String(Math.round(tokens));
}

export function parseContextWindowInput(raw: string): number | null {
  const cleaned = raw.trim().replace(/[,\s_]+/g, '');
  if (!cleaned) return null;
  const match = cleaned.match(/^(\d+(?:\.\d+)?)([km])?$/i);
  if (!match) return null;
  const num = Number(match[1]);
  if (!Number.isFinite(num) || num <= 0) return null;
  const unit = (match[2] ?? '').toLowerCase();
  const multiplier = unit === 'm' ? 1_000_000 : unit === 'k' ? 1_000 : 1;
  const tokens = Math.round(num * multiplier);
  if (!Number.isFinite(tokens) || tokens < MIN_CONTEXT_WINDOW || tokens > MAX_CONTEXT_WINDOW) {
    return null;
  }
  return tokens;
}

/**
 * Layer-3 heuristic fallback for model context window when neither the session override,
 * user/API model metadata, nor the synced models.dev catalog provides a value.
 */
export function inferDefaultContextWindow(modelId?: string): number {
  const raw = (modelId ?? '').trim().toLowerCase();
  if (!raw) return DEFAULT_CONTEXT_WINDOW;
  const leaf = raw.includes('/') ? raw.slice(raw.lastIndexOf('/') + 1) : raw;

  // GPT-6 / Astra family (e.g. gpt-6.3-astra)
  if (/(?:^|[-_.])gpt[-_.]?6(?:$|[-_.])|(?:^|[-_.])astra(?:$|[-_.])/.test(leaf)) {
    return 258_000;
  }
  // GPT-4.1 family (1M)
  if (/(?:^|[-_.])gpt[-_.]?4\.1(?:$|[-_.])/.test(leaf)) {
    return 1_000_000;
  }
  // GPT-5 / Codex family (400K)
  if (/(?:^|[-_.])gpt[-_.]?5(?:$|[-_.])|(?:^|[-_.])codex(?:$|[-_.])/.test(leaf)) {
    return 400_000;
  }
  // OpenAI o1 / o3 / o4 reasoning series (200K)
  if (/^o[134](?:$|[-_.])/.test(leaf)) {
    return 200_000;
  }
  // Legacy GPT-4o / GPT-4 Turbo (128K)
  if (/(?:^|[-_.])gpt[-_.]?4o(?:$|[-_.])|(?:^|[-_.])gpt[-_.]?4[-_.]turbo/.test(leaf)) {
    return 128_000;
  }
  // Gemini 2.5 / 3 / 4 series (1M)
  if (/(?:^|[-_.])gemini(?:$|[-_.])/.test(leaf)) {
    return 1_000_000;
  }
  // Claude 4.6 (1M) vs earlier Claude 3.x / 4.0-4.5 (200K)
  if (/claude.*4[._-]6|(?:opus|sonnet)[-_.]?4[._-]6/.test(leaf)) {
    return 1_000_000;
  }
  if (/claude|(?:^|[-_.])(?:opus|sonnet|haiku)(?:$|[-_.])/.test(leaf)) {
    return 200_000;
  }
  // DeepSeek V4 (1M) vs V3 / R1 (128K)
  if (/deepseek[-_.]?v4/.test(leaf)) {
    return 1_000_000;
  }
  if (/deepseek/.test(leaf)) {
    return 128_000;
  }
  // Qwen3 / QwenWork (1M) vs older Qwen (128K)
  if (/qwen[-_.]?3|qwenwork/.test(leaf)) {
    return 1_000_000;
  }
  if (/qwen/.test(leaf)) {
    return 128_000;
  }
  // Kimi K3 (1M), K2.5 / K2 Thinking (256K), K2 (128K)
  if (/kimi[-_.]?k3/.test(leaf)) {
    return 1_000_000;
  }
  if (/kimi[-_.]?k2[._-]5|kimi[-_.]?k2[-_.]thinking/.test(leaf)) {
    return 256_000;
  }
  if (/kimi[-_.]?k2/.test(leaf)) {
    return 128_000;
  }
  // MiniMax M4 (1M)
  if (/minimax[-_.]?m4/.test(leaf)) {
    return 1_000_000;
  }
  // GLM-4 / GLM-4.5 (128K)
  if (/glm[-_.]?4/.test(leaf)) {
    return 128_000;
  }

  return DEFAULT_CONTEXT_WINDOW;
}

export function resolveContextWindow(opts: {
  sessionOverride?: number | null;
  modelContextWindow?: number | null;
  catalogContextWindow?: number | null;
  modelId?: string;
}): number {
  const pick = (v?: number | null) =>
    typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined;
  return (
    pick(opts.sessionOverride) ??
    pick(opts.modelContextWindow) ??
    pick(opts.catalogContextWindow) ??
    inferDefaultContextWindow(opts.modelId)
  );
}
