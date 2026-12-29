import React, { useEffect, useRef, useState } from 'react';
import type { ChatMessage } from '../types';

/**
 * Antigravity / DSH style left-edge vertical dot/tick minimap rail for fast turn navigation.
 * Adapts density for medium chats and uses a bounded, invisibly scrollable viewport with
 * edge fade masks for long conversations so dots never crowd the card corners.
 */
export const MinimapRail: React.FC<{
  messages: ChatMessage[];
  activeId?: string | null;
  onJump: (messageId: string) => void;
}> = ({ messages, activeId, onJump }) => {
  const outerRef = useRef<HTMLDivElement | null>(null);
  const railScrollRef = useRef<HTMLDivElement | null>(null);
  const activeDotRef = useRef<HTMLButtonElement | null>(null);
  const [hovered, setHovered] = useState<{ msg: ChatMessage; idx: number; top: number } | null>(null);

  const userTurns = messages.filter((m) => m.role === 'user');
  const isDense = userTurns.length > 20;
  const resolvedActiveId = activeId || userTurns[userTurns.length - 1]?.id || null;

  // Keep the active turn dot centered inside the bounded rail viewport when scrolling long chats
  useEffect(() => {
    const scroller = railScrollRef.current;
    const activeBtn = activeDotRef.current;
    if (!scroller || !activeBtn) return;
    if (scroller.scrollHeight <= scroller.clientHeight + 2) return;
    const targetTop = Math.max(
      0,
      activeBtn.offsetTop - scroller.clientHeight / 2 + activeBtn.offsetHeight / 2
    );
    scroller.scrollTo({ top: targetTop, behavior: 'smooth' });
  }, [resolvedActiveId, userTurns.length]);

  if (userTurns.length < 2) return null;

  const handleDotEnter = (e: React.MouseEvent<HTMLButtonElement>, msg: ChatMessage, idx: number) => {
    const outer = outerRef.current;
    const btnRect = e.currentTarget.getBoundingClientRect();
    if (!outer) {
      setHovered({ msg, idx, top: 64 });
      return;
    }
    const outerRect = outer.getBoundingClientRect();
    const dotCenter = btnRect.top + btnRect.height / 2 - outerRect.top;
    const maxH = outerRect.height;
    const clampedTop = maxH > 112 ? Math.min(Math.max(dotCenter, 52), maxH - 52) : dotCenter;
    setHovered({ msg, idx, top: clampedTop });
  };

  return (
    <div
      ref={outerRef}
      className="group/rail pointer-events-none absolute inset-y-4 left-2 z-20 hidden w-7 flex-col items-center justify-center sm:flex"
      onMouseLeave={() => setHovered(null)}
    >
      <div
        ref={railScrollRef}
        onScroll={() => setHovered(null)}
        className={`pointer-events-auto relative flex max-h-[65%] w-full flex-col items-center overflow-y-auto overflow-x-hidden py-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${
          isDense ? 'gap-1' : 'gap-2'
        }`}
        style={
          isDense
            ? {
                WebkitMaskImage:
                  'linear-gradient(to bottom, transparent 0%, black 14px, black calc(100% - 14px), transparent 100%)',
                maskImage:
                  'linear-gradient(to bottom, transparent 0%, black 14px, black calc(100% - 14px), transparent 100%)'
              }
            : undefined
        }
      >
        {userTurns.map((m, idx) => {
          const isActive = m.id === resolvedActiveId;
          const dotSize = isDense ? (isActive ? 6 : 4) : isActive ? 7 : 5;
          return (
            <button
              key={m.id}
              ref={isActive ? activeDotRef : undefined}
              type="button"
              onMouseEnter={(e) => handleDotEnter(e, m, idx)}
              onClick={() => onJump(m.id)}
              aria-label={`Jump to turn ${idx + 1}`}
              className={`flex shrink-0 items-center justify-center transition-transform duration-200 hover:scale-125 ${
                isDense ? 'h-2.5 w-5' : 'h-3 w-5'
              }`}
            >
              <span
                className="block rounded-full transition-all duration-200"
                style={{
                  width: dotSize,
                  height: dotSize,
                  backgroundColor: isActive ? 'var(--hh-fg)' : 'var(--hh-fg-subtle)',
                  opacity: isActive ? 0.92 : 0.45
                }}
              />
            </button>
          );
        })}
      </div>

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
            Turn {hovered.idx + 1} / {userTurns.length}
          </div>
          <div className="line-clamp-3 leading-5" style={{ color: 'var(--hh-fg)' }}>
            {hovered.msg.content}
          </div>
        </div>
      )}
    </div>
  );
};
