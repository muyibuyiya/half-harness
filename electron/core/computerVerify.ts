// Q-phase post-action stability waiter, UIA/frame postcondition verifier,
// repeat/no-progress loop guard, and structured terminal evidence.
import { diffFramesByTile, type RawFrame } from './computerFrameCache';

export interface PostconditionResult {
  verified: boolean;
  method: 'uia' | 'frame-diff' | 'none';
  evidence: string;
}

export interface TerminalEvidence {
  status: 'completed' | 'stopped' | 'blocked' | 'uncertain';
  reason: 'goal-met' | 'no-progress' | 'repeated-action' | 'submit-timeout' | 'aborted' | 'read-error';
  stepsExecuted: number;
  evidenceSummary: string;
}

/**
 * Bounded retry helper strictly for read-only observation/inspection calls.
 * Never use for mutating actions or submissions.
 */
export async function retryReadOnly<T>(
  fn: () => Promise<T>,
  options: { maxAttempts?: number; delayMs?: number; signal?: AbortSignal } = {}
): Promise<T> {
  const maxAttempts = options.maxAttempts ?? 3;
  const delayMs = options.delayMs ?? 120;
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (options.signal?.aborted) throw new Error('Aborted');
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }
  }
  throw lastError;
}

/**
 * Waits until consecutive frames from the authorized window stabilize (no tile diff),
 * or until maxWaitMs elapses. Returns the final observed frame and whether it stabilized.
 */
export async function waitForStableFrame(
  captureFrame: () => Promise<RawFrame | null>,
  options: {
    pollIntervalMs?: number;
    maxWaitMs?: number;
    requiredStablePolls?: number;
    signal?: AbortSignal;
  } = {}
): Promise<{ frame: RawFrame | null; stable: boolean; polls: number }> {
  const pollIntervalMs = options.pollIntervalMs ?? 150;
  const maxWaitMs = options.maxWaitMs ?? 2000;
  const requiredStablePolls = options.requiredStablePolls ?? 2;
  const start = Date.now();
  let prev: RawFrame | null = null;
  let stableCount = 0;
  let polls = 0;

  while (Date.now() - start <= maxWaitMs) {
    if (options.signal?.aborted) return { frame: prev, stable: false, polls };
    polls++;
    const curr = await retryReadOnly(captureFrame, {
      maxAttempts: 2,
      delayMs: 50,
      signal: options.signal
    }).catch(() => null);

    if (!curr) {
      await new Promise((r) => setTimeout(r, pollIntervalMs));
      continue;
    }

    if (prev) {
      const diff = diffFramesByTile(prev, curr);
      if (!diff.changed) {
        stableCount++;
        if (stableCount >= requiredStablePolls) {
          return { frame: curr, stable: true, polls };
        }
      } else {
        stableCount = 0;
      }
    }
    prev = curr;
    await new Promise((r) => setTimeout(r, pollIntervalMs));
  }

  return { frame: prev, stable: false, polls };
}

/**
 * Verifies postcondition via UIA predicate first, falling back to tile frame diff.
 */
export function verifyPostcondition(params: {
  uiaCheck?: () => { ok: boolean; detail: string } | null;
  beforeFrame?: RawFrame | null;
  afterFrame?: RawFrame | null;
}): PostconditionResult {
  if (params.uiaCheck) {
    try {
      const uia = params.uiaCheck();
      if (uia) {
        return { verified: uia.ok, method: 'uia', evidence: uia.detail };
      }
    } catch {
      // Fall through to frame diff if UIA property became unavailable
    }
  }
  if (params.beforeFrame && params.afterFrame) {
    const diff = diffFramesByTile(params.beforeFrame, params.afterFrame);
    return {
      verified: diff.changed,
      method: 'frame-diff',
      evidence: diff.changed
        ? `Visual change detected (${diff.changedTiles}/${diff.totalTiles} tiles, maxDelta=${diff.maxTileDelta})`
        : 'No visual change detected after action'
    };
  }
  return { verified: false, method: 'none', evidence: 'No postcondition evidence available' };
}

/**
 * Prevents repeating identical actions or continuing without observable progress,
 * and refuses to retry after an uncertain/timed-out mutating submission.
 */
export class ProgressLoopGuard {
  private history: Array<{ signature: string; progressed: boolean }> = [];
  private halted: TerminalEvidence | null = null;

  constructor(private readonly maxNoProgress = 2) {}

  get terminal(): TerminalEvidence | null {
    return this.halted;
  }

  recordAction(params: {
    action: string;
    targetKey: string;
    result: 'issued' | 'blocked' | 'paused' | 'uncertain' | 'shortcut';
    progressed: boolean;
    evidence: string;
  }): TerminalEvidence | null {
    if (this.halted) return this.halted;

    // Never repeat after an uncertain / timed-out submission!
    if (params.result === 'uncertain') {
      this.halted = {
        status: 'uncertain',
        reason: 'submit-timeout',
        stepsExecuted: this.history.length + 1,
        evidenceSummary: `Halted without retry: ${params.evidence}`
      };
      return this.halted;
    }

    const signature = `${params.action}:${params.targetKey}`;
    this.history.push({ signature, progressed: params.progressed });

    // Check consecutive identical action with no progress
    const recent = this.history.slice(-this.maxNoProgress);
    if (
      recent.length >= this.maxNoProgress &&
      recent.every((r) => !r.progressed && r.signature === signature)
    ) {
      this.halted = {
        status: 'stopped',
        reason: 'repeated-action',
        stepsExecuted: this.history.length,
        evidenceSummary: `Repeated action "${signature}" produced no progress (${params.evidence})`
      };
      return this.halted;
    }

    // Check general consecutive no-progress streak
    if (recent.length >= this.maxNoProgress && recent.every((r) => !r.progressed)) {
      this.halted = {
        status: 'stopped',
        reason: 'no-progress',
        stepsExecuted: this.history.length,
        evidenceSummary: `No observable progress for ${this.maxNoProgress} consecutive steps (${params.evidence})`
      };
      return this.halted;
    }

    return null;
  }
}
