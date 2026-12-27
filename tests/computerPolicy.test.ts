import { describe, expect, it } from 'vitest';
import { ComputerPolicyManager, classifyActionRisk } from '../electron/core/computerPolicy';
import { ForegroundSession } from '../electron/core/foregroundSession';

describe('ComputerPolicyManager & N-phase safety boundaries', () => {
  it('enforces observe, step, and scoped time-limited task grants', () => {
    let now = 1_000_000;
    const policy = new ComputerPolicyManager(() => now);
    const grant = policy.createTaskGrant({
      id: 'g1',
      taskId: 'task-1',
      appIdentity: '1234-99999',
      categories: ['navigate', 'pointer'],
      ttlMs: 30_000,
      maxSteps: 3
    });
    expect(grant).toBeTruthy();

    // Observe always denies execution
    expect(policy.evaluate({ permission: 'observe', action: 'click', label: 'Next' })).toBe('deny');

    // Step always requires confirmation
    expect(policy.evaluate({
      permission: 'step', action: 'click', label: 'Next',
      taskId: 'task-1', appIdentity: '1234-99999', grantId: 'g1'
    })).toBe('confirm');

    // Task grant allows benign action within scope
    expect(policy.evaluate({
      permission: 'task', action: 'click', label: 'Next Page',
      taskId: 'task-1', appIdentity: '1234-99999', grantId: 'g1'
    })).toBe('allow-grant');

    // Different app or different task falls back to confirm
    expect(policy.evaluate({
      permission: 'task', action: 'click', label: 'Next Page',
      taskId: 'task-2', appIdentity: '1234-99999', grantId: 'g1'
    })).toBe('confirm');
    expect(policy.evaluate({
      permission: 'task', action: 'click', label: 'Next Page',
      taskId: 'task-1', appIdentity: '5678-11111', grantId: 'g1'
    })).toBe('confirm');

    // Category not in grant ('edit') falls back to confirm
    expect(policy.evaluate({
      permission: 'task', action: 'type', label: 'Search', text: 'hello',
      taskId: 'task-1', appIdentity: '1234-99999', grantId: 'g1'
    })).toBe('confirm');

    // Step budget exhaustion falls back to confirm
    expect(policy.consumeGrantStep('g1')).toBe(true);
    expect(policy.consumeGrantStep('g1')).toBe(true);
    expect(policy.consumeGrantStep('g1')).toBe(true);
    expect(policy.consumeGrantStep('g1')).toBe(false);
    expect(policy.evaluate({
      permission: 'task', action: 'click', label: 'Next Page',
      taskId: 'task-1', appIdentity: '1234-99999', grantId: 'g1'
    })).toBe('confirm');

    // Expiration revokes grant
    policy.createTaskGrant({
      id: 'g2', taskId: 'task-1', appIdentity: '1234-99999',
      categories: ['pointer'], ttlMs: 5000, maxSteps: 5
    });
    now += 6000;
    expect(policy.evaluate({
      permission: 'task', action: 'click', label: 'Next Page',
      taskId: 'task-1', appIdentity: '1234-99999', grantId: 'g2'
    })).toBe('confirm');
  });

  it('forces step-by-step confirmation for sensitive or unclassifiable actions even under task grant', () => {
    const policy = new ComputerPolicyManager();
    policy.createTaskGrant({
      id: 'g1', taskId: 't1', appIdentity: 'app-1',
      categories: ['pointer', 'edit', 'navigate'], ttlMs: 60_000, maxSteps: 10
    });

    const sensitiveCases = [
      { action: 'click' as const, label: 'Delete Account' },
      { action: 'click' as const, label: '确认支付' },
      { action: 'click' as const, label: '发送邮件' },
      { action: 'click' as const, label: 'Grant Admin Permission' },
      { action: 'hotkey' as const, text: 'Ctrl+W' },
      { action: 'keyPress' as const, text: 'Enter' },
      { action: 'drag' as const, label: '' } // unclassifiable drag
    ];

    for (const c of sensitiveCases) {
      expect(classifyActionRisk(c)).not.toBe('safe');
      expect(policy.evaluate({
        permission: 'task', ...c, taskId: 't1', appIdentity: 'app-1', grantId: 'g1'
      })).toBe('confirm');
    }

    // Benign hotkey Ctrl+C is safe
    expect(classifyActionRisk({ action: 'hotkey', text: 'Ctrl+C' })).toBe('safe');
  });

  it('validates user-allowed apps and rejects shells or elevated system tools', () => {
    expect(ComputerPolicyManager.validateAllowedApp({
      id: 'notepad', name: 'Notepad', executablePath: 'C:\\Windows\\System32\\notepad.exe'
    })).toBe(true);
    expect(ComputerPolicyManager.validateAllowedApp({
      id: 'cmd', name: 'CMD', executablePath: 'C:\\Windows\\System32\\cmd.exe'
    })).toBe(false);
    expect(ComputerPolicyManager.validateAllowedApp({
      id: 'ps', name: 'PowerShell', executablePath: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'
    })).toBe(false);
    expect(ComputerPolicyManager.validateAllowedApp({
      id: 'rel', name: 'Relative', executablePath: 'notepad.exe'
    })).toBe(false);
  });

  it('requires explicit re-observation before resuming a paused ForegroundSession', () => {
    const ac1 = new AbortController();
    const session = new ForegroundSession(1, () => true, ac1);
    session.takeover();
    expect(session.paused).toBe(true);
    expect(ac1.signal.aborted).toBe(true);

    // Cannot resume without re-observation
    const ac2 = new AbortController();
    expect(session.resume(ac2)).toBe(false);

    // After explicit re-observation, resume succeeds
    session.markReobserved();
    expect(session.resume(ac2)).toBe(true);
    expect(session.paused).toBe(false);
    expect(session.dispatch(true)).toBe(true);
  });
});
