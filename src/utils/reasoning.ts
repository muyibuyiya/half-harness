import type { ApiProtocol, ReasoningEffort, ReasoningProfileKind } from '../types';
import type { PopoverOption } from '../components/PopoverMenu';
import type { MessageKey } from '../i18n';

function extractVersion(text: string, prefixRe: RegExp): { major: number; minor: number } | null {
  const m = text.match(prefixRe);
  if (!m) return null;
  const major = Number(m[1]);
  const minor = m[2] ? Number(m[2]) : 0;
  if (Number.isNaN(major)) return null;
  return { major, minor };
}

/**
 * Forward-compatible 2026 reasoning-effort capability inference (synced with electron/core/reasoning.ts).
 */
export function inferReasoningProfile(modelId: string, protocol: ApiProtocol): ReasoningProfileKind {
  const raw = modelId.trim().toLowerCase();
  if (!raw) return 'none';
  const m = raw.includes('/') ? raw.slice(raw.lastIndexOf('/') + 1) : raw;

  const gptVer = extractVersion(m, /(?:^|[-_])gpt-(\d+)(?:[.-](\d+))?/);
  if (gptVer) {
    if (gptVer.major >= 6) {
      return /(astra|pro|max|codex)/.test(m) ? 'lmhxm' : 'full';
    }
    if (gptVer.major === 5) {
      return /(codex|max|pro)/.test(m) ? 'lmhxm' : 'full';
    }
    return 'none';
  }
  if (/^(o[1-9])(?=$|[-_.])/.test(m)) {
    return 'lmh';
  }
  if (/\b(codex|astra)\b/.test(m)) {
    return 'lmhxm';
  }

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
    if (/(opus|sonnet)/.test(m)) return 'off_lmhxm';
    return 'none';
  }

  if (m.includes('deepseek')) {
    const dsVer = extractVersion(m, /deepseek[-_]v?(\d+)(?:[.-](\d+))?/);
    if (dsVer && dsVer.major >= 4) return 'off_lhm';
    if (/(reasoner|r1|thinking|v3[.-]2)/.test(m)) return 'off_lhm';
    if (m.includes('flash') || m.includes('pro')) return 'off_lhm';
    return 'none';
  }

  if (m.includes('glm')) {
    const glmVer = extractVersion(m, /glm[-_]?(\d+)(?:[.-](\d+))?/);
    if (glmVer && glmVer.major >= 5) return 'full';
    if (m.includes('thinking')) return 'toggle';
    return 'none';
  }

  if (m.includes('gemini')) {
    const gemVer = extractVersion(m, /gemini[-_]?(\d+)(?:[.-](\d+))?/);
    if (gemVer && (gemVer.major >= 3 || (gemVer.major === 2 && gemVer.minor >= 5))) {
      return gemVer.major >= 3 ? 'off_lmhx' : 'off_lmh';
    }
    if (/(neon|carbon|thinking|flash-thinking)/.test(m)) return 'off_lmhx';
    return 'none';
  }

  if (m.includes('qwen') || m.includes('qwq')) {
    const qwenVer = extractVersion(m, /qwen[-_]?(\d+)(?:[.-](\d+))?/);
    if ((qwenVer && qwenVer.major >= 3) || m.includes('qwq') || m.includes('thinking')) {
      return 'off_lmhx';
    }
    return 'none';
  }

  if (/(thinking|reasoner|reasoning|r1)/.test(m)) {
    return 'off_lmh';
  }

  return protocol === 'openai-responses' ? 'lmh' : 'none';
}

export const REASONING_PROFILE_OPTIONS: PopoverOption[] = [
  { value: 'none', label: '不支持思考调节', description: '普通模型，不显示思考强度选项' },
  { value: 'toggle', label: '开 / 关', description: '切换常规回复与深度思考' },
  { value: 'lmh', label: '低 · 中 · 高', description: '三档标准推理强度' },
  { value: 'lmhx', label: '低 · 中 · 高 · 超高', description: '四档推理强度' },
  { value: 'lmhxm', label: '低 · 中 · 高 · 超高 · 最大', description: '五档旗舰推理强度' },
  { value: 'off_lhm', label: '关 · 低 · 高 · 最大', description: '四档可关闭推理强度' },
  { value: 'off_lmh', label: '关 · 低 · 中 · 高', description: '可关闭的三档推理强度' },
  { value: 'off_lmhx', label: '关 · 低 · 中 · 高 · 超高', description: '可关闭的四档推理强度' },
  { value: 'off_lmhxm', label: '关 · 低 · 中 · 高 · 超高 · 最大', description: '可关闭的五档推理强度' },
  { value: 'full', label: '全档位（关至最大）', description: '支持极低至最大全 7 档调节' }
];

const EFFORT_META: Record<ReasoningEffort, { label: string; desc: string }> = {
  off: { label: '关闭', desc: '直接回复，不启用深度思考' },
  minimal: { label: '极低', desc: '极少思考步骤，更快响应' },
  low: { label: '低', desc: '轻量思考，适合常规任务' },
  medium: { label: '中', desc: '平衡速度与推理质量' },
  high: { label: '高', desc: '深入推理，适合复杂问题' },
  xhigh: { label: '超高', desc: '高强度推理，适合架构与排错' },
  max: { label: '最大', desc: '最高推理深度，适合极复杂任务' }
};

export function getEffortOptionsForProfile(
  profile: ReasoningProfileKind,
  t?: (key: MessageKey) => string
): PopoverOption[] {
  const prefix = t ? t('effort.prefix') : '思考：';
  const labelOf = (e: ReasoningEffort) =>
    t ? t(`effort.${e}` as MessageKey) : EFFORT_META[e].label;
  const descOf = (e: ReasoningEffort) =>
    t ? t(`effort.${e}Desc` as MessageKey) : EFFORT_META[e].desc;

  if (profile === 'none') return [];
  if (profile === 'toggle') {
    return [
      { value: 'off', label: `${prefix}${labelOf('off')}`, description: descOf('off') },
      { value: 'medium', label: `${prefix}${labelOf('high')}`, description: descOf('high') }
    ];
  }
  const map: Record<Exclude<ReasoningProfileKind, 'none' | 'toggle'>, ReasoningEffort[]> = {
    lmh: ['low', 'medium', 'high'],
    lmhx: ['low', 'medium', 'high', 'xhigh'],
    lmhxm: ['low', 'medium', 'high', 'xhigh', 'max'],
    off_lhm: ['off', 'low', 'high', 'max'],
    off_lmh: ['off', 'low', 'medium', 'high'],
    off_lmhx: ['off', 'low', 'medium', 'high', 'xhigh'],
    off_lmhxm: ['off', 'low', 'medium', 'high', 'xhigh', 'max'],
    full: ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']
  };
  return map[profile].map((effort) => ({
    value: effort,
    label: `${prefix}${labelOf(effort)}`,
    description: descOf(effort)
  }));
}

export function clampEffortForProfile(
  current: ReasoningEffort,
  profile: ReasoningProfileKind
): ReasoningEffort {
  const opts = getEffortOptionsForProfile(profile);
  if (opts.length === 0) return 'off';
  if (opts.some((o) => o.value === current)) return current;
  if (opts.some((o) => o.value === 'medium')) return 'medium';
  if (opts.some((o) => o.value === 'high')) return 'high';
  return opts[0].value as ReasoningEffort;
}

export function protocolShortLabel(protocol: ApiProtocol): string {
  if (protocol === 'openai-responses') return 'Responses API';
  if (protocol === 'openai-chat') return 'Chat Completions';
  if (protocol === 'local-cli') return '本地 CLI';
  return 'Anthropic';
}

export const CONTEXT_WINDOW_PRESETS = [
  32_000,
  64_000,
  128_000,
  200_000,
  256_000,
  400_000,
  1_000_000
] as const;

export function formatContextWindow(tokens?: number): string | null {
  if (!tokens || tokens <= 0) return null;
  if (tokens >= 1_000_000) {
    const m = tokens / 1_000_000;
    return `${Number.isInteger(m) ? m : m.toFixed(1)}M`;
  }
  if (tokens >= 1_000) {
    return `${Math.round(tokens / 1_000)}K`;
  }
  return String(tokens);
}
