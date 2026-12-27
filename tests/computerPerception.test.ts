import { describe, expect, it } from 'vitest';
import {
  clientDipToPhysical,
  isPointOccluded,
  physicalToClientDip,
  physicalToScreenshotPixel,
  screenshotPixelToPhysical,
  type WindowGeometry
} from '../electron/core/computerCoordinates';
import {
  ScopedFrameRingCache,
  diffFramesByTile,
  pruneVisionHistory,
  type RawFrame
} from '../electron/core/computerFrameCache';

function makeFrame(
  id: string,
  windowIdentity: string,
  width: number,
  height: number,
  fill: [number, number, number] = [240, 240, 240]
): RawFrame {
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    rgba[i * 4] = fill[0];
    rgba[i * 4 + 1] = fill[1];
    rgba[i * 4 + 2] = fill[2];
    rgba[i * 4 + 3] = 255;
  }
  return { id, windowIdentity, timestamp: Date.now(), width, height, rgba };
}

describe('O-phase coordinates across DPI scales, negative secondary monitors, and occlusion', () => {
  it.each([
    { scale: 1.0, winX: 100, winY: 100 },
    { scale: 1.5, winX: 200, winY: 150 },
    { scale: 2.0, winX: 400, winY: 200 },
    { scale: 1.25, winX: -1920, winY: -120 } // negative secondary monitor!
  ])('maps screenshot <-> physical <-> client DIP accurately at scale=$scale winX=$winX', ({ scale, winX, winY }) => {
    const geom: WindowGeometry = {
      windowPhysical: { x: winX, y: winY, width: Math.round(800 * scale), height: Math.round(600 * scale) },
      clientPhysical: { x: winX + 8, y: winY + Math.round(32 * scale), width: Math.round(784 * scale), height: Math.round(560 * scale) },
      captureWidth: 800,
      captureHeight: 600,
      dpiScale: scale
    };

    const phys = screenshotPixelToPhysical(geom, 400, 300)!;
    expect(phys).toEqual({
      x: Math.round(winX + 0.5 * geom.windowPhysical.width),
      y: Math.round(winY + 0.5 * geom.windowPhysical.height)
    });

    const roundTripPx = physicalToScreenshotPixel(geom, phys.x, phys.y)!;
    expect(Math.abs(roundTripPx.x - 400)).toBeLessThanOrEqual(1);
    expect(Math.abs(roundTripPx.y - 300)).toBeLessThanOrEqual(1);

    const dip = physicalToClientDip(geom, phys.x, phys.y)!;
    const backToPhys = clientDipToPhysical(geom, dip.x, dip.y)!;
    expect(Math.abs(backToPhys.x - phys.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(backToPhys.y - phys.y)).toBeLessThanOrEqual(1);
  });

  it('rejects out-of-bounds points and detects occlusion', () => {
    const geom: WindowGeometry = {
      windowPhysical: { x: 0, y: 0, width: 1000, height: 800 },
      clientPhysical: { x: 0, y: 40, width: 1000, height: 760 },
      captureWidth: 1000,
      captureHeight: 800,
      dpiScale: 1
    };
    expect(screenshotPixelToPhysical(geom, -5, 10)).toBeNull();
    expect(screenshotPixelToPhysical(geom, 1001, 10)).toBeNull();
    expect(isPointOccluded({ x: 250, y: 250 }, [{ x: 200, y: 200, width: 120, height: 120 }])).toBe(true);
    expect(isPointOccluded({ x: 150, y: 150 }, [{ x: 200, y: 200, width: 120, height: 120 }])).toBe(false);
  });
});

describe('P-phase scoped frame ring cache, tile diffing, and 3-turn history pruning', () => {
  it('skips static frames, catches tiny 24x24 popups, rejects unauthorized windows, and zeros memory on clear', () => {
    const cache = new ScopedFrameRingCache(4);
    cache.authorize('win-1');

    // Unauthorized window is rejected
    expect(cache.push(makeFrame('bad', 'win-2', 320, 240)).accepted).toBe(false);
    expect(cache.size).toBe(0);

    // First frame stored
    const f1 = makeFrame('f1', 'win-1', 320, 240);
    expect(cache.push(f1)).toEqual({ accepted: true, diff: null });
    expect(cache.size).toBe(1);

    // Identical static frame -> changed=false, no extra storage
    const f2 = makeFrame('f2', 'win-1', 320, 240);
    const resStatic = cache.push(f2);
    expect(resStatic.accepted).toBe(true);
    expect(resStatic.diff?.changed).toBe(false);
    expect(cache.size).toBe(1);

    // Small 24x24 dark popup in corner -> detected with tight cropRect!
    const f3 = makeFrame('f3', 'win-1', 320, 240);
    for (let y = 180; y < 204; y++) {
      for (let x = 240; x < 264; x++) {
        const off = (y * 320 + x) * 4;
        f3.rgba[off] = 20;
        f3.rgba[off + 1] = 20;
        f3.rgba[off + 2] = 20;
      }
    }
    const resPopup = cache.push(f3);
    expect(resPopup.diff?.changed).toBe(true);
    expect(resPopup.diff?.cropRect).toBeTruthy();
    expect(resPopup.diff!.cropRect!.width).toBeLessThan(120);
    expect(resPopup.diff!.cropRect!.height).toBeLessThan(120);
    expect(cache.size).toBe(2);

    // Clear zeros out pixel buffers and clears authorization
    cache.clear();
    expect(cache.size).toBe(0);
    expect(cache.windowIdentity).toBeNull();
    expect(f1.rgba[0]).toBe(0);
    expect(f3.rgba[0]).toBe(0);
  });

  it('prunes model vision history to keep at most the last 3 images', () => {
    const turns = [1, 2, 3, 4, 5].map((n) => ({
      role: 'user' as const,
      text: `Step ${n}`,
      imageDataUrl: `data:image/jpeg;base64,img${n}`
    }));
    const pruned = pruneVisionHistory(turns, 3);
    expect(pruned[0].imageDataUrl).toBeUndefined();
    expect(pruned[1].imageDataUrl).toBeUndefined();
    expect(pruned[2].imageDataUrl).toBe('data:image/jpeg;base64,img3');
    expect(pruned[3].imageDataUrl).toBe('data:image/jpeg;base64,img4');
    expect(pruned[4].imageDataUrl).toBe('data:image/jpeg;base64,img5');
    // Text summaries are preserved for all turns
    expect(pruned.map((t) => t.text)).toEqual(['Step 1', 'Step 2', 'Step 3', 'Step 4', 'Step 5']);
  });
});
