import React, { useState } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { useI18n } from '../i18n';
import type { FontFamilyOption } from '../types';

// 7 discrete HyperOS-inspired font size steps
const SIZE_STEPS: Array<{ px: number; pct: number }> = [
  { px: 12, pct: 85 },
  { px: 13, pct: 92 },
  { px: 14, pct: 100 },
  { px: 15, pct: 108 },
  { px: 16, pct: 115 },
  { px: 17, pct: 122 },
  { px: 18, pct: 130 }
];

export const FontSettingsCard: React.FC<{
  fontFamily: FontFamilyOption;
  customFontFamily: string;
  fontSize: number;
  fontWeight: number;
  onChange: (patch: {
    fontFamily?: FontFamilyOption;
    customFontFamily?: string;
    fontSize?: number;
    fontWeight?: number;
  }) => void;
}> = ({ fontFamily, customFontFamily, fontSize, fontWeight, onChange }) => {
  const { t } = useI18n();
  const [showCustomInput, setShowCustomInput] = useState(fontFamily === 'custom');

  // Map current fontSize to nearest discrete step index (0..6)
  let stepIndex = SIZE_STEPS.findIndex((s) => s.px === fontSize);
  if (stepIndex === -1) {
    stepIndex = SIZE_STEPS.reduce(
      (bestIdx, s, idx) =>
        Math.abs(s.px - fontSize) < Math.abs(SIZE_STEPS[bestIdx].px - fontSize) ? idx : bestIdx,
      2
    );
  }
  const activeStep = SIZE_STEPS[stepIndex];
  const sizeFillPct = (stepIndex / (SIZE_STEPS.length - 1)) * 100;

  const clampedWeight = Math.min(700, Math.max(250, fontWeight || 400));
  const weightFillPct = ((clampedWeight - 250) / (700 - 250)) * 100;

  const previewFontCss =
    fontFamily === 'misans'
      ? '"MiSans VF", "MiSans", "PingFang SC", "Microsoft YaHei UI", sans-serif'
      : fontFamily === 'mono'
        ? '"SF Mono", "JetBrains Mono", Consolas, monospace'
        : fontFamily === 'custom' && customFontFamily.trim()
          ? `"${customFontFamily.trim()}", "MiSans VF", sans-serif`
          : 'system-ui, "Segoe UI", "PingFang SC", "Microsoft YaHei UI", sans-serif';

  return (
    <div
      className="space-y-4 rounded-[22px] p-4"
      style={{
        backgroundColor: 'var(--hh-card)',
        border: '1px solid var(--hh-border)',
        boxShadow: 'var(--hh-bevel)'
      }}
    >
      {/* Top Row: Xiaomi HyperOS-style Tactile Font Cards */}
      <div className="grid grid-cols-4 gap-2.5">
        {(
          [
            { id: 'misans' as FontFamilyOption, label: 'MiSans', font: '"MiSans VF", sans-serif' },
            { id: 'system' as FontFamilyOption, label: t('set.fontSystem'), font: 'system-ui, sans-serif' },
            { id: 'mono' as FontFamilyOption, label: t('set.fontMono'), font: 'Consolas, monospace' }
          ] as const
        ).map((card) => {
          const active = fontFamily === card.id;
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => {
                setShowCustomInput(false);
                onChange({ fontFamily: card.id });
              }}
              className="flex h-12 items-center justify-center rounded-2xl px-2 text-[13.5px] font-medium transition"
              style={{
                fontFamily: card.font,
                backgroundColor: 'var(--hh-well)',
                color: 'var(--hh-fg)',
                border: active
                  ? '2px solid var(--hh-accent)'
                  : '1.5px solid transparent',
                boxShadow: active ? '0 0 0 2px var(--hh-accent-soft)' : undefined
              }}
            >
              {card.label}
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => {
            setShowCustomInput(true);
            onChange({ fontFamily: 'custom' });
          }}
          title={t('set.fontCustomPlaceholder')}
          className="flex h-12 items-center justify-center rounded-2xl px-2 transition"
          style={{
            backgroundColor: 'var(--hh-well)',
            color: 'var(--hh-fg)',
            border:
              fontFamily === 'custom'
                ? '2px solid var(--hh-accent)'
                : '1.5px solid transparent',
            boxShadow: fontFamily === 'custom' ? '0 0 0 2px var(--hh-accent-soft)' : undefined
          }}
        >
          <MoreHorizontal className="h-5 w-5" />
        </button>
      </div>

      {showCustomInput && (
        <input
          value={customFontFamily}
          onChange={(e) => onChange({ fontFamily: 'custom', customFontFamily: e.target.value })}
          placeholder={t('set.fontCustomPlaceholder')}
          className="w-full rounded-xl px-3 py-2 text-[12.5px] outline-none"
          style={{
            backgroundColor: 'var(--hh-well)',
            border: '1px solid var(--hh-border-strong)',
            color: 'var(--hh-fg)'
          }}
        />
      )}

      {/* Live Preview Strip */}
      <div
        className="rounded-2xl px-4 py-3 text-center transition-all"
        style={{
          backgroundColor: 'var(--hh-well)',
          fontFamily: previewFontCss,
          fontSize: `${activeStep.px}px`,
          fontWeight: clampedWeight,
          fontVariationSettings: `"wght" ${clampedWeight}`,
          color: 'var(--hh-fg)'
        }}
      >
        {t('set.fontPreview')}
      </div>

      {/* Centered Percentage Readout */}
      <div className="text-center">
        <span
          className="tabular-nums text-[15px] font-semibold"
          style={{ color: 'var(--hh-accent)' }}
        >
          {activeStep.pct}%
        </span>
        <span className="tabular-nums ml-2 text-[11.5px]" style={{ color: 'var(--hh-fg-subtle)' }}>
          {activeStep.px}px · wght {clampedWeight}
        </span>
      </div>

      {/* Slider 1: Discrete 7-Step Font Size Pill Slider */}
      <div className="flex items-center gap-3.5 px-1">
        <span className="w-5 text-center text-[13px] font-medium" style={{ color: 'var(--hh-fg-muted)' }}>
          A
        </span>

        <div className="relative flex h-8 flex-1 items-center">
          {/* Pill Track Background */}
          <div
            className="relative h-7 w-full overflow-hidden rounded-full"
            style={{ backgroundColor: 'var(--hh-well)' }}
          >
            {/* Active Blue Pill Fill */}
            <div
              className="h-full rounded-full transition-all duration-150"
              style={{
                width: `calc(${sizeFillPct}% + ${(1 - sizeFillPct / 100) * 28}px)`,
                backgroundColor: 'var(--hh-accent)'
              }}
            />

            {/* 7 Discrete Dots */}
            <div className="pointer-events-none absolute inset-0 flex items-center justify-between px-3">
              {SIZE_STEPS.map((s, idx) => (
                <span
                  key={s.px}
                  className="h-1.5 w-1.5 rounded-full transition"
                  style={{
                    backgroundColor:
                      idx < stepIndex
                        ? 'rgba(255,255,255,0.55)'
                        : idx === stepIndex
                          ? 'transparent'
                          : 'var(--hh-border-strong)'
                  }}
                />
              ))}
            </div>

            {/* White Circular Thumb */}
            <div
              className="pointer-events-none absolute top-1 h-5 w-5 rounded-full bg-white shadow-sm transition-all duration-150"
              style={{
                left: `calc(${sizeFillPct}% - ${sizeFillPct * 0.24}px + 2px)`
              }}
            />
          </div>

          <input
            type="range"
            min={0}
            max={SIZE_STEPS.length - 1}
            step={1}
            value={stepIndex}
            onChange={(e) => {
              const next = SIZE_STEPS[Number(e.target.value)];
              if (next) onChange({ fontSize: next.px });
            }}
            aria-label="Font size scale"
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          />
        </div>

        <span className="w-5 text-center text-[22px] font-normal leading-none" style={{ color: 'var(--hh-fg-muted)' }}>
          A
        </span>
      </div>

      {/* Slider 2: Continuous Variable Font Weight Pill Slider (MiSans VF 'wght') */}
      <div className="flex items-center gap-3.5 px-1">
        <span className="w-5 text-center text-[17px] font-light" style={{ color: 'var(--hh-fg-muted)' }}>
          A
        </span>

        <div className="relative flex h-8 flex-1 items-center">
          <div
            className="relative h-7 w-full overflow-hidden rounded-full"
            style={{ backgroundColor: 'var(--hh-well)' }}
          >
            <div
              className="h-full rounded-full"
              style={{
                width: `calc(${weightFillPct}% + ${(1 - weightFillPct / 100) * 28}px)`,
                backgroundColor: 'var(--hh-accent)'
              }}
            />
            <div
              className="pointer-events-none absolute top-1 h-5 w-5 rounded-full bg-white shadow-sm"
              style={{
                left: `calc(${weightFillPct}% - ${weightFillPct * 0.24}px + 2px)`
              }}
            />
          </div>

          <input
            type="range"
            min={250}
            max={700}
            step={5}
            value={clampedWeight}
            onChange={(e) => onChange({ fontWeight: Number(e.target.value) })}
            aria-label="Variable font weight"
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          />
        </div>

        <span className="w-5 text-center text-[18px] font-bold leading-none" style={{ color: 'var(--hh-fg-muted)' }}>
          A
        </span>
      </div>
    </div>
  );
};
