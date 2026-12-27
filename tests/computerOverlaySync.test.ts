import { describe, expect, it } from 'vitest';
import {
  ComputerOverlayController,
  createOverlayWindowSpec
} from '../electron/core/computerOverlay';
import {
  DualEndApprovalCoordinator,
  sanitizeSummaryForMainModel
} from '../electron/core/computerSync';

describe('S-phase overlay specification and controller', () => {
  it('enforces non-focus-stealing and capture-excluded overlay window specs', () => {
    const highlightSpec = createOverlayWindowSpec(false);
    expect(highlightSpec.focusable).toBe(false);
    expect(highlightSpec.excludeFromCapture).toBe(true);
    expect(highlightSpec.ignoreMouseEvents).toBe(true);
    expect(highlightSpec.skipTaskbar).toBe(true);

    const barSpec = createOverlayWindowSpec(true);
    expect(barSpec.focusable).toBe(false);
    expect(barSpec.excludeFromCapture).toBe(true);
    expect(barSpec.ignoreMouseEvents).toBe(false);

    const ctrl = new ComputerOverlayController();
    ctrl.setMode('guide');
    ctrl.setSpeed(1.5);
    ctrl.showHighlight({ x: 100, y: 200, width: 80, height: 32, label: 'Preview' });
    ctrl.moveBar(400, 60);
    expect(ctrl.getState()).toMatchObject({
      visible: true,
      mode: 'guide',
      speed: 1.5,
      barPosition: { x: 400, y: 60 }
    });

    ctrl.setMode('observe');
    expect(ctrl.getState().highlight).toBeNull();
  });
});

describe('T-phase main-model summary isolation and dual-end approval race', () => {
  it('strips plaintext base64 screenshots from main-model summaries', () => {
    const clean = sanitizeSummaryForMainModel({
      taskId: 't1',
      stepId: 's1',
      actionSummary: 'Click Preview data:image/jpeg;base64,/9j/4AAQSkZJRg==',
      outcome: 'issued',
      evidence: 'Frame changed data:image/png;base64,iVBORw0KGgo='
    });
    expect(clean.actionSummary).not.toContain('base64');
    expect(clean.evidence).not.toContain('base64');
    expect(clean.actionSummary).toContain('[image-omitted]');
  });

  it('guarantees single execution on desktop vs mobile race, immediate device revocation, and disconnect pause', () => {
    let now = 10_000;
    const coord = new DualEndApprovalCoordinator(() => now);
    const ticket = coord.issueTicket({
      taskId: 'task-9',
      stepId: 'step-3',
      actionSummary: 'Click Save',
      ttlMs: 30_000
    });

    // Mobile and desktop race on the same ticket -> only first succeeds
    const r1 = coord.decide({
      ticketId: ticket.ticketId,
      taskId: 'task-9',
      stepId: 'step-3',
      source: 'mobile',
      deviceId: 'dev-1',
      approved: true
    });
    const r2 = coord.decide({
      ticketId: ticket.ticketId,
      taskId: 'task-9',
      stepId: 'step-3',
      source: 'desktop',
      approved: true
    });
    expect(r1).toEqual({ accepted: true, approved: true });
    expect(r2).toEqual({ accepted: false, reason: 'already-settled' });

    // Revoking device immediately invalidates new decisions
    const ticket2 = coord.issueTicket({ taskId: 'task-9', stepId: 'step-4', actionSummary: 'Scroll down' });
    coord.revokeDevice('dev-1');
    expect(
      coord.decide({
        ticketId: ticket2.ticketId,
        taskId: 'task-9',
        stepId: 'step-4',
        source: 'mobile',
        deviceId: 'dev-1',
        approved: true
      })
    ).toEqual({ accepted: false, reason: 'device-revoked' });

    // Disconnect pauses task by default and settles open tickets
    coord.onRemoteDisconnect('task-9');
    expect(coord.isTaskPaused('task-9')).toBe(true);
    expect(
      coord.decide({
        ticketId: ticket2.ticketId,
        taskId: 'task-9',
        stepId: 'step-4',
        source: 'desktop',
        approved: true
      })
    ).toEqual({ accepted: false, reason: 'already-settled' });

    // Expired ticket rejected
    const ticket3 = coord.issueTicket({ taskId: 'task-9', stepId: 'step-5', actionSummary: 'Click Next', ttlMs: 1000 });
    now += 2000;
    expect(
      coord.decide({
        ticketId: ticket3.ticketId,
        taskId: 'task-9',
        stepId: 'step-5',
        source: 'desktop',
        approved: true
      })
    ).toEqual({ accepted: false, reason: 'expired' });
  });
});
