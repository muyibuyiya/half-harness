import { describe, expect, it } from 'vitest';
import { normalizePlanStatus } from '../electron/core/tools';

describe('normalizePlanStatus', () => {
  it('maps completed/finished/done variants to done', () => {
    expect(normalizePlanStatus('done')).toBe('done');
    expect(normalizePlanStatus('completed')).toBe('done');
    expect(normalizePlanStatus('Completed')).toBe('done');
    expect(normalizePlanStatus('complete')).toBe('done');
    expect(normalizePlanStatus('finished')).toBe('done');
    expect(normalizePlanStatus('success')).toBe('done');
    expect(normalizePlanStatus('succeeded')).toBe('done');
  });

  it('maps in-progress/running/active variants to in_progress', () => {
    expect(normalizePlanStatus('in_progress')).toBe('in_progress');
    expect(normalizePlanStatus('in-progress')).toBe('in_progress');
    expect(normalizePlanStatus('in progress')).toBe('in_progress');
    expect(normalizePlanStatus('inprogress')).toBe('in_progress');
    expect(normalizePlanStatus('running')).toBe('in_progress');
    expect(normalizePlanStatus('active')).toBe('in_progress');
    expect(normalizePlanStatus('working')).toBe('in_progress');
    expect(normalizePlanStatus('doing')).toBe('in_progress');
  });

  it('maps skipped/cancelled variants to skipped', () => {
    expect(normalizePlanStatus('skipped')).toBe('skipped');
    expect(normalizePlanStatus('skip')).toBe('skipped');
    expect(normalizePlanStatus('canceled')).toBe('skipped');
    expect(normalizePlanStatus('cancelled')).toBe('skipped');
  });

  it('defaults unknown or non-string values to pending', () => {
    expect(normalizePlanStatus('pending')).toBe('pending');
    expect(normalizePlanStatus('todo')).toBe('pending');
    expect(normalizePlanStatus('')).toBe('pending');
    expect(normalizePlanStatus(undefined)).toBe('pending');
    expect(normalizePlanStatus(null)).toBe('pending');
  });
});
