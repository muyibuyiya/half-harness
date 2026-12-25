/**
 * Smart API URL normalizer:
 * - Bare origin like `https://api.xingchiapi.com` automatically gets `/v1/<suffix>`
 * - Versioned base like `https://api.openai.com/v1` or `https://open.bigmodel.cn/api/paas/v4` appends `/<suffix>`
 * - Already-complete endpoint ending in `/<suffix>` is preserved verbatim
 */
export function resolveApiUrl(rawBase: string, defaultBase: string, suffix: string): string {
  const cleanSuffix = suffix.replace(/^\/+/, '');
  const input = (rawBase || defaultBase).trim().replace(/\/+$/, '');
  if (!input) return `${defaultBase.replace(/\/+$/, '')}/${cleanSuffix}`;

  // Strip known alternate leaf suffixes if user pasted full path
  const stripped = input.replace(/\/(chat\/completions|responses|messages|models)$/i, '');

  if (input.toLowerCase().endsWith(`/${cleanSuffix.toLowerCase()}`)) {
    return input;
  }

  try {
    const parsed = new URL(stripped);
    const pathname = parsed.pathname.replace(/\/+$/, '');
    if (!pathname) {
      // Bare origin -> add /v1/<suffix>
      return `${parsed.origin}/v1/${cleanSuffix}`;
    }
    return `${stripped}/${cleanSuffix}`;
  } catch {
    return `${stripped}/${cleanSuffix}`;
  }
}
