import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BrowserWindow } from 'electron';
import { WindowMotion } from '../electron/core/windowMotion';
import { computeOutwardExpandBounds, writableBounds } from '../electron/core/windowLayout';

const area = { x: 0, y: 0, width: 1920, height: 1040 };
function setup(x = 100, zoom = 1) {
  vi.useFakeTimers();
  const bounds = { x, y: 60, width: 1100, height: 800 };
  const shapes: number[] = [];
  const win = Object.assign(new EventEmitter(), {
    webContents: Object.assign(new EventEmitter(), { send: vi.fn(), getZoomFactor: () => zoom }),
    getBounds: () => ({ ...bounds }), getContentBounds: () => bounds,
    getMinimumSize: () => [960, 620],
    setBounds: vi.fn((next: typeof bounds) => Object.assign(bounds, next)),
    setShape: vi.fn((rects: typeof bounds[]) => shapes.push(rects[0]?.width ?? 0)),
    isMaximized: () => false, isDestroyed: () => false, isFullScreen: () => false, isMinimized: () => false
  });
  const motion = new WindowMotion(win as unknown as BrowserWindow, true);
  const toggle = (open: boolean, reduced = false) => Promise.resolve(motion.adjust(open, 448, area, reduced));
  return { motion, bounds, shapes, win, toggle };
}
afterEach(() => vi.useRealTimers());

describe('Windows drawer and interactive resize', () => {
  it('avoids the measured 125% DIP round-trip drift on both monitors', () => {
    for (const x of [0, -2048]) {
      const rect = { x: x + 17, y: 60, width: 982, height: 671 };
      expect(writableBounds(rect, 1.25)).toEqual({ x: x + 17, y: 60, width: 981, height: 670 });
      expect(writableBounds(rect, 1)).toEqual(rect);
    }
  });
  it('keeps the native frame intact and starts resizing only after readiness', async () => {
    const { toggle, motion, win, shapes, bounds } = setup(100, 1.25);
    const result = await toggle(true);
    expect(result.expandedBy).toBe(560);
    expect(result.targetWidth).toBe(1328);
    vi.advanceTimersByTime(100);
    expect(win.setBounds).not.toHaveBeenCalled();
    motion.reveal(result.reveal!);
    vi.advanceTimersByTime(90);
    expect(bounds.width).toBeGreaterThan(1100);
    expect(bounds.width).toBeLessThan(1660);
    vi.advanceTimersByTime(300);
    expect(shapes).toEqual([]);
    expect(bounds.width).toBe(1660);
    for (const [rect] of win.setBounds.mock.calls) {
      expect(rect).toMatchObject({ x: 100, y: 60, height: 800 });
    }
    bounds.x = 200;
    bounds.width += 12;
    const close = toggle(false);
    vi.advanceTimersByTime(250);
    await close;
    expect(bounds).toMatchObject({ x: 200, width: 1112 });
  });
  it('fits narrow widths without changing preferred width, including an existing rail', async () => {
    const { toggle, bounds, win, motion } = setup(620);
    expect((await toggle(true, true)).addedCss).toBe(200);
    expect(bounds.x).toBe(620);
    expect(bounds.width).toBe(1300);
    win.emit('will-resize', {}, { ...bounds, width: 1230 }, { edge: 'right' });
    bounds.width = 1230;
    win.emit('resized');
    await toggle(false, true);
    expect(bounds.width).toBe(1100);
    bounds.x = 736;
    expect((await motion.adjust(true, 404, area, true, 1, 84)).addedCss).toBe(84);
  });
  it('does not shift left or save a false expansion', async () => {
    const { toggle, win } = setup(700);
    expect((await toggle(true)).adjusted).toBe(false);
    await toggle(false);
    expect(win.setBounds).not.toHaveBeenCalled();
  });
  it('uses the matched monitor, 44px rail and rejects malformed widths', () => {
    const left = { ...area, x: -1920 };
    const before = { ...area, x: -1600, width: 1095 };
    expect(computeOutwardExpandBounds(before, left, 404, 1.25).expandedBy).toBe(505);
    for (const invalid of [NaN, Infinity, -1, 0])
      expect(computeOutwardExpandBounds(before, left, invalid).expandedBy).toBe(0);
  });
  it('reverses a close and ignores stale readiness without accumulating width', async () => {
    const { toggle, motion, shapes, bounds } = setup();
    const first = await toggle(true);
    motion.reveal(first.reveal!);
    vi.advanceTimersByTime(100);
    const close = toggle(false);
    vi.advanceTimersByTime(50);
    const second = await toggle(true);
    expect((await close).adjusted).toBe(false);
    const partial = bounds.width;
    expect(partial).toBeGreaterThan(1100);
    motion.reveal(first.reveal!);
    vi.advanceTimersByTime(90);
    expect(bounds.width).toBe(partial);
    expect(second.reveal).not.toBe(first.reveal);
    vi.advanceTimersByTime(700);
    expect(shapes).toEqual([]);
    expect(bounds.width).toBe(1548);
    await toggle(false, true);
    expect(bounds.width).toBe(1100);
  });
  it('honors reduced motion and stops all pending frames on maximize', async () => {
    const { toggle, shapes, win, bounds, motion } = setup();
    await toggle(true, true);
    expect(bounds.width).toBe(1548);
    await toggle(false, true);
    const res = await toggle(true);
    win.emit('maximize');
    motion.reveal(res.reveal!);
    vi.advanceTimersByTime(700);
    expect(bounds.width).toBe(1100);
    expect(shapes).toEqual([]);
  });
  it('returns to the starting width when closed during opening or before readiness', async () => {
    const { toggle, bounds, motion } = setup();
    for (const delay of [0, 95]) {
      const result = await toggle(true);
      if (delay) motion.reveal(result.reveal!);
      vi.advanceTimersByTime(delay);
      const close = toggle(false);
      vi.advanceTimersByTime(500);
      await close;
      expect(bounds.width).toBe(1100);
    }
  });
  it('hands a partially open window to a manual right-edge drag', async () => {
    const { toggle, win, bounds, shapes, motion } = setup();
    motion.reveal((await toggle(true)).reveal!);
    vi.advanceTimersByTime(70);
    win.emit('will-resize', {}, { ...bounds, width: 1200 }, { edge: 'right' });
    bounds.width = 1200;
    win.emit('resized');
    vi.advanceTimersByTime(700);
    expect(bounds.width).toBe(1200);
    expect(shapes).toEqual([]);
    await toggle(false, true);
    expect(bounds.width).toBe(1100);
  });
  it('preserves a moved and resized window when reversing a close', async () => {
    const { toggle, bounds, motion } = setup();
    await toggle(true, true);
    Object.assign(bounds, { x: 210, y: 80, height: 720, width: 1600 });
    const close = toggle(false);
    vi.advanceTimersByTime(90);
    motion.reveal((await toggle(true)).reveal!);
    await close;
    vi.advanceTimersByTime(300);
    expect(bounds).toEqual({ x: 210, y: 80, width: 1600, height: 720 });
    await toggle(false, true);
    expect(bounds.width).toBe(1152);
  });
  it('retains slim rail width on close, re-expands cleanly, and collapses to baseline on dismiss', async () => {
    const { motion, bounds } = setup();
    const area = { x: 0, y: 0, width: 1920, height: 1080 };
    await motion.adjust(true, 448, area, true, 1, 128, 0);
    expect(bounds.width).toBe(1548);
    // Collapse while retaining 56px slim rail (48px rail + 8px gap)
    await motion.adjust(false, 448, area, true, 1, 84, 56);
    expect(bounds.width).toBe(1156);
    // Re-expand from slim rail by remaining 392px (448 - 56)
    await motion.adjust(true, 392, area, true, 1, 84, 0);
    expect(bounds.width).toBe(1548);
    // Collapse to rail again, then dismiss rail completely (retainCss = 0)
    await motion.adjust(false, 448, area, true, 1, 84, 56);
    expect(bounds.width).toBe(1156);
    await motion.adjust(false, 0, area, true, 1, 128, 0);
    expect(bounds.width).toBe(1100);
  });
});
