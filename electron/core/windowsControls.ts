import { foregroundActions, pointerActions, type ComputerPermission } from '../../shared/computer';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import type { ActionMenu, ActionResult, ControlChoice } from '../../shared/computer';

export interface ControlSession {
  identity?: string;
  menu: ActionMenu;
  execute(index: number, text: string, count?: number, permit?: () => boolean): Promise<ActionResult>;
}

function validControl(item: ControlChoice, mode: ComputerPermission) {
  return (
    item &&
    (mode === 'pointer' ? pointerActions.some(a => a === item.action) && !!item.label :
      mode === 'foreground' ? foregroundActions.some(a => a === item.action) : ['click', 'type', 'up', 'down', 'left', 'right', 'check', 'uncheck', 'select'].includes(item.action)) &&
    typeof item.label === 'string' &&
    item.label.length <= 100 &&
    [item.x, item.y].every((n) => Number.isFinite(n) && n >= 0 && n <= 100)
  );
}

// One child retains the exact UIA elements inspected for this preview.
// Only its own menu index and optional literal text travel back down stdin.
export function inspectWindow(
  source: { id: string; name: string },
  signal: AbortSignal,
  mode: ComputerPermission = 'step'
): Promise<ControlSession | null> {
  const hwnd = Number(/^window:(\d+)(?::\d+)?$/.exec(source.id)?.[1]);
  if (mode === 'observe' || !Number.isSafeInteger(hwnd) || hwnd <= 0 || signal.aborted) return Promise.resolve(null);
  return new Promise((resolve) => {
    const child = spawn(join(__dirname, 'hh-computer.exe'), [], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore']
    });
    let sent = false;
    let permit: (() => boolean) | undefined;
    let resume: NodeJS.Timeout | undefined;
    let received = false;
    let closed = false;
    let result: ((r: ActionResult) => void) | undefined;
    const terminate = () => {
      if (!closed) child.kill();
    };
    const timeout = setTimeout(terminate, 8000);
    signal.addEventListener('abort', terminate, { once: true });
    function finish(code: number | null) {
      closed = true;
      clearTimeout(timeout);
      clearTimeout(resume);
      signal.removeEventListener('abort', terminate);
      resolve(null);
      result?.(code === 0 ? 'issued' : code === 2 ? 'blocked' : 'uncertain');
    }
    child.on('error', () => finish(null));
    child.on('close', finish);
    child.stdin.on('error', terminate);
    child.stdout.setEncoding('utf8');
    let response = '';
    child.stdout.on('data', (chunk) => {
      response += chunk;
      if (response.length > 64000) return terminate();
      if (!response.includes('\n')) return;
      clearTimeout(timeout);
      if (received) {
        if (!sent || !permit || resume || response.trim() !== 'continue') return terminate();
        response = '';
        resume = setTimeout(() => {
          resume = undefined;
          try {
            if (signal.aborted || closed || !child.stdin.writable || !permit?.()) return terminate();
            child.stdin.write('continue\n');
          } catch { terminate(); }
        }, 650);
        return;
      }
      received = true;
      try {
        const { app, controls, identity, bounds } = JSON.parse(response);
        response = '';
        if (typeof identity !== 'string' || !/^\d+-\d+$/.test(identity)) return terminate();
        if (
          typeof app !== 'string' ||
          !Array.isArray(controls) ||
          !controls.length ||
          controls.length > 48 ||
          !controls.every((item: ControlChoice) => validControl(item, mode)) ||
          signal.aborted
        )
          return terminate();
        const validBounds =
          bounds &&
          [bounds.x, bounds.y, bounds.width, bounds.height].every((n: unknown) => typeof n === 'number' && Number.isFinite(n)) &&
          bounds.width > 0 &&
          bounds.height > 0
            ? { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height }
            : undefined;
        resolve({
          identity,
          menu: { app, title: source.name, controls, ...(validBounds ? { bounds: validBounds } : {}) },
          execute: (index, text, count = 1, authorize) =>
            new Promise<ActionResult>((done) => {
              if (count !== 1 && !authorize) return done('blocked');
              permit = authorize;
              if (sent || closed || signal.aborted || !child.stdin.writable) return done('blocked');
              sent = true;
              result = done;
              const deadline = setTimeout(terminate, 5000);
              child.once('close', () => clearTimeout(deadline));
              child.stdin.write(JSON.stringify({ index, text, count }) + '\n');
            })
        });
      } catch {
        terminate();
      }
    });
    child.stdin.write(JSON.stringify({ hwnd, title: source.name, owner: process.pid, foreground: mode === 'foreground', pointer: mode === 'pointer' }) + '\n');
  });
}
