import React, { useState } from 'react';
import type { ChatMessage } from '../types';

/**
 * Antigravity / DSH style left-edge vertical dot/tick minimap rail for fast turn navigation.
 */
export const MinimapRail: React.FC<{
  messages: ChatMessage[];
  activeId?: string | null;
  onJump: (messageId: string) => void;
}> = ({ messages, activeId, onJump }) => {
  const [hovered, setHovered] = useState<ChatMessage | null>(null);
  const userTurns = messages.filter((m) => m.role === 'user');
  if (userTurns.length < 2) return null;

  return (
    <div
      className="group/rail pointer-events-none absolute inset-y-4 left-2 z-20 hidden w-7 flex-col items-center justify-center sm:flex"
      onMouseLeave={() => setHovered(null)}
    >
      <div className="pointer-events-auto relative flex flex-col items-center gap-2 py-2">
        {userTurns.map((m, idx) => {
          const isActive = activeId === m.id || (!activeId && idx === userTurns.length - 1);
          return (
            <button
              key={m.id}
              type="button"
              onMouseEnter={() => setHovered(m)}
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
            className="pointer-events-none absolute left-8 top-1/2 z-30 w-64 -translate-y-1/2 rounded-2xl p-3 text-xs"
            style={{
              backgroundColor: 'var(--hh-card)',
              border: '1px solid var(--hh-border)',
              boxShadow: 'var(--hh-popover-shadow)'
            }}
          >
            <div className="mb-1 text-[10.5px] font-medium" style={{ color: 'var(--hh-fg-muted)' }}>
              Turn {userTurns.findIndex((u) => u.id === hovered.id) + 1}
            </div>
            <div className="line-clamp-3 leading-5" style={{ color: 'var(--hh-fg)' }}>
              {hovered.content}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
