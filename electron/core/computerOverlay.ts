// S-phase non-focus-stealing highlight overlay & capture-excluded floating bar config.
import type { ComputerMode } from '../../shared/computer';

export type OverlaySpeed = 0.5 | 1 | 1.5;

export interface OverlayHighlight {
  x: number;
  y: number;
  width: number;
  height: number;
  label?: string;
}

export interface OverlayState {
  visible: boolean;
  mode: ComputerMode;
  speed: OverlaySpeed;
  paused: boolean;
  highlight: OverlayHighlight | null;
  barPosition: { x: number; y: number };
}

export interface OverlayWindowSpec {
  frame: false;
  transparent: true;
  alwaysOnTop: true;
  focusable: false;
  skipTaskbar: true;
  hasShadow: false;
  resizable: false;
  excludeFromCapture: true;
  ignoreMouseEvents: boolean;
}

/**
 * Returns BrowserWindow options for the independent highlight overlay layer.
 * Guarantees: never steals focus (focusable: false), never appears in taskbar,
 * and uses setContentProtection(true) / WDA_EXCLUDEFROMCAPTURE so screenshots
 * never capture the overlay itself.
 */
export function createOverlayWindowSpec(interactiveBar = false): OverlayWindowSpec {
  return {
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    resizable: false,
    excludeFromCapture: true,
    ignoreMouseEvents: !interactiveBar
  };
}

export class ComputerOverlayController {
  private state: OverlayState = {
    visible: false,
    mode: 'observe',
    speed: 1,
    paused: false,
    highlight: null,
    barPosition: { x: 24, y: 24 }
  };

  getState(): OverlayState {
    return {
      ...this.state,
      highlight: this.state.highlight ? { ...this.state.highlight } : null,
      barPosition: { ...this.state.barPosition }
    };
  }

  setMode(mode: ComputerMode) {
    this.state.mode = mode;
    if (mode === 'observe') this.state.highlight = null;
  }

  setSpeed(speed: OverlaySpeed) {
    if (speed === 0.5 || speed === 1 || speed === 1.5) {
      this.state.speed = speed;
    }
  }

  setPaused(paused: boolean) {
    this.state.paused = paused;
  }

  showHighlight(rect: OverlayHighlight | null) {
    this.state.highlight = rect ? { ...rect } : null;
    this.state.visible = !!rect;
  }

  moveBar(x: number, y: number) {
    if (Number.isFinite(x) && Number.isFinite(y)) {
      this.state.barPosition = { x: Math.round(x), y: Math.round(y) };
    }
  }

  reset() {
    this.state.visible = false;
    this.state.paused = false;
    this.state.highlight = null;
  }
}
