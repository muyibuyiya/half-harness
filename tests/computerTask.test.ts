import { afterEach, expect, it, vi } from 'vitest';
import { ComputerTaskBroker } from '../electron/core/computerTask';
afterEach(() => { vi.useRealTimers(); });

it('accepts one desktop proposal, rejects concurrent or stale calls, clears on cancellation', async () => {
  const broker = new ComputerTaskBroker();
  const cancel = new AbortController();
  const send = (goal: unknown) => broker.propose('c','pane',goal,cancel.signal);
  expect(await send('test')).toMatchObject({status:'blocked'});
  const present = vi.fn(() => true);
  const dismiss = vi.fn();
  broker.host = { present, dismiss };
  for (const goal of [null, '', 'x'.repeat(301), 'foo\nbar', 'foo\u202ebar']) {
    expect(await send(goal)).toMatchObject({status:'blocked'});
  }
  const result = send('test');
  broker.finish('other', 'issued');
  expect(await send('test')).toMatchObject({status:'blocked'});
  expect(present).toHaveBeenCalledOnce();
  cancel.abort();
  expect(await result).toMatchObject({status:'cancelled'});
  expect(dismiss).toHaveBeenCalledOnce();
  expect(await send('test')).toMatchObject({status:'blocked'});
});

it('expires without authorizing and ignores an earlier dismissal', async () => {
  vi.useFakeTimers();
  const broker = new ComputerTaskBroker();
  let id = '';
  broker.host = { present: p => { id = p.id; return true; }, dismiss: vi.fn() };
  const send = () => broker.propose('c','pane','test', new AbortController().signal);
  const result = send();
  const old = id;
  await vi.advanceTimersByTimeAsync(120000);
  expect(await result).toMatchObject({status:'cancelled'});
  const next = send();
  broker.finish(old, 'issued');
  broker.finish(id, 'uncertain');
  expect(await next).toMatchObject({status:'uncertain'});
});

it('limits reservations across window changes and reports ambiguous interruption', async () => {
  const broker = new ComputerTaskBroker();
  let id = '';
  broker.host = { present: p => { id = p.id; return true; }, dismiss: vi.fn() };
  const send = () => broker.propose('c','pane','test',new AbortController().signal);
  const result = send();
  expect(broker.reserve('other', 1)).toBeUndefined();
  const first = broker.reserve(id, 3)!;
  expect(broker.reserve(id, 1)).toBeUndefined();
  first('issued');
  first('issued');
  broker.reserve(id, 3)!('issued');
  expect(broker.reserve(id, 3)).toBeUndefined();
  broker.reserve(id, 2)!('cancelled');
  expect(broker.reserve(id, 1)).toBeUndefined();
  broker.cancel();
  expect(await result).toEqual({status:'issued',reason:'cancelled',reservedSteps:8,issuedBatches:2});
  const interrupted = send();
  const late = broker.reserve(id, 1)!;
  broker.cancel();
  late('issued');
  expect(await interrupted).toMatchObject({status:'uncertain', issuedBatches:0});
});
