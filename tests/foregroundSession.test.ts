import { expect, it } from 'vitest';
import { ForegroundSession } from '../electron/core/foregroundSession';

it('permits only bounded scrolling and denies every other batch', () => {
  const allow = ForegroundSession.allowed;
  for (const action of ['click','select','type','check','uncheck'] as const) {
    expect(allow('step',action,1,1)).toBe(true);
    expect(allow('step',action,2,1)).toBe(false);
    expect(allow('scroll',action,1,1)).toBe(false);
  }
  for (const action of ['up','down','left','right'] as const) {
    expect(allow('observe',action,1,1)).toBe(false);
    expect(allow('scroll',action,3,6)).toBe(true);
    expect(allow('scroll',action,3,7)).toBe(false);
    for (const n of [0, -1, NaN, 1.5, 4]) expect(allow('scroll',action,n,1)).toBe(false);
  }
});

it('stops future dispatch when the user takes over after a page was sent', () => {
  const controller = new AbortController();
  const lease = new ForegroundSession(3, () => true, controller);
  expect(lease.dispatch()).toBe(true);
  lease.takeover();
  expect(controller.signal.aborted).toBe(true);
  expect(lease.paused).toBe(false);
  expect(lease.dispatch()).toBe(false);
});

it('checks foreground again on later pages and consumes every permit once', () => {
  let focus = true;
  const lease = new ForegroundSession(2, () => focus, new AbortController());
  expect(lease.dispatch()).toBe(true);
  expect(lease.dispatch()).toBe(true);
  expect(lease.dispatch()).toBe(false);
  const moved = new ForegroundSession(3, () => focus, new AbortController());
  expect(moved.dispatch()).toBe(true);
  focus = false;
  expect(moved.dispatch()).toBe(false);
});

it('only hands off focus on an explicitly scoped, single approved navigation command', () => {
  for (const action of ['activate','pageUp','pageDown','homeKey','endKey','wheelUp','wheelDown'] as const) {
    expect(ForegroundSession.allowed('foreground', action, 1, 1)).toBe(true);
    expect(ForegroundSession.allowed('foreground', action, 2, 1)).toBe(false);
    for (const mode of ['observe','scroll','step'] as const)
      expect(ForegroundSession.allowed(mode, action, 1, 1)).toBe(false);
  }
  expect(ForegroundSession.allowed('foreground','click',1,1)).toBe(false);
  const ctrl = new AbortController();
  const lease = new ForegroundSession(1, () => true, ctrl);
  expect(lease.handingOff).toBe(false);
  expect(lease.dispatch(true)).toBe(true);
  expect(lease.handingOff).toBe(true);
  expect(lease.dispatch(true)).toBe(false);
  lease.takeover();
  expect(lease.handingOff).toBe(false);
  expect(ctrl.signal.aborted).toBe(true);
});

it('fails closed on cancellation, lost focus or batch handoff', () => {
  for (const [count, focus, abort] of [[2,true,false],[1,false,false],[1,true,true]] as const) {
    const ctrl = new AbortController();
    const lease = new ForegroundSession(count, () => focus, ctrl);
    if (abort) ctrl.abort();
    expect(lease.dispatch(true)).toBe(false);
    expect(lease.handingOff).toBe(false);
  }
});

it('allows a single manual pointer action only in the pointer scope', () => {
  for (const action of ['hover','buttonClick'] as const) {
    expect(ForegroundSession.allowed('pointer',action,1,1)).toBe(true);
    expect(ForegroundSession.allowed('pointer',action,2,1)).toBe(false);
    for (const mode of ['observe','step','foreground','scroll'] as const)
      expect(ForegroundSession.allowed(mode,action,1,1)).toBe(false);
  }
  for (const action of ['click','type','activate','wheelUp','up'] as const)
    expect(ForegroundSession.allowed('pointer',action,1,1)).toBe(false);
});
