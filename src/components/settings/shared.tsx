import React from 'react';
import type { ThemeMode } from '../../types';

export type SettingsTab =
  | 'environment'
  | 'remote'
  | 'storage'
  | 'verify'
  | 'general'
  | 'appearance'
  | 'voice'
  | 'shortcuts'
  | 'notifications'
  | 'models'
  | 'assist'
  | 'usage'
  | 'prompts'
  | 'skills'
  | 'orchestrator'
  | 'ensemble'
  | 'permissions'
  | 'browser'
  | 'mcp'
  | `project:${string}`;

export const SETTINGS_INPUT_STYLE: React.CSSProperties = {
  backgroundColor: 'var(--hh-card)',
  border: '1px solid var(--hh-border-strong)',
  color: 'var(--hh-fg)'
};

export const ACCENT_PRESETS: Array<{ label: string; value: string }> = [
  { label: '主题默认', value: '' },
  { label: '经典钴蓝', value: '#2f75c3' },
  { label: '极光靛蓝', value: '#4f46e5' },
  { label: '翡翠青绿', value: '#0d9488' },
  { label: '琥珀暖橙', value: '#d97706' },
  { label: '绯红莓果', value: '#e11d48' }
];

export const ToggleSwitch: React.FC<{ label?: string; checked: boolean; onChange: (val: boolean) => void }> = ({
  label,
  checked,
  onChange
}) => (
  <button
    type="button"
    role="switch"
    aria-label={label}
    aria-checked={checked}
    onClick={() => onChange(!checked)}
    className="relative inline-flex h-[22px] w-[40px] shrink-0 cursor-pointer items-center rounded-full transition-colors duration-200"
    style={{
      backgroundColor: checked ? 'var(--hh-accent)' : 'var(--hh-border-strong)'
    }}
  >
    <span
      className="inline-block h-[18px] w-[18px] transform rounded-full bg-white shadow-sm transition-transform duration-200"
      style={{ transform: checked ? 'translateX(20px)' : 'translateX(2px)' }}
    />
  </button>
);

export const SegmentedPill: React.FC<{
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string) => void;
}> = ({ value, options, onChange }) => (
  <div
    className="inline-flex rounded-full p-0.5 text-[12px]"
    style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
  >
    {options.map((opt) => {
      const active = opt.value === value;
      return (
        <button
          key={opt.value}
          type="button"
          onClick={() => onChange(opt.value)}
          className="rounded-full px-3 py-1 font-medium transition"
          style={{
            backgroundColor: active ? 'var(--hh-card)' : 'transparent',
            color: active ? 'var(--hh-fg)' : 'var(--hh-fg-muted)',
            boxShadow: active ? '0 1px 2px rgba(0,0,0,0.08)' : undefined
          }}
        >
          {opt.label}
        </button>
      );
    })}
  </div>
);

export const THEME_CARDS: Array<{
  id: ThemeMode;
  name: string;
  desc: string;
  previewBg: string;
  previewSheet: string;
  previewDot: string;
}> = [
  {
    id: 'light',
    name: '浅色',
    desc: '简洁明亮，适合日间阅读与写作',
    previewBg: '#f5f6f8',
    previewSheet: '#ffffff',
    previewDot: '#2f75c3'
  },
  {
    id: 'dark',
    name: '深色',
    desc: '低饱和深灰，减轻夜间用眼疲劳',
    previewBg: '#111114',
    previewSheet: '#18181e',
    previewDot: '#4c8dff'
  },
  {
    id: 'frosted',
    name: '毛玻璃',
    desc: '柔和半透明磨砂质感',
    previewBg: 'linear-gradient(135deg, #dce8fc 0%, #ede6fc 55%, #dcf1f8 100%)',
    previewSheet: 'rgba(255,255,255,0.72)',
    previewDot: '#2563eb'
  },
  {
    id: 'liquid',
    name: '液态玻璃',
    desc: '通透轻盈的折射层次感',
    previewBg: 'linear-gradient(135deg, #b8d8ff 0%, #d9c4ff 50%, #b8efff 100%)',
    previewSheet: 'rgba(255,255,255,0.52)',
    previewDot: '#1d6bf3'
  }
];

export function extractHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url || '未填写地址';
  }
}
