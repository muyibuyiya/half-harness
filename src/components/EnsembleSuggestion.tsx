import { Users, ArrowRight } from 'lucide-react';
import type { EnsembleSuggestion, EnsembleConfig, SuggestionFrequency } from '../types';
import { useI18n } from '../i18n';
import { scenarios } from '../../shared/ensembleSuggestions';
import {teamText} from './TeamDialog';
import { presetLabels } from './presetLabels';

export const suggestionLabels = {
  'zh-CN': {
    title: '协奏建议',
    frequency: '推荐频率',
    levels: ['积极', '适中', '仅明确请求', '关闭'],
    during: '允许执行过程中提出建议',
    review: '允许推荐独立审查',
    prefer: '优先匹配已授权的协奏组合',
    explain: '由当前模型按需建议。适中模式在建议后间隔两条新请求，明确要求协奏时可提前建议。',
    allow: '允许在本地匹配此组合',
    mute: '本会话不再推荐',
    resume: '恢复本会话推荐',
    dismiss: '继续单独执行',
    preview: '查看方案',
    hint: '仅供参考，当前工作会继续。确认后新建空会话。',
    matched: '匹配到我的组合',
    fallback: '原组合不可用或授权已取消，已展示内置模板。'
  },
  'zh-TW': {
    title: '協奏建議',
    frequency: '推薦頻率',
    levels: ['積極', '適中', '僅明確請求', '關閉'],
    during: '允許執行中提出建議',
    review: '允許推薦獨立審查',
    prefer: '優先比對已授權的組合',
    explain: '由目前模型提出建議。適中模式會間隔兩次新請求，明確要求協奏時可提前建議。',
    allow: '允許在本機比對此組合',
    mute: '本對話不再推薦',
    resume: '恢復本對話推薦',
    dismiss: '繼續單獨執行',
    preview: '查看方案',
    hint: '僅供參考，目前工作會繼續。確認後建立空白對話。',
    matched: '符合我的組合',
    fallback: '原組合無法使用或已取消授權，已顯示內建範本。'
  },
  'en-US': {
    title: 'Ensemble suggestion',
    frequency: 'Frequency',
    levels: ['Proactive', 'Balanced', 'Explicit requests only', 'Off'],
    during: 'Suggest while working',
    review: 'Suggest independent review',
    prefer: 'Prefer opted-in presets',
    explain:
      'The current model may suggest a team. Balanced mode skips the next two requests unless you explicitly ask for collaboration.',
    allow: 'Allow local matching of this preset',
    mute: 'Mute for this chat',
    resume: 'Resume suggestions for this chat',
    dismiss: 'Continue solo',
    preview: 'Review setup',
    hint: 'Work continues. Confirming opens a new, empty conversation.',
    matched: 'Saved preset match',
    fallback: 'Preset unavailable or no longer opted in. Showing the template.'
  },
  'ja-JP': {
    title: '協奏の提案',
    frequency: '頻度',
    levels: ['積極的', '標準', '明示的な依頼のみ', 'オフ'],
    during: '作業途中の提案を許可',
    review: '独立レビューを提案',
    prefer: '許可したプリセットを優先',
    explain: '現在のモデルが提案します。標準では明示的な依頼を除き、次の2件の提案を控えます。',
    allow: 'この構成をローカル照合に使用',
    mute: 'この会話の提案を停止',
    resume: 'この会話の提案を再開',
    dismiss: '単独で続行',
    preview: '構成を確認',
    hint: '作業は続行します。確認すると空の会話が開きます。',
    matched: '保存済み構成に一致',
    fallback: '元の構成を利用できないためテンプレートを表示します。'
  }
};
export function SuggestionSettings({
  value,
  update
}: {
  value: EnsembleConfig;
  update: (v: EnsembleConfig) => void;
}) {
  const t = suggestionLabels[useI18n().locale];
  return (
    <section className="space-y-3 p-4 rounded-2xl border border-[var(--hh-border)] bg-[var(--hh-card)] text-xs">
      <div className="flex items-center justify-between">
        <b className="text-[13px]">{t.title}</b>
        <select
          className="p-1.5 rounded-lg bg-[var(--hh-well)]"
          aria-label={t.frequency}
          value={value.suggestions ?? 'balanced'}
          onChange={(e) => update({ ...value, suggestions: e.target.value as SuggestionFrequency })}
        >
          {['active', 'balanced', 'conservative', 'off'].map((v, i) => (
            <option key={v} value={v}>
              {t.levels[i]}
            </option>
          ))}
        </select>
      </div>
      <p className="text-[var(--hh-fg-muted)]">{t.explain}</p>
      {(['suggestDuringWork', 'suggestReview', 'preferPresets'] as const).map((key, i) => (
        <label key={key} className="flex gap-2 items-center">
          <input
            type="checkbox"
            disabled={value.suggestions === 'off'}
            checked={value[key] !== false}
            onChange={(e) => update({ ...value, [key]: e.target.checked })}
          />
          {[t.during, t.review, t.prefer][i]}
        </label>
      ))}
    </section>
  );
}
export type SuggestionAction = (
  message: string,
  suggestion: EnsembleSuggestion,
  action: 'preview' | 'dismiss' | 'mute'
) => void;
export function SuggestionCard({
  suggestion: s,
  act
}: {
  suggestion: EnsembleSuggestion;
  act: (action: 'preview' | 'dismiss' | 'mute') => void;
}) {
  const { locale } = useI18n(),
    t = suggestionLabels[locale],
    labels = presetLabels[locale];
  const i = scenarios.indexOf(s.template);
  if (i < 0 || s.joined || s.dismissed || !Array.isArray(s.workers)) return null;
  return (
    <section className="my-3 rounded-2xl p-4 border border-[var(--hh-border)] bg-[var(--hh-card)] space-y-2 text-xs">
      <div className="flex items-center flex-wrap gap-2 font-semibold text-[var(--hh-accent)]">
        <Users size={16} />
        {s.invite?teamText[locale][0]:t.title} · {s.invite?'@'+s.invite.handle:labels.names[i]}
        {s.presetId && (
          <span className="rounded-md px-2 py-1 bg-[var(--hh-accent-soft)]">{t.matched}</span>
        )}
      </div>
      <p className="leading-5 break-words">{s.reason}</p>
      <ol className="grid gap-1.5">
        {s.workers.map((w, j) => (
          <li className="flex gap-2 items-start break-all" key={j}>
            <b className="text-[var(--hh-fg-muted)]">{j + 1}.</b>
            {w}
          </li>
        ))}
      </ol>
      <p className="text-[var(--hh-fg-muted)]">{teamText[locale][22]}</p>
      <div className="flex flex-wrap gap-2 items-center pt-1">
        <button
          className="mr-auto text-[var(--hh-fg-muted)] hover:underline"
          onClick={() => act('mute')}
        >
          {t.mute}
        </button>
        <button className="hh-btn-secondary px-2 py-1.5" onClick={() => act('dismiss')}>
          {t.dismiss}
        </button>
        <button className="hh-btn-primary px-3 py-1.5" onClick={() => act('preview')}>
          {t.preview}
          <ArrowRight size={13} />
        </button>
      </div>
    </section>
  );
}
