// P-phase in-memory ring buffer cache for a single authorized window,
// tile-based diffing (detecting even small popups while skipping static frames),
// local crop region extraction, and 3-turn model vision history pruning.
import type { Rect } from './computerCoordinates';

export interface RawFrame {
  id: string;
  windowIdentity: string;
  timestamp: number;
  width: number;
  height: number;
  /** Raw RGBA buffer (width * height * 4 bytes), held strictly in RAM. */
  rgba: Uint8Array;
}

export interface TileDiffResult {
  changed: boolean;
  changedTiles: number;
  totalTiles: number;
  maxTileDelta: number;
  /** Bounding box of changed tiles (with optional padding), or null if static. */
  cropRect: Rect | null;
}

export interface VisionHistoryTurn {
  role: 'user' | 'assistant';
  text: string;
  imageDataUrl?: string;
}

export function diffFramesByTile(
  prev: RawFrame,
  curr: RawFrame,
  tileSize = 32,
  tileDeltaThreshold = 6,
  cropPadding = 16
): TileDiffResult {
  if (
    prev.width !== curr.width ||
    prev.height !== curr.height ||
    prev.rgba.length !== curr.rgba.length
  ) {
    return {
      changed: true,
      changedTiles: 1,
      totalTiles: 1,
      maxTileDelta: 255,
      cropRect: { x: 0, y: 0, width: curr.width, height: curr.height }
    };
  }

  const { width, height } = curr;
  const cols = Math.ceil(width / tileSize);
  const rows = Math.ceil(height / tileSize);
  let changedTiles = 0;
  let maxTileDelta = 0;
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;

  for (let ty = 0; ty < rows; ty++) {
    const y0 = ty * tileSize;
    const y1 = Math.min(height, y0 + tileSize);
    for (let tx = 0; tx < cols; tx++) {
      const x0 = tx * tileSize;
      const x1 = Math.min(width, x0 + tileSize);

      let sumDelta = 0;
      let count = 0;
      // Stride 2 within tile for fast O(N/4) scan while catching small popups
      for (let y = y0; y < y1; y += 2) {
        for (let x = x0; x < x1; x += 2) {
          const off = (y * width + x) * 4;
          const dr = Math.abs(curr.rgba[off] - prev.rgba[off]);
          const dg = Math.abs(curr.rgba[off + 1] - prev.rgba[off + 1]);
          const db = Math.abs(curr.rgba[off + 2] - prev.rgba[off + 2]);
          sumDelta += (dr + dg + db) / 3;
          count++;
        }
      }
      const meanDelta = count > 0 ? sumDelta / count : 0;
      if (meanDelta > maxTileDelta) maxTileDelta = meanDelta;
      if (meanDelta >= tileDeltaThreshold) {
        changedTiles++;
        if (x0 < minX) minX = x0;
        if (y0 < minY) minY = y0;
        if (x1 > maxX) maxX = x1;
        if (y1 > maxY) maxY = y1;
      }
    }
  }

  if (changedTiles === 0) {
    return { changed: false, changedTiles: 0, totalTiles: cols * rows, maxTileDelta, cropRect: null };
  }

  const cx = Math.max(0, minX - cropPadding);
  const cy = Math.max(0, minY - cropPadding);
  const cw = Math.min(width, maxX + cropPadding) - cx;
  const ch = Math.min(height, maxY + cropPadding) - cy;
  return {
    changed: true,
    changedTiles,
    totalTiles: cols * rows,
    maxTileDelta: Math.round(maxTileDelta * 100) / 100,
    cropRect: { x: cx, y: cy, width: cw, height: ch }
  };
}

/**
 * In-memory ring buffer strictly bound to one authorized window identity.
 * Never persists frames to disk; zero-fills and clears all buffers on stop().
 */
export class ScopedFrameRingCache {
  private frames: RawFrame[] = [];
  private authorizedWindow: string | null = null;

  constructor(private readonly capacity = 8) {}

  authorize(windowIdentity: string) {
    if (this.authorizedWindow !== windowIdentity) {
      this.clear();
      this.authorizedWindow = windowIdentity;
    }
  }

  get windowIdentity() {
    return this.authorizedWindow;
  }

  get size() {
    return this.frames.length;
  }

  push(frame: RawFrame): { accepted: boolean; diff: TileDiffResult | null } {
    if (!this.authorizedWindow || frame.windowIdentity !== this.authorizedWindow) {
      return { accepted: false, diff: null };
    }
    const prev = this.frames.length ? this.frames[this.frames.length - 1] : null;
    const diff = prev ? diffFramesByTile(prev, frame) : null;

    // If frame is completely static, avoid redundant storage and signal caller to skip model call
    if (diff && !diff.changed) {
      return { accepted: true, diff };
    }

    if (this.frames.length >= this.capacity) {
      const evicted = this.frames.shift();
      evicted?.rgba.fill(0);
    }
    this.frames.push(frame);
    return { accepted: true, diff };
  }

  latest(): RawFrame | null {
    return this.frames.length ? this.frames[this.frames.length - 1] : null;
  }

  clear() {
    for (const f of this.frames) {
      f.rgba.fill(0);
    }
    this.frames = [];
    this.authorizedWindow = null;
  }
}

/**
 * Keeps at most the last `maxImages` (default 3) image turns in model history.
 * Older image payloads are stripped while preserving text summaries.
 */
export function pruneVisionHistory(
  turns: VisionHistoryTurn[],
  maxImages = 3
): VisionHistoryTurn[] {
  let kept = 0;
  const result = turns.map((t) => ({ ...t }));
  for (let i = result.length - 1; i >= 0; i--) {
    if (result[i].imageDataUrl) {
      if (kept < maxImages) {
        kept++;
      } else {
        delete result[i].imageDataUrl;
      }
    }
  }
  return result;
}
