import React, { useRef, useState } from 'react';
import type { ChatMessage } from '../types';

/**
 * Antigravity / DSH style left-edge vertical dot/tick minimap rail for fast turn navigation.
 */
export const MinimapRail: React.FC<{
  messages: ChatMessage[];
  activeId?: string | null;
  onJump: (messageId: string) => void;
}> = ({ messages, activeId, onJump }) => {
  const railInnerRef = useRef<HTMLDivElement | null>(null);
  const [hovered, setHovered] = useState<{ msg: ChatMessage; idx: number; top: number } | null>(null);
  const userTurns = messages.filter((m) => m.role === 'user');
  if (userTurns.length < 2) return null;

  const handleDotEnter = (e: React.MouseEvent<HTMLButtonElement>, msg: ChatMessage, idx: number) => {
    const btn = e.currentTarget;
    const container = railInnerRef.current;
    const dotCenter = btn.offsetTop + btn.offsetHeight / 2;
    const maxH = container ? container.offsetHeight : dotCenter + 48;
    const clampedTop = maxH > 96 ? Math.min(Math.max(dotCenter, 48), maxH - 48) : dotCenter;
    setHovered({ msg, idx, top: clampedTop });
  };

  return (
    <div
      className="group/rail pointer-events-none absolute inset-y-4 left-2 z-20 hidden w-7 flex-col items-center justify-center sm:flex"
      onMouseLeave={() => setHovered(null)}
    >
      <div
        ref={railInnerRef}
        className="pointer-events-auto relative flex flex-col items-center gap-2 py-2"
      >
        {userTurns.map((m, idx) => {
          const isActive = activeId === m.id || (!activeId && idx === userTurns.length - 1);
          return (
            <button
              key={m.id}
              type="button"
              onMouseEnter={(e) => handleDotEnter(e, m, idx)}
              onClick={() => onJump(m.id)}
              aria-label={`Jump to turn ${idx + 1}`}
              className="flex h-3 w-5 items-center justify-center transition-transform duration-200 hover:scale-125"
            >
              <span
                className="block rounded-full transition-all duration-200"
                style={{
                  width: isActive ? 7 : 5,
                  height: isActive ? 7 : 5,
                  backgroundColor: isActive ? 'var(--hh-fg)' : 'var(--hh-fg-subtle)',
                  opacity: isActive ? 0.9 : 0.45
                }}
              />
            </button>
          );
        })}

        {hovered && (
          <div
            className="hh-popover-surface pointer-events-none absolute left-8 z-30 w-64 rounded-2xl p-3 text-xs"
            style={{
              top: hovered.top,
              transform: 'translateY(-50%)',
              animation: 'none'
            }}
          >
            <div className="mb-1 text-[10.5px] font-medium" style={{ color: 'var(--hh-fg-muted)' }}>
              Turn {hovered.idx + 1}
            </div>
            <div className="line-clamp-3 leading-5" style={{ color: 'var(--hh-fg)' }}>
              {hovered.msg.content}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
