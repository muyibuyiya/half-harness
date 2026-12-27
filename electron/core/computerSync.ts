// T-phase multi-model summary isolation (main model only receives sanitized summaries,
// never plaintext screenshots; vision model invoked strictly on demand) and
// dual-end (desktop + mobile) single-execution approval coordinator with immediate
// device revocation and disconnect-pauses-by-default semantics.
import { randomUUID } from 'node:crypto';

export interface MainModelStepSummary {
  taskId: string;
  stepId: string;
  actionSummary: string;
  outcome: 'issued' | 'blocked' | 'paused' | 'uncertain' | 'cancelled';
  evidence: string;
}

/**
 * Strips any base64/data-URL image payloads and raw control dumps so the main model
 * receives ONLY bounded plain-text summaries (zero plaintext screenshot history).
 */
export function sanitizeSummaryForMainModel(input: {
  taskId: string;
  stepId: string;
  actionSummary: string;
  outcome: MainModelStepSummary['outcome'];
  evidence: string;
}): MainModelStepSummary {
  const stripImages = (s: string) =>
    s
      .replace(/data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+/g, '[image-omitted]')
      .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
      .trim()
      .slice(0, 400);

  return {
    taskId: input.taskId,
    stepId: input.stepId,
    actionSummary: stripImages(input.actionSummary),
    outcome: input.outcome,
    evidence: stripImages(input.evidence)
  };
}

export interface ApprovalTicket {
  ticketId: string;
  taskId: string;
  stepId: string;
  actionSummary: string;
  expiresAt: number;
  settled: boolean;
  winner?: { source: 'desktop' | 'mobile'; deviceId?: string; approved: boolean };
}

export interface ApprovalDecisionResult {
  accepted: boolean;
  approved?: boolean;
  reason?: 'expired' | 'not-found' | 'already-settled' | 'device-revoked' | 'scope-mismatch';
}

export class DualEndApprovalCoordinator {
  private tickets = new Map<string, ApprovalTicket>();
  private revokedDevices = new Set<string>();
  private pausedTasks = new Set<string>();
  private now: () => number;

  constructor(now: () => number = () => Date.now()) {
    this.now = now;
  }

  issueTicket(params: {
    taskId: string;
    stepId: string;
    actionSummary: string;
    ttlMs?: number;
  }): ApprovalTicket {
    const ticket: ApprovalTicket = {
      ticketId: randomUUID(),
      taskId: params.taskId,
      stepId: params.stepId,
      actionSummary: params.actionSummary.slice(0, 240),
      expiresAt: this.now() + (params.ttlMs ?? 60_000),
      settled: false
    };
    this.tickets.set(ticket.ticketId, ticket);
    return ticket;
  }

  revokeDevice(deviceId: string) {
    if (!deviceId) return;
    this.revokedDevices.add(deviceId);
  }

  isDeviceRevoked(deviceId: string): boolean {
    return this.revokedDevices.has(deviceId);
  }

  /**
   * When remote connection drops, pause active remote-monitored tasks by default
   * and expire unsettled tickets so no blind execution occurs while offline.
   */
  onRemoteDisconnect(taskId: string) {
    this.pausedTasks.add(taskId);
    for (const ticket of this.tickets.values()) {
      if (ticket.taskId === taskId && !ticket.settled) {
        ticket.settled = true;
      }
    }
  }

  isTaskPaused(taskId: string): boolean {
    return this.pausedTasks.has(taskId);
  }

  resumeTask(taskId: string) {
    this.pausedTasks.delete(taskId);
  }

  /**
   * Atomically settles an approval ticket bound to a single (taskId, stepId).
   * If desktop and mobile compete, strictly the first valid decision wins;
   * the second receives accepted=false so the action executes at most once.
   */
  decide(params: {
    ticketId: string;
    taskId: string;
    stepId: string;
    source: 'desktop' | 'mobile';
    deviceId?: string;
    approved: boolean;
  }): ApprovalDecisionResult {
    if (params.source === 'mobile') {
      if (!params.deviceId || this.revokedDevices.has(params.deviceId)) {
        return { accepted: false, reason: 'device-revoked' };
      }
    }
    const ticket = this.tickets.get(params.ticketId);
    if (!ticket) return { accepted: false, reason: 'not-found' };
    if (ticket.taskId !== params.taskId || ticket.stepId !== params.stepId) {
      return { accepted: false, reason: 'scope-mismatch' };
    }
    if (ticket.settled) {
      return { accepted: false, reason: 'already-settled' };
    }
    if (this.now() >= ticket.expiresAt) {
      ticket.settled = true;
      return { accepted: false, reason: 'expired' };
    }
    ticket.settled = true;
    ticket.winner = {
      source: params.source,
      deviceId: params.deviceId,
      approved: params.approved
    };
    return { accepted: true, approved: params.approved };
  }
}
