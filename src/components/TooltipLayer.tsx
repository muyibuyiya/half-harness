import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

interface ActiveTooltip {
  text: string;
  anchorRect: DOMRect;
}

function findTooltipHost(start: EventTarget | null): { el: HTMLElement; text: string } | null {
  let node = start instanceof HTMLElement ? start : start instanceof Node ? start.parentElement : null;
  while (node && node !== document.body && node !== document.documentElement) {
    const nativeTitle = node.getAttribute('title');
    if (nativeTitle && nativeTitle.trim()) {
      node.setAttribute('data-hh-tooltip', nativeTitle.trim());
      node.removeAttribute('title');
      return { el: node, text: nativeTitle.trim() };
    }
    const stored = node.getAttribute('data-hh-tooltip');
    if (stored && stored.trim()) {
      return { el: node, text: stored.trim() };
    }
    node = node.parentElement;
  }
  return null;
}

/**
 * Global themed tooltip layer that intercepts native HTML `title` attributes
 * across the entire application and renders them using Half Harness's rounded
 * popover/glass surface with automatic viewport clamping.
 */
export const TooltipLayer: React.FC = () => {
  const [tip, setTip] = useState<ActiveTooltip | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number; ready: boolean }>({
    top: -9999,
    left: -9999,
    ready: false
  });
  const tipRef = useRef<HTMLDivElement | null>(null);
  const activeElRef = useRef<HTMLElement | null>(null);
  const showTimerRef = useRef<number | null>(null);
  const visibleRef = useRef(false);

  useEffect(() => {
    visibleRef.current = Boolean(tip);
  }, [tip]);

  useEffect(() => {
    const clearTimer = () => {
      if (showTimerRef.current !== null) {
        window.clearTimeout(showTimerRef.current);
        showTimerRef.current = null;
      }
    };

    const hide = () => {
      clearTimer();
      activeElRef.current = null;
      setTip(null);
    };

    const scheduleShow = (el: HTMLElement, text: string) => {
      clearTimer();
      activeElRef.current = el;
      const showNow = () => {
        if (activeElRef.current !== el || !el.isConnected) return;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) return;
        setPos({ top: -9999, left: -9999, ready: false });
        setTip({ text, anchorRect: rect });
      };
      // If another tooltip is already visible, switch smoothly without long delay
      if (visibleRef.current) {
        showNow();
      } else {
        showTimerRef.current = window.setTimeout(showNow, 320);
      }
    };

    const onPointerOver = (e: PointerEvent) => {
      const host = findTooltipHost(e.target);
      if (!host) {
        if (activeElRef.current) hide();
        return;
      }
      if (activeElRef.current === host.el && visibleRef.current) {
        setTip((prev) => (prev && prev.text === host.text ? prev : { text: host.text, anchorRect: host.el.getBoundingClientRect() }));
        return;
      }
      scheduleShow(host.el, host.text);
    };

    const onPointerOut = (e: PointerEvent) => {
      const current = activeElRef.current;
      if (!current) return;
      const related = e.relatedTarget as Node | null;
      if (related && current.contains(related)) return;
      hide();
    };

    const onFocusIn = (e: FocusEvent) => {
      // Only show on keyboard focus-visible to avoid distracting tooltips on click
      const target = e.target;
      if (!(target instanceof HTMLElement)) return;
      try {
        if (!target.matches(':focus-visible')) return;
      } catch {
        return;
      }
      const host = findTooltipHost(target);
      if (host) scheduleShow(host.el, host.text);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') hide();
    };

    document.addEventListener('pointerover', onPointerOver, true);
    document.addEventListener('pointerout', onPointerOut, true);
    document.addEventListener('pointerdown', hide, true);
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', hide, true);
    document.addEventListener('scroll', hide, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('blur', hide);
    window.addEventListener('resize', hide);

    return () => {
      clearTimer();
      document.removeEventListener('pointerover', onPointerOver, true);
      document.removeEventListener('pointerout', onPointerOut, true);
      document.removeEventListener('pointerdown', hide, true);
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('focusout', hide, true);
      document.removeEventListener('scroll', hide, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('blur', hide);
      window.removeEventListener('resize', hide);
    };
  }, []);

  useLayoutEffect(() => {
    if (!tip || !tipRef.current) return;
    const tipRect = tipRef.current.getBoundingClientRect();
    const { anchorRect } = tip;
    const gap = 8;
    const margin = 8;

    let top = anchorRect.bottom + gap;
    if (top + tipRect.height > window.innerHeight - margin) {
      top = anchorRect.top - tipRect.height - gap;
    }
    top = Math.max(margin, Math.min(top, window.innerHeight - tipRect.height - margin));

    let left = anchorRect.left + anchorRect.width / 2 - tipRect.width / 2;
    left = Math.max(margin, Math.min(left, window.innerWidth - tipRect.width - margin));

    setPos({ top: Math.round(top), left: Math.round(left), ready: true });
  }, [tip]);

  if (!tip) return null;

  return createPortal(
    <div
      ref={tipRef}
      role="tooltip"
      className="hh-popover-surface pointer-events-none fixed z-[10050] max-w-[300px] break-words rounded-xl px-2.5 py-1.5 text-[11.5px] font-medium leading-snug select-none"
      style={{
        top: pos.top,
        left: pos.left,
        color: 'var(--hh-fg)',
        opacity: pos.ready ? 1 : 0,
        transition: 'opacity 120ms ease'
      }}
    >
      {tip.text}
    </div>,
    document.body
  );
};
