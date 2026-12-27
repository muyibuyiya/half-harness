// HalfSky real transparent desktop overlay window (inspired by DSH cua-animations + Freefall draw.py).
// Strictly non-focus-stealing (focusable: false), click-through (setIgnoreMouseEvents(true)),
// and excluded from screen capture (setContentProtection(true) -> WDA_EXCLUDEFROMCAPTURE).
import { BrowserWindow, screen } from 'electron';

export interface DesktopHighlightPayload {
  /** Target window bounds in DIP screen coordinates. */
  windowBounds: { x: number; y: number; width: number; height: number };
  /** Optional target point in 0..100 percent relative to windowBounds. */
  targetX?: number;
  targetY?: number;
  label?: string;
  mode?: 'observe' | 'guide' | 'execute';
}

const OVERLAY_HTML = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  html, body {
    margin: 0; padding: 0; width: 100%; height: 100%;
    overflow: hidden; background: transparent;
    pointer-events: none; user-select: none;
    font-family: "Segoe UI", system-ui, sans-serif;
  }
  #frame {
    position: fixed; inset: 0;
    border: 2.5px solid rgba(52, 120, 212, 0.92);
    border-radius: 12px;
    box-shadow: inset 0 0 18px rgba(52, 120, 212, 0.25), 0 0 14px rgba(52, 120, 212, 0.35);
    box-sizing: border-box;
    animation: pulse 2s ease-in-out infinite;
  }
  #badge {
    position: fixed; top: 8px; left: 50%; transform: translateX(-50%);
    background: rgba(22, 24, 29, 0.86); color: #fff;
    border: 1px solid rgba(255, 255, 255, 0.16);
    border-radius: 999px; padding: 4px 12px;
    font-size: 11.5px; font-weight: 600; letter-spacing: 0.2px;
    display: flex; align-items: center; gap: 6px;
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.28);
    white-space: nowrap;
  }
  #dot {
    width: 7px; height: 7px; border-radius: 999px; background: #3478D4;
    box-shadow: 0 0 8px #3478D4;
  }
  #reticle {
    position: fixed; display: none;
    width: 34px; height: 34px;
    transform: translate(-50%, -50%);
    border-radius: 999px;
    border: 2.5px solid #3478D4;
    background: rgba(52, 120, 212, 0.18);
    box-shadow: 0 0 0 4px rgba(255, 255, 255, 0.85), 0 0 16px rgba(52, 120, 212, 0.65);
    animation: ping 1.2s ease-in-out infinite;
  }
  #reticle::after {
    content: ""; position: absolute; left: 50%; top: 50%;
    width: 6px; height: 6px; border-radius: 999px;
    background: #3478D4; transform: translate(-50%, -50%);
  }
  @keyframes pulse {
    0%, 100% { border-color: rgba(52, 120, 212, 0.92); }
    50% { border-color: rgba(96, 165, 250, 0.65); }
  }
  @keyframes ping {
    0%, 100% { transform: translate(-50%, -50%) scale(1); }
    50% { transform: translate(-50%, -50%) scale(1.12); }
  }
</style>
</head>
<body>
  <div id="frame"></div>
  <div id="badge"><span id="dot"></span><span id="text">HalfSky</span></div>
  <div id="reticle"></div>
  <script>
    window.__updateHalfSkyOverlay = function(p) {
      var text = document.getElementById('text');
      var reticle = document.getElementById('reticle');
      text.textContent = p.label ? ('HalfSky · ' + p.label + ' · Ctrl+Alt+Shift+X') : 'HalfSky · Ctrl+Alt+Shift+X';
      if (typeof p.targetX === 'number' && typeof p.targetY === 'number') {
        reticle.style.display = 'block';
        reticle.style.left = Math.max(2, Math.min(98, p.targetX)) + '%';
        reticle.style.top = Math.max(2, Math.min(98, p.targetY)) + '%';
      } else {
        reticle.style.display = 'none';
      }
    };
  </script>
</body>
</html>`;

export class HalfSkyOverlayWindow {
  private win: BrowserWindow | null = null;
  private ready = false;

  private ensureWindow(bounds: { x: number; y: number; width: number; height: number }): BrowserWindow {
    if (this.win && !this.win.isDestroyed()) {
      return this.win;
    }
    const win = new BrowserWindow({
      x: Math.round(bounds.x),
      y: Math.round(bounds.y),
      width: Math.max(80, Math.round(bounds.width)),
      height: Math.max(60, Math.round(bounds.height)),
      frame: false,
      transparent: true,
      alwaysOnTop: true,
      focusable: false,
      skipTaskbar: true,
      hasShadow: false,
      resizable: false,
      movable: false,
      show: false,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false
      }
    });
    // Exclude overlay from desktopCapturer / screen capture (WDA_EXCLUDEFROMCAPTURE on Windows)
    win.setContentProtection(true);
    win.setIgnoreMouseEvents(true, { forward: true });
    win.setAlwaysOnTop(true, 'screen-saver');
    this.ready = false;
    win.webContents.once('did-finish-load', () => {
      this.ready = true;
    });
    void win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(OVERLAY_HTML));
    this.win = win;
    return win;
  }

  show(payload: DesktopHighlightPayload) {
    if (process.platform !== 'win32') return;
    try {
      const b = payload.windowBounds;
      if (!Number.isFinite(b.width) || !Number.isFinite(b.height) || b.width < 20 || b.height < 20) return;
      // Clamp to virtual desktop bounds
      const displays = screen.getAllDisplays();
      if (!displays.length) return;
      const win = this.ensureWindow(b);
      win.setBounds({
        x: Math.round(b.x),
        y: Math.round(b.y),
        width: Math.max(80, Math.round(b.width)),
        height: Math.max(60, Math.round(b.height))
      });
      const safePayload = JSON.stringify({
        targetX: payload.targetX,
        targetY: payload.targetY,
        label: typeof payload.label === 'string' ? payload.label.slice(0, 60) : ''
      });
      const push = () => {
        if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
          void win.webContents.executeJavaScript(`window.__updateHalfSkyOverlay && window.__updateHalfSkyOverlay(${safePayload})`).catch(() => {});
          if (!win.isVisible()) win.showInactive();
        }
      };
      if (this.ready) push();
      else win.webContents.once('did-finish-load', push);
    } catch {
      // Never throw on overlay failure
    }
  }

  hide() {
    if (this.win && !this.win.isDestroyed()) {
      try {
        this.win.hide();
      } catch {
        // Ignore
      }
    }
  }

  destroy() {
    if (this.win && !this.win.isDestroyed()) {
      try {
        this.win.destroy();
      } catch {
        // Ignore
      }
    }
    this.win = null;
    this.ready = false;
  }
}
