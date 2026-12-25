import type { ApiProtocol, ReasoningEffort, ReasoningProfileKind } from './types';

function extractVersion(text: string, prefixRe: RegExp): { major: number; minor: number } | null {
  const m = text.match(prefixRe);
  if (!m) return null;
  const major = Number(m[1]);
  const minor = m[2] ? Number(m[2]) : 0;
  if (Number.isNaN(major)) return null;
  return { major, minor };
}

/**
 * Forward-compatible 2026 reasoning-effort capability inference using major version comparisons
 * (so future models like Opus 5.6+, DeepSeek V4.5+, GPT-7+, GLM-6+, Gemini 4+ resolve automatically).
 */
export function inferReasoningProfile(modelId: string, protocol: ApiProtocol): ReasoningProfileKind {
  const raw = modelId.trim().toLowerCase();
  if (!raw) return 'none';
  // Strip provider namespace prefix like "openai/", "anthropic/", "deepseek/"
  const m = raw.includes('/') ? raw.slice(raw.lastIndexOf('/') + 1) : raw;

  // 1. OpenAI GPT-5+ / GPT-6+ / future GPT-N+ & o-series
  const gptVer = extractVersion(m, /(?:^|[-_])gpt-(\d+)(?:[.-](\d+))?/);
  if (gptVer) {
    if (gptVer.major >= 6) {
      // Flagship GPT-6 (e.g. gpt-6.3-astra) supports low..max (rejects none)
      return /(astra|pro|max|codex)/.test(m) ? 'lmhxm' : 'full';
    }
    if (gptVer.major === 5) {
      return /(codex|max|pro)/.test(m) ? 'lmhxm' : 'full';
    }
    // GPT-4o / GPT-4.1 / GPT-3.5 -> non-reasoning
    return 'none';
  }
  if (/^(o[1-9])(?=$|[-_.])/.test(m)) {
    return 'lmh';
  }
  if (/\b(codex|astra)\b/.test(m)) {
    return 'lmhxm';
  }

  // 2. Anthropic Claude 3.7 / 4.x / 5.x+ (Adaptive Thinking: off / low / medium / high / xhigh / max)
  if (protocol === 'anthropic' || /(claude|opus|sonnet|haiku)/.test(m)) {
    const claudeVer =
      extractVersion(m, /(?:claude|opus|sonnet|haiku)[-_](\d+)(?:[.-](\d+))?/) ??
      extractVersion(m, /claude-(?:opus|sonnet|haiku)-(\d+)(?:[.-](\d+))?/);
    if (claudeVer) {
      if (claudeVer.major >= 4 || (claudeVer.major === 3 && claudeVer.minor >= 7)) {
        return 'off_lmhxm';
      }
      return 'none';
    }
    // Unversioned modern claude alias on Anthropic protocol
    if (/(opus|sonnet)/.test(m)) return 'off_lmhxm';
    return 'none';
  }

  // 3. DeepSeek V4 / V4.1+ & R1 / Reasoner (off / low / high / max)
  if (m.includes('deepseek')) {
    const dsVer = extractVersion(m, /deepseek[-_]v?(\d+)(?:[.-](\d+))?/);
    if (dsVer && dsVer.major >= 4) return 'off_lhm';
    if (/(reasoner|r1|thinking|v3[.-]2)/.test(m)) return 'off_lhm';
    if (m.includes('flash') || m.includes('pro')) return 'off_lhm';
    return 'none';
  }

  // 4. Zhipu GLM-5+ (full tiers: none / minimal / low / medium / high / xhigh / max)
  if (m.includes('glm')) {
    const glmVer = extractVersion(m, /glm[-_]?(\d+)(?:[.-](\d+))?/);
    if (glmVer && glmVer.major >= 5) return 'full';
    if (m.includes('thinking')) return 'toggle';
    return 'none';
  }

  // 5. Google Gemini 2.5 / 3 / 4+ / Neon / Carbon
  if (m.includes('gemini')) {
    const gemVer = extractVersion(m, /gemini[-_]?(\d+)(?:[.-](\d+))?/);
    if (gemVer && (gemVer.major >= 3 || (gemVer.major === 2 && gemVer.minor >= 5))) {
      return gemVer.major >= 3 ? 'off_lmhx' : 'off_lmh';
    }
    if (/(neon|carbon|thinking|flash-thinking)/.test(m)) return 'off_lmhx';
    return 'none';
  }

  // 6. Alibaba Qwen 3+ / QwQ
  if (m.includes('qwen') || m.includes('qwq')) {
    const qwenVer = extractVersion(m, /qwen[-_]?(\d+)(?:[.-](\d+))?/);
    if ((qwenVer && qwenVer.major >= 3) || m.includes('qwq') || m.includes('thinking')) {
      return 'off_lmhx';
    }
    return 'none';
  }

  // 7. Generic thinking/reasoning keywords (Kimi k2-thinking, MiniMax, etc.)
  if (/(thinking|reasoner|reasoning|r1)/.test(m)) {
    return 'off_lmh';
  }

  return protocol === 'openai-responses' ? 'lmh' : 'none';
}

/**
 * Infers a ReasoningProfileKind directly from an explicit array of supported effort strings
 * returned by a modern `/v1/models` endpoint (e.g. `reasoning_options`).
 */
export function profileFromEffortList(levels: string[]): ReasoningProfileKind {
  const set = new Set(levels.map((l) => l.trim().toLowerCase()));
  const hasOff = set.has('none') || set.has('off') || set.has('disabled');
  const hasMinimal = set.has('minimal');
  const hasXhigh = set.has('xhigh');
  const hasMax = set.has('max');
  const hasMedium = set.has('medium');

  if (set.size === 0) return 'none';
  if (hasMinimal && (hasXhigh || hasMax)) return 'full';
  if (hasOff && hasMax && !hasMedium) return 'off_lhm';
  if (hasOff && hasMax) return 'off_lmhxm';
  if (hasOff && hasXhigh) return 'off_lmhx';
  if (hasOff) return 'off_lmh';
  if (hasMax) return 'lmhxm';
  if (hasXhigh) return 'lmhx';
  if (set.size <= 2) return 'toggle';
  return 'lmh';
}

export function getAllowedEfforts(profile: ReasoningProfileKind): ReasoningEffort[] {
  switch (profile) {
    case 'none':
      return [];
    case 'toggle':
      return ['off', 'medium'];
    case 'lmh':
      return ['low', 'medium', 'high'];
    case 'lmhx':
      return ['low', 'medium', 'high', 'xhigh'];
    case 'lmhxm':
      return ['low', 'medium', 'high', 'xhigh', 'max'];
    case 'off_lhm':
      return ['off', 'low', 'high', 'max'];
    case 'off_lmh':
      return ['off', 'low', 'medium', 'high'];
    case 'off_lmhx':
      return ['off', 'low', 'medium', 'high', 'xhigh'];
    case 'off_lmhxm':
      return ['off', 'low', 'medium', 'high', 'xhigh', 'max'];
    case 'full':
      return ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
  }
}

export function clampEffortToProfile(
  effort: ReasoningEffort,
  profile: ReasoningProfileKind
): ReasoningEffort {
  const allowed = getAllowedEfforts(profile);
  if (allowed.length === 0) return 'off';
  if (allowed.includes(effort)) return effort;
  if (allowed.includes('medium')) return 'medium';
  if (allowed.includes('high')) return 'high';
  return allowed[0];
}
