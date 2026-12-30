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

/** Keep the system frame intact. A window region exposes invisible Windows resize borders. */
export class WindowMotion {
  private saved?: SavedWindowExpansion;
  private generation = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private finishClose?: (result: Result) => void;
  private pendingReveal?: number;
  private scale = 1;
  private rightDrag = false;
  private addedCss = 0;
  private retainedDip = 0;

  constructor(private win: BrowserWindow, private windows = process.platform === 'win32') {
    const cancel = () => {
      if (this.timer && this.saved && !win.isDestroyed() && !win.isMaximized() &&
          !win.isMinimized() && !win.isFullScreen()) {
        this.saved.expanded.width = Math.max(this.saved.before.width, win.getBounds().width);
        this.addedCss = (this.saved.expanded.width - this.saved.before.width) / win.webContents.getZoomFactor();
      }
      this.interrupt();
    };
    win.on('maximize', cancel);
    win.on('minimize', cancel);
    win.on('enter-full-screen', cancel);
    win.on('closed', cancel);
    win.webContents.on('did-start-loading', cancel);
    win.webContents.on('render-process-gone', cancel);
    // Only a user drag on the outside right edge changes the native amount to reclaim.
    win.on('will-resize', (_event, _next, { edge }) => {
      // Native interactive resizing owns the whole surface on Electron 44.
      if (this.timer) cancel();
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

  private interrupt() {
    ++this.generation;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.pendingReveal = undefined;
    this.finishClose?.({ adjusted: false });
    this.finishClose = undefined;
  }

  private apply(rect: Rectangle) {
    const { win, scale } = this;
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
  }

  private animate(to: Rectangle, duration: number, done: () => void) {
    const seq = this.generation;
    const start = performance.now();
    const from = this.win.getBounds().width;
    let last = from;
    const tick = () => {
      if (seq !== this.generation || this.win.isDestroyed()) return;
      const now = performance.now();
      const p = Math.min(1, (now - start) / duration);
      const width = Math.round(to.width + (from - to.width) * (1 - p) ** 3);
      if (width === to.width || p >= 1) {
        this.timer = undefined;
        done();
        return;
      }
      if (last !== width) {
        // Always use the original geometry. Re-reading each tick accumulates DPI rounding.
        try { this.win.setBounds(writableBounds({ ...to, width }, this.scale), false); }
        catch { this.timer = undefined; done(); return; }
        last = width;
      }
      // On Windows the native resize itself can consume most of a frame.
      this.timer = setTimeout(tick, Math.max(1, 16 - (performance.now() - now)));
    };
    tick();
  }

  reveal(id: number) {
    if (id !== this.pendingReveal || !this.saved || this.win.isDestroyed()) return;
    this.pendingReveal = undefined;
    clearTimeout(this.timer);
    const saved = this.saved;
    this.animate(saved.expanded, 260, () => {
      try { this.apply(saved.expanded); }
      catch { /* Retain only the part that actually opened. */ }
      saved.expanded = this.win.getBounds();
      this.addedCss = (saved.expanded.width - saved.before.width) / this.win.webContents.getZoomFactor();
    });
  }

  private target(): number {
    return this.win.getContentBounds().width / this.win.webContents.getZoomFactor();
  }

  adjust(
    open: boolean, width: number, area: Rectangle, reduced: boolean,
    scale = 1, minDelta = 128, retainCss = 0
  ): Result | Promise<Result> {
    const win = this.win;
    this.rightDrag = false;
    const reversing = !!this.timer;
    this.interrupt();
    this.scale = scale;
    if (win.isMaximized() || win.isFullScreen() || win.isMinimized()) {
      if (!open) {
        this.saved = undefined;
        this.retainedDip = 0;
      }
      return { adjusted: false };
    }
    const before = win.getBounds();
    const animate = this.windows && !reduced;
    if (open) {
      const zoom = win.webContents.getZoomFactor();
      if (!this.saved || this.retainedDip > 0) {
        const { next, expandedBy } = computeOutwardExpandBounds(before, area, width, zoom, minDelta);
        if (!expandedBy) return { adjusted: false };
        const baseBefore = this.retainedDip > 0
          ? { ...before, width: Math.max(win.getMinimumSize()[0], before.width - this.retainedDip) }
          : before;
        this.saved = { before: baseBefore, expanded: next };
        this.addedCss = expandedBy / zoom;
        this.retainedDip = 0;
      }
      const saved = this.saved;
      const remaining = saved.expanded.width - before.width;
      let targetWidth = this.target();
      if (remaining && animate) {
        targetWidth += remaining / zoom;
        const seq = this.pendingReveal = this.generation;
        this.timer = setTimeout(() => this.reveal(seq), 350);
      } else if (remaining) {
        try {
          this.apply(saved.expanded);
          const actual = win.getBounds();
          if (Math.abs(actual.width - saved.expanded.width) > 1 || Math.abs(actual.x - before.x) > 1) {
            this.saved = undefined;
            this.retainedDip = 0;
            this.apply(before);
            return { adjusted: false };
          }
          saved.expanded = actual;
          this.addedCss += this.target() - targetWidth - remaining / zoom;
          targetWidth = this.target();
        } catch (error) { this.saved = undefined; this.retainedDip = 0; throw error; }
      }
      return { adjusted: true, targetWidth, addedCss: this.addedCss, reveal: this.pendingReveal,
        expandedBy: saved.expanded.width - saved.before.width };
    }
    if (!this.saved) return { adjusted: false };
    const zoom = win.webContents.getZoomFactor();
    const baseRestored = reversing ? { ...before, width: this.saved.before.width }
      : computeOutwardCollapseBounds(before, this.saved, win.getMinimumSize()[0]);
    const requestedRetainDip = retainCss > 0 ? Math.round(retainCss * zoom) : 0;
    const retainDip = Math.min(requestedRetainDip, Math.max(0, before.width - baseRestored.width));
    const restored = retainDip > 0 ? { ...baseRestored, width: baseRestored.width + retainDip } : baseRestored;
    // A reversal must return to the latest monitor, position and manual size.
    if (!reversing) this.saved = { before: baseRestored, expanded: before };
    return new Promise<Result>((resolve) => {
      this.finishClose = resolve;
      const finish = () => {
        this.finishClose = undefined;
        try {
          this.apply(restored);
          if (retainDip > 0) {
            this.saved = { before: baseRestored, expanded: restored };
            this.retainedDip = retainDip;
            this.addedCss = retainDip / zoom;
          } else {
            this.saved = undefined;
            this.retainedDip = 0;
            this.addedCss = 0;
          }
          resolve({ adjusted: true, targetWidth: this.target() });
        } catch { resolve({ adjusted: false }); }
      };
      if (!animate || restored.width === before.width) return finish();
      this.animate(restored, 205, finish);
    });
  }
}
