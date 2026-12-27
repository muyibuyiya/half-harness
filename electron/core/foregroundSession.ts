import { foregroundActions, keyboardActions, pointerActions } from '../../shared/computer';
import type { ComputerAction, ComputerPermission } from '../../shared/computer';

export type ForegroundSessionState = 'armed' | 'focusing' | 'handoff' | 'dispatching' | 'paused' | 'stopped';

// A lease authorizes exactly one reviewed command (or scoped task-grant step).
// Only scrolling on a retained UIA element can be repeated.
// Only an explicit handoff may outlive HH focus.
export class ForegroundSession {
  private state: ForegroundSessionState = 'armed';
  private remaining: number;
  private reobserved = false;
  constructor(
    count: number,
    private valid: () => boolean,
    private controller: AbortController
  ) {
    this.remaining = count;
  }

  static allowed(mode: ComputerPermission, action: ComputerAction, count: number, round: number) {
    if (!Number.isInteger(count) || count < 1 || count > 3 || round + count > 9) return false;
    const pointer = pointerActions.some(a => a === action);
    if (mode === 'pointer') return pointer && count === 1;
    if (pointer && mode !== 'task') return false;
    const targeted = foregroundActions.some(a => a === action);
    if (mode === 'foreground') return targeted && count === 1;
    if (targeted && mode !== 'task') return false;
    const kb = keyboardActions.some(a => a === action);
    if (kb && mode !== 'task' && mode !== 'step') return false;
    if (mode === 'step') return count === 1;
    if (mode === 'task') return count === 1;
    return mode === 'scroll' && ['up', 'down', 'left', 'right'].includes(action);
  }

  get currentState(): ForegroundSessionState { return this.state; }
  get paused() { return this.state === 'paused'; }

  takeover() {
    if (this.state === 'stopped' || this.paused) return;
    this.state = this.state === 'armed' ? 'paused' : 'stopped';
    this.reobserved = false;
    this.controller.abort();
  }

  markReobserved() {
    if (this.state === 'paused') this.reobserved = true;
  }

  resume(nextController: AbortController): boolean {
    if (this.state !== 'paused' || !this.reobserved || nextController.signal.aborted || !this.valid()) {
      return false;
    }
    this.controller = nextController;
    this.reobserved = false;
    this.state = 'armed';
    return true;
  }

  get handingOff() { return this.state === 'handoff' || this.state === 'focusing'; }

  dispatch(handoff = false) {
    if (this.handingOff || (handoff && (this.remaining !== 1 || this.state !== 'armed'))) return false;
    if (this.state === 'stopped' || this.paused || this.controller.signal.aborted ||
        this.remaining <= 0 || !this.valid()) return false;
    this.state = handoff ? 'handoff' : 'dispatching';
    this.remaining--;
    return true;
  }

  stop() {
    this.state = 'stopped';
    this.reobserved = false;
    this.controller.abort();
  }
}
