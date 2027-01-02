import React from 'react';
import { Check } from 'lucide-react';
import type { HarnessConfig, LanguageMode, StepDetailLevel } from '../../types';
import { useI18n } from '../../i18n';
import { FontSettingsCard } from '../FontSettingsCard';
import { PopoverMenu } from '../PopoverMenu';
import { ACCENT_PRESETS, SETTINGS_INPUT_STYLE, SegmentedPill, THEME_CARDS } from './shared';

export const AppearanceSettingsTab: React.FC<{
  config: HarnessConfig;
  onUpdateConfig: (patch: Partial<HarnessConfig>) => Promise<void>;
}> = ({ config, onUpdateConfig }) => {
  const { t } = useI18n();

  return (
    <div className="space-y-6">
      <div className="pr-10">
        <h2 className="text-[18px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
          {t('set.appearance')}
        </h2>
        <p className="mt-1 text-[12.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
          {t('set.appearanceDesc')}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3.5">
        {THEME_CARDS.map((card) => {
          const active = config.theme === card.id;
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => void onUpdateConfig({ theme: card.id })}
              className="overflow-hidden rounded-2xl p-3.5 text-left transition"
              style={{
                backgroundColor: active ? 'var(--hh-accent-soft)' : 'var(--hh-card)',
                border: active ? '1.5px solid var(--hh-accent)' : '1px solid var(--hh-border)'
              }}
            >
              <div
                className="relative mb-3 flex h-20 items-center gap-2 overflow-hidden rounded-xl p-2.5"
                style={{ background: card.previewBg, border: '1px solid var(--hh-border)' }}
              >
                {(card.id === 'frosted' || card.id === 'liquid') && (
                  <>
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute -left-3 -top-3 h-14 w-14 rounded-full"
                      style={{
                        background:
                          card.id === 'liquid'
                            ? 'radial-gradient(circle, rgba(59,130,246,0.62) 0%, transparent 72%)'
                            : 'radial-gradient(circle, rgba(99,102,241,0.42) 0%, transparent 72%)'
                      }}
                    />
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute -bottom-3 right-6 h-14 w-16 rounded-full"
                      style={{
                        background:
                          card.id === 'liquid'
                            ? 'radial-gradient(circle, rgba(14,165,233,0.58) 0%, transparent 72%)'
                            : 'radial-gradient(circle, rgba(236,72,153,0.34) 0%, transparent 72%)'
                      }}
                    />
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute right-1 top-1 h-10 w-10 rounded-full"
                      style={{
                        background:
                          card.id === 'liquid'
                            ? 'radial-gradient(circle, rgba(168,85,247,0.52) 0%, transparent 72%)'
                            : 'radial-gradient(circle, rgba(56,189,248,0.38) 0%, transparent 72%)'
                      }}
                    />
                  </>
                )}
                <div
                  className="relative z-10 h-full w-10 rounded-lg"
                  style={{
                    background: card.previewSheet,
                    backdropFilter:
                      card.id === 'liquid'
                        ? 'blur(10px) saturate(1.5)'
                        : card.id === 'frosted'
                          ? 'blur(8px)'
                          : undefined,
                    border:
                      card.id === 'liquid'
                        ? '1px solid rgba(255,255,255,0.85)'
                        : card.id === 'frosted'
                          ? '1px solid rgba(255,255,255,0.7)'
                          : '1px solid rgba(128,128,128,0.16)',
                    boxShadow:
                      card.id === 'liquid'
                        ? 'inset 0 1px 0 rgba(255,255,255,0.9), 0 4px 12px rgba(29,78,216,0.16)'
                        : undefined
                  }}
                />
                <div
                  className="relative z-10 flex h-full flex-1 flex-col justify-between rounded-lg p-2"
                  style={{
                    background: card.previewSheet,
                    backdropFilter:
                      card.id === 'liquid'
                        ? 'blur(10px) saturate(1.5)'
                        : card.id === 'frosted'
                          ? 'blur(8px)'
                          : undefined,
                    border:
                      card.id === 'liquid'
                        ? '1px solid rgba(255,255,255,0.9)'
                        : card.id === 'frosted'
                          ? '1px solid rgba(255,255,255,0.75)'
                          : '1px solid rgba(128,128,128,0.16)',
                    boxShadow:
                      card.id === 'liquid'
                        ? 'inset 0 1px 0 rgba(255,255,255,0.95), 0 4px 14px rgba(29,78,216,0.18)'
                        : undefined
                  }}
                >
                  <div
                    className="h-2 w-16 rounded-full opacity-35"
                    style={{ backgroundColor: card.previewDot }}
                  />
                  <div className="flex justify-end">
                    <span
                      className="h-3.5 w-3.5 rounded-full"
                      style={{ backgroundColor: card.previewDot }}
                    />
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-[13.5px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                  {card.id === 'light'
                    ? t('set.themeLight')
                    : card.id === 'dark'
                      ? t('set.themeDark')
                      : card.id === 'frosted'
                        ? t('set.themeFrosted')
                        : t('set.themeLiquid')}
                </span>
                {active && <Check className="h-4 w-4" style={{ color: 'var(--hh-accent)' }} />}
              </div>
              <p className="mt-1 text-[12px] leading-5" style={{ color: 'var(--hh-fg-muted)' }}>
                {card.id === 'light'
                  ? t('set.themeLightDesc')
                  : card.id === 'dark'
                    ? t('set.themeDarkDesc')
                    : card.id === 'frosted'
                      ? t('set.themeFrostedDesc')
                      : t('set.themeLiquidDesc')}
              </p>
            </button>
          );
        })}
      </div>

      {/* Glass Backdrop / Tint selector when Frosted or Liquid Glass is active */}
      {(config.theme === 'frosted' || config.theme === 'liquid') && (
        <div
          className="rounded-2xl p-3.5"
          style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                玻璃底色与氛围
              </div>
              <div className="mt-0.5 text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                自定义毛玻璃 / 液态玻璃的底层背景色调，支持极简纯白或深色冰墨
              </div>
            </div>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(
              [
                {
                  id: 'snow',
                  name: '极简纯白',
                  desc: '素白银灰，零彩噪',
                  swatch: 'linear-gradient(145deg, #ffffff 0%, #f1f4f8 55%, #eef2f7 100%)'
                },
                {
                  id: 'prism',
                  name: '晴空棱镜',
                  desc: '冰蓝淡紫空气感',
                  swatch: 'linear-gradient(145deg, #b8d8ff 0%, #dcd0ff 50%, #baefff 100%)'
                },
                {
                  id: 'warm',
                  name: '暖雾米白',
                  desc: '象牙米白淡暖光',
                  swatch: 'linear-gradient(145deg, #fbf5ea 0%, #f7ece4 55%, #f5efe6 100%)'
                },
                {
                  id: 'obsidian',
                  name: '深邃冰墨',
                  desc: '暗黑透光玻璃',
                  swatch: 'linear-gradient(145deg, #0f172a 0%, #1c2038 52%, #0c1f2e 100%)'
                }
              ] as const
            ).map((opt) => {
              const currentTint = config.glassTint || 'prism';
              const selected = currentTint === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => void onUpdateConfig({ glassTint: opt.id })}
                  className="flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition"
                  style={{
                    backgroundColor: selected ? 'var(--hh-card)' : 'transparent',
                    border: selected ? '1.5px solid var(--hh-accent)' : '1px solid var(--hh-border)'
                  }}
                >
                  <span
                    className="h-6 w-6 shrink-0 rounded-full shadow-sm"
                    style={{
                      background: opt.swatch,
                      border: '1px solid rgba(128, 138, 155, 0.28)'
                    }}
                  />
                  <div className="min-w-0">
                    <div className="truncate text-[12px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                      {opt.name}
                    </div>
                    <div className="truncate text-[10.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                      {opt.desc}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          <div
            className="mt-3.5 pt-3"
            style={{ borderTop: '1px solid var(--hh-divider)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-[12.5px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                  玻璃不透明度
                </div>
                <div className="text-[11px]" style={{ color: 'var(--hh-fg-muted)' }}>
                  联动调整悬浮输入框、下拉菜单与底部统计浮窗的通透程度
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="hh-code-font text-[12px] font-medium" style={{ color: 'var(--hh-accent)' }}>
                  {config.glassOpacity ?? 45}%
                </span>
                {(config.glassOpacity ?? 45) !== 45 && (
                  <button
                    type="button"
                    onClick={() => void onUpdateConfig({ glassOpacity: 45 })}
                    className="rounded-md px-1.5 py-0.5 text-[11px] transition hover:opacity-80"
                    style={{
                      backgroundColor: 'var(--hh-card)',
                      color: 'var(--hh-fg-muted)',
                      border: '1px solid var(--hh-border)'
                    }}
                  >
                    默认
                  </button>
                )}
              </div>
            </div>
            <div className="mt-2 flex items-center gap-2.5">
              <span className="text-[11px]" style={{ color: 'var(--hh-fg-subtle)' }}>
                更通透
              </span>
              <input
                type="range"
                min={15}
                max={95}
                step={5}
                value={config.glassOpacity ?? 45}
                onChange={(e) => void onUpdateConfig({ glassOpacity: Number(e.target.value) })}
                className="flex-1 cursor-pointer accent-[var(--hh-accent)]"
                aria-label="玻璃不透明度"
              />
              <span className="text-[11px]" style={{ color: 'var(--hh-fg-subtle)' }}>
                更清晰
              </span>
            </div>
          </div>
        </div>
      )}

      {/* MiSans VF Typography & Dual Size/Weight Sliders */}
      <div className="space-y-2">
        <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
          {t('set.fontSection')}
        </div>
        <FontSettingsCard
          fontFamily={config.fontFamily}
          customFontFamily={config.customFontFamily}
          fontSize={config.fontSize}
          fontWeight={config.fontWeight}
          onChange={(patch) => void onUpdateConfig(patch)}
        />
      </div>

      {/* Language, Contrast, Step Detail & Accent Controls */}
      <div
        className="rounded-2xl"
        style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
      >
        <div className="flex items-center justify-between gap-4 px-4 py-3">
          <div>
            <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
              {t('set.language')}
            </div>
            <div className="mt-0.5 text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
              {t('set.languageDesc')}
            </div>
          </div>
          <PopoverMenu
            value={config.language}
            align="right"
            widthClass="w-44"
            options={[
              { value: 'system', label: t('set.langSystem') },
              { value: 'zh-CN', label: '简体中文' },
              { value: 'zh-TW', label: '繁體中文' },
              { value: 'en-US', label: 'English' },
              { value: 'ja-JP', label: '日本語' }
            ]}
            onChange={(v) => void onUpdateConfig({ language: v as LanguageMode })}
          />
        </div>

        <div
          className="flex items-center justify-between gap-4 px-4 py-3"
          style={{ borderTop: '1px solid var(--hh-divider)' }}
        >
          <div>
            <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
              {t('set.stepDetail')}
            </div>
            <div className="mt-0.5 text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
              {t('set.stepDetailDesc')}
            </div>
          </div>
          <SegmentedPill
            value={config.stepDetailLevel}
            options={[
              { value: 'concise', label: t('set.concise') },
              { value: 'detailed', label: t('set.detailed') }
            ]}
            onChange={(v) => void onUpdateConfig({ stepDetailLevel: v as StepDetailLevel })}
          />
        </div>

        <div
          className="flex items-center justify-between gap-4 px-4 py-3"
          style={{ borderTop: '1px solid var(--hh-divider)' }}
        >
          <div>
            <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
              {t('set.contrast')}
            </div>
            <div className="mt-0.5 text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
              {t('set.contrastDesc')}
            </div>
          </div>
          <SegmentedPill
            value={config.highContrast ? 'high' : 'default'}
            options={[
              { value: 'default', label: t('set.default') },
              { value: 'high', label: t('set.enhanced') }
            ]}
            onChange={(v) => void onUpdateConfig({ highContrast: v === 'high' })}
          />
        </div>

        <div
          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
          style={{ borderTop: '1px solid var(--hh-divider)' }}
        >
          <div>
            <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
              右侧工作栏展开方向
            </div>
            <div className="mt-0.5 text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
              默认向右外扩应用窗口（不挤占对话区），最大化或贴近屏幕边缘时自动回退
            </div>
          </div>
          <SegmentedPill
            value={config.rightDrawerExpandMode ?? 'outward'}
            options={[
              { value: 'outward', label: '向右外扩窗口' },
              { value: 'inward', label: '向左挤占对话' }
            ]}
            onChange={(v) =>
              void onUpdateConfig({ rightDrawerExpandMode: v as 'outward' | 'inward' })
            }
          />
        </div>

        <div
          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
          style={{ borderTop: '1px solid var(--hh-divider)' }}
        >
          <div>
            <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
              {t('set.accentColor')}
            </div>
            <div className="mt-0.5 text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
              {t('set.accentColorDesc')}
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {ACCENT_PRESETS.map((p) => {
              const active = (config.accentColor || '') === p.value;
              return (
                <button
                  key={p.label}
                  type="button"
                  title={p.label}
                  onClick={() => void onUpdateConfig({ accentColor: p.value })}
                  className="flex h-6 w-6 items-center justify-center rounded-full transition"
                  style={{
                    backgroundColor: p.value || 'var(--hh-well)',
                    border: active ? '2px solid var(--hh-fg)' : '1px solid var(--hh-border-strong)'
                  }}
                >
                  {!p.value && (
                    <span className="text-[9px] font-semibold" style={{ color: 'var(--hh-fg-muted)' }}>
                      默
                    </span>
                  )}
                </button>
              );
            })}
            <input
              value={config.accentColor}
              onChange={(e) => void onUpdateConfig({ accentColor: e.target.value.trim() })}
              placeholder="#2F75C3"
              className="hh-code-font ml-1 w-20 rounded-full px-2.5 py-1 text-[11.5px] outline-none"
              style={SETTINGS_INPUT_STYLE}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
