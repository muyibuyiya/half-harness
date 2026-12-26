import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const singleInferenceMock = vi.fn();

vi.mock('../electron/core/runtimeHost', () => ({
  singleInference: (...args: unknown[]) => singleInferenceMock(...args),
  runtimeHost: {
    configure: vi.fn(),
    stop: vi.fn(),
    run: vi.fn()
  }
}));

import { buildSystemPrompt, DEFAULT_PROMPT_PROFILES } from '../electron/core/prompts';
import { SnapshotStore } from '../electron/core/snapshots';
import { runHeadlessSubagent } from '../electron/core/subagent';
import { ORCHESTRATOR_TOOLS } from '../electron/core/tools';
import type { ApiEndpointConfig, HarnessConfig, PaneDescriptor } from '../shared/types';

function makeBaseConfig(workspaceDir: string, workerApprovalMode: 'read-only' | 'ask' | 'auto' = 'read-only'): HarnessConfig {
  const mainEp: ApiEndpointConfig = {
    id: 'ep-main',
    name: 'Main API',
    protocol: 'openai-compatible',
    baseUrl: 'https://api.example.com/v1',
    apiKey: 'sk-test',
    enabled: true,
    models: [
      { id: 'main-model', enabled: true },
      { id: 'pool-model', enabled: true },
      { id: 'unapproved-model', enabled: true }
    ]
  };
  return {
    theme: 'light',
    layoutDensity: 'engineering',
    sendShortcut: 'enter',
    queueBehavior: 'queue',
    approvalMode: 'auto',
    workspaceDir,
    defaultProjectsDir: workspaceDir,
    defaultScratchDir: workspaceDir,
    onboardingCompleted: true,
    autoCheckUpdates: false,
    activePromptProfileId: 'engineering',
    promptProfiles: structuredClone(DEFAULT_PROMPT_PROFILES),
    endpoints: [mainEp],
    defaultEndpointId: 'ep-main',
    defaultModel: 'main-model',
    defaultReasoningEffort: 'medium',
    orchestrator: {
      enabled: true,
      plannerEndpointId: null,
      plannerModel: '',
      workerEndpointId: null,
      workerModel: '',
      workerApprovalMode,
      plannerInstruction: ''
    },
    ensemble: {
      busEnabled: true,
      maxAutoRelayHops: 3,
      injectSharedBoard: true,
      workerPool: [{ endpointId: 'ep-main', model: 'pool-model' }]
    },
    mcpServers: [],
    preventSleep: false,
    minimizeToTray: false,
    stepDetailLevel: 'concise',
    language: 'zh-CN',
    fontFamily: 'misans',
    customFontFamily: '',
    fontSize: 14,
    fontWeight: 400,
    highContrast: false,
    accentColor: '',
    notifications: { enabled: false, onlyWhenUnfocused: true, soundEnabled: false, volume: 0 },
    shortcuts: {
      search: 'Ctrl+K',
      newChat: 'Ctrl+N',
      settings: 'Ctrl+,',
      toggleSidebar: 'Ctrl+B',
      toggleTerminal: 'Ctrl+J',
      navBack: 'Alt+ArrowLeft',
      navForward: 'Alt+ArrowRight',
      prevConv: 'Alt+ArrowUp',
      nextConv: 'Alt+ArrowDown'
    },
    permissions: { allowCommandPrefixes: [], denyCommandPatterns: ['rm -rf /'] },
    hooks: { enabled: false, afterFileEditCommand: '', afterTurnCommand: '' },
    browser: { linkOpenMode: 'builtin', downloadDir: workspaceDir, allowUrlPatterns: [], denyUrlPatterns: [] }
  };
}

describe('Headless Single-Pane Orchestrator & Ensemble Separation', () => {
  const dirs: string[] = [];

  afterEach(() => {
    singleInferenceMock.mockReset();
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it('distinguishes single-pane headless orchestrator prompt from multi-window ensemble prompt', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'hh-orch-prompt-'));
    dirs.push(dir);
    const config = makeBaseConfig(dir);

    const leadPane: PaneDescriptor = {
      id: 'p1',
      handle: 'lead',
      title: 'Lead',
      endpointId: 'ep-main',
      model: 'main-model',
      reasoningEffort: 'medium',
      approvalMode: 'auto',
      promptProfileId: 'engineering',
      role: 'orchestrator'
    };
    const peerPane: PaneDescriptor = {
      ...leadPane,
      id: 'p2',
      handle: 'reviewer',
      title: 'Reviewer',
      role: 'standard'
    };

    const singlePrompt = buildSystemPrompt({
      profile: DEFAULT_PROMPT_PROFILES[0],
      workspaceDir: dir,
      approvalMode: 'auto',
      paneHandle: 'lead',
      paneRole: 'orchestrator',
      peers: [leadPane],
      sharedBoard: '',
      ensemble: config.ensemble,
      orchestrator: config.orchestrator,
      tools: ORCHESTRATOR_TOOLS
    });
    expect(singlePrompt).toContain('Single-Pane Headless Orchestrator');
    expect(singlePrompt).toContain('delegate_subagent');
    expect(singlePrompt).not.toContain('Ensemble (协奏) Context');

    const multiPrompt = buildSystemPrompt({
      profile: DEFAULT_PROMPT_PROFILES[0],
      workspaceDir: dir,
      approvalMode: 'auto',
      paneHandle: 'lead',
      paneRole: 'orchestrator',
      peers: [leadPane, peerPane],
      sharedBoard: '',
      ensemble: config.ensemble,
      orchestrator: config.orchestrator,
      tools: ORCHESTRATOR_TOOLS
    });
    expect(multiPrompt).toContain('Multi-Window Ensemble Orchestrator');
    expect(multiPrompt).toContain('Ensemble (协奏) Context');
  });

  it('enforces workerPool authorization and temporary-seat lock on delegate_subagent', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'hh-orch-auth-'));
    dirs.push(dir);
    const config = makeBaseConfig(dir, 'read-only');
    const ep = config.endpoints[0];
    const mcpStub = { callTool: vi.fn() } as unknown as import('../electron/core/mcp').McpManager;
    const snap = new SnapshotStore();

    // Unauthorized model is rejected before any inference call
    await expect(
      runHeadlessSubagent({
        role: 'Analyst',
        task: 'Inspect architecture',
        requestedModel: 'unapproved-model',
        parentApprovalMode: 'auto',
        parentExecutionMode: 'execute',
        config,
        fallbackEndpoint: ep,
        fallbackModel: 'main-model',
        workspaceDir: dir,
        mcpManager: mcpStub,
        snapshotStore: snap
      })
    ).rejects.toThrow(/not authorized/i);
    expect(singleInferenceMock).not.toHaveBeenCalled();

    // Temporary seat (with beforeSend guard) cannot jump to pool-model
    await expect(
      runHeadlessSubagent({
        beforeSend: () => undefined,
        role: 'Analyst',
        task: 'Inspect architecture',
        requestedModel: 'pool-model',
        parentApprovalMode: 'auto',
        parentExecutionMode: 'execute',
        config,
        fallbackEndpoint: ep,
        fallbackModel: 'main-model',
        workspaceDir: dir,
        mcpManager: mcpStub,
        snapshotStore: snap
      })
    ).rejects.toThrow(/restricted to its authorized model/i);

    // Authorized pool-model runs cleanly in read-only mode
    singleInferenceMock.mockResolvedValueOnce({
      text: 'Summary from authorized pool model.',
      toolCalls: [],
      usage: { inputTokens: 120, outputTokens: 45 }
    });
    const okRes = await runHeadlessSubagent({
      role: 'Analyst',
      task: 'Inspect architecture',
      requestedModel: 'pool-model',
      parentApprovalMode: 'auto',
      parentExecutionMode: 'execute',
      config,
      fallbackEndpoint: ep,
      fallbackModel: 'main-model',
      workspaceDir: dir,
      mcpManager: mcpStub,
      snapshotStore: snap
    });
    expect(okRes.model).toBe('pool-model');
    expect(okRes.mode).toBe('read-only');
    expect(okRes.output).toContain('Summary from authorized pool model.');
  });

  it('caps execute subagent to read-only in plan mode, and executes scoped edits with snapshots when authorized', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'hh-orch-exec-'));
    dirs.push(dir);
    writeFileSync(path.join(dir, 'hello.txt'), 'old value\n', 'utf8');
    const config = makeBaseConfig(dir, 'auto');
    const ep = config.endpoints[0];
    const mcpStub = { callTool: vi.fn() } as unknown as import('../electron/core/mcp').McpManager;
    const snap = new SnapshotStore();

    // 1. Plan mode forces read-only even when mode='execute' is requested
    singleInferenceMock.mockResolvedValueOnce({
      text: 'Read-only analysis only.',
      toolCalls: [],
      usage: { inputTokens: 80, outputTokens: 20 }
    });
    const planRes = await runHeadlessSubagent({
      role: 'Implementer',
      task: 'Update hello.txt',
      mode: 'execute',
      parentApprovalMode: 'auto',
      parentExecutionMode: 'plan',
      config,
      fallbackEndpoint: ep,
      fallbackModel: 'main-model',
      workspaceDir: dir,
      mcpManager: mcpStub,
      snapshotStore: snap
    });
    expect(planRes.mode).toBe('read-only');

    // 2. Authorized execute mode applies scoped edit and records changedFiles
    singleInferenceMock
      .mockResolvedValueOnce({
        text: '',
        toolCalls: [
          {
            id: 'tc-1',
            name: 'write_file',
            args: { path: 'hello.txt', content: 'new value from subagent\n' }
          }
        ],
        usage: { inputTokens: 100, outputTokens: 30 }
      })
      .mockResolvedValueOnce({
        text: 'Updated hello.txt successfully.',
        toolCalls: [],
        usage: { inputTokens: 120, outputTokens: 25 }
      });

    const progressUpdates: string[] = [];
    const execRes = await runHeadlessSubagent({
      role: 'Implementer',
      task: 'Update hello.txt',
      mode: 'execute',
      parentApprovalMode: 'auto',
      parentExecutionMode: 'execute',
      turnMessageId: 'turn-1',
      config,
      fallbackEndpoint: ep,
      fallbackModel: 'main-model',
      workspaceDir: dir,
      mcpManager: mcpStub,
      snapshotStore: snap,
      onProgress: (log) => progressUpdates.push(log)
    });

    expect(execRes.mode).toBe('execute');
    expect(execRes.changedFiles).toHaveLength(1);
    expect(readFileSync(path.join(dir, 'hello.txt'), 'utf8')).toBe('new value from subagent\n');
    expect(progressUpdates.some((l) => l.includes('无头子代理 · Implementer'))).toBe(true);
  });
});
