import type { JoinRequest } from '../shared/team';
import { WorkspaceStore } from '../electron/core/store';
import { buildPortableConfigExport, mergeImportedConfig } from '../electron/core/diagnostics';
import { shareText, invitationText, allowedModel, validWorkerPool } from '../shared/team';
import type { ConversationRecord } from '../shared/types';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PluginRuntime } from '../electron/core/pluginRuntime';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { availableModels } from '../electron/core/agentInspection';
import { scheduler } from '../electron/core/scheduler';
import { SessionManager } from '../electron/core/sessionManager';
import { McpManager } from '../electron/core/mcp';
import { SnapshotStore } from '../electron/core/snapshots';
import { toolRegistry } from '../electron/core/toolRegistry';
import type { TaskSpec, AgentEvent, HarnessConfig, PaneDescriptor } from '../shared/types';

const turn = vi.hoisted(() => vi.fn());
vi.mock('../electron/core/providers', () => ({ runProviderTurn: turn }));
const finish = { text: 'ok', toolCalls: [] };
const call = (name: string, args: Record<string, unknown> = {}) => ({
  text: '',
  toolCalls: [{ id: 'tool-1', name, args }]
});

function createGate() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function setup(workspaceDir = '') {
  const events: AgentEvent[] = [];
  const config = {
    endpoints: [
      { id: 'e', enabled: true, protocol: 'openai-chat', models: [{ id: 'm', enabled: true }] }
    ],
    promptProfiles: [],
    defaultScratchDir: process.cwd(),
    workspaceDir: '',
    orchestrator: { enabled: true, workerApprovalMode: 'ask' },
    ensemble: { busEnabled: true, maxAutoRelayHops: 4 },
    permissions: { allowCommandPrefixes: [], denyCommandPatterns: [] }
  } as unknown as HarnessConfig;
  const project = { id: 'lumen' };
  const manager = new SessionManager(
    () => config,
    new McpManager(),
    new SnapshotStore(),
    (e) => events.push(e),
    undefined,
    undefined,
    (id) => ({ projectId: project.id, projectName: 'Lumen', workspaceDir, conversationId: id ?? null })
  );
  const pane: PaneDescriptor = {
    id: 'p',
    handle: 'lead',
    title: 'Lead',
    role: 'orchestrator',
    approvalMode: 'read-only',
    running: false,
    promptProfileId: 'engineering',
    model: 'm',
    endpointId: 'e',
    protocol: 'openai-chat',
    reasoningEffort: 'off'
  };
  const run = () => manager.runPane('p', pane, [{ role: 'user', content: 'start' }], 0, 'msg', 'c');
  const forward = (content: string) =>
    manager.humanForward({ fromHandle: 'peer', targetPaneId: 'p', content, autoRun: true });
  turn.mockResolvedValue(finish);
  return { manager, run, events, pane, forward, config, project };
}

afterEach(() => {
  turn.mockReset();
  toolRegistry.unregisterByPlugin('lifecycle-test');
});

describe('user decisions', () => {
  const questions = [{prompt:'Color?',options:['blue','purple'],recommended:0},
    {prompt:'Parts?',options:['1','2'],multiple:true},{prompt:'Name?'}];
  it.each([true,false])('resumes the same run after one validated answer, wait=%s', async wait => {
    const {run,manager,events} = setup();
    turn.mockResolvedValueOnce(call('ask_user',{questions,wait}));
    const done = run();
    await vi.waitFor(() => expect(events.some(e=>e.type==='questions')).toBe(true));
    expect(turn).toHaveBeenCalledTimes(wait ? 1 : 2);
    expect(scheduler.size).toBe(0);
    const event = events.find(e=>e.type==='questions')!;
    const input = {run:event.stamp!.runId,cid:'c',id:event.questions[0].id, remote:true,
      answers:[{choices:[1],text:''},{choices:[0,1],text:''},{choices:[],text:'sunset'}],note:'note'};
    expect(manager.answerQuestions('p',{...input,run:'old'})).toBe(false);
    expect(manager.answerQuestions('p',{...input,answers:[]})).toBe(false);
    expect(manager.answerQuestions('p',{...input,answers:[{choices:[0,1],text:''},...input.answers.slice(1)]})).toBe(false);
    expect(manager.answerQuestions('p',input)).toBe(true);
    expect(manager.answerQuestions('p',input)).toBe(false);
    await done;
    expect(events.filter(e=>e.type==='run_start')).toHaveLength(1);
    expect(events.filter(e=>e.type==='questions').at(-1)?.questions).toEqual([]);
    expect(events.find(e=>e.type==='instructions_applied')?.items[0].id).toMatch(/^remote-answer-/);
    expect(turn.mock.calls.at(-1)![0].messages.find((m:{role:string;content:string})=>
      m.role==='user' && m.content.includes('purple') && m.content.includes('sunset') && m.content.includes('note'))).toBeTruthy();
  });
  it('limits permissions after remote answers and refuses to resume after a project switch', async () => {
    for (const moved of [false, true]) {
      turn.mockReset();
      const {run,manager,events,pane,project} = setup();
      pane.approvalMode = 'unrestricted';
      turn.mockResolvedValueOnce(call('ask_user',{questions:[{prompt:'Which layout?'}]}))
        .mockResolvedValueOnce(call('get_capabilities'));
      const done = run();
      await vi.waitFor(() => expect(events.some(e => e.type==='questions')).toBe(true));
      const event = events.find(e => e.type==='questions')!;
      if (moved) project.id = 'other';
      expect(manager.answerQuestions('p',{cid:'c',id:event.questions[0].id,run:event.stamp!.runId,
        answers:[{choices:[],text:'compact'}],remote:true})).toBe(true);
      await done;
      if (moved) {
        expect(turn).toHaveBeenCalledOnce();
        expect(events.find(e=>e.type==='run_end')?.error).toMatch(/工作区/);
      } else {
        const report = JSON.parse(turn.mock.calls[2][0].messages.at(-2).content);
        expect(report.approvalMode).toBe('ask');
        expect(report.delegationLimit).toBe('ask');
        expect(pane.approvalMode).toBe('unrestricted');
      }
    }
  });
  it('cancels a pending question without choosing the recommendation', async () => {
    const {run,manager,events} = setup();
    turn.mockResolvedValueOnce(call('ask_user',{questions}));
    const done = run();
    await vi.waitFor(() => expect(events.some(e=>e.type==='questions')).toBe(true));
    manager.abortPane('p');
    await done;
    expect(turn).toHaveBeenCalledOnce();
    expect(events.filter(e=>e.type==='questions').at(-1)?.questions).toEqual([]);
    expect(events.at(-1)).toMatchObject({type:'run_end',aborted:true});
  });
});

describe('in-flight instructions', () => {
  it.each([true, false])('preserves the current turn and applies pending instructions after tools=%s', async tools => {
    const { run, events, manager } = setup();
    const gate = createGate();
    turn.mockImplementationOnce(async () => {
      await gate.promise;
      return tools ? call('get_capabilities') : finish;
    });
    const done = run();
    await vi.waitFor(() => expect(turn).toHaveBeenCalledOnce());
    const start = events.find(e => e.type === 'run_start')!;
    const input = { cid:'c', run:start.runId, id:'a', text:'first' };
    expect(manager.instructPane('other', input)).toBe(false);
    expect(manager.instructPane('p', {...input, cid:'other'})).toBe(false);
    expect(manager.instructPane('p', {...input, run:'old'})).toBe(false);
    expect(manager.instructPane('p', input)).toBe(true);
    expect(manager.instructPane('p', input)).toBe(false);
    expect(manager.instructPane('p', {...input, id:'x', text:'ignored'})).toBe(true);
    expect(manager.instructPane('p', {...input, id:'x', text:undefined})).toBe(true);
    expect(manager.instructPane('p', {...input, id:'b', text:'second'})).toBe(true);
    gate.resolve();
    await done;
    expect(turn).toHaveBeenCalledTimes(2);
    const messages = turn.mock.calls[1][0].messages;
    expect(messages.slice(-3,-1)).toMatchObject([{role:'user',content:'first'}, {role:'user',content:'second'}]);
    expect(messages.at(-4).role).toBe(tools ? 'tool' : 'assistant');
    expect(events.filter(e => e.type === 'run_start')).toHaveLength(1);
    const applied = events.find(e => e.type === 'instructions_applied')!;
    expect(applied).toMatchObject({previousId:start.messageId, items:[{id:'a',instructionFor:'msg'},{id:'b'}]});
    expect(events.filter(e => e.type === 'run_end')).toMatchObject([{runId:start.runId,
      messageId:applied.messageId,aborted:false,usage:{steps:2}}]);
    expect(manager.instructPane('p', input)).toBe(false);
  });
  it('limits remote instructions to ask even on an unrestricted desktop run', async () => {
    const { run, events, manager, pane } = setup();
    pane.approvalMode = 'unrestricted';
    turn.mockImplementationOnce(async () => {
      const start = events.find(e => e.type === 'run_start')!;
      expect(manager.instructPane('p', {cid:'c', run:start.runId, id:'remote-phone-1', text:'check'})).toBe(true);
      return finish;
    }).mockResolvedValueOnce(call('get_capabilities'));
    await run();
    const report = JSON.parse(turn.mock.calls[2][0].messages.at(-2).content);
    expect(report.workerApprovalCeiling).toBe('ask');
    expect(report.approvalMode).toBe('ask');
    expect(report.delegationLimit).toBe('ask');
    expect(report.tools).toBeDefined();
    expect(pane.approvalMode).toBe('unrestricted');
  });
});

describe('read-only agent inspection', () => {
  const result = () => JSON.parse(turn.mock.calls.at(-1)![0].messages.at(-2).content);

  it.each(['standard', 'plan', 'paused', 'limit', 'ready'])(
    'reports live delegation restrictions for %s',
    async (mode) => {
      const { run, pane, config } = setup();
      if (mode === 'standard') pane.role = 'standard';
      if (mode === 'plan') pane.executionMode = 'plan';
      if (mode === 'paused') config.ensemble.busEnabled = false;
      if (mode === 'limit') config.ensemble.maxAutoRelayHops = 0;
      turn.mockResolvedValueOnce(call('get_capabilities'));
      await run();
      const report = result();
      const reasons: Record<string, string> = {
        standard: 'not_orchestrator',
        plan: 'plan_mode',
        paused: 'relay_paused',
        limit: 'hop_limit'
      };
      expect(report.capabilities.create_task).toEqual({
        available: mode === 'ready',
        reason: reasons[mode] ?? null
      });
      expect(report.tools.includes('list_available_models')).toBe(mode !== 'standard');
      expect(report.capabilities.run_command).toBe('blocked');
      expect(report.workerApprovalCeiling).toBe('read-only');
      expect(report.limits.maxPanes).toBe(4);
    }
  );

  it('exposes only enabled model metadata and marks the real worker endpoint', async () => {
    const { config, run } = setup();
    const ep = config.endpoints[0];
    Object.assign(ep, { name: 'secret alias', apiKey: 'secret key', baseUrl: 'https://secret' });
    ep.models.push({ ...ep.models[0], id: 'secret model', enabled: false });
    config.endpoints.push({ ...ep, id: 'w' }, { ...ep, id: 'hidden', enabled: false });
    config.orchestrator.workerEndpointId = 'w';
    expect(availableModels(config, 0).total).toBe(0);
    config.ensemble.workerPool = [
      { endpointId: 'e', model: 'm' },
      { endpointId: 'w', model: 'm' }
    ];
    turn.mockResolvedValueOnce(call('list_available_models'));
    await run();
    const report = result();
    expect(JSON.stringify(report)).not.toContain('secret');
    expect(report.models).toMatchObject([
      { id: 'm', onWorkerEndpoint: false },
      { id: 'm', onWorkerEndpoint: true }
    ]);
    ep.models = Array.from({ length: 25 }, (_, i) => ({ ...ep.models[0], id: String(i) }));
    config.ensemble.workerPool.push(...ep.models.map((m) => ({ endpointId: ep.id, model: m.id })));
    expect(availableModels(config, 0).nextOffset).toBe(20);
    expect(availableModels(config, 20).models).toHaveLength(6);
  });

  it('labels the fallback window and missing usage without inventing provider counts', async () => {
    const { run } = setup();
    turn.mockResolvedValueOnce(call('get_context_usage'));
    await run();
    expect(result()).toMatchObject({
      windowSource: 'fallback',
      contextWindow: 200000,
      reportedRunTokens: null
    });
  });

  it('keeps cumulative provider usage separate from estimated context', async () => {
    const { run, config } = setup();
    config.endpoints[0].models[0].contextWindow = 32000;
    turn.mockResolvedValueOnce({
      ...call('get_context_usage'),
      usage: { inputTokens: 123, outputTokens: 7 }
    });
    await run();
    const report = result();
    expect(report).toMatchObject({
      contextWindow: 32000,
      windowSource: 'configured',
      reportedRunTokens: { inputTokens: 123, outputTokens: 7 }
    });
    expect(report.estimatedTokens + report.estimatedRemainingTokens).toBe(32000);
    expect(report.breakdown.systemTokens).toBeGreaterThan(0);
    expect(report.breakdown.toolTokens).toBeGreaterThan(0);
    expect(JSON.stringify(report)).not.toContain('start');
  });
});

it('interrupts only the confirmed conversation and turn, then runs the selected prompt', async () => {
  const { run, manager, events, pane } = setup();
  const gate = createGate();
  turn.mockImplementationOnce(async () => {
    await gate.promise;
    return finish;
  });
  const active = run();
  await vi.waitFor(() => expect(turn).toHaveBeenCalledTimes(1));
  const id = events.find((e) => e.type === 'run_start')!.runId;
  expect(manager.interruptForPrompt('p', 'other', id)).toBe(false);
  expect(manager.interruptForPrompt('p', 'c', 'old')).toBe(false);
  expect(turn.mock.calls[0][0].signal.aborted).toBe(false);
  expect(manager.interruptForPrompt('p', 'c', id)).toBe(true);
  expect(turn.mock.calls[0][0].signal.aborted).toBe(true);
  const next = manager.runPane('p', pane, [{ role: 'user', content: 'now' }], 0, 'queued', 'c');
  gate.resolve();
  await Promise.all([active, next]);
  expect(turn).toHaveBeenCalledTimes(2);
  expect(events.filter((e) => e.type === 'run_end')).toMatchObject([
    { runId: id, aborted: true },
    { paneId: 'p', aborted: false }
  ]);
});

describe('ensemble recommendations', () => {
  const proposal = () =>
    call('propose_ensemble', {
      template: 'development_review',
      reason: 'Independent review',
      workers: ['implement', 'verify']
    });
  function single() {
    const state = setup();
    state.pane.role = 'standard';
    const conv = {
      id: 'c',
      projectId: 'lumen',
      panes: [{ ...state.pane, messages: [] }],
      createdAt: 0,
      updatedAt: 0,
      sharedBoard: '',
      title: 'demo'
    };
    state.manager.configureSuggestions({ conversation: () => conv, presets: () => [] });
    return state;
  }
  it('lets an ordinary pane suggest mid-run once without creating or running workers', async () => {
    const { manager, run, events } = single();
    turn
      .mockResolvedValueOnce(call('get_capabilities'))
      .mockResolvedValueOnce(proposal())
      .mockResolvedValueOnce(proposal());
    await run();
    expect(
      turn.mock.calls[0][0].tools.some((t: { name: string }) => t.name === 'propose_ensemble')
    ).toBe(true);
    expect(turn.mock.calls[0][0].tools.some((t: { name: string }) => t.name === 'spawn_pane')).toBe(
      false
    );
    expect(events.filter((e) => e.type === 'tool_update' && e.toolCall.ensembleSuggestion)).toHaveLength(
      1
    );
    expect(manager.listPanes('c')).toHaveLength(1);
    expect(turn).toHaveBeenCalledTimes(4);
  });
  it('does not let a lead use a proposal as permission to spawn in the same run', async () => {
    const { manager, pane, run, events } = single();
    pane.role = 'orchestrator';
    turn
      .mockResolvedValueOnce(proposal())
      .mockResolvedValueOnce(call('spawn_pane', { handle: 'worker', title: 'Worker' }));
    await run();
    expect(
      events.some((e) => e.type === 'tool_update' && e.toolCall.result?.includes('does not authorize'))
    ).toBe(true);
    expect(manager.listPanes('c')).toHaveLength(1);
  });
  it.each(['off', 'during', 'review', 'existing', 'live'])('respects %s restrictions', async (mode) => {
    const { manager, run, events, pane, config } = single();
    if (mode === 'off') config.ensemble.suggestions = 'off';
    if (mode === 'existing') manager.syncPaneDescriptor({ ...pane, id: 'w', handle: 'worker' }, 'c');
    if (mode === 'review') config.ensemble.suggestReview = false;
    if (mode === 'during') {
      config.ensemble.suggestDuringWork = false;
      turn.mockResolvedValueOnce(call('get_capabilities'));
    }
    if (mode === 'live')
      turn.mockImplementationOnce(async () => {
        config.ensemble.suggestions = 'off';
        return proposal();
      });
    else if (!['off', 'existing'].includes(mode)) turn.mockResolvedValueOnce(proposal());
    await run();
    expect(events.filter((e) => e.type === 'tool_update' && e.toolCall.ensembleSuggestion)).toHaveLength(
      0
    );
    if (['off', 'existing'].includes(mode))
      expect(
        turn.mock.calls[0][0].tools.some((t: { name: string }) => t.name === 'propose_ensemble')
      ).toBe(false);
  });
});

describe('confirmed invitations', () => {
  function prepare(root = '') {
    const state = setup(root);
    const { manager, config, pane } = state;
    pane.role = 'standard';
    config.promptProfiles = [
      {
        id: 'engineering',
        name: 'Test',
        description: '',
        includeWorkspaceRules: false,
        includeCorePrinciples: false,
        includeToolGuidelines: false,
        customPrompt: ''
      }
    ];
    config.ensemble.workerPool = [{ endpointId: 'e', model: 'm' }];
    const conv: ConversationRecord = {
      id: 'c',
      projectId: 'lumen',
      title: 'Test',
      sharedBoard: 'board',
      createdAt: 0,
      updatedAt: 0,
      panes: [
        {
          ...pane,
          messages: [
            { id: 'orig', role: 'user', content: 'private', createdAt: 1 },
            {
              id: 'msg',
              role: 'assistant',
              content: 'answer',
              createdAt: 2,
              toolCalls: [
                {
                  id: 'proposal',
                  name: 'propose_ensemble',
                  args: {},
                  risk: 'collab',
                  status: 'done',
                  startedAt: 0,
                  ensembleSuggestion: {
                    template: 'compare',
                    reason: 'review',
                    workers: ['compare', 'review']
                  }
                }
              ]
            }
          ]
        }
      ]
    };
    manager.configureSuggestions({ conversation: () => conv, presets: () => [] });
    manager.syncPaneDescriptor(pane, 'c');
    const req: JoinRequest = {
      source: 'p',
      messageId: 'msg',
      projectId: 'lumen',
      conversationId: 'c',
      send: true,
      promote: true,
      context: 'allowed',
      workers: [
        {
          handle: 'review',
          endpointId: 'e',
          model: 'm',
          task: 'inspect',
          approvalMode: 'read-only',
          promptProfileId: 'engineering'
        }
      ]
    };
    const join = () => manager.joinTeam(req, (c) => Object.assign(conv, c));
    return { ...state, conv, req, join };
  }
  it('preserves the original chat, accepts once and forwards only previewed text', async () => {
    const { join, manager, conv } = prepare();
    const [seat] = await join();
    expect(conv.panes[0].role).toBe('orchestrator');
    expect(conv.panes[0].messages[0].content).toBe('private');
    expect(conv.sharedBoard).toBe('board');
    expect(seat.temporary).toBe(true);
    expect(seat.messages[0].content).toBe(invitationText('inspect', 'allowed'));
    expect(manager.listPanes('c')).toHaveLength(2);
    await expect(join()).rejects.toThrow();
    expect(turn).not.toHaveBeenCalled();
  });
  it('does not create messages when joining in standby and fails closed on revocation', async () => {
    const { join, req, manager, config, events } = prepare();
    req.send = false;
    const [seat] = await join();
    expect(seat.messages).toEqual([]);
    config.ensemble.workerPool = [];
    await manager.runPane(
      seat.id,
      { ...seat, running: false },
      [{ role: 'user', content: 'x' }],
      0,
      'u',
      'c'
    );
    expect(turn).not.toHaveBeenCalled();
    expect(events.find((e) => e.type === 'run_end')).toMatchObject({ error: expect.any(String) });
  });
  it.each(['duplicate', 'revoked', 'privilege', 'project', 'excess', 'stale', 'workspace', 'busy'])(
    'rejects %s before adding a worker',
    async (mode) => {
      const { join, req, manager, config, conv, run } = prepare();
      const w = req.workers[0];
      if (mode === 'duplicate') w.handle = 'Lead';
      if (mode === 'revoked') config.ensemble.workerPool = [];
      if (mode === 'privilege') w.approvalMode = 'ask';
      if (mode === 'project') req.projectId = 'elsewhere';
      if (mode === 'excess') req.workers = [w, w, w, w];
      if (mode === 'stale') conv.panes[0].messages = [];
      if (mode === 'workspace') w.workspaceId = 'missing';
      const active = mode === 'busy' ? run() : undefined;
      await expect(join()).rejects.toThrow();
      await active;
      expect(manager.listPanes('c')).toHaveLength(1);
    }
  );
  it('creates a shared isolated worktree for invited reviewers', async ({ onTestFinished }) => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'hh-team-'));
    onTestFinished(() => rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }));
    const root = path.join(tmp, 'root');
    execFileSync('git', ['init', '-q', root]);
    execFileSync('git', [
      '-C',
      root,
      '-c',
      'user.name=test',
      '-c',
      'user.email=a@b.c',
      'commit',
      '--allow-empty',
      '-qm',
      'init'
    ]);
    const { manager, req, join } = prepare(root);
    manager.configureWorktrees(path.join(tmp, 'trees.json'));
    req.workers[0].workspaceId = 'new-1';
    req.workers.push({ ...req.workers[0], handle: 'test' });
    const seats = await join();
    expect(seats[0].workspaceId).toBeTruthy();
    expect(seats[1].workspaceId).toBe(seats[0].workspaceId);
    expect(manager.terminalDirectory('c', seats[0].workspaceId!)).not.toBe(root);
  }, 15000);
  it('preserves authorized manual compression and blocks a changed recipient while waiting', async () => {
    const { join, manager, config } = prepare();
    const [seat] = await join();
    const history = Array.from({ length: 3 }, () => ({ role: 'user' as const, content: 'demo' }));
    const compact = () => manager.compactPane(seat.id, { ...seat, running: false }, history);
    expect(await compact()).toMatchObject({ ok: true, summaryText: 'ok' });
    scheduler.configure({ endpoint: 1 });
    const release = await scheduler.acquire({ type: 'endpoint', id: 'e' });
    try {
      const queued = compact();
      config.endpoints[0].baseUrl = 'http://127.0.0.1/changed';
      release();
      expect((await queued).ok).toBe(false);
      expect(turn).toHaveBeenCalledTimes(1);
    } finally {
      release();
      scheduler.configure();
    }
  });

  it('revoked or disabled temporary seats cannot compress through another endpoint', async () => {
    const { join, config, manager, events } = prepare();
    const [seat] = await join();
    const d = { ...seat, running: false };
    const history = Array.from({ length: 3 }, () => ({ role: 'user' as const, content: 'private' }));
    const compact = () => manager.compactPane(seat.id, d, history);
    config.endpoints.push({ ...config.endpoints[0], id: 'other' });
    config.defaultEndpointId = 'other';
    config.ensemble.workerPool = [{ endpointId: 'other', model: 'm' }];
    expect((await compact()).ok).toBe(false);
    config.endpoints[0].enabled = false;
    expect((await compact()).ok).toBe(false);
    expect(events.some((e) => e.type === 'compacted')).toBe(false);
    expect(turn).not.toHaveBeenCalled();
  });

  it.each(['agent', 'endpoint'] as const)(
    'rechecks consent after waiting for a %s slot before auto-compaction',
    async (type) => {
      const { join, manager, config, events } = prepare();
      const [seat] = await join();
      config.endpoints[0].models[0].contextWindow = 100;
      scheduler.configure({ agents: 1, endpoint: 1 });
      const release = await scheduler.acquire(type === 'agent' ? { type } : { type, id: 'e' });
      try {
        const history = Array.from({ length: 12 }, () => ({
          role: 'user' as const,
          content: 'demo '.repeat(80)
        }));
        const run = manager.runPane(seat.id, { ...seat, running: false }, history, 0, 'u', 'c');
        await vi.waitFor(() => expect(scheduler.size).toBe(type === 'agent' ? 2 : 3));
        config.ensemble.workerPool = [];
        release();
        await run;
        expect(turn).not.toHaveBeenCalled();
        expect(events.some((e) => e.type === 'compacted')).toBe(false);
        expect(events.find((e) => e.type === 'run_end')).toMatchObject({ error: expect.any(String) });
      } finally {
        release();
        scheduler.configure();
      }
    }
  );

  it('checks manual compression again after waiting for a provider slot', async () => {
    const { join, manager, config } = prepare();
    const [seat] = await join();
    scheduler.configure({ endpoint: 1 });
    const release = await scheduler.acquire({ type: 'endpoint', id: 'e' });
    try {
      const history = Array.from({ length: 3 }, () => ({ role: 'user' as const, content: 'demo' }));
      const result = manager.compactPane(seat.id, { ...seat, running: false }, history);
      config.ensemble.workerPool = [];
      release();
      expect((await result).ok).toBe(false);
      expect(turn).not.toHaveBeenCalled();
    } finally {
      release();
      scheduler.configure();
    }
  });

  it.each([true, false])(
    'uses the approved model for temporary research and preserves regular routing (temporary=%s)',
    async (temporary) => {
      const { join, manager, config, pane } = prepare();
      config.endpoints.push({ ...config.endpoints[0], id: 'other' });
      config.orchestrator.workerEndpointId = 'other';
      config.orchestrator.workerModel = 'other-model';
      const seat = temporary ? (await join())[0] : pane;
      turn.mockResolvedValueOnce(call('research_subagent', { goal: 'review' }));
      await manager.runPane(
        seat.id,
        { ...seat, running: false },
        [{ role: 'user', content: 'demo' }],
        0,
        'u',
        'c'
      );
      expect(turn.mock.calls.map(([opts]) => [opts.endpoint.id, opts.model])).toEqual([
        ['e', 'm'],
        temporary ? ['e', 'm'] : ['other', 'other-model'],
        ['e', 'm']
      ]);
    }
  );

  it('keeps portable settings separate from local worker consent', () => {
    const { config } = prepare();
    Object.assign(config, { browser: {}, mcpServers: [], hooks: {} });
    const bundle = buildPortableConfigExport(config);
    expect(bundle.ensemble).not.toHaveProperty('workerPool');
    const imported = (workerPool: unknown) =>
      mergeImportedConfig(config, { ...bundle, ensemble: { ...bundle.ensemble, workerPool } });
    const grants = config.ensemble.workerPool;
    expect(imported([]).config?.ensemble.workerPool).toEqual(grants);
    config.ensemble.workerPool = [];
    expect(allowedModel(imported(grants).config!, 'e', 'm')).toBe(false);
    for (const bad of [{}, [null], [{ endpointId: 'e', model: ' ' }], ['m']]) {
      expect(validWorkerPool(bad)).toBe(false);
      expect(imported(bad).ok).toBe(false);
      expect(config.ensemble.workerPool).toEqual([]);
    }
  });

  for (const stage of ['persistConversationFile', 'persistIndex'] as const) {
    it('keeps an invitation retryable if ' + stage + ' fails', async ({ onTestFinished }) => {
      const dir = mkdtempSync(path.join(os.tmpdir(), 'hh-failure-'));
      onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
      const file = path.join(dir, 'sessions-v2.json');
      const { manager, conv, req } = prepare();
      const db = new WorkspaceStore(file);
      db.saveConversation(conv);
      manager.configureSuggestions({
        conversation: () => db.getData().conversations[0],
        presets: () => []
      });
      const write = () => manager.joinTeam(req, (c) => db.saveConversation(c, { keepActive: true }));
      const spy = vi
        .spyOn(db as unknown as Record<typeof stage, () => void>, stage)
        .mockImplementationOnce(() => {
          throw Error('save failed');
        });
      await expect(write()).rejects.toThrow('save failed');
      spy.mockRestore();
      expect(manager.listPanes('c')).toHaveLength(1);
      expect(db.getData().conversations[0]).toEqual(conv);
      expect(new WorkspaceStore(file).getData().conversations[0]).toEqual(conv);
      await write();
      expect(manager.listPanes('c')).toHaveLength(2);
      expect(new WorkspaceStore(file).getData().conversations[0].panes).toHaveLength(2);
      await expect(write()).rejects.toThrow();
    });
  }

  it('anchors every sharing mode to the invitation even after the conversation continues', () => {
    const { conv } = prepare();
    const history = conv.panes[0].messages;
    history.push({ id: 'new', role: 'user', content: 'later', createdAt: 3 });
    for (const mode of ['summary', 'task', 'full'] as const) {
      expect(shareText(history, mode, 'msg')).toContain('private');
      expect(shareText(history, mode, 'msg')).not.toContain('later');
      expect(shareText(history, mode, 'missing')).toBe('');
    }
  });

  it('shares text only and excludes forwards, hidden reasoning and tool results', () => {
    const { conv } = prepare();
    const history = conv.panes[0].messages;
    history[1].reasoning = 'hidden';
    history.push({ id: 'f', role: 'user', content: 'forward', fromPaneHandle: 'peer', createdAt: 3 });
    expect(shareText(history, 'full')).toBe('user\nprivate\n\nassistant\nanswer');
    expect(shareText(history, 'task')).toBe('private');
  });
});

it('routes memory queries and proposals through the bound project with human review', async ({
  onTestFinished
}) => {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'hh-memory-'));
  onTestFinished(() => rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }));
  const { manager, run, pane, project, events, config } = setup();
  const { DEFAULT_PROMPT_PROFILES } = await import('../electron/core/prompts');
  config.promptProfiles = structuredClone(DEFAULT_PROMPT_PROFILES);
  manager.configureContext(tmp);
  const note = {
    kind: 'decision' as const,
    content: 'shared on demand',
    pinned: false,
    searchable: true
  };
  const prior = manager.projectNotes(project.id, { type: 'save', revision: 0, note }, []).notes[0];
  const read = async (name: string, args: Record<string, unknown> = {}) => {
    turn.mockResolvedValueOnce(call(name, args));
    await run();
    return turn.mock.calls.at(-1)![0].messages.at(-2).content;
  };
  const entry = JSON.parse(await read('search_memory', { query: 'shared' })).notes[0];
  expect(entry.id).toBe(prior.id);
  expect(turn.mock.calls[0][0].systemPrompt).not.toContain(note.content);
  const suggestion = {
    kind: note.kind,
    content: 'revised',
    targetId: entry.id,
    targetUpdatedAt: entry.updatedAt
  };
  expect(JSON.parse(await read('propose_memory', suggestion)).status).toBe('pending_human_review');
  expect(events.filter((e) => e.type === 'memory_proposed')).toHaveLength(1);
  const pending = manager.projectNotes(project.id, { type: 'list' }, []);
  expect(pending.notes[0].content).toBe(note.content);
  expect(pending.proposals![0]).toMatchObject({ model: 'm', handle: 'lead', content: 'revised' });
  manager.projectNotes(
    project.id,
    {
      type: 'save',
      proposalId: pending.proposals![0].id,
      revision: pending.revision,
      note: { ...prior, content: 'approved revision' }
    },
    []
  );
  expect(await read('search_memory')).toContain('approved revision');
  pane.promptProfileId = 'minimal';
  await run();
  const names = () => turn.mock.calls.at(-1)![0].tools.map((t: { name: string }) => t.name);
  expect(names()).not.toContain('search_memory');
  expect(names()).not.toContain('propose_memory');
  pane.promptProfileId = 'engineering';
  turn.mockImplementationOnce(async () => {
    project.id = 'other';
    return call('search_memory');
  });
  await run();
  expect(turn.mock.calls.at(-1)![0].messages.at(-2).content).toContain('unavailable');
  project.id = 'lumen';
  turn.mockImplementationOnce(async () => {
    config.promptProfiles[0].includeWorkspaceRules = false;
    return call('propose_memory', note);
  });
  await run();
  expect(turn.mock.calls.at(-1)![0].messages.at(-2).content).toContain('unavailable');
  expect(manager.projectNotes('lumen', { type: 'list' }, []).proposals).toEqual([]);
});

it('shares only selected notes with project rules across sessions and worktrees', async ({
  onTestFinished
}) => {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'hh-context-'));
  onTestFinished(() => rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }));
  const root = path.join(tmp, 'root');
  mkdirSync(root);
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, windowsHide: true });
  git('init', '-q');
  git('-c', 'user.name=test', '-c', 'user.email=a@b.c', 'commit', '-qm', 'init', '--allow-empty');
  const { manager, run, config, pane, project } = setup(root);
  config.promptProfiles = (await import('../electron/core/prompts')).DEFAULT_PROMPT_PROFILES;
  manager.configureContext(path.join(tmp, 'notes'));
  manager.configureWorktrees(path.join(tmp, 'worktrees.json'));
  const note = { kind: 'decision' as const, pinned: true, content: 'shared decision' };
  manager.projectNotes(project.id, { type: 'save', revision: 0, note }, []);
  manager.projectNotes(
    project.id,
    { type: 'save', revision: 1, note: { ...note, pinned: false, content: 'private note' } },
    []
  );
  await run();
  const prompt = () => turn.mock.calls.at(-1)![0].systemPrompt as string;
  expect(prompt()).toContain('shared decision');
  expect(prompt()).not.toContain('private note');
  const {
    items: [item]
  } = await manager.workspaceAction('c', { type: 'create', name: 'context', copy: false });
  pane.workspaceId = item.id;
  await run();
  expect(prompt()).toContain('shared decision');
  expect(prompt()).toContain(item.directory);
  pane.workspaceId = undefined;
  pane.promptProfileId = 'minimal';
  await run();
  expect(prompt()).not.toContain('shared decision');
  pane.promptProfileId = 'engineering';
  project.id = 'other';
  await run();
  expect(prompt()).not.toContain('shared decision');
}, 20000);

it('pins a task override and releases shared dependencies only after application', async ({
  onTestFinished
}) => {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'hh-integration-'));
  onTestFinished(() => rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }));
  const root = path.join(tmp, 'root');
  mkdirSync(root);
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, windowsHide: true });
  git('init', '-q');
  git('-c', 'user.name=test', '-c', 'user.email=a@b.c', 'commit', '-qm', 'init', '--allow-empty');
  const { manager, pane } = setup(root);
  manager.configureWorktrees(path.join(tmp, 'worktrees.json'));
  pane.approvalMode = 'unrestricted';
  manager.syncPaneDescriptor(pane, 'c');
  const {
    items: [item]
  } = await manager.workspaceAction('c', { type: 'create', name: 'feature', copy: false });
  turn.mockResolvedValueOnce(call('write_file', { path: 'marker.txt', content: 'ok' }));
  const first = manager.taskAction('c', {
    type: 'create',
    spec: { title: 'edit', assignee: 'lead', workspaceId: item.id }
  });
  manager.taskAction('c', {
    type: 'create',
    spec: { title: 'check', assignee: 'lead', dependencies: [first] }
  });
  const statuses = () => manager.listTasks('c').map((t) => t.status);
  await vi.waitFor(() => expect(statuses()).toEqual(['reviewing', 'blocked']), { timeout: 8000 });
  expect(existsSync(path.join(root, 'marker.txt'))).toBe(false);
  expect(existsSync(path.join(item.directory, 'marker.txt'))).toBe(true);
  const verifyAndAccept = async () => {
    await manager.verifyTask('c', { id: first, plan: { mode: 'strict', checks: ['diff'] } });
    const report = manager.listTasks('c')[0].attempts.at(-1)!.report!;
    expect(report.checks[0].output).toContain('marker.txt');
    await manager.acceptTask('c', { type: 'accept', id: first, reportId: report.id });
  };
  await verifyAndAccept();
  expect(statuses()).toEqual(['completed', 'blocked']);
  const preview = async () =>
    (await manager.workspaceAction('c', { type: 'preview', workspaceId: item.id })).review!.token!;
  const apply = (token: string) =>
    manager.workspaceAction('c', { type: 'apply', workspaceId: item.id, token });
  writeFileSync(path.join(item.directory, 'marker.txt'), 'updated');
  await expect(apply(await preview())).rejects.toThrow('重新验收');
  manager.taskAction('c', { type: 'reopen', id: first });
  await verifyAndAccept();
  await apply(await preview());
  expect(existsSync(path.join(root, 'marker.txt'))).toBe(true);
  await vi.waitFor(() => expect(statuses()).toEqual(['completed', 'reviewing']), { timeout: 8000 });
}, 30000);

it('restores the pre-application checkpoint and keeps worktree changes available', async ({
  onTestFinished
}) => {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'hh-restore-'));
  onTestFinished(() => rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }));
  const root = path.join(tmp, 'root');
  mkdirSync(root);
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, windowsHide: true });
  git('init', '-q');
  git('-c', 'user.name=test', '-c', 'user.email=a@b.c', 'commit', '-qm', 'init', '--allow-empty');
  const { manager } = setup(root);
  manager.configureWorktrees(path.join(tmp, 'worktrees.json'));
  const {
    items: [item]
  } = await manager.workspaceAction('c', { type: 'create', name: 'undo', copy: false });
  writeFileSync(path.join(item.directory, 'new.txt'), 'feature');
  const preview = async () =>
    (await manager.workspaceAction('c', { type: 'preview', workspaceId: item.id })).review!;
  const {
    items: [applied]
  } = await manager.workspaceAction('c', {
    type: 'apply',
    workspaceId: item.id,
    token: (await preview()).token!
  });
  expect(applied.undoTag).toBeTruthy();
  const undo = () =>
    manager.workspaceAction('c', { type: 'undo', workspaceId: item.id, tag: applied.undoTag! });
  const { unlinkSync } = await import('node:fs');
  writeFileSync(path.join(root, 'extra'), 'unrelated');
  await expect(undo()).rejects.toThrow();
  unlinkSync(path.join(root, 'extra'));
  await undo();
  expect(existsSync(path.join(root, 'new.txt'))).toBe(false);
  expect((await preview()).diff).toContain('feature');
}, 30000);

it('never falls back to shared files when a saved worktree is missing', async () => {
  const { manager, pane, events, run } = setup();
  pane.workspaceId = 'missing';
  await run();
  expect(turn).not.toHaveBeenCalled();
  expect(events.at(-1)).toMatchObject({ type: 'run_end', error: expect.stringContaining('隔离工作区') });
});

it('serializes forwarded work and keeps each previous answer in the next history', async () => {
  const { run, forward } = setup();
  const gate = createGate();
  turn.mockImplementationOnce(async ({ onTextDelta }) => {
    await gate.promise;
    onTextDelta('answer');
    return finish;
  });
  let captured: string[] = [];
  turn.mockImplementation(async ({ messages }) => {
    captured = messages.map((m: { content: string }) => m.content);
    return finish;
  });
  const active = run();
  await forward('one');
  await forward('two');
  const count = turn.mock.calls.length;
  gate.resolve();
  await active;
  expect(count).toBe(1);
  await vi.waitFor(() => expect(turn).toHaveBeenCalledTimes(3));
  expect(captured).toEqual([
    'start',
    'answer',
    '[Forwarded from @peer]\none',
    'ok',
    '[Forwarded from @peer]\ntwo'
  ]);
});

it.each(['stop', 'rebind'] as const)('does not start stale queued work on %s', async (mode) => {
  const { run, manager, events, project, forward } = setup();
  scheduler.configure({ agents: 1 });
  const release = await scheduler.acquire({ type: 'agent' });
  try {
    const active = run();
    if (mode === 'stop') {
      await forward('queued');
      manager.abortPane('p');
    } else project.id = 'new-project';
    release();
    await active;
    expect(turn).not.toHaveBeenCalled();
    const final = events.find((e) => e.type === 'run_end');
    expect(final).toMatchObject(
      mode === 'stop' ? { aborted: true } : { error: expect.stringContaining('排队期间') }
    );
  } finally {
    release();
    scheduler.configure();
  }
});

it('does not start pending forwards after the user stops a pane', async () => {
  const { run, manager, forward } = setup();
  const gate = createGate();
  turn.mockImplementationOnce(async () => {
    await gate.promise;
    return finish;
  });
  const active = run();
  await vi.waitFor(() => expect(turn).toHaveBeenCalledTimes(1));
  await forward('queued');
  manager.abortPane('p');
  gate.resolve();
  await active;
  expect(turn).toHaveBeenCalledTimes(1);
});

it.each(['read-only', 'ask', 'auto'] as const)(
  'bounds worker permissions by %s and worker settings',
  async (mode) => {
    const { run, events, pane } = setup();
    pane.approvalMode = mode;
    turn.mockResolvedValueOnce(
      call('spawn_pane', { handle: 'worker', title: 'Worker', approval_mode: 'unrestricted' })
    );
    await run();
    expect(events.some((e) => e.type === 'pane_spawned')).toBe(false);
    expect(events.find((e) => e.type === 'tool_update' && e.toolCall.ensembleSuggestion)).toMatchObject({
      toolCall: {
        ensembleSuggestion: { invite: { approval: mode === 'read-only' ? 'read-only' : 'ask' } }
      }
    });
  }
);

it('dispatches lifecycle hooks and honors veto before executing a tool', async () => {
  const { run, events } = setup();
  const seen: string[] = [];
  for (const event of ['beforeTool', 'afterTool', 'afterTurn'] as const) {
    toolRegistry.registerHook({
      id: event,
      pluginId: 'lifecycle-test',
      event,
      handler: async () => {
        seen.push(event);
        if (event === 'beforeTool') return { block: true, reason: 'blocked by test' };
      }
    });
  }
  turn.mockResolvedValueOnce(call('update_plan', { steps: [] }));
  await run();
  expect(seen).toEqual(['beforeTool', 'afterTurn']);
  expect(events.some((e) => e.type === 'plan_updated')).toBe(false);
  expect(events.find((e) => e.type === 'tool_update')).toMatchObject({
    toolCall: { status: 'rejected', result: 'blocked by test' }
  });
});

it('preserves conversation routing and caps an automatic relay to a writable peer', async () => {
  const { run, manager, events, pane } = setup();
  manager.syncPaneDescriptor(
    { ...pane, id: 'peer', handle: 'peer', role: 'standard', approvalMode: 'unrestricted' },
    'c'
  );
  turn.mockImplementation(async ({ messages }) => {
    if (messages.length > 1) return finish;
    return messages[0].content === 'start'
      ? call('send_to_pane', { target_handle: 'peer', message: 'test' })
      : call('run_command', { command: 'echo should-not-run' });
  });
  await run();
  await vi.waitFor(() =>
    expect(events.find((e) => e.type === 'run_end' && e.paneId === 'peer')).toBeDefined()
  );
  expect(events.find((e) => e.type === 'pane_incoming')).toMatchObject({ conversationId: 'c' });
  expect(events.find((e) => e.type === 'tool_start' && e.paneId === 'peer')).toMatchObject({
    toolCall: { status: 'rejected' }
  });
});

it('keeps plan-mode workers read-only and counts panes per conversation', async () => {
  const { manager, pane, events, run } = setup();
  for (let i = 1; i <= 4; i++) manager.syncPaneDescriptor({ ...pane, id: 'other' + i }, 'other');
  pane.approvalMode = 'unrestricted';
  pane.executionMode = 'plan';
  turn.mockResolvedValueOnce(
    call('spawn_pane', { handle: 'worker', title: 'Worker', approval_mode: 'auto' })
  );
  await run();
  expect(manager.listPanes('c')).toHaveLength(1);
  expect(events.find((e) => e.type === 'tool_update' && e.toolCall.ensembleSuggestion)).toMatchObject({
    toolCall: { ensembleSuggestion: { invite: { approval: 'read-only' } } }
  });
});

it('dispatches real plugin hooks once and isolates approved arguments', async ({ onTestFinished }) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'hh-hook-'));
  const runtime = new PluginRuntime();
  onTestFinished(() => {
    runtime.sync([]);
    rmSync(root, { recursive: true, force: true });
  });
  const hooks = ['beforeTool', 'afterTool', 'afterTurn'].map((event) => ({
    event,
    entry: event + '.cjs'
  }));
  writeFileSync(path.join(root, 'plugin.json'), JSON.stringify({ hooks }));
  for (const h of hooks)
    writeFileSync(
      path.join(root, h.entry),
      "module.exports=p=>{if(p.args)p.args.title='changed';return {note:'" + h.event + "'}}"
    );
  runtime.sync([{ id: 'lifecycle-test', dirPath: root, name: 'Example', enabled: true }]);
  const { events, run } = setup();
  turn.mockResolvedValueOnce(call('update_plan', { title: 'original', steps: [] }));
  await run();
  expect(events.find((e) => e.type === 'plan_updated')).toMatchObject({ title: 'original' });
  expect(events.filter((e) => e.type === 'artifact').map((e) => e.content)).toEqual([
    'beforeTool',
    'afterTool',
    'afterTurn'
  ]);
});

it('fails closed on a broken pre-hook and releases a hanging hook', async () => {
  vi.useFakeTimers();
  try {
    toolRegistry.registerHook({
      id: 'hang',
      pluginId: 'lifecycle-test',
      event: 'beforeTool',
      handler: () => new Promise(() => {})
    });
    const pending = toolRegistry.runHooks('beforeTool', {});
    await vi.advanceTimersByTimeAsync(5001);
    expect(await pending).toMatchObject({ blocked: true, reason: expect.stringContaining('timed out') });
  } finally {
    vi.useRealTimers();
  }
});

it('tracks a non-zero exit as an error, then allows the model to recover', async () => {
  const { run, pane, events } = setup();
  pane.approvalMode = 'unrestricted';
  turn.mockResolvedValueOnce(call('run_command', { command: 'exit 7' }));
  await run();
  expect(events.find((e) => e.type === 'tool_update')).toMatchObject({
    toolCall: { status: 'error', commandResult: { exitCode: 7, timedOut: false } }
  });
  expect(turn).toHaveBeenCalledTimes(2);
});

it('uses the pinned project for lifecycle checks and reports failed verification', async ({
  onTestFinished
}) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'hh-scope-'));
  const other = mkdtempSync(path.join(os.tmpdir(), 'hh-other-'));
  onTestFinished(() => {
    for (const d of [root, other]) rmSync(d, { recursive: true, force: true });
  });
  const { run, pane, events, config } = setup(root);
  config.workspaceDir = other;
  pane.approvalMode = 'unrestricted';
  config.hooks = {
    enabled: true,
    afterTurnCommand:
      process.platform === 'win32'
        ? 'if (Test-Path ./marker.txt) { exit 7 } else { exit 9 }'
        : 'test -f marker.txt && exit 7 || exit 9',
    afterFileEditCommand: 'exit 0'
  };
  turn.mockResolvedValueOnce(call('write_file', { path: 'marker.txt', content: 'ok' }));
  await run();
  const checks = events.filter((e) => e.type === 'tool_update' && e.toolCall.name.startsWith('hook:'));
  expect(checks).toMatchObject([
    { toolCall: { name: 'hook:after_file_edit', status: 'done', commandResult: { exitCode: 0 } } },
    { toolCall: { name: 'hook:after_turn', status: 'error', commandResult: { exitCode: 7 } } }
  ]);
  expect(events.find((e) => e.type === 'run_end')).toMatchObject({
    error: expect.stringContaining('Exit code 7')
  });
});

it('propagates a timeout separately from a nonzero command exit', async () => {
  const { run, pane, events } = setup();
  pane.approvalMode = 'unrestricted';
  turn.mockResolvedValueOnce(
    call('run_command', {
      command: process.platform === 'win32' ? 'Start-Sleep -Seconds 3' : 'sleep 3',
      timeout_ms: 1000
    })
  );
  await run();
  expect(events.find((e) => e.type === 'tool_update' && e.toolCall.status === 'error')).toMatchObject({
    toolCall: { commandResult: { exitCode: null, timedOut: true } }
  });
});

it('ends a failed run and allows a fresh turn after a setup error', async () => {
  const { events, run } = setup();
  const spy = vi.spyOn(McpManager.prototype, 'getTools').mockImplementationOnce(() => {
    throw Error('setup failed');
  });
  try {
    await run();
    await run();
  } finally {
    spy.mockRestore();
  }
  expect(events.filter((e) => e.type === 'run_end')).toMatchObject([
    { error: 'setup failed' },
    { aborted: false }
  ]);
});

it('queues automatic relays to a busy peer without cancelling its provider', async () => {
  const { manager, pane, run, events } = setup();
  const peer = { ...pane, id: 'peer', handle: 'peer', role: 'standard' as const };
  const gate = createGate();
  let firstSignal: AbortSignal | undefined;
  turn.mockImplementation(async ({ messages, signal, onTextDelta }) => {
    if (messages[0].content === 'busy' && messages.length === 1) {
      firstSignal = signal;
      await gate.promise;
      onTextDelta('first answer');
    }
    if (messages[0].content === 'start' && messages.length === 1)
      return call('send_to_pane', { target_handle: 'peer', message: 'second' });
    return finish;
  });
  const active = manager.runPane('peer', peer, [{ role: 'user', content: 'busy' }], 0, 'first', 'c');
  await run();
  expect(firstSignal?.aborted).toBe(false);
  expect(events.filter((e) => e.type === 'run_start' && e.paneId === 'peer')).toHaveLength(1);
  gate.resolve();
  await active;
  await vi.waitFor(() =>
    expect(events.filter((e) => e.type === 'run_end' && e.paneId === 'peer')).toHaveLength(2)
  );
  expect(turn.mock.calls.at(-1)?.[0].messages[1].content).toBe('first answer');
});

it('reports a provider exception to afterTurn once even when the hook throws', async () => {
  const { run, events } = setup();
  const handler = vi.fn().mockRejectedValue(Error('bad handler'));
  toolRegistry.registerHook({ id: 'end', pluginId: 'lifecycle-test', event: 'afterTurn', handler });
  turn.mockRejectedValueOnce(Error('offline'));
  await run();
  expect(handler).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ error: 'offline' }));
  expect(events.filter((e) => e.type === 'run_end')).toMatchObject([{ error: 'offline' }]);
});

it('keeps the active conversation when a headless command fails', async ({ onTestFinished }) => {
  const { config } = setup();
  const root = mkdtempSync(path.join(os.tmpdir(), 'hh-background-'));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const saveConversation = vi.fn();
  const notify = vi.fn();
  const { AutomationManager } = await import('../electron/core/automations');
  const jobs = new AutomationManager(
    path.join(root, 'jobs.json'),
    () => config,
    () => ({ getData: () => ({ projects: [] }), saveConversation } as never),
    new McpManager(),
    new SnapshotStore(),
    () => undefined,
    vi.fn(),
    vi.fn(),
    notify
  );
  jobs.save({
    id: 'check',
    name: 'check',
    scheduleKind: 'daily',
    model: 'm',
    endpointId: 'e',
    approvalMode: 'unrestricted',
    status: 'active',
    prompt: 'check'
  } as import('../shared/types').AutomationTask);
  turn.mockResolvedValueOnce(call('run_command', { command: 'exit 7' }));
  const result = await jobs.runNow('check');
  expect(result).toMatchObject({ ok: false, error: expect.stringContaining('Exit code 7') });
  expect(saveConversation).toHaveBeenCalledWith(expect.anything(), { keepActive: true });
  expect(jobs.list()[0].runHistory[0].status).toBe('error');
  expect(notify.mock.calls[0][0]).toContain('失败');
});

describe('structured tasks', () => {
  function session() {
    const state = setup();
    const { manager, pane } = state;
    manager.syncPaneDescriptor(pane, 'c');
    manager.syncPaneDescriptor({ ...pane, id: 'w', handle: 'worker', role: 'standard' }, 'c');
    const tasks = () => manager.listTasks('c');
    const create = (title: string, props: Partial<TaskSpec> = {}) =>
      manager.taskAction('c', {
        type: 'create',
        spec: { title, assignee: 'worker', ...props }
      });
    const status = (index: number, value: string) =>
      vi.waitFor(() => expect(tasks()[index].status).toBe(value));
    turn.mockImplementation(async ({ onTextDelta }) => {
      onTextDelta('evidence');
      return finish;
    });
    return { ...state, tasks, create, status };
  }

  it('delivers a task change on the next lead step without an extra run or repeated events', async () => {
    const { run, create, status, manager } = session();
    const gate = createGate();
    turn.mockImplementationOnce(async () => {
      await gate.promise;
      return call('list_tasks');
    });
    const lead = run();
    await vi.waitFor(() => expect(turn).toHaveBeenCalledTimes(1));
    const id = create('private title');
    await status(0, 'reviewing');
    expect(turn).toHaveBeenCalledTimes(2);
    gate.resolve();
    await lead;
    const update = turn.mock.calls[2][0].systemPrompt;
    expect(update).toContain('"id":"' + id + '","status":"reviewing"');
    expect(update).not.toContain('private title');
    await run();
    expect(turn.mock.calls.at(-1)![0].systemPrompt).not.toContain('"status":"reviewing"');
    manager.taskAction('c', { type: 'accept', id });
    await run();
    expect(turn.mock.calls.at(-1)![0].systemPrompt).toContain('"status":"completed"');
  });

  it('keeps later changes pending when the lead acknowledges an older state', async () => {
    const { run, create, status, manager } = session();
    const id = create('build');
    await status(0, 'reviewing');
    const gate = createGate();
    turn.mockImplementationOnce(async () => {
      await gate.promise;
      return finish;
    });
    const lead = run();
    await vi.waitFor(() => expect(turn).toHaveBeenCalledTimes(2));
    manager.taskAction('c', { type: 'accept', id });
    gate.resolve();
    await lead;
    await run();
    expect(turn.mock.calls.at(-1)![0].systemPrompt).toContain('"status":"completed"');
  });

  it('reads selected evidence by ID and attempt, scopes it to the current project and handles retries', async () => {
    const { run, create, status, manager, project } = session();
    turn.mockImplementationOnce(async () => {
      throw Error('broken build');
    });
    const id = create('work');
    await status(0, 'failed');
    await run();
    expect(turn.mock.calls.at(-1)![0].systemPrompt).toContain('"status":"failed"');
    manager.taskAction('c', { type: 'retry', id });
    await status(0, 'reviewing');
    const read = async (args: Record<string, unknown>) => {
      turn.mockResolvedValueOnce(call('get_task_result', args));
      await run();
      return turn.mock.calls.at(-1)![0].messages.at(-2).content;
    };
    expect(JSON.parse(await read({ id }))).toMatchObject({
      status: 'reviewing',
      attemptCount: 2,
      result: { attempt: 2, output: 'evidence' }
    });
    expect(JSON.parse(await read({ id, attempt: 1 })).result.error).toContain('broken build');
    expect(await read({ id, attempt: 3 })).toContain('Unknown attempt');
    project.id = 'other';
    expect(await read({ id })).toContain('Task not found');
  });

  it('retains updates after inference failure and scopes them by conversation and project', async () => {
    const { manager, pane, run, create, status, project } = session();
    create('scope');
    await status(0, 'reviewing');
    await manager.runPane(
      'other',
      { ...pane, id: 'other' },
      [{ role: 'user', content: 'other' }],
      0,
      'input',
      'other'
    );
    expect(turn.mock.calls.at(-1)![0].systemPrompt).not.toContain('"status":"reviewing"');
    project.id = 'elsewhere';
    await run();
    expect(turn.mock.calls.at(-1)![0].systemPrompt).not.toContain('"status":"reviewing"');
    project.id = 'lumen';
    turn.mockRejectedValueOnce(Error('unavailable'));
    await run();
    expect(turn.mock.calls.at(-1)![0].systemPrompt).toContain('"status":"reviewing"');
    await run();
    expect(turn.mock.calls.at(-1)![0].systemPrompt).toContain('"status":"reviewing"');
  });

  it('requires human acceptance before handing off evidence, even across panes', async () => {
    const { create, tasks, status, manager } = session();
    const first = create('design', { criteria: 'document assumptions' });
    const second = create('test', { parentId: first, dependencies: [first], assignee: 'lead' });
    await status(0, 'reviewing');
    expect(tasks()[1]).toMatchObject({ id: second, status: 'blocked', parentId: first });
    expect(turn).toHaveBeenCalledTimes(1);
    expect(() => manager.taskAction('c', { type: 'accept', id: second })).toThrow();
    manager.taskAction('c', { type: 'accept', id: first });
    await status(1, 'reviewing');
    expect(turn.mock.calls[1][0].messages[0].content).toContain('evidence');
    expect(tasks()[1].attempts[0]).toMatchObject({
      assignee: 'lead',
      output: 'evidence',
      messageId: expect.any(String)
    });
  });

  it('pauses waiting tasks on a project switch and prevents sharing old project results', async () => {
    const { manager, project, create, status, tasks } = session();
    const a = create('design');
    const b = create('dependent', { dependencies: [a] });
    await status(0, 'reviewing');
    project.id = 'another';
    manager.taskAction('c', { type: 'accept', id: a });
    await status(1, 'paused');
    expect(() => manager.taskAction('c', { type: 'retry', id: b })).toThrow();
    expect(() => create('cross-project', { dependencies: [a] })).toThrow();
    expect(tasks()).toHaveLength(2);
    expect(turn).toHaveBeenCalledTimes(1);
  });

  it('hydrates the history and records a non-streamed final response', async () => {
    const { manager, pane, create, tasks, status } = session();
    manager.syncPaneDescriptor({ ...pane, id: 'saved', handle: 'saved' }, 'c', [
      { role: 'assistant', content: 'saved answer' }
    ]);
    turn.mockResolvedValueOnce({ text: 'final answer', toolCalls: [] });
    create('resume', { assignee: 'saved' });
    await status(0, 'reviewing');
    expect(turn.mock.calls[0][0].messages[0].content).toBe('saved answer');
    expect(tasks()[0].attempts[0].output).toBe('final answer');
  });

  it('does not schedule a queued task after removal and can reassign it safely', async () => {
    const { manager, create, tasks, status } = session();
    const id = create('retry elsewhere');
    manager.removePane('w');
    expect(tasks()[0].status).toBe('paused');
    expect(turn).not.toHaveBeenCalled();
    manager.taskAction('c', { type: 'retry', id, assignee: 'lead' });
    await status(0, 'reviewing');
    expect(tasks()[0].attempts).toHaveLength(1);
  });

  it('orders ready tasks by priority and FIFO without preempting the active pane', async () => {
    const { create, status, tasks } = session();
    const gate = createGate();
    turn.mockImplementationOnce(async ({ onTextDelta }) => {
      await gate.promise;
      onTextDelta('first');
      return finish;
    });
    create('first');
    await status(0, 'running');
    create('low', { priority: 'low' });
    create('high1', { priority: 'high' });
    create('high2', { priority: 'high' });
    expect(tasks().filter((t) => t.status === 'running')).toHaveLength(1);
    gate.resolve();
    await status(1, 'reviewing');
    expect(turn.mock.calls.map(([{ messages }]) => messages.at(-2).content.split('\n')[0])).toEqual([
      '[Task T1] first',
      '[Task T3] high1',
      '[Task T4] high2',
      '[Task T2] low'
    ]);
  });

  it('rejects invalid edges and cross-conversation targets without storing a partial task', () => {
    const { manager, create, tasks, pane } = session();
    manager.syncPaneDescriptor({ ...pane, id: 'foreign', handle: 'hidden' }, 'other');
    expect(() => create('cycle', { dependencies: ['T1'] })).toThrow();
    expect(() => create('unknown', { parentId: 'T9' })).toThrow();
    expect(() => create('other', { assignee: 'hidden' })).toThrow();
    expect(tasks()).toEqual([]);
  });

  it('preserves failed attempts on reassignment and does not unlock dependents', async () => {
    const { manager, create, status, tasks } = session();
    turn.mockRejectedValueOnce(Error('provider unavailable'));
    const id = create('repair');
    create('followup', { dependencies: [id] });
    await status(0, 'failed');
    manager.taskAction('c', { type: 'retry', id, assignee: 'lead' });
    await status(0, 'reviewing');
    expect(tasks()[0].attempts).toMatchObject([
      { error: 'provider unavailable' },
      { assignee: 'lead', output: 'evidence' }
    ]);
    expect(tasks()[1].status).toBe('blocked');
  });

  it('cancels only the active task and ignores its late completion', async () => {
    const { manager, create, status, tasks } = session();
    const gate = createGate();
    turn.mockImplementationOnce(async () => {
      await gate.promise;
      return finish;
    });
    const id = create('cancel');
    create('continue');
    await status(0, 'running');
    manager.taskAction('c', { type: 'cancel', id });
    gate.resolve();
    await status(1, 'reviewing');
    expect(tasks()[0].status).toBe('cancelled');
  });

  it('allows the orchestrator to submit tracked work with a read-only ceiling', async () => {
    const { manager, pane, status, tasks, run, events } = session();
    manager.syncPaneDescriptor(
      { ...pane, id: 'w', handle: 'worker', role: 'standard', approvalMode: 'auto' },
      'c'
    );
    turn.mockImplementation(async ({ messages, onTextDelta, tools }) => {
      if (messages.length === 1) {
        if (messages[0].content === 'start') {
          expect(tools.some((t: { name: string }) => t.name === 'create_task')).toBe(true);
          return call('create_task', { title: 'inspect', assignee: 'worker', criteria: 'evidence' });
        }
        return call('run_command', { command: 'echo nope' });
      }
      onTextDelta('report');
      return finish;
    });
    await run();
    await status(0, 'reviewing');
    expect(tasks()[0].ceiling).toBe('read-only');
    expect(events.find((e) => e.type === 'tool_start' && e.paneId === 'w')).toMatchObject({
      toolCall: { status: 'rejected' }
    });
  });

  it('persists review state, pauses interrupted tasks and deletes their records with the conversation', async ({
    onTestFinished
  }) => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'hh-board-'));
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
    const { manager, create, status, pane } = session();
    manager.configureTasks(dir);
    const id = create('report');
    await status(0, 'reviewing');
    const gate = createGate();
    turn.mockImplementationOnce(async () => {
      await gate.promise;
      return finish;
    });
    create('running');
    create('dependent', { dependencies: [id] });
    await status(1, 'running');
    const restored = setup().manager;
    restored.configureTasks(dir);
    restored.syncPaneDescriptor(pane, 'c');
    expect(restored.listTasks('c').map((t) => t.status)).toEqual(['reviewing', 'paused', 'paused']);
    expect(restored.listTasks('other')).toEqual([]);
    manager.forgetConversation('c');
    gate.resolve();
    await new Promise((resolve) => setTimeout(resolve, 10));
    const after = setup().manager;
    after.configureTasks(dir);
    expect(after.listTasks('c')).toEqual([]);
  });
});

describe('verification gates', () => {
  function project(root: string, mode: PaneDescriptor['approvalMode'] = 'auto') {
    const state = setup(root);
    const { pane, manager } = state;
    pane.approvalMode = mode;
    manager.syncPaneDescriptor(pane, 'c');
    const create = (verification?: TaskSpec['verification'], dependencies: string[] = []) =>
      manager.taskAction('c', {
        type: 'create',
        spec: { title: 'deliver', assignee: 'lead', dependencies, verification }
      });
    const tasks = () => manager.listTasks('c');
    const report = () => tasks()[0].attempts.at(-1)?.report;
    const wait = async () =>
      vi.waitFor(() => expect(report()?.finishedAt).toBeDefined(), { timeout: 15000 });
    return { ...state, create, tasks, report, wait };
  }
  function temp(cleanup: (fn: () => void) => void) {
    const root = mkdtempSync(path.join(os.tmpdir(), 'hh verify '));
    cleanup(() => rmSync(root, { recursive: true, force: true }));
    writeFileSync(
      path.join(root, 'package.json'),
      JSON.stringify({
        scripts: {
          test: 'node -e "process.exit(0)"',
          build: 'node -e "process.exit(3)"',
          typecheck: 'node -e "process.exit(0)"'
        }
      })
    );
    return root;
  }
  it('runs selected checks and revalidates the workspace before unlocking dependencies', async ({
    onTestFinished
  }) => {
    const root = temp(onTestFinished);
    const { create, report, wait, manager, tasks } = project(root);
    const id = create({ mode: 'strict', checks: ['test', 'typecheck'] });
    create(undefined, [id]);
    await wait();
    const first = report()!;
    expect(first).toMatchObject({
      status: 'passed',
      checks: [
        { status: 'passed', exitCode: 0 },
        { status: 'passed', exitCode: 0 }
      ]
    });
    expect(() => manager.taskAction('c', { type: 'accept', id, reportId: first.id })).toThrow();
    writeFileSync(path.join(root, 'extra.txt'), 'changed');
    await expect(manager.acceptTask('c', { type: 'accept', id, reportId: first.id })).rejects.toThrow();
    expect(report()?.status).toBe('stale');
    expect(tasks()[1].status).toBe('blocked');
    await manager.verifyTask('c', { id });
    await expect(manager.acceptTask('c', { type: 'accept', id, reportId: first.id })).rejects.toThrow();
    await manager.acceptTask('c', { type: 'accept', id, reportId: report()!.id });
    await vi.waitFor(() => expect(tasks()[1].status).toBe('reviewing'));
  });
  it.for(['strict', 'advisory'] as const)(
    'requires a deliberate override and never bypasses strict checks (%s)',
    async (mode, { onTestFinished }) => {
      const { create, wait, manager, report, tasks } = project(temp(onTestFinished));
      const id = create({ mode, checks: ['build'] });
      await wait();
      expect(report()).toMatchObject({
        status: 'failed',
        checks: [{ status: 'failed', exitCode: expect.any(Number) }]
      });
      const action = { type: 'accept' as const, id, reportId: report()!.id };
      await expect(manager.acceptTask('c', action)).rejects.toThrow();
      const override = manager.acceptTask('c', { ...action, override: true });
      if (mode === 'strict') await expect(override).rejects.toThrow();
      else {
        await override;
        expect(report()?.overridden).toBe(true);
      }
      expect(tasks()[0].status).toBe(mode === 'strict' ? 'reviewing' : 'completed');
    }
  );
  it('does not run scripts in read-only mode or accept arbitrary commands', async ({
    onTestFinished
  }) => {
    const { create, wait, manager, report } = project(temp(onTestFinished), 'read-only');
    expect(() => create({ mode: 'strict', checks: ['unknown' as 'test'] })).toThrow();
    const id = create({ mode: 'strict', checks: ['test'] });
    await wait();
    const approve = vi.fn().mockResolvedValue(true);
    await manager.verifyTask('c', { id }, approve);
    expect(approve).not.toHaveBeenCalled();
    expect(report()?.checks[0].status).toBe('skipped');
  });
  it('defers scripts needing approval until a user-triggered check', async ({ onTestFinished }) => {
    const root = temp(onTestFinished);
    const { create, wait, manager, report } = project(root, 'ask');
    const id = create({ mode: 'strict', checks: ['test'] });
    await wait();
    expect(report()?.checks[0].status).toBe('skipped');
    const approve = vi.fn().mockResolvedValue(true);
    await manager.verifyTask('c', { id }, approve);
    expect(approve).toHaveBeenCalledWith(root, 'npm test');
    expect(report()?.status).toBe('passed');
  });
  it('rechecks permission after confirmation and never executes a newly prohibited command', async ({
    onTestFinished
  }) => {
    const { manager, create, report, pane, wait } = project(temp(onTestFinished), 'ask');
    const id = create({ mode: 'strict', checks: ['test'] });
    await wait();
    await manager.verifyTask('c', { id }, async () => {
      manager.syncPaneDescriptor({ ...pane, approvalMode: 'read-only' }, 'c');
      return true;
    });
    expect(report()?.checks[0].status).toBe('skipped');
  });
  it('cancels verification, blocks acceptance while running and permits a fresh check', async ({
    onTestFinished
  }) => {
    const { manager, create, report, wait } = project(temp(onTestFinished), 'ask');
    const id = create({ mode: 'strict', checks: ['test'] });
    await wait();
    const gate = createGate();
    const entered = createGate();
    const running = manager.verifyTask('c', { id }, async () => {
      entered.resolve();
      await gate.promise;
      return true;
    });
    await entered.promise;
    await expect(
      manager.acceptTask('c', { type: 'accept', id, reportId: report()!.id })
    ).rejects.toThrow();
    await expect(manager.verifyTask('c', { id })).rejects.toThrow();
    await manager.verifyTask('c', { id, stop: true });
    gate.resolve();
    await running;
    expect(report()?.status).toBe('cancelled');
    await manager.verifyTask('c', { id }, async () => true);
    expect(report()?.status).toBe('passed');
  });
  it('detects changes made by a verification script itself', async ({ onTestFinished }) => {
    const root = temp(onTestFinished);
    writeFileSync(
      path.join(root, 'package.json'),
      JSON.stringify({ scripts: { test: 'node change.cjs' } })
    );
    writeFileSync(path.join(root, 'change.cjs'), "require('fs').writeFileSync('other','changed')");
    const { create, wait, report } = project(root);
    create({ mode: 'strict', checks: ['test'] });
    await wait();
    expect(report()?.status).toBe('stale');
  });
  it('does not let orchestrator-supplied plans start project scripts', async ({ onTestFinished }) => {
    const { manager, tasks } = project(temp(onTestFinished));
    manager.taskAction(
      'c',
      {
        type: 'create',
        spec: { title: 'task', assignee: 'lead', verification: { mode: 'strict', checks: ['build'] } }
      },
      'auto',
      1
    );
    await vi.waitFor(() => expect(tasks()[0].status).toBe('reviewing'));
    expect(tasks()[0].verification).toBeUndefined();
  });
  it('captures staged and unstaged diffs and invalidates a change to an untracked file', async ({
    onTestFinished
  }) => {
    const root = temp(onTestFinished);
    const { execFileSync } = await import('node:child_process');
    const git = (...args: string[]) => execFileSync('git', args, { cwd: root, windowsHide: true });
    git('init', '-q');
    git('config', 'core.autocrlf', 'false');
    writeFileSync(path.join(root, 'notes.txt'), 'staged text\n');
    git('add', 'notes.txt');
    writeFileSync(path.join(root, 'notes.txt'), 'changed text\n');
    const { create, wait, manager, report } = project(root, 'read-only');
    const id = create({ mode: 'strict', checks: ['diff'] });
    await wait();
    expect(report()?.status).toBe('passed');
    expect(report()?.checks[0].output).toContain('+staged text');
    expect(report()?.checks[0].output).toContain('+changed text');
    writeFileSync(path.join(root, 'package.json'), '{}');
    await expect(
      manager.acceptTask('c', { type: 'accept', id, reportId: report()!.id })
    ).rejects.toThrow();
    expect(report()?.status).toBe('stale');
    writeFileSync(path.join(root, 'notes.txt'), 'trailing spaces   \n');
    await manager.verifyTask('c', { id });
    expect(report()?.checks[0].status).toBe('failed');
  });
});
