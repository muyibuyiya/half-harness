import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { AutomationManager, computeNextRunAt } from '../electron/core/automations';
import { SessionManager } from '../electron/core/sessionManager';
import type { AutomationTask, HarnessConfig, PaneDescriptor } from '../shared/types';

vi.mock('../electron/core/agent', () => ({
  AgentRunner: class {
    constructor(...args: unknown[]) { callbacks.push(args[3] as Board); }
    abort() {}
    async run() { return ''; }
  }
}));
type Board = { getSharedBoard(): string };
const callbacks: Board[] = [];

it('uses the next minute even if the current run began late in the minute', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'hh-cron-'));
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date(2026, 0, 2, 10, 59, 47));
    const manager = new AutomationManager(
      path.join(dir, 'tasks.json'),
      () => ({ endpoints: [{ enabled: true, id: 'ep', models: [] }] } as unknown as HarnessConfig),
      () => ({ getData: () => ({ projects: [] }), saveConversation: vi.fn() } as never),
      {} as never, {} as never, () => undefined, vi.fn(), vi.fn(), vi.fn()
    );
    manager.save({ id: 'task', status: 'active', endpointId: 'ep', model: 'mock',
      scheduleKind: 'cron', cronExpression: '* * * * *', prompt: 'demo' } as AutomationTask);
    expect((await manager.runNow('task')).ok).toBe(true);
    expect(manager.list()[0].nextRunAt).toBe(+new Date(2026, 0, 2, 11, 0));
  } finally {
    vi.useRealTimers();
    rmSync(dir, { recursive: true, force: true });
  }
});

it('binds a draft runner to its own board when the conversation is created', () => {
  const manager = new SessionManager(vi.fn(), {} as never, {} as never, vi.fn());
  const descriptor = { id: 'lead' } as PaneDescriptor;
  manager.syncPaneDescriptor(descriptor, null);
  manager.setSharedBoard('first', 'A');
  manager.syncPaneDescriptor(descriptor, 'A');
  const runner = callbacks.at(-1)!;
  manager.setSharedBoard('second', 'B');
  manager.setSharedBoard('draft', null);
  expect(runner.getSharedBoard()).toBe('first');
  expect(manager.getSharedBoard('C')).toBe('');
});

const schedule = (patch: Partial<AutomationTask>) =>
  ({ status: 'active', scheduleKind: 'cron', ...patch } as AutomationTask);

it.each(['daily', 'weekdays', 'weekly'] as const)('keeps 00:00 in %s, including the final seconds before midnight', scheduleKind => {
  const from = +new Date(2026, 0, 1, 23, 59, 57);
  expect(computeNextRunAt(schedule({ scheduleKind, dayOfWeek: 5, timeOfDay: '00:00' }), from))
    .toBe(+new Date(2026, 0, 2, 0, 0));
});

it('finds monthly, yearly, leap-day and stepped weekday schedules', () => {
  const from = +new Date(2026, 0, 2, 10, 1);
  const next = (cronExpression: string) => computeNextRunAt(schedule({ cronExpression }), from);
  expect(next('0 9 1 * *')).toBe(+new Date(2026, 1, 1, 9));
  expect(next('0 0 1 1 *')).toBe(+new Date(2027, 0, 1));
  expect(next('30 0 29 2 *')).toBe(+new Date(2028, 1, 29, 0, 30));
  expect(next('*/15 9-17 * * 1-5')).toBe(+new Date(2026, 0, 2, 10, 15));
  expect(next('0 9 * * 7')).toBe(+new Date(2026, 0, 4, 9));
});

it.each(['', 'bad', '0 0 31 2 *', '*/0 1 * * *', '60 * * * *', '0 9 * * 1,8'])(
  'never assigns a fallback time to invalid Cron %s', cronExpression => {
    expect(computeNextRunAt(schedule({ cronExpression }))).toBeUndefined();
  }
);

it('repairs old saved times at startup and rejects invalid edits without mutating tasks', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'hh-load-'));
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date(2026, 0, 2, 10));
    const file = path.join(dir, 'tasks.json');
    const nextRunAt = +new Date(2026, 0, 2, 11);
    writeFileSync(file, JSON.stringify([
      schedule({ id: 'monthly', cronExpression: '0 9 1 * *', nextRunAt }),
      schedule({ id: 'midnight', scheduleKind: 'daily', timeOfDay: '00:30', nextRunAt: +new Date(2026, 0, 3, 9, 30) }),
      schedule({ id: 'invalid', cronExpression: 'bad', nextRunAt }),
      schedule({ id: 'missed', cronExpression: '0 9 * * *', nextRunAt: +new Date(2026, 0, 2, 9) })
    ]));
    const manager = new AutomationManager(file, vi.fn(), vi.fn(), {} as never, {} as never,
      () => undefined, vi.fn(), vi.fn(), vi.fn());
    expect(() => manager.save(schedule({ id: 'monthly', cronExpression: 'bad' }))).toThrow(/Cron/);
    const next = (id: string) => manager.list().find(t => t.id === id)?.nextRunAt;
    expect(next('monthly')).toBe(+new Date(2026, 1, 1, 9));
    expect(next('midnight')).toBe(+new Date(2026, 0, 3, 0, 30));
    expect(next('invalid')).toBeUndefined();
    expect(next('missed')).toBe(+new Date(2026, 0, 2, 9));
  } finally {
    vi.useRealTimers();
    rmSync(dir, { recursive: true, force: true });
  }
});

it('marks an interrupted occurrence as failed without automatically replaying it',async({onTestFinished})=>{
  const root=mkdtempSync(path.join(os.tmpdir(),'hh-recover-'));
  onTestFinished(()=>rmSync(root,{recursive:true,force:true}));
  const file=path.join(root,'jobs.json');
  const now=Date.now();
  const entry=schedule({id:'job',cronExpression:'* * * * *',nextRunAt:now-60000,
    projectId:'missing',runHistory:[{id:'old',startedAt:now-62000,status:'running'}]});
  writeFileSync(file,JSON.stringify([entry]));
  const manager=new AutomationManager(file,()=>({} as HarnessConfig),
    ()=>({getData:()=>({projects:[]})} as never),{} as never,{} as never,
    ()=>undefined,vi.fn(),vi.fn(),vi.fn());
  const job=manager.list()[0];
  expect(job.runHistory[0]).toMatchObject({status:'error',error:expect.stringContaining('中断')});
  expect(job.nextRunAt).toBeGreaterThan(now);
  expect(await manager.runNow('job')).toMatchObject({ok:false,error:expect.stringContaining('项目')});
  expect(job.runHistory).toHaveLength(1);
});
