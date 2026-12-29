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
  it('reserves once and reveals intermediate widths only after readiness', async () => {
    const { toggle, motion, win, shapes, bounds } = setup(100, 1.25);
    const result = await toggle(true);
    expect(result.expandedBy).toBe(560);
    expect(result.targetWidth).toBe(1328);
    vi.advanceTimersByTime(100);
    expect(shapes).toEqual([1100]);
    motion.reveal(result.reveal!);
    vi.advanceTimersByTime(90);
    expect(shapes.at(-1)).toBeGreaterThan(1100);
    expect(shapes.at(-1)).toBeLessThan(1660);
    vi.advanceTimersByTime(300);
    expect(shapes.at(-1)).toBe(0);
    expect(win.setBounds).toHaveBeenCalledTimes(1);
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
    const count = shapes.length;
    motion.reveal(first.reveal!);
    vi.advanceTimersByTime(90);
    expect(shapes.length).toBe(count);
    expect(second.reveal).not.toBe(first.reveal);
    vi.advanceTimersByTime(700);
    expect(shapes.at(-1)).toBe(0);
    expect(bounds.width).toBe(1548);
    await toggle(false, true);
    expect(bounds.width).toBe(1100);
  });
  it('honors reduced motion, interruption and unsupported shape', async () => {
    const { toggle, shapes, win, bounds } = setup();
    await toggle(true, true);
    await toggle(false, true);
    expect(shapes).toEqual([]);
    await toggle(true);
    win.emit('maximize');
    expect(shapes.at(-1)).toBe(0);
    await toggle(false, true);
    win.setShape.mockImplementationOnce(() => { throw Error('unavailable'); });
    expect((await toggle(true)).reveal).toBeUndefined();
    await toggle(false);
    expect(bounds.width).toBe(1100);
  });
  it('keeps native user resizing unclipped and interrupts an active reveal', async () => {
    const { toggle, win, bounds, shapes } = setup();
    const drag = () => win.emit('will-resize', {}, { ...bounds, width: 1200 }, { edge: 'right' });
    drag();
    expect(shapes).toEqual([]);
    await toggle(true);
    drag();
    vi.advanceTimersByTime(700);
    expect(shapes).toEqual([1100, 0]);
  });
  it('excludes Windows thickFrame invisible left/right/bottom insets from setShape clip rects', async () => {
    vi.useFakeTimers();
    const bounds = { x: 100, y: 60, width: 1116, height: 808 };
    const recordedRects: Array<{ x: number; y: number; width: number; height: number } | undefined> = [];
    const win = Object.assign(new EventEmitter(), {
      webContents: Object.assign(new EventEmitter(), { send: vi.fn(), getZoomFactor: () => 1 }),
      getBounds: () => ({ ...bounds }),
      // Simulate Windows 11 thickFrame 8px invisible border on left, right, and bottom
      getContentBounds: () => ({ x: bounds.x + 8, y: bounds.y, width: bounds.width - 16, height: bounds.height - 8 }),
      getMinimumSize: () => [960, 620],
      setBounds: vi.fn((next: typeof bounds) => Object.assign(bounds, next)),
      setShape: vi.fn((rects: typeof bounds[]) => recordedRects.push(rects[0])),
      isMaximized: () => false, isDestroyed: () => false, isFullScreen: () => false, isMinimized: () => false
    });
    const motion = new WindowMotion(win as unknown as BrowserWindow, true);
    const res = await Promise.resolve(motion.adjust(true, 448, area, false));
    expect(recordedRects[0]).toEqual({ x: 8, y: 0, width: 1100, height: 800 });
    motion.reveal(res.reveal!);
    vi.advanceTimersByTime(320);
    expect(recordedRects.at(-1)).toBeUndefined();
  });
});
