import { AssistantService } from '../core/assistantModels';
import type { AssistantRequest } from '../../shared/assistantModels';
import { askUserTool } from '../../shared/questions';
import { resolveContextWindow } from '../../shared/contextWindow';
import {
  estimateMessageTokens,
  estimateTextTokens,
  estimateToolDefinitionTokens
} from '../../shared/tokenEstimate';
import { BrowserWindow, dialog, ipcMain } from 'electron';
import { writeFileSync } from 'node:fs';
import type { Preset, PresetAction } from '../../shared/ensemblePresets';
import { proposalTool } from '../../shared/ensembleSuggestions';
import { encodePreset } from '../../shared/presetFile';
import type { JoinRequest } from '../../shared/team';
import type { ModelCatalog } from '../core/catalog';
import type { McpManager } from '../core/mcp';
import type { PresetStore } from '../core/presetStore';
import { loadProjectContext } from '../core/projectContext';
import { buildSystemPrompt, DEFAULT_PROMPT_PROFILES } from '../core/prompts';
import { ledger } from '../core/runtimeLedger';
import type { SessionManager } from '../core/sessionManager';
import { discoverSkillsAndCommands } from '../core/skills';
import type { WorkspaceStore } from '../core/store';
import { toolRegistry } from '../core/toolRegistry';
import {
  BUILTIN_TOOLS,
  COLLAB_TOOLS,
  MEMORY_TOOLS,
  ORCHESTRATOR_TOOLS,
  taskToolsFor
} from '../core/tools';
import type {
  ApprovalDecision,
  ContextInspectionResult,
  HarnessConfig,
  LlmMessage,
  NotesAction,
  PaneDescriptor,
  TaskAction,
  VerifyRequest,
  WorkspaceAction
} from '../core/types';

export interface PaneIpcDeps {
  getMainWindow: () => BrowserWindow | null;
  recordUsage: (record: import('../core/types').UsageRecord) => void;
  getConfig: () => HarnessConfig;
  getWorkspaceStore: () => WorkspaceStore;
  getPresetStore: () => PresetStore;
  getModelCatalog: () => ModelCatalog;
  sessionManager: SessionManager;
  mcpManager: McpManager;
}

/**
 * Registers Multi-Pane execution, Ensemble presets/invitations, White-Box Context Inspector,
 * Project Notes, Task Board, Verification Gates, Worktree actions, and Shared Board IPC handlers.
 */
export function registerPaneIpc(deps: PaneIpcDeps): AssistantService {
  const {
    getMainWindow,
    getConfig,
    getWorkspaceStore,
    getPresetStore,
    getModelCatalog,
    sessionManager,
    mcpManager
  } = deps;

  const assistant = new AssistantService({
    config: getConfig, store: () => getWorkspaceStore().getData(),
    usage: deps.recordUsage, estimate: (...args) => getModelCatalog().estimateCost(...args)
  });
  ipcMain.handle('assistant:request', (event, req: AssistantRequest) => {
    if (event.sender !== getMainWindow()?.webContents) return '';
    return assistant.run(req);
  });
  ipcMain.on('assistant:cancel', (event, id: string) => {
    if (event.sender === getMainWindow()?.webContents) assistant.cancel(id);
  });

  ipcMain.handle(
    'assistant:generateTitle',
    async (
      event,
      opts: { conversationId: string; paneId: string; userText: string; assistantText: string }
    ) => {
      if (event.sender !== getMainWindow()?.webContents) return { title: '' };
      const title = await assistant.generateTitle(opts);
      if (!title) return { title: '' };
      const store = getWorkspaceStore().renameConversation(opts.conversationId, title, true);
      return { title, store };
    }
  );

  // --- Ensemble Presets & Team Invitations IPC ---
  ipcMain.handle('ensemble:export', async (_event, preset: Preset) => {
    const win = getMainWindow();
    if (!win) return false;
    const text = encodePreset(preset);
    const res = await dialog.showSaveDialog(win, {
      defaultPath: 'half-harness.ensemble.json',
      filters: [{ name: 'Half Harness Ensemble', extensions: ['json'] }]
    });
    if (res.canceled || !res.filePath) return false;
    if (!/\.json$/i.test(res.filePath)) throw Error('Expected a .json file');
    writeFileSync(res.filePath, text, 'utf8');
    return true;
  });

  ipcMain.handle('ensemble:join', (_event, request: JoinRequest) =>
    sessionManager.joinTeam(request, (conv) =>
      getWorkspaceStore().saveConversation(conv, { keepActive: true })
    )
  );

  ipcMain.handle('ensemble:presets', (_event, project: string | null, action: PresetAction) => {
    if (project !== null && !getWorkspaceStore().getData().projects.some((p) => p.id === project)) {
      throw Error('Project unavailable');
    }
    return getPresetStore().act(project, action, getConfig());
  });

  // --- Multi-Pane Execution IPC ---
  ipcMain.handle(
    'pane:sync',
    (_event, descriptor: PaneDescriptor, conversationId?: string | null, initialHistory?: LlmMessage[]) => {
      sessionManager.syncPaneDescriptor(descriptor, conversationId, initialHistory);
      return { ok: true };
    }
  );

  ipcMain.handle('pane:remove', (_event, paneId: string) => {
    sessionManager.removePane(paneId);
    return { ok: true };
  });

  ipcMain.handle(
    'pane:run',
    async (
      _event,
      paneId: string,
      descriptor: PaneDescriptor,
      history: LlmMessage[],
      relayDepth = 0,
      userMessageId?: string,
      conversationId?: string | null,
      interruptRunId?: string,
      remote?: boolean
    ) => {
      if (
        remote &&
        (descriptor.protocol === 'local-cli' ||
          !conversationId ||
          (interruptRunId && !sessionManager.isCurrentRun(paneId, conversationId, interruptRunId)))
      ) {
        return { ok: false };
      }
      if (
        interruptRunId &&
        (!conversationId ||
          paneId !== descriptor.id ||
          !sessionManager.interruptForPrompt(paneId, conversationId, interruptRunId))
      ) {
        return { ok: false };
      }
      void sessionManager.runPane(
        paneId,
        descriptor,
        history,
        relayDepth,
        userMessageId,
        conversationId,
        remote ? 'ask' : undefined
      );
      return { ok: true };
    }
  );

  ipcMain.handle('pane:answer', (_event, paneId: string, input: import('../../shared/questions').AnswerInput) =>
    ({ ok: sessionManager.answerQuestions(paneId, input) })
  );
  ipcMain.handle('pane:instruct', (_event, paneId: string, input: import('../../shared/types').RunInstruction) =>
    ({ ok: sessionManager.instructPane(paneId, input) })
  );

  ipcMain.handle(
    'pane:abort',
    (_event, paneId: string, expected?: { cid: string; run: string }) => {
      if (expected && !sessionManager.isCurrentRun(paneId, expected.cid, expected.run))
        return { ok: false };
      sessionManager.abortPane(paneId);
      return { ok: true };
    }
  );

  ipcMain.handle('pane:clear', (_event, paneId: string) => {
    sessionManager.clearPaneHistory(paneId);
    return { ok: true };
  });

  ipcMain.handle(
    'pane:compact',
    async (_event, paneId: string, descriptor: PaneDescriptor, history: LlmMessage[]) =>
      sessionManager.compactPane(paneId, descriptor, history)
  );

  ipcMain.handle(
    'pane:approve',
    (_event, paneId: string, requestId: string, decision: ApprovalDecision) => {
      sessionManager.resolveApproval(paneId, requestId, decision);
      return { ok: true };
    }
  );

  ipcMain.handle(
    'pane:forward',
    async (
      _event,
      opts: { fromHandle: string; targetPaneId: string; content: string; autoRun: boolean }
    ) => {
      await sessionManager.humanForward(opts);
      return { ok: true };
    }
  );

  // --- Project Notes & White-Box Context Inspector IPC ---
  ipcMain.handle('context:notes', (_event, project: string, action: NotesAction) => {
    const store = getWorkspaceStore().getData();
    if (!store.projects.some((p) => p.id === project)) throw Error('项目不存在');
    return sessionManager.projectNotes(project, action, store.conversations);
  });

  ipcMain.handle(
    'context:inspect',
    (
      _event,
      descriptor: PaneDescriptor,
      history: LlmMessage[],
      scope?: { projectId: string | null; conversationId: string | null }
    ): ContextInspectionResult => {
      const cur = getConfig();
      const store = getWorkspaceStore().getData();
      const cid = scope ? scope.conversationId : store.activeConversationId;
      const projectId = scope ? scope.projectId : store.activeProjectId;
      if (cid && !store.conversations.some((c) => c.id === cid && c.projectId === projectId)) {
        throw Error('会话项目已变化');
      }
      const activeProj = store.projects.find((p) => p.id === projectId);
      const directory = descriptor.workspaceId
        ? sessionManager.terminalDirectory(cid ?? '', descriptor.workspaceId)
        : activeProj?.path ?? '';
      const profile =
        cur.promptProfiles.find((p) => p.id === descriptor.promptProfileId) ??
        cur.promptProfiles.find((p) => p.id === cur.activePromptProfileId) ??
        cur.promptProfiles[0] ??
        DEFAULT_PROMPT_PROFILES[0];

      const mcpTools = mcpManager.getTools();
      const pluginTools = toolRegistry.getDefinitions();
      const collabTools = [
        ...COLLAB_TOOLS,
        ...(cid && !descriptor.temporary && descriptor.protocol !== 'local-cli' ? [askUserTool] : []),
        ...(cid &&
        descriptor.protocol !== 'local-cli' &&
        cur.ensemble.suggestions !== 'off' &&
        store.conversations.some(
          (c) => c.id === cid && !c.muteEnsembleSuggestions && c.panes.length === 1
        )
          ? [proposalTool]
          : []),
        ...(cid && activeProj && profile.includeWorkspaceRules && descriptor.protocol !== 'local-cli'
          ? MEMORY_TOOLS
          : []),
        ...(cid
          ? taskToolsFor(
              descriptor.role === 'orchestrator' &&
                cur.orchestrator.enabled &&
                descriptor.executionMode !== 'plan'
            )
          : []),
        ...(descriptor.role === 'orchestrator' && cur.orchestrator.enabled ? ORCHESTRATOR_TOOLS : [])
      ];
      const allTools = [...BUILTIN_TOOLS, ...pluginTools, ...collabTools, ...mcpTools];

      const activeEp =
        cur.endpoints.find((e) => e.id === descriptor.endpointId) ??
        cur.endpoints.find((e) => e.id === cur.defaultEndpointId);
      const projectNotes = profile.includeWorkspaceRules
        ? sessionManager.notePrompt(activeProj?.id)
        : '';
      const assembledSystemPrompt = buildSystemPrompt({
        profile,
        projectNotes,
        isolated: !!descriptor.workspaceId,
        workspaceDir: directory,
        defaultScratchDir: cur.defaultScratchDir,
        approvalMode: descriptor.approvalMode,
        executionMode: descriptor.executionMode ?? 'execute',
        paneHandle: descriptor.handle,
        paneRole: descriptor.role,
        peers: sessionManager.listPanes(cid),
        sharedBoard: sessionManager.getSharedBoard(cid),
        ensemble: cur.ensemble,
        orchestrator: cur.orchestrator,
        tools: allTools,
        activeModel: descriptor.model || cur.defaultModel,
        providerName: activeEp?.name,
        protocol: descriptor.protocol,
        reasoningEffort: descriptor.reasoningEffort,
        extraDirectories: descriptor.workspaceId ? [] : activeProj?.extraDirectories
      });

      const projCtx = loadProjectContext(directory);
      const rulesChars = profile.includeWorkspaceRules
        ? projCtx.snapshot.rules
            .filter((r) => r.kind === 'rule')
            .reduce((s, r) => s + Math.min(12000, r.size), 0)
        : 0;
      const memoryChars = profile.includeWorkspaceRules
        ? Math.min(8000, projCtx.snapshot.memoryContent.length)
        : 0;
      const skillsSnap = discoverSkillsAndCommands(directory);
      const skillsChars = profile.includeWorkspaceRules
        ? skillsSnap.skills.reduce((s, sk) => s + sk.name.length + sk.description.length + 12, 0)
        : 0;
      const corePromptChars = Math.max(
        0,
        assembledSystemPrompt.length - rulesChars - memoryChars - skillsChars - projectNotes.length
      );
      const totalSystemTokens = estimateTextTokens(assembledSystemPrompt);
      const rulesTokens = profile.includeWorkspaceRules
        ? projCtx.snapshot.rules
            .filter((r) => r.kind === 'rule')
            .reduce((s, r) => s + Math.ceil(Math.min(12000, r.size) / 2.6), 0)
        : 0;
      const memoryTokens = profile.includeWorkspaceRules
        ? estimateTextTokens(projCtx.snapshot.memoryContent.slice(0, 8000))
        : 0;
      const notesTokens = projectNotes ? estimateTextTokens(projectNotes) : 0;
      const skillsTokens = profile.includeWorkspaceRules
        ? skillsSnap.skills.reduce(
            (s, sk) => s + estimateTextTokens(`${sk.name} ${sk.description}`) + 4,
            0
          )
        : 0;
      const corePromptTokens = Math.max(
        0,
        totalSystemTokens - rulesTokens - memoryTokens - notesTokens - skillsTokens
      );
      const toolTok = (t: (typeof allTools)[number]) => estimateToolDefinitionTokens(t);

      const buildGroup = (
        group: 'builtin' | 'collab' | 'plugin' | 'mcp',
        label: string,
        list: typeof allTools
      ) => {
        const scored = list
          .map((t) => ({ name: t.name, tokens: toolTok(t) }))
          .sort((a, b) => b.tokens - a.tokens);
        return {
          group,
          label,
          count: list.length,
          tokens: scored.reduce((s, x) => s + x.tokens, 0),
          topTools: scored.slice(0, 6)
        };
      };

      const toolGroups = [
        buildGroup('builtin', '内置核心工具', BUILTIN_TOOLS),
        buildGroup('collab', '编排与协奏工具', collabTools),
        buildGroup('plugin', '插件扩展工具', pluginTools),
        buildGroup('mcp', 'MCP 外部工具', mcpTools)
      ].filter((g) => g.count > 0);

      const toolsChars = JSON.stringify(
        allTools.map((t) => ({ name: t.name, desc: t.description, schema: t.inputSchema }))
      ).length;

      const toolsTokens = toolGroups.reduce((s, g) => s + g.tokens, 0);

      const messageBreakdown = history.map((m, index) => {
        const textChars = (m.content?.length ?? 0) + (m.reasoningContent?.length ?? 0);
        const imageCount = m.images?.length ?? 0;
        const toolCallChars = m.toolCalls?.length ? JSON.stringify(m.toolCalls).length : 0;
        const chars = textChars + toolCallChars + imageCount * 4000;
        return {
          index,
          role: m.role,
          preview: (m.content || (imageCount > 0 ? `[${imageCount} 张图片]` : ''))
            .replace(/\s+/g, ' ')
            .slice(0, 140),
          tokens: estimateMessageTokens(m),
          chars,
          imageCount,
          isCompacted:
            (m.content ?? '').startsWith('[Auto-Compacted') ||
            (m.content ?? '').startsWith('### 上下文压缩摘要')
        };
      });

      const historyChars = messageBreakdown.reduce((s, m) => s + m.chars, 0);
      const historyTokens = messageBreakdown.reduce((s, m) => s + m.tokens, 0);

      const sections = [
        {
          id: 'core',
          label: '内置/自定义系统提示词',
          chars: corePromptChars,
          tokens: corePromptTokens,
          color: '#3b82f6'
        },
        {
          id: 'rules',
          label: '项目规则 (AGENTS/CLAUDE.md)',
          chars: rulesChars,
          tokens: rulesTokens,
          color: '#8b5cf6'
        },
        ...(projectNotes
          ? [
              {
                id: 'notes',
                label: '项目笔记',
                chars: projectNotes.length,
                tokens: notesTokens,
                color: '#0ea5e9'
              }
            ]
          : []),
        {
          id: 'memory',
          label: '项目记忆 (MEMORY.md)',
          chars: memoryChars,
          tokens: memoryTokens,
          color: '#ec4899'
        },
        {
          id: 'skills',
          label: 'Skills 技能索引',
          chars: skillsChars,
          tokens: skillsTokens,
          color: '#14b8a6'
        },
        {
          id: 'tools',
          label: `工具 Schema (${allTools.length} 个)`,
          chars: toolsChars,
          tokens: toolsTokens,
          color: '#f59e0b'
        },
        {
          id: 'history',
          label: `对话历史 (${history.length} 条)`,
          chars: historyChars,
          tokens: historyTokens,
          color: '#10b981'
        }
      ];

      const baseTokens = sections
        .filter((s) => s.id !== 'history')
        .reduce((sum, s) => sum + s.tokens, 0);
      const turnGrowth: Array<{
        turn: number;
        label: string;
        cumulativeTokens: number;
        addedTokens: number;
      }> = [];
      let runningCum = baseTokens;
      let turnNum = 0;
      let bucketTokens = 0;
      for (const item of messageBreakdown) {
        if (item.role === 'user') {
          if (turnNum > 0) {
            runningCum += bucketTokens;
            turnGrowth.push({
              turn: turnNum,
              label: `第 ${turnNum} 轮`,
              cumulativeTokens: runningCum,
              addedTokens: bucketTokens
            });
          }
          turnNum++;
          bucketTokens = item.tokens;
        } else {
          if (turnNum === 0) turnNum = 1;
          bucketTokens += item.tokens;
        }
      }
      if (turnNum > 0) {
        runningCum += bucketTokens;
        turnGrowth.push({
          turn: turnNum,
          label: `第 ${turnNum} 轮`,
          cumulativeTokens: runningCum,
          addedTokens: bucketTokens
        });
      }

      const ep = cur.endpoints.find((e) => e.id === descriptor.endpointId);
      const modelMeta = ep?.models.find((m) => m.id === descriptor.model);
      const catMeta = getModelCatalog()?.lookup(descriptor.model, descriptor.protocol);
      const contextWindow = resolveContextWindow({
        sessionOverride: descriptor.contextWindowOverride,
        modelContextWindow: modelMeta?.contextWindow,
        catalogContextWindow: catMeta?.contextWindow,
        modelId: descriptor.model
      });

      return {
        totalTokens: sections.reduce((s, x) => s + x.tokens, 0),
        contextWindow,
        model: descriptor.model || '(未选择模型)',
        sections,
        assembledSystemPrompt,
        toolGroups,
        messageBreakdown,
        turnGrowth
      };
    }
  );

  // --- Worktree, Interruption Ledger, Task Board & Shared Board IPC ---
  ipcMain.handle('workspace:action', (_event, id: string, action: WorkspaceAction) => {
    if (!getWorkspaceStore().getData().conversations.some((c) => c.id === id)) {
      throw Error('会话不存在');
    }
    return sessionManager.workspaceAction(id, action);
  });

  ipcMain.handle('runtime:interruptions', (_event, id: string, remove?: string) => {
    const conv = getWorkspaceStore().getData().conversations.find((c) => c.id === id);
    if (!conv) return [];
    return ledger.list(id, conv.projectId, remove);
  });

  ipcMain.handle('tasks:list', (_event, id: string) => sessionManager.listTasks(id));

  ipcMain.handle('tasks:act', (_event, id: string, action: TaskAction) => {
    if (!getWorkspaceStore().getData().conversations.some((c) => c.id === id)) {
      throw Error('会话不存在');
    }
    return action.type === 'accept'
      ? sessionManager.acceptTask(id, action)
      : sessionManager.taskAction(id, action);
  });

  ipcMain.handle('tasks:verify', (_event, id: string, request: VerifyRequest) => {
    if (!getWorkspaceStore().getData().conversations.some((c) => c.id === id)) {
      throw Error('会话不存在');
    }
    return sessionManager.verifyTask(id, request, async (cwd, command) => {
      const win = getMainWindow();
      if (!win || win.isDestroyed()) return false;
      const result = await dialog.showMessageBox(win, {
        type: 'question',
        title: 'Half Harness',
        message: command,
        detail: cwd,
        buttons: ['取消 / Cancel', '运行 / Run'],
        defaultId: 0,
        cancelId: 0
      });
      return result.response === 1;
    });
  });

  ipcMain.handle('board:get', (_event, id?: string | null) =>
    sessionManager.getSharedBoard(
      id === undefined ? getWorkspaceStore().getData().activeConversationId : id
    )
  );

  ipcMain.handle('board:set', (_event, content: string, id: string | null, silent?: boolean) => {
    sessionManager.setSharedBoard(content, id, Boolean(silent));
    return { ok: true };
  });
  return assistant;
}
