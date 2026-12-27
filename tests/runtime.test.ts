import { afterEach, expect, it, vi } from 'vitest';
import { build } from 'esbuild';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { TaskBoard } from '../electron/core/taskBoard';
import { Scheduler } from '../electron/core/scheduler';
import { InferenceRun, RuntimeHost, RuntimeInterrupted } from '../electron/core/runtimeHost';
import { closeAction, exitAction } from '../electron/core/runtimeLifecycle';
import { RuntimeLedger } from '../electron/core/runtimeLedger';
import type { TurnOptions } from '../electron/core/runtimeProtocol';

it('distinguishes tray, cancelable exit and protected workspace writes', () => {
  const tray = { minimizeToTray: true };
  expect(closeAction(tray, true, false)).toBe('ask');
  expect(closeAction({ ...tray, askBeforeBackground: false }, true, false)).toBe('hide');
  expect(closeAction({ minimizeToTray: false, askBeforeBackground: false }, true, false)).toBe(
    'requestQuit'
  );
  expect(closeAction(tray, false, false)).toBe('hide');
  expect(closeAction(tray, true, true)).toBe('close');
  expect(exitAction(true, true)).toBe('wait');
  expect(exitAction(false, true)).toBe('confirm');
  expect(exitAction(false, false)).toBe('exit');
});
const temp: string[] = [];
function folder() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'hh-runtime-'));
  temp.push(root);
  return root;
}
afterEach(() => {
  for (const root of temp.splice(0)) rmSync(root, { recursive: true, force: true, maxRetries: 3 });
});
it('cancels a waiting request without starting it and promotes old work', async () => {
  let now = 0;
  const s = new Scheduler(() => now);
  s.configure({ agents: 1 });
  const release = await s.acquire({ type: 'agent' });
  const abort = new AbortController();
  const started = vi.fn();
  const cancelled = s.withSlot({ type: 'agent' }, abort.signal, async () => started());
  abort.abort();
  await expect(cancelled).rejects.toThrow();
  expect(started).not.toHaveBeenCalled();
  const order: string[] = [];
  const run = (name: string, p: number) =>
    s.withSlot(
      { type: 'agent' },
      undefined,
      async () => {
        order.push(name);
      },
      p
    );
  const old = run('old', 3);
  now += 95000;
  const recent = run('recent', 2);
  const human = run('human', 0);
  release();
  await Promise.all([old, recent, human]);
  expect(order).toEqual(['old', 'human', 'recent']);
  expect(s.size).toBe(0);
});
it('limits simultaneous work and does not leak permits on errors', async () => {
  const s = new Scheduler();
  s.configure({ agents: 6, workers: 2, automation: 1, endpoint: 2, shell: 3 });
  const counts = new Map<string, number>(),
    peaks = new Map<string, number>();
  const enter = (key: string) => {
    const n = (counts.get(key) ?? 0) + 1;
    counts.set(key, n);
    peaks.set(key, Math.max(n, peaks.get(key) ?? 0));
  };
  const leave = (key: string) => counts.set(key, counts.get(key)! - 1);
  const jobs = Array.from({ length: 120 }, (_, i) =>
    s.withSlot(
      { type: 'agent', group: i % 2 ? 'team' : undefined, automation: i % 4 === 0 },
      undefined,
      async () => {
        const keys = ['agents', ...(i % 2 ? ['team'] : []), ...(i % 4 === 0 ? ['auto'] : [])];
        keys.forEach(enter);
        try {
          await s.withSlot({ type: 'endpoint', id: 'e' }, undefined, async () => {
            enter('api');
            await new Promise((r) => setTimeout(r, 1));
            leave('api');
          });
          await s.withSlot({ type: 'shell' }, undefined, async () => {
            enter('shell');
            await new Promise((r) => setTimeout(r, 2));
            leave('shell');
          });
          if (i % 10 === 0) throw Error('test');
        } finally {
          keys.forEach(leave);
        }
      }
    )
  );
  const results = await Promise.allSettled(jobs);
  expect(results.filter((r) => r.status === 'rejected')).toHaveLength(12);
  expect(peaks.get('agents')).toBe(6);
  expect(peaks.get('auto')).toBe(1);
  expect(peaks.get('team')).toBe(2);
  expect(peaks.get('api')).toBe(2);
  expect(peaks.get('shell')).toBeLessThanOrEqual(3);
  expect(s.size).toBe(0);
});
it('accounts for background commands and rejects saturation without deadlocking', async () => {
  const s = new Scheduler();
  s.configure({ shell: 1 });
  const stop = await s.acquire({ type: 'shell', background: true });
  await expect(s.acquire({ type: 'shell' })).rejects.toThrow('Shell');
  stop();
  const release = await s.acquire({ type: 'shell' });
  await expect(s.acquire({ type: 'shell', background: true })).rejects.toThrow('Shell');
  release();
  expect(s.size).toBe(0);
});
it('retains only recovery metadata and scopes dismissal by project and conversation', () => {
  const dir = folder(),
    ledger = new RuntimeLedger(),
    id = randomUUID();
  ledger.configure(dir);
  ledger.begin(id, {
    paneId: 'a',
    handle: 'dev',
    endpointId: 'e',
    protocol: 'openai-chat',
    model: 'test',
    reasoningEffort: 'off',
    approvalMode: 'ask',
    promptProfileId: 'engineering',
    role: 'standard',
    relayDepth: 0,
    conversationId: 'c',
    projectId: 'p'
  });
  ledger.event(id, {
    type: 'tool_start',
    paneId: 'a',
    messageId: 'm',
    toolCall: {
      id: 't',
      name: 'run_command',
      args: { command: 'private' },
      startedAt: 1,
      status: 'running',
      risk: 'exec'
    }
  });
  expect(readFileSync(path.join(dir, id + '.json'), 'utf8')).not.toContain('private');
  const restarted = new RuntimeLedger();
  restarted.configure(dir);
  expect(restarted.list('c', 'wrong', id)).toEqual([]);
  expect(restarted.list('other', 'p', id)).toEqual([]);
  expect(restarted.list('c', 'p')[0].pending).toEqual(['run_command']);
  restarted.list('c', 'p', id);
  expect(readdirSync(dir)).toEqual([]);
});
it('scopes the recovery hint to one attempt and preserves the original task and approval ceiling', () => {
  const board = new TaskBoard(undefined, 'demo', () => {});
  const target = { id: 'pane', handle: 'build', model: 'demo' };
  const id = board.create(
    { assignee: 'build', title: 'Build', workspaceId: 'tree' },
    target,
    'project',
    'ask',
    0
  );
  board.start(id, 'demo');
  board.finish(id, { error: 'interrupted' });
  board.action({ type: 'retry', id }, target, undefined, undefined, {
    pending: ['run_command'],
    completed: 2,
    files: ['a.ts']
  });
  expect(board.prompt(board.list()[0])).toContain('run_command');
  board.start(id, 'demo');
  expect(board.list()[0]).toMatchObject({ workspaceId: 'tree', ceiling: 'ask', title: 'Build' });
  expect(board.prompt(board.list()[0])).not.toContain('run_command');
});
it('runs real child inference, exchanges tool results, handles cancellation and restarts after a crash', async ({
  onTestFinished
}) => {
  const file = path.join(folder(), 'runtime.cjs');
  await build({
    entryPoints: ['electron/runtime.ts'],
    platform: 'node',
    bundle: true,
    format: 'cjs',
    outfile: file,
    define: { __APP_VERSION__: '"test"' }
  });
  const host = new RuntimeHost();
  host.configure(file);
  const requests: string[] = [];
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    requests.push(body);
    if (body.includes('stall')) return;
    const delta = body.includes('tool-result')
      ? { content: 'finished' }
      : {
          tool_calls: [
            { index: 0, id: 'call1', type: 'function', function: { name: 'read_file', arguments: '{}' } }
          ]
        };
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.end('data: ' + JSON.stringify({ choices: [{ delta }] }) + '\n\ndata: [DONE]\n\n');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  onTestFinished(() => {
    host.stop();
    server.closeAllConnections();
    server.close();
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw Error('No port');
  const text = vi.fn();
  const opts: TurnOptions = {
    endpoint: {
      id: 'e',
      protocol: 'openai-chat',
      apiKey: 'test',
      name: 'demo',
      baseUrl: 'http://127.0.0.1:' + address.port,
      enabled: true,
      models: [],
      maxTokens: 256
    },
    model: 'demo',
    tools: [],
    systemPrompt: 'test',
    messages: [{ role: 'user', content: 'hello' }],
    reasoningEffort: 'off',
    signal: new AbortController().signal,
    onTextDelta: text
  };
  const lost = vi.fn();
  const run = new InferenceRun(randomUUID(), lost, host);
  const first = await run.turn(opts);
  expect(first.toolCalls[0].name).toBe('read_file');
  opts.messages.push(
    { role: 'assistant', content: '', toolCalls: first.toolCalls },
    { role: 'tool', toolCallId: 'call1', toolName: 'read_file', content: 'tool-result' },
    {role: 'user', content: 'between steps'}
  );
  expect((await run.turn({ ...opts, systemPrompt: 'Task updates: T1 reviewing' })).text).toBe('finished');
  expect(requests[0]).not.toContain('T1 reviewing');
  expect(requests[1]).toContain('T1 reviewing');
  expect(requests[1]).toContain('between steps');
  expect(text).toHaveBeenCalledWith('finished');
  opts.messages.push({role: 'assistant', content: 'finished'}, {role: 'user', content: 'more work'});
  expect((await run.turn(opts)).text).toBe('finished');
  expect(requests[2]).toContain('more work');
  const mismatch = new InferenceRun(randomUUID(), lost, host);
  const clean = { ...opts, messages: opts.messages.slice(0, 1) };
  const tool = await mismatch.turn(clean);
  clean.messages.push({role: 'assistant', content: '', toolCalls: tool.toolCalls},
    {role:'user', content:'not a tool result'});
  await expect(mismatch.turn(clean)).rejects.toThrow('Tool result mismatch');
  mismatch.close();
  run.close();
  const stalled = { ...opts, messages: [{ role: 'user' as const, content: 'stall' }] };
  const abort = new AbortController();
  const cancelRun = new InferenceRun(randomUUID(), lost, host);
  const cancelled = cancelRun.turn({ ...stalled, signal: abort.signal });
  await vi.waitFor(() => expect(requests).toHaveLength(5));
  abort.abort();
  await expect(cancelled).rejects.toThrow();
  const crashRun = new InferenceRun(randomUUID(), lost, host);
  const failed = crashRun.turn(stalled);
  await vi.waitFor(() => expect(requests).toHaveLength(6));
  const pid = host.pid!;
  process.kill(pid);
  await expect(failed).rejects.toBeInstanceOf(RuntimeInterrupted);
  expect(lost).toHaveBeenCalledTimes(1);
  const next = new InferenceRun(randomUUID(), lost, host);
  expect((await next.turn(opts)).text).toBe('finished');
  expect(host.pid).not.toBe(pid);
  expect(requests).toHaveLength(7);
  next.close();
}, 20000);

it('syncs mid-run compacted messages and elevated reasoning max_tokens through the real child runtime', async ({ onTestFinished }) => {
  const dir = folder();
  const entry = path.join(dir, 'runtime.cjs');
  await build({
    entryPoints: ['electron/runtime.ts'],
    outfile: entry,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    external: ['electron']
  });
  const host = new RuntimeHost();
  host.configure(entry);
  const parsedBodies: Array<Record<string, unknown>> = [];
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const json = JSON.parse(body) as Record<string, unknown>;
    parsedBodies.push(json);
    const msgs = Array.isArray(json.messages) ? json.messages : [];
    const hasCompacted = JSON.stringify(msgs).includes('[Auto-Compacted Earlier Context');
    const delta = hasCompacted
      ? { content: 'compacted-ok' }
      : {
          tool_calls: [
            { index: 0, id: 'c1', type: 'function', function: { name: 'read_file', arguments: '{}' } }
          ]
        };
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.end('data: ' + JSON.stringify({ choices: [{ delta }] }) + '\n\ndata: [DONE]\n\n');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  onTestFinished(() => {
    host.stop();
    server.closeAllConnections();
    server.close();
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw Error('No port');
  const lost = vi.fn();
  const run = new InferenceRun(randomUUID(), lost, host);
  const baseOpts: TurnOptions = {
    endpoint: {
      id: 'e',
      protocol: 'openai-chat',
      apiKey: 'test',
      name: 'demo',
      baseUrl: 'http://127.0.0.1:' + address.port,
      enabled: true,
      models: [],
      maxTokens: 8192
    },
    model: 'deepseek-flash',
    tools: [],
    systemPrompt: 'test',
    messages: [{ role: 'user', content: 'start long task' }],
    reasoningEffort: 'high',
    signal: new AbortController().signal,
    onTextDelta: vi.fn()
  };

  // Step 0: verify max_tokens elevated >= 16384 for high effort + stream_options included
  const step0 = await run.turn({ ...baseOpts, maxSteps: 500 });
  expect(step0.toolCalls[0].id).toBe('c1');
  expect(parsedBodies[0].max_tokens).toBeGreaterThanOrEqual(16384);
  expect(parsedBodies[0].stream_options).toEqual({ include_usage: true });

  // Simulate mid-run Stage 2 compaction shrinking workingMessages dramatically
  const compactedMessages = [
    { role: 'user' as const, content: '[Auto-Compacted Earlier Context (20 messages)]\nSummary' },
    { role: 'assistant' as const, content: '', toolCalls: step0.toolCalls },
    { role: 'tool' as const, toolCallId: 'c1', toolName: 'read_file', content: 'ok' }
  ];
  const step1 = await run.turn({
    ...baseOpts,
    messages: compactedMessages,
    replaceMessages: true,
    maxSteps: 500
  });
  expect(step1.text).toBe('compacted-ok');
  expect(JSON.stringify(parsedBodies[1].messages)).toContain('[Auto-Compacted Earlier Context');
  expect(JSON.stringify(parsedBodies[1].messages)).not.toContain('start long task');
  run.close();
}, 20000);
