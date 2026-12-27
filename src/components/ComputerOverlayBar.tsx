import { useRef, useState } from 'react';
import { Eye, Compass, Play, Pause, OctagonX, GripVertical } from 'lucide-react';
import type { ComputerMode } from '../../shared/computer';

type OverlayLocale = 'zh-CN' | 'zh-TW' | 'en-US' | 'ja-JP';

const overlayLabels: Record<
  OverlayLocale,
  {
    observe: string;
    guide: string;
    execute: string;
    pause: string;
    resume: string;
    stop: string;
    speed: string;
    drag: string;
  }
> = {
  'zh-CN': {
    observe: '观察',
    guide: '指引',
    execute: '执行',
    pause: '暂停',
    resume: '继续',
    stop: '停止',
    speed: '速度',
    drag: '拖动悬浮条'
  },
  'zh-TW': {
    observe: '觀察',
    guide: '指引',
    execute: '執行',
    pause: '暫停',
    resume: '繼續',
    stop: '停止',
    speed: '速度',
    drag: '拖動懸浮列'
  },
  'en-US': {
    observe: 'Observe',
    guide: 'Guide',
    execute: 'Execute',
    pause: 'Pause',
    resume: 'Resume',
    stop: 'Stop',
    speed: 'Speed',
    drag: 'Drag control bar'
  },
  'ja-JP': {
    observe: '観察',
    guide: 'ガイド',
    execute: '実行',
    pause: '一時停止',
    resume: '再開',
    stop: '停止',
    speed: '速度',
    drag: 'バーを移動'
  }
};

export function ComputerOverlayBar({
  locale,
  mode,
  speed,
  paused,
  onModeChange,
  onSpeedChange,
  onTogglePause,
  onStop
}: {
  locale: OverlayLocale;
  mode: ComputerMode;
  speed: 0.5 | 1 | 1.5;
  paused: boolean;
  onModeChange: (mode: ComputerMode) => void;
  onSpeedChange: (speed: 0.5 | 1 | 1.5) => void;
  onTogglePause: () => void;
  onStop: () => void;
}) {
  const t = overlayLabels[locale];
  const [pos, setPos] = useState({ x: 24, y: 24 });
  const dragOrigin = useRef<{ mx: number; my: number; x: number; y: number } | null>(null);

  return (
    <div
      role="toolbar"
      aria-label="Computer Use Control Bar"
      data-computer-overlay-bar
      style={{
        left: pos.x,
        top: pos.y,
        backdropFilter: 'var(--hh-popover-blur)'
      }}
      className="fixed z-50 flex items-center gap-2 rounded-full border border-[var(--hh-border)] bg-[var(--hh-popover)] px-3 py-1.5 text-[12px] text-[var(--hh-fg)] shadow-xl select-none"
    >
      <button
        type="button"
        aria-label={t.drag}
        className="cursor-grab text-[var(--hh-fg-muted)] active:cursor-grabbing"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          dragOrigin.current = { mx: e.clientX, my: e.clientY, x: pos.x, y: pos.y };
        }}
        onPointerMove={(e) => {
          if (!dragOrigin.current) return;
          setPos({
            x: Math.max(8, dragOrigin.current.x + (e.clientX - dragOrigin.current.mx)),
            y: Math.max(8, dragOrigin.current.y + (e.clientY - dragOrigin.current.my))
          });
        }}
        onPointerUp={() => {
          dragOrigin.current = null;
        }}
      >
        <GripVertical size={14} />
      </button>

      <div className="hh-segmented">
        {(['observe', 'guide', 'execute'] as const).map((m) => {
          const Icon = m === 'observe' ? Eye : m === 'guide' ? Compass : Play;
          return (
            <button
              key={m}
              type="button"
              data-active={mode === m}
              aria-pressed={mode === m}
              onClick={() => onModeChange(m)}
              className="hh-segmented-item flex items-center gap-1 px-2 py-0.5 text-[11px]"
            >
              <Icon size={12} />
              {t[m]}
            </button>
          );
        })}
      </div>

      <select
        aria-label={t.speed}
        value={speed}
        onChange={(e) => onSpeedChange(Number(e.target.value) as 0.5 | 1 | 1.5)}
        className="rounded-full border border-[var(--hh-border)] bg-[var(--hh-well)] px-2 py-0.5 text-[11px]"
      >
        <option value={0.5}>0.5×</option>
        <option value={1}>1×</option>
        <option value={1.5}>1.5×</option>
      </select>

      <button
        type="button"
        onClick={onTogglePause}
        className="hh-btn-secondary flex items-center gap-1 px-2.5 py-1 text-[11px]"
      >
        {paused ? <Play size={12} /> : <Pause size={12} />}
        {paused ? t.resume : t.pause}
      </button>

      <button
        type="button"
        onClick={onStop}
        className="flex items-center gap-1 rounded-full bg-red-600 px-3 py-1 text-[11px] font-medium text-white hover:bg-red-700"
      >
        <OctagonX size={12} />
        {t.stop}
      </button>
    </div>
  );
}
