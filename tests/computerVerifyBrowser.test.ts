import { describe, expect, it } from 'vitest';
import {
  ProgressLoopGuard,
  retryReadOnly,
  verifyPostcondition,
  waitForStableFrame
} from '../electron/core/computerVerify';
import {
  IsolatedComputerBrowser,
  isAllowedNavigationUrl,
  isSafeDownloadFilename,
  type BrowserDriver,
  type BrowserTabInfo
} from '../electron/core/computerBrowser';
import { ComputerPolicyManager } from '../electron/core/computerPolicy';
import type { RawFrame } from '../electron/core/computerFrameCache';

function solidFrame(id: string, val: number): RawFrame {
  const rgba = new Uint8Array(64 * 64 * 4).fill(val);
  return { id, windowIdentity: 'w1', timestamp: Date.now(), width: 64, height: 64, rgba };
}

describe('Q-phase post-action verification, stability wait, and stuck guard', () => {
  it('retries transient read-only errors and waits for stable frames', async () => {
    let attempts = 0;
    const val = await retryReadOnly(
      async () => {
        attempts++;
        if (attempts < 3) throw new Error('transient read error');
        return 'ok';
      },
      { maxAttempts: 3, delayMs: 10 }
    );
    expect(val).toBe('ok');
    expect(attempts).toBe(3);

    // Frame changes on poll 1->2, then stabilizes on polls 2, 3, 4
    const seq = [solidFrame('1', 10), solidFrame('2', 80), solidFrame('3', 80), solidFrame('4', 80)];
    let idx = 0;
    const res = await waitForStableFrame(async () => seq[Math.min(idx++, seq.length - 1)], {
      pollIntervalMs: 10,
      maxWaitMs: 500,
      requiredStablePolls: 2
    });
    expect(res.stable).toBe(true);
    expect(res.frame?.id).toBe('4');
  });

  it('verifies postconditions via UIA first and falls back to tile frame diff', () => {
    const uiaRes = verifyPostcondition({
      uiaCheck: () => ({ ok: true, detail: 'ToggleState changed Off -> On' }),
      beforeFrame: solidFrame('a', 10),
      afterFrame: solidFrame('b', 10)
    });
    expect(uiaRes).toEqual({ verified: true, method: 'uia', evidence: 'ToggleState changed Off -> On' });

    const diffRes = verifyPostcondition({
      beforeFrame: solidFrame('a', 10),
      afterFrame: solidFrame('b', 200)
    });
    expect(diffRes.verified).toBe(true);
    expect(diffRes.method).toBe('frame-diff');
  });

  it('halts immediately on submit timeout (never repeats) and stops on repeated no-progress', () => {
    const guard1 = new ProgressLoopGuard(2);
    const t1 = guard1.recordAction({
      action: 'click', targetKey: 'submit-btn', result: 'uncertain',
      progressed: false, evidence: 'RPC timeout after dispatch'
    });
    expect(t1?.status).toBe('uncertain');
    expect(t1?.reason).toBe('submit-timeout');

    const guard2 = new ProgressLoopGuard(2);
    expect(guard2.recordAction({
      action: 'click', targetKey: 'next-btn', result: 'issued',
      progressed: false, evidence: 'no diff'
    })).toBeNull();
    const t2 = guard2.recordAction({
      action: 'click', targetKey: 'next-btn', result: 'issued',
      progressed: false, evidence: 'no diff'
    });
    expect(t2?.status).toBe('stopped');
    expect(t2?.reason).toBe('repeated-action');
  });
});

describe('R-phase isolated browser context boundaries', () => {
  function createMockDriver(): BrowserDriver {
    const tabs: BrowserTabInfo[] = [{ id: 't1', url: 'https://example.com', title: 'Example', active: true }];
    return {
      async openTab(url) {
        const tab = { id: `t${tabs.length + 1}`, url, title: 'New Tab', active: true };
        tabs.push(tab);
        return tab;
      },
      async navigate(tabId, url) {
        const t = tabs.find((x) => x.id === tabId)!;
        t.url = url;
        return t;
      },
      async click() { return true; },
      async fill() { return true; },
      async closeTab(tabId) {
        const i = tabs.findIndex((x) => x.id === tabId);
        if (i >= 0) tabs.splice(i, 1);
      },
      async listTabs() { return [...tabs]; },
      async hasPasswordField(tabId) {
        return (tabs.find((x) => x.id === tabId)?.url ?? '').includes('login');
      },
      async dispose() { tabs.length = 0; }
    };
  }

  it('enforces URL, download, login/password, multi-tab, and policy boundaries in an isolated context', async () => {
    expect(isAllowedNavigationUrl('https://example.com/docs')).toBe(true);
    expect(isAllowedNavigationUrl('file:///C:/Windows/win.ini')).toBe(false);
    expect(isAllowedNavigationUrl('chrome://settings')).toBe(false);
    expect(isAllowedNavigationUrl('javascript:alert(1)')).toBe(false);

    expect(isSafeDownloadFilename('report.pdf')).toBe(true);
    expect(isSafeDownloadFilename('installer.exe')).toBe(false);
    expect(isSafeDownloadFilename('../escape.txt')).toBe(false);

    const policy = new ComputerPolicyManager();
    policy.createTaskGrant({
      id: 'bg1', taskId: 'task-b', appIdentity: 'isolated-browser',
      categories: ['navigate', 'pointer', 'edit'], ttlMs: 60_000, maxSteps: 10
    });

    const browser = new IsolatedComputerBrowser(createMockDriver(), policy, {
      isolatedProfile: true,
      downloadDir: 'C:\\Temp\\hh-browser-downloads'
    });

    // Benign tab open under task grant succeeds
    const opened = await browser.openTab('https://example.com/guide', {
      permission: 'task', approved: false, taskId: 'task-b', grantId: 'bg1'
    });
    expect(opened.result).toBe('issued');
    expect(opened.tab?.id).toBe('t2');

    // Login URL requires explicit approval even under task grant
    const loginBlocked = await browser.navigate('t2', 'https://example.com/login', {
      permission: 'task', approved: false, taskId: 'task-b', grantId: 'bg1'
    });
    expect(loginBlocked.result).toBe('blocked');

    // Explicit approval allows navigating to login page, but fill on password page is still blocked
    const loginOk = await browser.navigate('t2', 'https://example.com/login', {
      permission: 'step', approved: true
    });
    expect(loginOk.result).toBe('issued');

    const pwFill = await browser.fill('t2', '#user', 'alice', 'Username', {
      permission: 'step', approved: true
    });
    expect(pwFill).toBe('blocked');

    // Download validation blocks executables
    expect(browser.validateDownload('notes.csv')).toBe(true);
    expect(browser.validateDownload('payload.ps1')).toBe(false);

    await browser.dispose();
  });
});
