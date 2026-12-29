import type { BrowserWindow, Rectangle } from 'electron';
import { computeOutwardCollapseBounds, computeOutwardExpandBounds, writableBounds, type SavedWindowExpansion } from './windowLayout';

type Result = { adjusted: boolean; addedCss?: number; expandedBy?: number; targetWidth?: number; reveal?: number };
const motions = new WeakMap<BrowserWindow, WindowMotion>();

export function windowMotion(win: BrowserWindow) {
  let motion = motions.get(win);
  if (!motion) {
    motion = new WindowMotion(win);
    motions.set(win, motion);
  }
  return motion;
}

/** Only one owner of the native window region. Never resize the webview on every animation tick. */
export class WindowMotion {
  private saved?: SavedWindowExpansion;
  private generation = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private clipped = false;
  private visibleWidth = 0;
  private finishClose?: (result: Result) => void;
  private pendingReveal?: number;
  private canClip: boolean;
  private rightDrag = false;
  private addedCss = 0;

  constructor(private win: BrowserWindow, windows = process.platform === 'win32') {
    this.canClip = windows;
    const cancel = () => { this.interrupt(); this.clear(); };
    win.on('maximize', cancel);
    win.on('minimize', cancel);
    win.on('enter-full-screen', cancel);
    win.on('closed', cancel);
    win.webContents.on('did-start-loading', cancel);
    win.webContents.on('render-process-gone', cancel);
    // Only a user drag on the outside right edge changes the native amount to reclaim.
    win.on('will-resize', (_event, _next, { edge }) => {
      // Native interactive resizing owns the whole surface on Electron 44.
      if (this.clipped || this.finishClose) cancel();
      this.rightDrag = !!this.saved && edge.endsWith('right');
    });
    win.on('resized', () => {
      if (this.rightDrag && this.saved) {
        const current = win.getBounds();
        const initial = this.saved.before.width;
        const actual = Math.max(0, current.width - initial);
        this.saved.expanded.width = initial + actual;
        this.addedCss = actual / win.webContents.getZoomFactor();
        win.webContents.send('window:drawerWidthCommitted', this.target());
      }
      this.rightDrag = false;
    });
    if (windows) win.on('will-move', cancel);
  }

  private clip(width: number, height: number) {
    if (!this.canClip || this.win.isDestroyed()) return;
    try {
      const bounds = this.win.getBounds();
      const content = this.win.getContentBounds();
      const insetX = Math.max(0, Math.round(content.x - bounds.x));
      const insetY = Math.max(0, Math.round(content.y - bounds.y));
      const frameW = Math.max(0, Math.round(bounds.width - content.width));
      const clipH = Math.max(1, Math.round(content.height || height));
      this.visibleWidth = Math.max(1, Math.round(width));
      const clipW = Math.max(1, this.visibleWidth - frameW);
      this.win.setShape([{ x: insetX, y: insetY, width: clipW, height: clipH }]);
      this.clipped = true;
    } catch {
      this.canClip = false;
      this.clear();
    }
  }

  private clear() {
    if (this.clipped && !this.win.isDestroyed()) {
      try { this.win.setShape([]); } catch { this.canClip = false; }
    }
    this.clipped = false;
  }

  private interrupt() {
    ++this.generation;
    clearTimeout(this.timer);
    this.pendingReveal = undefined;
    this.finishClose?.({ adjusted: false });
    this.finishClose = undefined;
  }

  private animate(to: number, duration: number, done: () => void) {
    const seq = this.generation;
    const start = performance.now();
    const from = this.visibleWidth;
    const height = this.win.getBounds().height;
    const tick = () => {
      if (seq !== this.generation || this.win.isDestroyed()) return;
      const p = Math.min(1, (performance.now() - start) / duration);
      if (p >= 1 || !this.canClip || Math.abs(to - from) <= 1) { done(); return; }
      this.clip(to + (from - to) * (1 - p) ** 3, height);
      this.timer = setTimeout(tick, 10);
    };
    tick();
  }

  reveal(id: number) {
    if (this.pendingReveal === undefined || id !== this.pendingReveal || this.win.isDestroyed()) return;
    this.pendingReveal = undefined;
    clearTimeout(this.timer);
    this.animate(this.win.getBounds().width, 260, () => this.clear());
  }

  private target(): number {
    return this.win.getContentBounds().width / this.win.webContents.getZoomFactor();
  }

  adjust(
    open: boolean, width: number, area: Rectangle, reduced: boolean,
    scale = 1, minDelta = 128
  ): Result | Promise<Result> {
    const win = this.win;
    this.rightDrag = false;
    this.interrupt();
    if (win.isMaximized() || win.isFullScreen() || win.isMinimized()) {
      this.clear();
      if (!open) this.saved = undefined;
      return { adjusted: false };
    }
    const before = win.getBounds();
    const apply = (rect: Rectangle) => {
      const request = writableBounds(rect, scale);
      win.setBounds(request, false);
      if (Number.isInteger(scale)) return;
      // Only compensate rounding. Do not fight OS constraints or a manual move.
      const actual = win.getBounds();
      const dw = rect.width - actual.width, dh = rect.height - actual.height;
      if (actual.x === rect.x && actual.y === rect.y && (dw || dh) &&
          Math.abs(dw) <= 1 && Math.abs(dh) <= 1) {
        win.setBounds({ ...request, width: request.width + dw, height: request.height + dh }, false);
      }
    };
    const animate = this.canClip && !reduced;
    if (open) {
      if (!this.saved) {
        const startCss = this.target();
        const { next, expandedBy } = computeOutwardExpandBounds(before, area, width, win.webContents.getZoomFactor(), minDelta);
        if (!expandedBy) { this.clear(); return { adjusted: false }; }
        if (animate) this.clip(before.width, before.height);
        try {
          apply(next);
          const expanded = win.getBounds();
          if (Math.abs(expanded.width - next.width) > 1 || Math.abs(expanded.x - before.x) > 1) {
            apply(before);
            this.clear();
            return { adjusted: false };
          }
          this.saved = { before, expanded };
          this.addedCss = this.target() - startCss;
        } catch (error) { this.clear(); throw error; }
      }
      if (animate && this.clipped) {
        const seq = this.pendingReveal = this.generation;
        this.timer = setTimeout(() => this.reveal(seq), 350);
      } else this.clear();
      return { adjusted: true, targetWidth: this.target(), addedCss: this.addedCss, reveal: this.pendingReveal,
        expandedBy: this.saved.expanded.width - this.saved.before.width };
    }
    if (!this.saved) { this.clear(); return { adjusted: false }; }
    const restored = computeOutwardCollapseBounds(before, this.saved, win.getMinimumSize()[0]);
    return new Promise<Result>((resolve) => {
      this.finishClose = resolve;
      const finish = () => {
        this.finishClose = undefined;
        try {
          apply(restored);
          this.saved = undefined;
          resolve({ adjusted: true, targetWidth: this.target() });
        } catch { resolve({ adjusted: false }); }
        finally { this.clear(); }
      };
      if (!animate) return finish();
      if (!this.clipped) this.visibleWidth = before.width;
      this.animate(restored.width, 205, finish);
    });
  }
}
