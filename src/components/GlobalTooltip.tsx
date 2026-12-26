import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

interface TooltipState {
  text: string;
  anchorRect: DOMRect;
}

const SHOW_DELAY_MS = 380;
const FAST_SHOW_DELAY_MS = 110;
const FAST_WINDOW_MS = 600;
const GAP = 8;
const EDGE_MARGIN = 10;

function findTooltipHost(start: EventTarget | null): HTMLElement | null {
  let node = start instanceof Element ? start : null;
  while (node) {
    if (node instanceof HTMLElement) {
      const t = node.getAttribute('title') || node.getAttribute('data-hh-tooltip');
      if (t && t.trim()) return node;
    }
    node = node.parentElement;
  }
  return null;
}

/**
 * Replaces native OS browser `title` tooltips (sharp black-bordered rectangles on Windows)
 * with a unified, theme-aware, viewport-clamped Half Harness tooltip across the entire app.
 */
export const GlobalTooltip: React.FC = () => {
  const [tip, setTip] = useState<TooltipState | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number; ready: boolean }>({
    left: 0,
    top: 0,
    ready: false
  });
  const tipRef = useRef<HTMLDivElement>(null);
  const activeElRef = useRef<HTMLElement | null>(null);
  const stashedTitleRef = useRef<string | null>(null);
  const timerRef = useRef<number | null>(null);
  const lastClosedAtRef = useRef<number>(0);

  useEffect(() => {
    const clearTimer = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    const restoreActiveEl = () => {
      const el = activeElRef.current;
      const stashed = stashedTitleRef.current;
      if (el && stashed !== null && el.getAttribute('title') === null) {
        el.setAttribute('title', stashed);
      }
      activeElRef.current = null;
      stashedTitleRef.current = null;
    };

    const hide = (markClosed = false) => {
      clearTimer();
      restoreActiveEl();
      setTip((prev) => {
        if (prev && markClosed) lastClosedAtRef.current = Date.now();
        return null;
      });
    };

    const onMouseOver = (e: MouseEvent) => {
      const host = findTooltipHost(e.target);
      if (host === activeElRef.current) return;

      hide(true);
      if (!host) return;

      const rawTitle = host.getAttribute('title');
      const text = (rawTitle ?? host.getAttribute('data-hh-tooltip') ?? '').trim();
      if (!text) return;

      // Suppress native OS tooltip while hovered; restore cleanly on leave
      if (rawTitle !== null) {
        stashedTitleRef.current = rawTitle;
        host.removeAttribute('title');
      } else {
        stashedTitleRef.current = null;
      }
      activeElRef.current = host;

      const delay = Date.now() - lastClosedAtRef.current < FAST_WINDOW_MS ? FAST_SHOW_DELAY_MS : SHOW_DELAY_MS;
      timerRef.current = window.setTimeout(() => {
        if (activeElRef.current !== host || !host.isConnected) return;
        // Re-check if React updated `title` while waiting
        const updated = host.getAttribute('title');
        const effectiveText = (updated ?? stashedTitleRef.current ?? host.getAttribute('data-hh-tooltip') ?? '').trim();
        if (updated !== null) {
          stashedTitleRef.current = updated;
          host.removeAttribute('title');
        }
        if (!effectiveText) return;
        const rect = host.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) return;
        setPos((p) => ({ ...p, ready: false }));
        setTip({ text: effectiveText, anchorRect: rect });
      }, delay);
    };

    const onMouseOut = (e: MouseEvent) => {
      const active = activeElRef.current;
      if (!active) return;
      const related = e.relatedTarget instanceof Node ? e.relatedTarget : null;
      if (related && active.contains(related)) return;
      hide(true);
    };

    const onDismiss = () => hide(false);

    document.addEventListener('mouseover', onMouseOver, true);
    document.addEventListener('mouseout', onMouseOut, true);
    document.addEventListener('mousedown', onDismiss, true);
    document.addEventListener('keydown', onDismiss, true);
    document.addEventListener('scroll', onDismiss, true);
    window.addEventListener('blur', onDismiss);

    return () => {
      clearTimer();
      restoreActiveEl();
      document.removeEventListener('mouseover', onMouseOver, true);
      document.removeEventListener('mouseout', onMouseOut, true);
      document.removeEventListener('mousedown', onDismiss, true);
      document.removeEventListener('keydown', onDismiss, true);
      document.removeEventListener('scroll', onDismiss, true);
      window.removeEventListener('blur', onDismiss);
    };
  }, []);

  useLayoutEffect(() => {
    if (!tip || !tipRef.current) return;
    const box = tipRef.current.getBoundingClientRect();
    const { anchorRect } = tip;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // Prefer above anchor; flip below if not enough room above
    let top = anchorRect.top - box.height - GAP;
    if (top < EDGE_MARGIN) {
      top = anchorRect.bottom + GAP;
    }
    if (top + box.height > vh - EDGE_MARGIN) {
      top = Math.max(EDGE_MARGIN, vh - box.height - EDGE_MARGIN);
    }

    let left = anchorRect.left + anchorRect.width / 2 - box.width / 2;
    left = Math.max(EDGE_MARGIN, Math.min(left, vw - box.width - EDGE_MARGIN));

    setPos({ left: Math.round(left), top: Math.round(top), ready: true });
  }, [tip]);

  if (!tip) return null;

  return createPortal(
    <div
      ref={tipRef}
      role="tooltip"
      className="hh-popover-surface pointer-events-none fixed z-[10000] max-w-[300px] whitespace-pre-wrap break-words rounded-[10px] px-2.5 py-1.5 text-[11.5px] font-medium leading-4 transition-opacity duration-100"
      style={{
        left: pos.left,
        top: pos.top,
        opacity: pos.ready ? 1 : 0,
        color: 'var(--hh-fg)'
      }}
    >
      {tip.text}
    </div>,
    document.body
  );
};
