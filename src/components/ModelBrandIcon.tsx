import React from 'react';
import { Sparkles } from 'lucide-react';
import claudeSvg from '../assets/brand-icons/claude-color.svg?raw';
import deepseekSvg from '../assets/brand-icons/deepseek-color.svg?raw';
import doubaoSvg from '../assets/brand-icons/doubao-color.svg?raw';
import geminiSvg from '../assets/brand-icons/gemini-color.svg?raw';
import grokSvg from '../assets/brand-icons/grok.svg?raw';
import kimiSvg from '../assets/brand-icons/kimi-color.svg?raw';
import metaSvg from '../assets/brand-icons/meta-color.svg?raw';
import minimaxSvg from '../assets/brand-icons/minimax-color.svg?raw';
import mistralSvg from '../assets/brand-icons/mistral-color.svg?raw';
import ollamaSvg from '../assets/brand-icons/ollama.svg?raw';
import openaiSvg from '../assets/brand-icons/openai.svg?raw';
import qwenSvg from '../assets/brand-icons/qwen-color.svg?raw';
import zhipuSvg from '../assets/brand-icons/zhipu-color.svg?raw';

export type ModelBrand =
  | 'deepseek'
  | 'anthropic'
  | 'openai'
  | 'gemini'
  | 'glm'
  | 'qwen'
  | 'kimi'
  | 'grok'
  | 'meta'
  | 'ollama'
  | 'mistral'
  | 'minimax'
  | 'doubao'
  | 'generic';

export function detectModelBrand(modelId: string | undefined, providerName?: string): ModelBrand {
  const s = `${modelId ?? ''} ${providerName ?? ''}`.toLowerCase();
  if (!s.trim()) return 'generic';
  if (s.includes('deepseek')) return 'deepseek';
  if (/(claude|opus|sonnet|haiku|anthropic)/.test(s)) return 'anthropic';
  if (/(gpt|o1|o3|o4|codex|astra|openai|chatgpt)/.test(s)) return 'openai';
  if (/(gemini|neon|carbon|gemma|google)/.test(s)) return 'gemini';
  if (/(glm|chatglm|bigmodel|zhipu)/.test(s)) return 'glm';
  if (/(qwen|qwq|tongyi|dashscope)/.test(s)) return 'qwen';
  if (/(kimi|moonshot)/.test(s)) return 'kimi';
  if (/(grok|xai|x\.ai)/.test(s)) return 'grok';
  if (/(mistral|mixtral|codestral|pixtral)/.test(s)) return 'mistral';
  if (/(minimax|abab)/.test(s)) return 'minimax';
  if (/(doubao|bytedance|volc|seed-)/.test(s)) return 'doubao';
  if (/(ollama)/.test(s)) return 'ollama';
  if (/(llama|meta)/.test(s)) return 'meta';
  return 'generic';
}

const BRAND_SVG_MAP: Record<Exclude<ModelBrand, 'generic'>, { svg: string; label: string; color?: string }> = {
  deepseek: { svg: deepseekSvg, label: 'DeepSeek' },
  anthropic: { svg: claudeSvg, label: 'Claude' },
  openai: { svg: openaiSvg, label: 'OpenAI', color: 'var(--hh-fg)' },
  gemini: { svg: geminiSvg, label: 'Gemini' },
  glm: { svg: zhipuSvg, label: 'GLM' },
  qwen: { svg: qwenSvg, label: 'Qwen' },
  kimi: { svg: kimiSvg, label: 'Kimi' },
  grok: { svg: grokSvg, label: 'Grok', color: 'var(--hh-fg)' },
  meta: { svg: metaSvg, label: 'Meta Llama' },
  ollama: { svg: ollamaSvg, label: 'Ollama', color: 'var(--hh-fg)' },
  mistral: { svg: mistralSvg, label: 'Mistral' },
  minimax: { svg: minimaxSvg, label: 'MiniMax' },
  doubao: { svg: doubaoSvg, label: 'Doubao' }
};

/**
 * Official vendor brand SVG logos (bundled offline from @lobehub/icons-static-svg, MIT),
 * automatically matched to the active model / provider family.
 */
export const ModelBrandIcon: React.FC<{
  modelId?: string;
  providerName?: string;
  size?: number;
  className?: string;
}> = ({ modelId, providerName, size = 14, className = '' }) => {
  const brand = detectModelBrand(modelId, providerName);

  if (brand === 'generic') {
    return (
      <Sparkles
        className={`shrink-0 ${className}`}
        style={{ width: size, height: size, color: 'var(--hh-accent)' }}
      />
    );
  }

  const entry = BRAND_SVG_MAP[brand];
  return (
    <span
      role="img"
      aria-label={entry.label}
      className={`inline-flex shrink-0 items-center justify-center leading-none ${className}`}
      style={{
        width: size,
        height: size,
        fontSize: size,
        color: entry.color
      }}
      dangerouslySetInnerHTML={{ __html: entry.svg }}
    />
  );
};
