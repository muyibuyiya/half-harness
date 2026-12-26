import { closeAction, exitAction } from './core/runtimeLifecycle';
import {ledger} from './core/runtimeLedger';
import {runtimeHost} from './core/runtimeHost';
import {scheduler} from './core/scheduler';
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, Notification, powerSaveBlocker, shell, Tray } from 'electron';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AutomationManager } from './core/automations';
import { EmbeddedBrowserController } from './core/browserController';
import { ModelCatalog } from './core/catalog';
import { cliSessionStore } from './core/cliSessionStore';
import {
  buildPortableConfigExport,
  buildSanitizedDiagnosticBundle,
  mergeImportedConfig
} from './core/diagnostics';
import { extractDocumentText, isSupportedDocumentPath } from './core/documents';
import {
  createGitWorktree,
  generateAiCommitMessage,
  getGitDiff,
  getGitStatus,
  gitStageAndCommit,
  removeGitWorktree
} from './core/git';
import { discoverLocalMcpServers } from './core/importers';
import { McpManager } from './core/mcp';
import { PluginManager } from './core/plugins';
import { PluginRuntime } from './core/pluginRuntime';
import { BackgroundProcessManager } from './core/processManager';
import { loadProjectContext, saveProjectMemory } from './core/projectContext';
import {
  buildSystemPrompt,
  DEFAULT_ORCHESTRATOR_INSTRUCTION,
  DEFAULT_PROMPT_PROFILES,
  registerPluginRulesProvider
} from './core/prompts';
import { discoverProviderModels } from './core/providers/models';
import { detectLocalClis } from './core/providers/localCli';
import { inferReasoningProfile } from './core/reasoning';
import { decryptSecret, encryptSecret, isSecretEncryptionAvailable } from './core/secretStore';
import { SessionManager } from './core/sessionManager';
import {
  createStarterSkillOrCommand,
  discoverSkillsAndCommands,
  registerPluginSkillsProvider
} from './core/skills';
import { SnapshotStore } from './core/snapshots';
import { WorkspaceStore } from './core/store';
import { TerminalManager } from './core/terminal';
import { toolRegistry } from './core/toolRegistry';
import {
  BUILTIN_TOOLS,
  COLLAB_TOOLS,
  taskToolsFor,
  MEMORY_TOOLS,
  listWorkspaceFiles,
  ORCHESTRATOR_TOOLS,
  registerBrowserController,
  registerPluginCreator,
  registerProcessManager,
  resolveWorkspacePath
} from './core/tools';
import { AppUpdater } from './core/updater';
import { hydratePosixPath } from './core/platform';
import { UsageStore } from './core/usageStore';
import { APP_VERSION } from '../shared/version';
import { registerRuntimeIpc } from './ipc/registerRuntimeIpc';
import type {
  ApiEndpointConfig,
  ApiProtocol,
  ApprovalDecision,
  AutomationStatus,
  AutomationTask,
  ContextInspectionResult,
  ConversationRecord,
  HarnessConfig,
  LlmMessage,
  ModelConfigItem,
  PaneDescriptor,
  PluginSourceKind,
  ProjectCustomizationItem,
  ProjectCustomizationSummary,
  ProjectRecord,
  ShortcutActionId,
  ThemeMode
} from './core/types';

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let powerSaveId: number | null = null;
let isQuitting = false;

// Clean Windows notification identity (replaces raw "electron.app.Half Harness")
app.setName('Half Harness');
if (process.platform === 'win32') {
  app.setAppUserModelId('Half Harness');
} else {
  hydratePosixPath();
}

function extractStartupFolderArg(argv: string[]): string | null {
  for (const raw of argv.slice(1)) {
    if (!raw || raw.startsWith('-') || raw.endsWith('.js') || raw.endsWith('.cjs') || raw.endsWith('.asar')) {
      continue;
    }
    try {
      const resolved = path.resolve(raw);
      if (existsSync(resolved) && statSync(resolved).isDirectory()) {
        return resolved;
      }
    } catch {
      // ignore invalid path arg
    }
  }
  return null;
}

const gotSingleLock = app.requestSingleInstanceLock();
if (!gotSingleLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    const folder = extractStartupFolderArg(argv);
    if (folder && workspaceStore) {
      const proj = workspaceStore.upsertProject(folder);
      currentConfig = { ...currentConfig, workspaceDir: proj.path };
      saveConfig(currentConfig);
    }
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}
const mcpManager = new McpManager();
const snapshotStore = new SnapshotStore();
const processManager = new BackgroundProcessManager();
registerProcessManager(processManager);
processManager.setOnChanged(() => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('agent:event', {
      type: 'processes_updated',
      processes: processManager.list()
    });
  }
});
let workspaceStore: WorkspaceStore;
import { validWorkerPool } from '../shared/team';
import { proposalTool } from '../shared/ensembleSuggestions';
import { encodePreset } from '../shared/presetFile';

ipcMain.handle('ensemble:export', async (_event, preset: import('../shared/ensemblePresets').Preset) => {
  if (!mainWindow) return false;
  const text = encodePreset(preset);
  const res = await dialog.showSaveDialog(mainWindow, {
    defaultPath: 'half-harness.ensemble.json',
    filters: [{ name: 'Half Harness Ensemble', extensions: ['json'] }]
  });
  if (res.canceled || !res.filePath) return false;
  if (!/\.json$/i.test(res.filePath)) throw Error('Expected a .json file');
  writeFileSync(res.filePath, text, 'utf8');
  return true;
});

import { PresetStore } from './core/presetStore';
const presetStore = () => new PresetStore(path.join(app.getPath('userData'),'ensemble-presets.json'));
ipcMain.handle('ensemble:join',(_event,request:import('../shared/team').JoinRequest)=>
  sessionManager.joinTeam(request,conv=>workspaceStore.saveConversation(conv,{keepActive:true})));
ipcMain.handle('ensemble:presets', (_event, project:string|null, action:import('../shared/ensemblePresets').PresetAction) => {
  if(project!==null && !workspaceStore.getData().projects.some(p=>p.id===project))throw Error('Project unavailable');
  return presetStore().act(project,action,currentConfig);
});
let modelCatalog: ModelCatalog;
let usageStore: UsageStore;
let automationManager: AutomationManager;
let pluginManager: PluginManager;
const pluginRuntime = new PluginRuntime();
let browserController: EmbeddedBrowserController;

function syncProgrammablePluginRuntime() {
  if (!pluginManager) return [];
  const panels = pluginRuntime.sync(pluginManager.listInstalled());
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('agent:event', { type: 'plugins_updated', panels });
  }
  return panels;
}

async function syncAllMcpServers() {
  const pluginMcps = pluginManager ? pluginManager.getActiveBundle().mcpServers : [];
  syncProgrammablePluginRuntime();
  return mcpManager.syncConfigs([...currentConfig.mcpServers, ...pluginMcps]);
}

const terminalManager = new TerminalManager({
  onData: (data, stream) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('agent:event', { type: 'terminal_data', data, stream });
    }
  },
  onStatus: (running, cwd, mode) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('agent:event', { type: 'terminal_status', running, cwd, mode });
    }
  }
});

function resolveAppIconPath(): string | undefined {
  const candidates =
    process.platform === 'win32'
      ? [
          path.join(__dirname, '../assets/icon.ico'),
          path.join(__dirname, '../assets/icon.png'),
          path.join(process.cwd(), 'assets/icon.ico'),
          path.join(process.cwd(), 'assets/icon.png')
        ]
      : [
          path.join(__dirname, '../assets/icon.png'),
          path.join(process.cwd(), 'assets/icon.png')
        ];
  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  return undefined;
}

function setupApplicationMenu(): void {
  if (process.platform !== 'darwin') return;
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: 'Half Harness',
        submenu: [
          { role: 'about' },
          { type: 'separator' },
          { role: 'services' },
          { type: 'separator' },
          { role: 'hide' },
          { role: 'hideOthers' },
          { role: 'unhide' },
          { type: 'separator' },
          { role: 'quit' }
        ]
      },
      {
        label: 'Edit',
        submenu: [
          { role: 'undo' },
          { role: 'redo' },
          { type: 'separator' },
          { role: 'cut' },
          { role: 'copy' },
          { role: 'paste' },
          { role: 'pasteAndMatchStyle' },
          { role: 'delete' },
          { role: 'selectAll' }
        ]
      },
      {
        label: 'View',
        submenu: [
          { role: 'reload' },
          { role: 'forceReload' },
          { role: 'toggleDevTools' },
          { type: 'separator' },
          { role: 'resetZoom' },
          { role: 'zoomIn' },
          { role: 'zoomOut' },
          { type: 'separator' },
          { role: 'togglefullscreen' }
        ]
      },
      {
        label: 'Window',
        submenu: [
          { role: 'minimize' },
          { role: 'zoom' },
          { type: 'separator' },
          { role: 'front' }
        ]
      }
    ])
  );
}

function getConfigPath(): string {
  return path.join(app.getPath('userData'), 'config-v3.json');
}

function getLegacyConfigPath(): string {
  return path.join(app.getPath('userData'), 'config.json');
}

const DEFAULT_SHORTCUTS: Record<ShortcutActionId, string> = {
  search: 'Ctrl+K',
  newChat: 'Ctrl+N',
  settings: 'Ctrl+,',
  toggleSidebar: 'Ctrl+B',
  toggleTerminal: 'Ctrl+J',
  navBack: 'Alt+ArrowLeft',
  navForward: 'Alt+ArrowRight',
  prevConv: 'Alt+ArrowUp',
  nextConv: 'Alt+ArrowDown'
};

function defaultConfig(): HarnessConfig {
  return {
    theme: 'light',
    glassTint: 'prism',
    layoutDensity: 'engineering',
    sendShortcut: 'enter',
    queueBehavior: 'queue',
    approvalMode: 'ask',
    workspaceDir: '',
    defaultProjectsDir: path.join(os.homedir(), 'HalfHarnessProjects'),
    defaultScratchDir: path.join(os.homedir(), '.halfharness', 'scratch'),
    onboardingCompleted: false,
    autoCheckUpdates: true,
    hideUnboundProjectBanner: false,
    activePromptProfileId: 'engineering',
    promptProfiles: structuredClone(DEFAULT_PROMPT_PROFILES),
    endpoints: [],
    defaultEndpointId: null,
    defaultModel: '',
    defaultReasoningEffort: 'medium',
    orchestrator: {
      enabled: true,
      plannerEndpointId: null,
      plannerModel: '',
      workerEndpointId: null,
      workerModel: '',
      workerApprovalMode: 'read-only',
      plannerInstruction: DEFAULT_ORCHESTRATOR_INSTRUCTION
    },
    ensemble: {
      busEnabled: true,
      maxAutoRelayHops: 3,
      injectSharedBoard: true
    },
    mcpServers: [],
    preventSleep: false,
    minimizeToTray: false,
    stepDetailLevel: 'concise',
    language: 'system',
    fontFamily: 'misans',
    customFontFamily: '',
    fontSize: 14,
    fontWeight: 400,
    highContrast: false,
    accentColor: '',
    notifications: {
      enabled: true,
      onlyWhenUnfocused: true,
      soundEnabled: false,
      volume: 80
    },
    shortcuts: { ...DEFAULT_SHORTCUTS },
    permissions: {
      allowCommandPrefixes: ['git status', 'git diff', 'git log', 'npm run typecheck', 'tsc --noEmit'],
      denyCommandPatterns: ['rm -rf /', 'Remove-Item -Recurse -Force', 'format c:', 'diskpart', 'del /s /q', 'shutdown /s']
    },
    hooks: {
      enabled: false,
      afterFileEditCommand: '',
      afterTurnCommand: ''
    },
    browser: {
      linkOpenMode: 'builtin',
      downloadDir: path.join(os.homedir(), 'Downloads'),
      allowUrlPatterns: [],
      denyUrlPatterns: ['*bank*', '*paypal*', '*stripe.com/checkout*']
    }
  };
}

let currentConfig: HarnessConfig = defaultConfig();

function loadConfig(): HarnessConfig {
  const file = getConfigPath();
  const base = defaultConfig();

  if (existsSync(file)) {
    try {
      // Automatic one-time pre-1.0.0 safety backup before schema upgrades
      const preGaBackup = `${file}.pre-1.0.0.bak`;
      if (!existsSync(preGaBackup)) {
        try {
          writeFileSync(preGaBackup, readFileSync(file));
        } catch {
          // ignore backup failure
        }
      }
      const parsed = JSON.parse(readFileSync(file, 'utf8')) as Partial<HarnessConfig>;
      const theme: ThemeMode =
        parsed.theme === 'dark' || parsed.theme === 'frosted' || parsed.theme === 'liquid'
          ? parsed.theme
          : 'light';
      const profiles =
        Array.isArray(parsed.promptProfiles) && parsed.promptProfiles.length > 0
          ? parsed.promptProfiles
          : base.promptProfiles;
      const rawEndpoints = Array.isArray(parsed.endpoints) ? parsed.endpoints : [];
      let hadPlaintextSecret = false;
      const endpoints: ApiEndpointConfig[] = rawEndpoints.map((ep) => {
        const rawKey = typeof ep.apiKey === 'string' ? ep.apiKey : '';
        if (rawKey.trim() && !rawKey.startsWith('enc:v1:')) {
          hadPlaintextSecret = true;
        }
        return {
          ...ep,
          apiKey: decryptSecret(rawKey)
        };
      });
      const loaded: HarnessConfig = {
        ...base,
        ...parsed,
        theme,
        defaultProjectsDir: parsed.defaultProjectsDir || base.defaultProjectsDir,
        defaultScratchDir: parsed.defaultScratchDir || base.defaultScratchDir,
        onboardingCompleted:
          typeof parsed.onboardingCompleted === 'boolean'
            ? parsed.onboardingCompleted
            : Boolean(endpoints.length > 0),
        promptProfiles: profiles,
        activePromptProfileId: parsed.activePromptProfileId ?? profiles[0].id,
        endpoints,
        orchestrator: { ...base.orchestrator, ...(parsed.orchestrator ?? {}) },
        ensemble: {
          ...base.ensemble, ...parsed.ensemble,
          workerPool: validWorkerPool(parsed.ensemble?.workerPool) ? parsed.ensemble.workerPool : []
        },
        mcpServers: Array.isArray(parsed.mcpServers) ? parsed.mcpServers : [],
        notifications: { ...base.notifications, ...(parsed.notifications ?? {}) },
        shortcuts: { ...base.shortcuts, ...(parsed.shortcuts ?? {}) },
        permissions: { ...base.permissions, ...(parsed.permissions ?? {}) },
        hooks: { ...base.hooks, ...(parsed.hooks ?? {}) },
        browser: { ...base.browser, ...(parsed.browser ?? {}) }
      };
      if (hadPlaintextSecret && isSecretEncryptionAvailable()) {
        saveConfig(loaded);
      }
      return loaded;
    } catch {
      return base;
    }
  }

  // Migrate smoothly from RC2 config.json if present
  const legacyFile = getLegacyConfigPath();
  if (existsSync(legacyFile)) {
    try {
      const old = JSON.parse(readFileSync(legacyFile, 'utf8')) as {
        theme?: ThemeMode;
        layoutDensity?: HarnessConfig['layoutDensity'];
        sendShortcut?: HarnessConfig['sendShortcut'];
        queueBehavior?: HarnessConfig['queueBehavior'];
        approvalMode?: HarnessConfig['approvalMode'];
        workspaceDir?: string;
        endpoints?: Array<{
          id: string;
          name: string;
          kind?: 'openai' | 'anthropic';
          apiKey: string;
          baseUrl: string;
          maxTokens?: number;
          availableModels?: string[];
          enabled?: boolean;
        }>;
        defaultEndpointId?: string | null;
        defaultModel?: string;
        mcpServers?: HarnessConfig['mcpServers'];
        collab?: { busEnabled?: boolean; maxAutoRelayHops?: number };
      };
      const migratedEndpoints: ApiEndpointConfig[] = (old.endpoints ?? []).map((ep) => {
        const protocol: ApiProtocol = ep.kind === 'anthropic' ? 'anthropic' : 'openai-responses';
        const models: ModelConfigItem[] = (ep.availableModels ?? []).map((id) => ({
          id,
          enabled: true,
          reasoningProfile: inferReasoningProfile(id, protocol)
        }));
        return {
          id: ep.id,
          name: ep.name,
          protocol,
          apiKey: ep.apiKey,
          baseUrl: ep.baseUrl,
          maxTokens: ep.maxTokens || 4096,
          models,
          enabled: ep.enabled !== false
        };
      });
      const migrated: HarnessConfig = {
        ...base,
        theme: old.theme ?? 'light',
        layoutDensity: old.layoutDensity ?? 'engineering',
        sendShortcut: old.sendShortcut ?? 'enter',
        queueBehavior: old.queueBehavior ?? 'queue',
        approvalMode: old.approvalMode ?? 'ask',
        workspaceDir: old.workspaceDir ?? '',
        endpoints: migratedEndpoints,
        defaultEndpointId: old.defaultEndpointId ?? migratedEndpoints[0]?.id ?? null,
        defaultModel: old.defaultModel ?? migratedEndpoints[0]?.models[0]?.id ?? '',
        mcpServers: Array.isArray(old.mcpServers) ? old.mcpServers : [],
        ensemble: {
          busEnabled: old.collab?.busEnabled ?? true,
          maxAutoRelayHops: old.collab?.maxAutoRelayHops ?? 3,
          injectSharedBoard: true
        }
      };
      saveConfig(migrated);
      return migrated;
    } catch {
      return base;
    }
  }

  return base;
}

function saveConfig(cfg: HarnessConfig): void {
  const file = getConfigPath();
  mkdirSync(path.dirname(file), { recursive: true });
  const toPersist: HarnessConfig = {
    ...cfg,
    endpoints: cfg.endpoints.map((ep) => ({
      ...ep,
      apiKey: ep.apiKey ? encryptSecret(ep.apiKey) : ''
    }))
  };
  writeFileSync(file, JSON.stringify(toPersist, null, 2), 'utf8');
}

function getChromeColors(theme: ThemeMode): { bg: string; overlay: string; symbol: string } {
  switch (theme) {
    case 'dark':
      return { bg: '#111114', overlay: '#111114', symbol: '#A1A1AA' };
    case 'frosted':
      return { bg: '#EEF2F8', overlay: '#EEF2F8', symbol: '#475569' };
    case 'liquid':
      return { bg: '#EBF1FC', overlay: '#EBF1FC', symbol: '#334155' };
    default:
      return { bg: '#F5F6F8', overlay: '#F5F6F8', symbol: '#52525B' };
  }
}

function applyWindowChrome(theme: ThemeMode): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const c = getChromeColors(theme);
  mainWindow.setBackgroundColor(c.bg);
}

function hasWork() {
  return (
    sessionManager.busy ||
    automationManager?.busy ||
    scheduler.size > 0 ||
    processManager.list().some((p) => p.status === 'running')
  );
}

function confirmExit() {
  if (!app.isReady()) return true;
  const action=exitAction(sessionManager.committing,hasWork());
  if (action==='wait') {
    dialog.showMessageBoxSync({ type: 'info', message: '正在应用或撤回工作区更改，请完成后再退出。' });
    return false;
  }
  return (
    action==='exit' ||
    dialog.showMessageBoxSync({
      type: 'warning',
      buttons: ['取消', '停止并退出'],
      defaultId: 0,
      cancelId: 0,
      message: '仍有执行中的任务。退出将中断执行，已发生的文件修改不会自动撤回。'
    }) === 1
  );
}

function applySystemBehaviors(cfg: HarnessConfig): void {
  scheduler.configure(cfg.runtimeLimits);
  // Power save blocker ("防止休眠")
  if (cfg.preventSleep) {
    if (powerSaveId === null || !powerSaveBlocker.isStarted(powerSaveId)) {
      powerSaveId = powerSaveBlocker.start('prevent-app-suspension');
    }
  } else if (powerSaveId !== null) {
    if (powerSaveBlocker.isStarted(powerSaveId)) {
      powerSaveBlocker.stop(powerSaveId);
    }
    powerSaveId = null;
  }

  // System Tray ("保留在托盘中")
  if (cfg.minimizeToTray) {
    if (!tray) {
      try {
        const iconPath = resolveAppIconPath();
        const icon = iconPath ? nativeImage.createFromPath(iconPath) : nativeImage.createEmpty();
        tray = new Tray(icon);
        tray.setToolTip('Half Harness');
        tray.setContextMenu(
          Menu.buildFromTemplate([
            {
              label: '显示 Half Harness',
              click: () => {
                if (!mainWindow) createWindow();
                mainWindow?.show();
                mainWindow?.focus();
              }
            },
            { type: 'separator' },
            {
              label: '退出',
              click: () => {
                app.quit();
              }
            }
          ])
        );
        tray.on('click', () => {
          if (!mainWindow) createWindow();
          else if (mainWindow.isVisible()) mainWindow.focus();
          else mainWindow.show();
        });
      } catch {
        tray = null;
      }
    }
  } else if (tray) {
    tray.destroy();
    tray = null;
  }
}

function buildDatedFolderName(rootDir: string, customName?: string): string {
  const cleaned = (customName ?? '')
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 64);

  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const baseName = cleaned || `${y}-${m}-${d}`;

  if (!existsSync(path.join(rootDir, baseName))) return baseName;
  for (let i = 2; i < 999; i++) {
    const candidate = `${baseName}-${String(i).padStart(2, '0')}`;
    if (!existsSync(path.join(rootDir, candidate))) return candidate;
  }
  return `${baseName}-${Date.now().toString(36)}`;
}

function createProjectInsideRoot(opts?: {
  name?: string;
  bindConversationId?: string | null;
}): { project: ReturnType<WorkspaceStore['upsertProject']>; store: ReturnType<WorkspaceStore['getData']>; config: HarnessConfig } {
  const rootDir = currentConfig.defaultProjectsDir || path.join(os.homedir(), 'HalfHarnessProjects');
  mkdirSync(rootDir, { recursive: true });
  const folderName = buildDatedFolderName(rootDir, opts?.name);
  const fullPath = path.join(rootDir, folderName);
  mkdirSync(fullPath, { recursive: true });

  let project: ReturnType<WorkspaceStore['upsertProject']>;
  if (opts?.bindConversationId) {
    const bound = workspaceStore.bindConversationToProject(opts.bindConversationId, fullPath);
    project = bound.project;
  } else {
    project = workspaceStore.upsertProject(fullPath);
  }
  currentConfig = { ...currentConfig, workspaceDir: project.path };
  saveConfig(currentConfig);
  return { project, store: workspaceStore.getData(), config: currentConfig };
}

const sessionManager = new SessionManager(
  () => currentConfig,
  mcpManager,
  snapshotStore,
  (event) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('agent:event', event);
    }
  },
  () => modelCatalog,
  (record) => {
    usageStore?.record(record);
  },
  (conversationId) => {
    const data = workspaceStore?.getData();
    const conv = conversationId
      ? data?.conversations.find((c) => c.id === conversationId)
      : data?.conversations.find((c) => c.id === data.activeConversationId);
    const projId = conv ? conv.projectId : conversationId ? null : data?.activeProjectId ?? null;
    const proj = projId ? data?.projects.find((p) => p.id === projId) : undefined;
    return {
      projectId: proj?.id ?? null,
      projectName: proj?.name ?? '未关联项目',
      workspaceDir: proj?.path ?? (conv ? '' : currentConfig.workspaceDir),
      conversationId: conv?.id ?? conversationId ?? data?.activeConversationId ?? null,
      approvalModeOverride: proj?.approvalModeOverride,
      extraDirectories: proj?.extraDirectories
    };
  },
  (conversationId) => {
    const created = createProjectInsideRoot({ bindConversationId: conversationId });
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('agent:event', {
        type: 'project_auto_bound',
        conversationId,
        project: created.project,
        store: created.store,
        workspaceDir: created.project.path
      });
    }
    return { workspaceDir: created.project.path };
  }
);

function createWindow(): void {
  const c = getChromeColors(currentConfig.theme);
  const iconPath = resolveAppIconPath();
  const isMac = process.platform === 'darwin';
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 960,
    minHeight: 620,
    backgroundColor: c.bg,
    title: 'Half Harness',
    icon: iconPath,
    ...(isMac
      ? {
          titleBarStyle: 'hiddenInset' as const,
          trafficLightPosition: { x: 14, y: 12 }
        }
      : {
          frame: false,
          thickFrame: process.platform === 'win32'
        }),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true
    }
  });

  mainWindow.on('close', (e) => {
    const action=closeAction(currentConfig,hasWork(),isQuitting);
    if (action==='ask') {
      e.preventDefault();
      const choice = dialog.showMessageBoxSync({
        type: 'question',
        buttons: ['后台运行', '取消', '停止并退出'],
        defaultId: 0,
        cancelId: 1,
        message: '任务仍在运行，是否保留在系统托盘？'
      });
      if (choice === 0) {
        if (!tray) applySystemBehaviors({ ...currentConfig, minimizeToTray: true });
        mainWindow?.hide();
      } else if (choice === 2 && !sessionManager.committing) {
        isQuitting = true;
        setImmediate(() => app.quit());
      } else if (choice === 2) confirmExit();
      return;
    }
    if (action==='hide') {
      e.preventDefault();
      mainWindow?.hide();
      return;
    }
    if (action==='requestQuit') {
      e.preventDefault();
      setImmediate(() => app.quit());
    }
  });

  mainWindow.on('maximize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('window:maximized', true);
    }
  });
  mainWindow.on('unmaximize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('window:maximized', false);
    }
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(async () => {
  currentConfig = loadConfig();
  ledger.configure(path.join(app.getPath('userData'),'runtime-interruptions'));
  runtimeHost.configure(path.join(__dirname,'runtime.cjs'));
  sessionManager.configureWorktrees(path.join(app.getPath('userData'), 'worktrees.json'));
  sessionManager.configureSuggestions({
    conversation:id=>workspaceStore.getData().conversations.find(c=>c.id===id),
    presets:project=>presetStore().act(project,{type:'list'},currentConfig).items
  });
  sessionManager.configureContext(path.join(app.getPath('userData'), 'project-notes'));
  sessionManager.configureTasks(path.join(app.getPath('userData'), 'agent-tasks'));
  snapshotStore.configureStorage(path.join(app.getPath('userData'), 'checkpoints'));
  cliSessionStore.configure(path.join(app.getPath('userData'), 'cli-sessions.json'));
  workspaceStore = new WorkspaceStore(path.join(app.getPath('userData'), 'sessions-v2.json'));
  const startupFolder = extractStartupFolderArg(process.argv);
  if (startupFolder) {
    const proj = workspaceStore.upsertProject(startupFolder);
    currentConfig = { ...currentConfig, workspaceDir: proj.path };
    saveConfig(currentConfig);
  }
  modelCatalog = new ModelCatalog(path.join(app.getPath('userData'), 'model-catalog.json'));
  usageStore = new UsageStore(path.join(app.getPath('userData'), 'usage-log.json'));
  pluginManager = new PluginManager(path.join(app.getPath('userData'), 'plugins-v1.json'));
  syncProgrammablePluginRuntime();
  registerPluginCreator((opts) => {
    const rec = pluginManager.createAndMountProgrammablePlugin(opts);
    const panels = syncProgrammablePluginRuntime();
    return {
      dirPath: rec.dirPath,
      name: rec.name,
      panelCount: panels.filter((p) => p.pluginId === rec.id).length,
      toolCount: rec.stats.tools ?? 0
    };
  });
  registerPluginSkillsProvider(() => {
    const b = pluginManager.getActiveBundle();
    return { skills: b.skills, commands: b.commands };
  });
  registerPluginRulesProvider(() => pluginManager.getActiveBundle().rules);
  browserController = new EmbeddedBrowserController(
    () => currentConfig.browser,
    (url) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('agent:event', { type: 'browser_open_url', url });
      }
    }
  );
  browserController.ensureSessionConfigured();
  registerBrowserController(browserController);

  app.on('web-contents-created', (_event, wc) => {
    if (wc.getType() === 'webview') {
      browserController.registerWebview(wc);
    }
  });
  automationManager = new AutomationManager(
    path.join(app.getPath('userData'), 'automations.json'),
    () => currentConfig,
    () => workspaceStore,
    mcpManager,
    snapshotStore,
    () => modelCatalog,
    (record) => usageStore?.record(record),
    (ev) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('agent:event', ev);
      }
    },
    (title, body) => {
      if (currentConfig.notifications.enabled && Notification.isSupported()) {
        const n = new Notification({ title, body, icon: resolveAppIconPath(), silent: true });
        n.on('click', () => {
          mainWindow?.show();
          mainWindow?.focus();
        });
        n.show();
      }
    }
  );
  automationManager.start();
  setupApplicationMenu();
  applySystemBehaviors(currentConfig);
  createWindow();

  if (currentConfig.mcpServers.length > 0 || pluginManager.getActiveBundle().mcpServers.length > 0) {
    await syncAllMcpServers().catch(() => undefined);
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', (event) => {
  if (!isQuitting && !confirmExit()) {
    event.preventDefault();
    return;
  }
  isQuitting = true;
  ledger.interruptAll();
  sessionManager.shutdown();
  automationManager?.shutdown();
  runtimeHost.stop();
  browserController?.dispose();
  processManager.disposeAll();
  if (powerSaveId !== null && powerSaveBlocker.isStarted(powerSaveId)) {
    powerSaveBlocker.stop(powerSaveId);
  }
  tray?.destroy();
  tray = null;
});

app.on('window-all-closed', () => {
  if (currentConfig.minimizeToTray && !isQuitting) return;
  terminalManager.dispose();
  processManager.disposeAll();
  void mcpManager.disposeAll();
  if (process.platform !== 'darwin') app.quit();
});

// --- Window Controls IPC (Custom Frameless Titlebar) ---

ipcMain.handle('window:minimize', () => {
  mainWindow?.minimize();
  return { ok: true };
});

ipcMain.handle('window:toggleMaximize', () => {
  if (!mainWindow) return { maximized: false };
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
  return { maximized: mainWindow.isMaximized() };
});

ipcMain.handle('window:close', () => {
  mainWindow?.close();
  return { ok: true };
});

ipcMain.handle('window:isMaximized', () => mainWindow?.isMaximized() ?? false);

// --- Config IPC ---

ipcMain.handle('config:get', () => currentConfig);

ipcMain.handle('config:update', async (_event, next: Partial<HarnessConfig>) => {
  if (next.ensemble?.workerPool !== undefined && !validWorkerPool(next.ensemble.workerPool))
    throw Error('Invalid ensemble model pool.');
  const prevMcp = JSON.stringify(currentConfig.mcpServers);
  const prevTheme = currentConfig.theme;
  currentConfig = {
    ...currentConfig,
    ...next,
    endpoints: next.endpoints ?? currentConfig.endpoints,
    mcpServers: next.mcpServers ?? currentConfig.mcpServers,
    promptProfiles: next.promptProfiles ?? currentConfig.promptProfiles,
    orchestrator: { ...currentConfig.orchestrator, ...(next.orchestrator ?? {}) },
    ensemble: { ...currentConfig.ensemble, ...(next.ensemble ?? {}) },
    notifications: { ...currentConfig.notifications, ...(next.notifications ?? {}) },
    shortcuts: { ...currentConfig.shortcuts, ...(next.shortcuts ?? {}) },
    permissions: { ...currentConfig.permissions, ...(next.permissions ?? {}) },
    hooks: { ...currentConfig.hooks, ...(next.hooks ?? {}) },
    browser: { ...currentConfig.browser, ...(next.browser ?? {}) },
    customModelPricing:
      next.customModelPricing !== undefined
        ? next.customModelPricing
        : currentConfig.customModelPricing,
    usageCurrency: next.usageCurrency ?? currentConfig.usageCurrency
  };
  saveConfig(currentConfig);
  applySystemBehaviors(currentConfig);

  if (currentConfig.theme !== prevTheme) {
    applyWindowChrome(currentConfig.theme);
  }
  if (JSON.stringify(currentConfig.mcpServers) !== prevMcp) {
    await syncAllMcpServers();
  }
  return currentConfig;
});

ipcMain.handle(
  'provider:discoverModels',
  async (_event, opts: { protocol: ApiProtocol; baseUrl: string; apiKey: string }) => {
    return discoverProviderModels({ ...opts, catalog: modelCatalog });
  }
);

ipcMain.handle('cli:detect', () => detectLocalClis());

ipcMain.handle('catalog:info', () => modelCatalog.getInfo());

ipcMain.handle('catalog:sync', async () => modelCatalog.syncFromPublicSources());

ipcMain.handle('security:status', () => ({
  secretEncryptionAvailable: isSecretEncryptionAvailable(),
  storageMode: 'split-files-v2'
}));

// --- Store & Workspace IPC ---

ipcMain.handle('store:get', () => workspaceStore.getData());

ipcMain.handle('store:addProject', async () => {
  if (!mainWindow) return null;
  const res = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory'],
    defaultPath: currentConfig.workspaceDir || undefined
  });
  if (res.canceled || res.filePaths.length === 0) return null;
  const proj = workspaceStore.upsertProject(res.filePaths[0]);
  currentConfig = { ...currentConfig, workspaceDir: proj.path };
  saveConfig(currentConfig);
  return { project: proj, store: workspaceStore.getData() };
});

ipcMain.handle(
  'store:createProjectInRoot',
  (_event, opts?: { name?: string; bindConversationId?: string | null }) => {
    return createProjectInsideRoot(opts);
  }
);

ipcMain.handle('store:bindConversationProject', async (_event, conversationId: string) => {
  if (!mainWindow) return null;
  const res = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory'],
    defaultPath: currentConfig.workspaceDir || currentConfig.defaultProjectsDir || undefined
  });
  if (res.canceled || res.filePaths.length === 0) return null;
  const bound = workspaceStore.bindConversationToProject(conversationId, res.filePaths[0]);
  currentConfig = { ...currentConfig, workspaceDir: bound.project.path };
  saveConfig(currentConfig);
  return bound;
});

ipcMain.handle(
  'store:assignConversationProject',
  (_event, conversationId: string, projectId: string | null) => {
    const store = workspaceStore.assignConversationProjectId(conversationId, projectId);
    const proj = projectId ? store.projects.find((p) => p.id === projectId) : null;
    currentConfig = { ...currentConfig, workspaceDir: proj?.path ?? '' };
    saveConfig(currentConfig);
    return { store, config: currentConfig };
  }
);

ipcMain.handle('config:pickProjectsDir', async () => {
  if (!mainWindow) return null;
  const res = await dialog.showOpenDialog(mainWindow, {
    title: '选择默认项目根目录（Projects Root）',
    properties: ['openDirectory', 'createDirectory'],
    defaultPath: currentConfig.defaultProjectsDir || undefined
  });
  if (res.canceled || res.filePaths.length === 0) return null;
  currentConfig = { ...currentConfig, defaultProjectsDir: res.filePaths[0] };
  saveConfig(currentConfig);
  return currentConfig;
});

ipcMain.handle('config:pickScratchDir', async () => {
  if (!mainWindow) return null;
  const res = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory', 'createDirectory'],
    defaultPath: currentConfig.defaultScratchDir || undefined
  });
  if (res.canceled || res.filePaths.length === 0) return null;
  currentConfig = { ...currentConfig, defaultScratchDir: res.filePaths[0] };
  saveConfig(currentConfig);
  return currentConfig;
});

ipcMain.handle('store:deleteProject', (_event, projectId: string) => {
  const state=workspaceStore.getData();
  if(!state.projects.some(p=>p.id===projectId))return state;
  const presets=presetStore();
  const hasLocalPresets=presets.act(projectId,{type:'list'},currentConfig).items.some(x=>x.projectId===projectId);
  if(sessionManager.hasProjectNotes(projectId)||hasLocalPresets){
    const cancel=dialog.showMessageBoxSync({
      type:'warning',buttons:['取消','移除项目及本地记录'],defaultId:0,cancelId:0,
      message:'移除项目将删除项目级协奏组合与 HH 本地项目笔记，包括交接记录和待审建议。项目目录中的文件和 MEMORY.md 将保留。'
    })!==1;
    if(cancel)return state;
  }
  const affected = state.conversations.filter(c => c.projectId === projectId);
  const next = workspaceStore.deleteProject(projectId);
  if(hasLocalPresets)presets.removeProject(projectId);
  if(projectId) sessionManager.removeProjectNotes(projectId);
  for (const conv of affected) {
    if (!next.conversations.some(c => c.id === conv.id)) sessionManager.forgetConversation(conv.id);
  }
  const activeProj = next.projects.find((p) => p.id === next.activeProjectId);
  currentConfig = { ...currentConfig, workspaceDir: activeProj?.path ?? '' };
  saveConfig(currentConfig);
  return next;
});

ipcMain.handle(
  'store:updateProject',
  (
    _event,
    projectId: string,
    patch: Partial<Pick<ProjectRecord, 'name' | 'approvalModeOverride' | 'extraDirectories'>>
  ) => {
    return workspaceStore.updateProject(projectId, patch);
  }
);

ipcMain.handle('project:pickExtraDir', async (_event, defaultDir?: string) => {
  if (!mainWindow) return null;
  const res = await dialog.showOpenDialog(mainWindow, {
    title: '选择要关联到项目的目录',
    properties: ['openDirectory'],
    defaultPath: defaultDir || currentConfig.workspaceDir || undefined
  });
  if (res.canceled || res.filePaths.length === 0) return null;
  return res.filePaths[0];
});

ipcMain.handle(
  'store:saveConversation',
  (_event, conv: ConversationRecord, opts?: { keepActive?: boolean }) => {
    return workspaceStore.saveConversation(conv, opts);
  }
);

ipcMain.handle('store:renameConversation', (_event, id: string, title: string) => {
  return workspaceStore.renameConversation(id, title);
});

ipcMain.handle('store:togglePin', (_event, id: string) => {
  return workspaceStore.togglePinConversation(id);
});

ipcMain.handle('store:toggleArchive', (_event, id: string) => {
  return workspaceStore.toggleArchiveConversation(id);
});

// --- Automations Scheduler IPC ---

ipcMain.handle('automations:list', () => automationManager.list());

ipcMain.handle('automations:save', (_event, task: AutomationTask) =>
  automationManager.save(task)
);

ipcMain.handle('automations:delete', (_event, id: string) => automationManager.delete(id));

ipcMain.handle('automations:toggle', (_event, id: string, status: AutomationStatus) =>
  automationManager.toggle(id, status)
);

ipcMain.handle('automations:runNow', async (_event, id: string) => automationManager.runNow(id));

ipcMain.handle('store:deleteConversation', (_event, conversationId: string) => {
  sessionManager.forgetConversation(conversationId);
  snapshotStore.deleteConversationCheckpoints(conversationId);
  cliSessionStore.clearConversation(conversationId);
  return workspaceStore.deleteConversation(conversationId);
});

ipcMain.handle('store:setActive', (_event, projectId: string | null, conversationId: string | null) => {
  const next = workspaceStore.setActive(projectId, conversationId);
  const proj = projectId ? next.projects.find((p) => p.id === projectId) : undefined;
  const nextDir = proj?.path ?? '';
  if (nextDir !== currentConfig.workspaceDir) {
    currentConfig = { ...currentConfig, workspaceDir: nextDir };
    saveConfig(currentConfig);
  }
  return next;
});

ipcMain.handle('shell:openFolder', async (_event, folderPath: string) => {
  if (!folderPath) return { ok: false };
  if (
    !existsSync(folderPath) &&
    (folderPath === currentConfig.defaultProjectsDir ||
      folderPath === currentConfig.defaultScratchDir)
  ) {
    mkdirSync(folderPath, { recursive: true });
  }
  if (existsSync(folderPath)) await shell.openPath(folderPath);
  return { ok: true };
});

ipcMain.handle('shell:revealInFolder', async (_event, targetPath: string) => {
  if (!targetPath) return { ok: false };
  const resolved = path.isAbsolute(targetPath)
    ? targetPath
    : currentConfig.workspaceDir
      ? path.resolve(currentConfig.workspaceDir, targetPath)
      : targetPath;
  if (!existsSync(resolved)) return { ok: false };
  shell.showItemInFolder(resolved);
  return { ok: true };
});

ipcMain.handle('shell:openPath', async (_event, targetPath: string) => {
  if (!targetPath) return { ok: false };
  const resolved = path.isAbsolute(targetPath)
    ? targetPath
    : currentConfig.workspaceDir
      ? path.resolve(currentConfig.workspaceDir, targetPath)
      : targetPath;
  if (!existsSync(resolved)) return { ok: false };
  const errMsg = await shell.openPath(resolved);
  return { ok: !errMsg, error: errMsg || undefined };
});

// --- Built-in In-App Auto-Updater IPC ---
const appUpdater = new AppUpdater(app.getVersion() || APP_VERSION, (ev) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('update:progress', ev);
  }
});

ipcMain.handle('update:getState', () => appUpdater.getState());

ipcMain.handle('update:check', async () => appUpdater.checkForUpdates());

ipcMain.handle(
  'update:download',
  async (
    _event,
    opts: { downloadUrl: string; assetName: string; expectedSha256?: string }
  ) => appUpdater.downloadUpdate(opts)
);

ipcMain.handle('update:cancel', () => {
  appUpdater.cancelDownload();
  return { ok: true };
});

ipcMain.handle('update:install', async (_event, filePath: string) => {
  if(!confirmExit()) return {ok:false,error:'已取消安装'};
  const res = await appUpdater.launchInstallerForUpdate({
    installerPath: filePath,
    isPackaged: app.isPackaged,
    execPath: process.execPath
  });
  if (res.ok && res.mode === 'dev_reveal') {
    shell.showItemInFolder(filePath);
  } else if (res.ok && res.mode === 'updater') {
    isQuitting = true;
    setTimeout(() => app.quit(), 250);
  }
  return res;
});

// --- Embedded Browser Management IPC ---

ipcMain.handle('browser:openExternal', async (_event, url: string) => {
  if (/^https?:\/\//i.test(url)) {
    await shell.openExternal(url);
    return { ok: true };
  }
  return { ok: false };
});

ipcMain.handle('browser:pickDownloadDir', async () => {
  if (!mainWindow) return null;
  const res = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory', 'createDirectory'],
    defaultPath: currentConfig.browser.downloadDir || undefined
  });
  if (res.canceled || res.filePaths.length === 0) return null;
  currentConfig = {
    ...currentConfig,
    browser: { ...currentConfig.browser, downloadDir: res.filePaths[0] }
  };
  saveConfig(currentConfig);
  return currentConfig;
});

ipcMain.handle('browser:listCookies', async () => browserController.listSiteCookies());

ipcMain.handle('browser:clearDomainCookies', async (_event, domain: string) =>
  browserController.clearDomainCookies(domain)
);

ipcMain.handle('browser:clearAllData', async () => {
  await browserController.clearAllData();
  return { ok: true };
});

ipcMain.handle('workspace:listFiles', () => listWorkspaceFiles(currentConfig.workspaceDir));

ipcMain.handle('workspace:readFile', (_event, relPath: string) => {
  if (!currentConfig.workspaceDir) return { ok: false, error: '当前未关联工作区项目' };
  const full = resolveWorkspacePath(currentConfig.workspaceDir, relPath);
  if (!existsSync(full)) return { ok: false, error: '文件不存在' };
  try {
    const st = statSync(full);
    if (st.size > 300_000) return { ok: false, error: '文件超过 300KB，暂不内联预览' };
    return { ok: true, content: readFileSync(full, 'utf8'), fullPath: full };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
});

// --- MCP IPC ---

ipcMain.handle('mcp:status', () => mcpManager.getStatus());

ipcMain.handle('mcp:reconnect', async () => syncAllMcpServers());

ipcMain.handle('mcp:importLocal', async () => {
  const { servers, sources } = discoverLocalMcpServers();
  if (servers.length === 0) {
    return { importedCount: 0, sources: [], config: currentConfig, status: mcpManager.getStatus() };
  }
  const serverKey = (s: HarnessConfig['mcpServers'][number]) =>
    s.transport === 'stdio'
      ? `stdio:${(s.command ?? '').toLowerCase()}|${(s.args ?? []).join(' ')}`
      : `http:${s.url.replace(/\/+$/, '').toLowerCase()}`;
  const existingByKey = new Map(currentConfig.mcpServers.map((s) => [serverKey(s), s]));
  for (const s of servers) {
    existingByKey.set(serverKey(s), s);
  }
  const merged = Array.from(existingByKey.values());
  currentConfig = { ...currentConfig, mcpServers: merged };
  saveConfig(currentConfig);
  const status = await syncAllMcpServers();
  return { importedCount: servers.length, sources, config: currentConfig, status };
});

// --- Universal Cross-Harness Plugins IPC ---

ipcMain.handle('plugins:list', () => ({
  installed: pluginManager.listInstalled(),
  marketplace: pluginManager.getMarketplaceCatalog(),
  external: pluginManager.scanExternalHarnessPlugins()
}));

ipcMain.handle('plugins:installMarketplace', async (_event, marketplaceId: string) => {
  pluginManager.installFromMarketplace(marketplaceId);
  const mcpStatus = await syncAllMcpServers();
  const skills = discoverSkillsAndCommands(currentConfig.workspaceDir);
  return { installed: pluginManager.listInstalled(), mcpStatus, skills };
});

ipcMain.handle(
  'plugins:mountDir',
  async (_event, opts?: { dirPath?: string; source?: PluginSourceKind; name?: string }) => {
    let dirPath = opts?.dirPath;
    if (!dirPath) {
      if (!mainWindow) return null;
      const res = await dialog.showOpenDialog(mainWindow, {
        title: '选择插件或技能目录（兼容 Antigravity / Claude Code / Codex / Cursor）',
        properties: ['openDirectory']
      });
      if (res.canceled || res.filePaths.length === 0) return null;
      dirPath = res.filePaths[0];
    }
    pluginManager.mountDirectory(dirPath, opts?.source ?? 'local', opts?.name);
    const mcpStatus = await syncAllMcpServers();
    const skills = discoverSkillsAndCommands(currentConfig.workspaceDir);
    return { installed: pluginManager.listInstalled(), mcpStatus, skills };
  }
);

ipcMain.handle('plugins:toggle', async (_event, pluginId: string, enabled: boolean) => {
  const installed = pluginManager.toggle(pluginId, enabled);
  const mcpStatus = await syncAllMcpServers();
  const skills = discoverSkillsAndCommands(currentConfig.workspaceDir);
  return { installed, mcpStatus, skills };
});

ipcMain.handle('plugins:uninstall', async (_event, pluginId: string) => {
  const installed = pluginManager.uninstall(pluginId);
  const mcpStatus = await syncAllMcpServers();
  const skills = discoverSkillsAndCommands(currentConfig.workspaceDir);
  return { installed, mcpStatus, skills };
});

ipcMain.handle('plugins:panels', () => pluginRuntime.getActivePanels());

ipcMain.handle(
  'plugins:invokeTool',
  async (_event, pluginId: string, toolName: string, args: Record<string, unknown>) => {
    const entry = toolRegistry.get(toolName);
    if (!entry || entry.pluginId !== pluginId) {
      return { ok: false, error: `工具 ${toolName} 未由该插件注册或未启用。` };
    }
    try {
      const res = await toolRegistry.execute(toolName, args ?? {}, {
        workspaceDir: currentConfig.workspaceDir || currentConfig.defaultScratchDir,
        defaultScratchDir: currentConfig.defaultScratchDir,
        paneHandle: `plugin:${pluginId}`
      });
      return { ok: true, output: res.output };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }
);

// --- Diagnostics & Portable Config Import/Export IPC ---

ipcMain.handle('diagnostics:export', async () => {
  if (!mainWindow) return { ok: false };
  const storeData = workspaceStore.getData();
  const activeConv = storeData.conversations.find((c) => c.id === storeData.activeConversationId) ?? null;
  const bundle = buildSanitizedDiagnosticBundle({
    appVersion: app.getVersion() || APP_VERSION,
    config: currentConfig,
    plugins: pluginManager.listInstalled(),
    mcpStatus: mcpManager.getStatus(),
    activeConversation: activeConv
  });
  const res = await dialog.showSaveDialog(mainWindow, {
    title: '导出脱敏诊断报告',
    defaultPath: `half-harness-diagnostic-${new Date().toISOString().slice(0, 10)}.json`,
    filters: [{ name: 'JSON 文件', extensions: ['json'] }]
  });
  if (res.canceled || !res.filePath) return { ok: false };
  writeFileSync(res.filePath, JSON.stringify(bundle, null, 2), 'utf8');
  return { ok: true, filePath: res.filePath };
});

ipcMain.handle('config:exportPortable', async () => {
  if (!mainWindow) return { ok: false };
  const bundle = buildPortableConfigExport(currentConfig);
  const res = await dialog.showSaveDialog(mainWindow, {
    title: '导出配置与提示词方案（不含 API 密钥）',
    defaultPath: `half-harness-config-${new Date().toISOString().slice(0, 10)}.json`,
    filters: [{ name: 'JSON 文件', extensions: ['json'] }]
  });
  if (res.canceled || !res.filePath) return { ok: false };
  writeFileSync(res.filePath, JSON.stringify(bundle, null, 2), 'utf8');
  return { ok: true, filePath: res.filePath };
});

ipcMain.handle('config:importPortable', async () => {
  if (!mainWindow) return { ok: false, error: '窗口未就绪' };
  const res = await dialog.showOpenDialog(mainWindow, {
    title: '导入 Half Harness 配置包',
    properties: ['openFile'],
    filters: [{ name: 'JSON 文件', extensions: ['json'] }]
  });
  if (res.canceled || res.filePaths.length === 0) return { ok: false, canceled: true };
  try {
    const raw = JSON.parse(readFileSync(res.filePaths[0], 'utf8')) as unknown;
    const merged = mergeImportedConfig(currentConfig, raw);
    if (!merged.ok || !merged.config) return { ok: false, error: merged.error };
    currentConfig = merged.config;
    saveConfig(currentConfig);
    applySystemBehaviors(currentConfig);
    applyWindowChrome(currentConfig.theme);
    await syncAllMcpServers();
    return { ok: true, config: currentConfig, summary: merged.summary };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
});

// --- Git & Worktree IPC ---

ipcMain.handle('git:status', async () => getGitStatus(currentConfig.workspaceDir));

ipcMain.handle('git:diff', async (_event, relPath?: string) =>
  getGitDiff(currentConfig.workspaceDir, relPath)
);

ipcMain.handle('git:commit', async (_event, message: string) =>
  gitStageAndCommit(currentConfig.workspaceDir, message)
);

ipcMain.handle('git:generateCommitMessage', async () => {
  const ep =
    currentConfig.endpoints.find((e) => e.id === currentConfig.defaultEndpointId && e.enabled) ??
    currentConfig.endpoints.find((e) => e.enabled && e.apiKey.trim());
  if (!ep) return { ok: false, error: '尚未配置可用 API，无法自动生成提交信息。' };
  const model =
    currentConfig.defaultModel || ep.models.find((m) => m.enabled)?.id || '';
  if (!model) return { ok: false, error: '尚未启用可用模型。' };
  return generateAiCommitMessage({
    workspaceDir: currentConfig.workspaceDir,
    endpoint: ep,
    model
  });
});

ipcMain.handle('git:createWorktree', async (_event, branchName: string) => {
  const res = await createGitWorktree(currentConfig.workspaceDir, branchName);
  if (!res.ok || !res.worktreePath) return res;
  const proj = workspaceStore.upsertProject(res.worktreePath);
  currentConfig = { ...currentConfig, workspaceDir: proj.path };
  saveConfig(currentConfig);
  return { ...res, project: proj, store: workspaceStore.getData() };
});

ipcMain.handle('git:removeWorktree', async (_event, worktreePath: string) => {
  return removeGitWorktree(currentConfig.workspaceDir, worktreePath);
});

// --- Skills & Custom Commands IPC ---

ipcMain.handle('skills:list', () => discoverSkillsAndCommands(currentConfig.workspaceDir));

ipcMain.handle(
  'skills:create',
  (
    _event,
    opts: {
      kind: 'skill' | 'command';
      scope: 'project' | 'global';
      name: string;
      description: string;
      body: string;
    }
  ) => {
    return createStarterSkillOrCommand({ ...opts, workspaceDir: currentConfig.workspaceDir });
  }
);

// --- File Attachment Picker IPC (for Antigravity-style "+" context menu) ---

ipcMain.handle('dialog:pickAttachments', async () => {
  if (!mainWindow) return { images: [], files: [] };
  const res = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile', 'multiSelections'],
    defaultPath: currentConfig.workspaceDir || undefined
  });
  if (res.canceled || res.filePaths.length === 0) return { images: [], files: [] };

  const images: Array<{ id: string; name: string; mimeType: string; dataUrl: string }> = [];
  const files: Array<{ id: string; name: string; content: string }> = [];
  const imgExts: Record<string, string> = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif'
  };

  for (const fp of res.filePaths.slice(0, 8)) {
    try {
      const st = statSync(fp);
      const ext = path.extname(fp).toLowerCase();
      const name = path.basename(fp);
      if (imgExts[ext]) {
        if (st.size > 8 * 1024 * 1024) continue;
        const b64 = readFileSync(fp).toString('base64');
        images.push({
          id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name,
          mimeType: imgExts[ext],
          dataUrl: `data:${imgExts[ext]};base64,${b64}`
        });
      } else if (isSupportedDocumentPath(fp)) {
        const doc = await extractDocumentText(fp, { maxChars: 24_000 });
        if (doc.ok) {
          files.push({
            id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: `${name} (${doc.summary})`,
            content: doc.content
          });
        }
      } else {
        if (st.size > 256_000) continue;
        const text = readFileSync(fp, 'utf8');
        if (text.includes('\u0000')) continue;
        files.push({
          id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name,
          content: text.slice(0, 24_000)
        });
      }
    } catch {
      // ignore unreadable file
    }
  }
  return { images, files };
});

// --- Multi-Pane & Ensemble IPC ---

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
    interruptRunId?:string
  ) => {
    if(interruptRunId && (!conversationId || paneId!==descriptor.id ||
       !sessionManager.interruptForPrompt(paneId,conversationId,interruptRunId)))return {ok:false};
    void sessionManager.runPane(
      paneId,
      descriptor,
      history,
      relayDepth,
      userMessageId,
      conversationId
    );
    return { ok: true };
  }
);

ipcMain.handle('pane:abort', (_event, paneId: string) => {
  sessionManager.abortPane(paneId);
  return { ok: true };
});

ipcMain.handle('pane:clear', (_event, paneId: string) => {
  sessionManager.clearPaneHistory(paneId);
  return { ok: true };
});

ipcMain.handle(
  'pane:compact',
  async (_event, paneId: string, descriptor: PaneDescriptor, history: LlmMessage[]) => {
    return sessionManager.compactPane(paneId, descriptor, history);
  }
);

// --- Project Rules & Memory IPC ---

ipcMain.handle('project:context', () => {
  return loadProjectContext(currentConfig.workspaceDir).snapshot;
});

ipcMain.handle('project:saveMemory', (_event, content: string) => {
  return saveProjectMemory(currentConfig.workspaceDir, content, 'replace');
});

ipcMain.handle('project:appendMemory', (_event, snippet: string) => {
  return saveProjectMemory(currentConfig.workspaceDir, snippet, 'append');
});

ipcMain.handle('project:saveMemoryAtPath', (_event, projectPath: string, content: string) => {
  return saveProjectMemory(projectPath, content, 'replace');
});

ipcMain.handle(
  'project:inspectCustomizations',
  (_event, projectPath: string): ProjectCustomizationSummary => {
    const toTok = (chars: number) => Math.max(1, Math.round(chars / 3.2));
    const projCtx = loadProjectContext(projectPath);
    const rules: ProjectCustomizationItem[] = [];
    const memory: ProjectCustomizationItem[] = [];

    for (const r of projCtx.snapshot.rules) {
      const fullPath = path.join(projectPath, r.relPath);
      const item: ProjectCustomizationItem = {
        id: `${r.kind}:${r.relPath}`,
        name: r.name,
        tokens: toTok(r.size),
        detail: r.relPath,
        filePath: fullPath,
        scope: 'project'
      };
      if (r.kind === 'memory') memory.push(item);
      else rules.push(item);
    }

    const pluginBundle = pluginManager.getActiveBundle();
    for (const pr of pluginBundle.rules) {
      rules.push({
        id: `plugin-rule:${pr.pluginName}:${pr.name}`,
        name: pr.name,
        tokens: toTok(pr.content.length),
        detail: `插件规则 · ${pr.pluginName}`,
        scope: 'plugin',
        pluginName: pr.pluginName
      });
    }

    const skillsSnap = discoverSkillsAndCommands(projectPath);
    const skills: ProjectCustomizationItem[] = skillsSnap.skills.map((s) => ({
      id: s.id,
      name: s.name,
      tokens: toTok(s.name.length + s.description.length + 18),
      detail: s.description,
      filePath: s.filePath,
      scope: s.pluginName ? 'plugin' : s.scope,
      pluginName: s.pluginName
    }));

    const mcpToolsList = mcpManager.getTools();
    const mcpTools: ProjectCustomizationItem[] = mcpToolsList.map((t) => ({
      id: `mcp:${t.name}`,
      name: t.name,
      tokens: toTok(JSON.stringify({ name: t.name, desc: t.description, schema: t.inputSchema }).length),
      detail: t.description || 'MCP 工具',
      scope: 'global'
    }));

    const sum = (arr: ProjectCustomizationItem[]) => arr.reduce((a, b) => a + b.tokens, 0);
    const totalTokens = sum(rules) + sum(memory) + sum(skills) + sum(mcpTools);
    return {
      projectPath,
      budgetTokens: 20_000,
      totalTokens,
      rules,
      memory,
      skills,
      mcpTools,
      memoryContent: projCtx.snapshot.memoryContent,
      memoryPath: projCtx.snapshot.memoryPath
    };
  }
);

// --- Notifications, White-Box Context Inspector & Markdown Export IPC ---

ipcMain.handle(
  'notify:show',
  (_event, opts: { title: string; body: string; conversationId?: string | null }) => {
    if (!currentConfig.notifications.enabled) return { ok: false };
    const onlyUnfocused = currentConfig.notifications.onlyWhenUnfocused !== false;
    if (onlyUnfocused && mainWindow && mainWindow.isFocused()) return { ok: false };
    if (Notification.isSupported()) {
      const iconPath = resolveAppIconPath();
      const n = new Notification({
        title: opts.title,
        body: opts.body,
        icon: iconPath,
        silent: true
      });
      n.on('click', () => {
        if (mainWindow) {
          if (mainWindow.isMinimized()) mainWindow.restore();
          mainWindow.show();
          mainWindow.focus();
          if (opts.conversationId) {
            mainWindow.webContents.send('agent:event', {
              type: 'focus_conversation',
              conversationId: opts.conversationId
            });
          }
        }
      });
      n.show();
      return { ok: true };
    }
    return { ok: false };
  }
);

ipcMain.handle(
  'context:notes',
  (_event, project: string, action: import('./core/types').NotesAction) => {
    const store = workspaceStore.getData();
    if (!store.projects.some((p) => p.id === project)) throw Error('项目不存在');
    return sessionManager.projectNotes(project, action, store.conversations);
  }
);

ipcMain.handle(
  'context:inspect',
  (
    _event,
    descriptor: PaneDescriptor,
    history: LlmMessage[],
    scope?: { projectId: string | null; conversationId: string | null }
  ): ContextInspectionResult => {
    const store = workspaceStore.getData();
    const cid = scope ? scope.conversationId : store.activeConversationId;
    const projectId = scope ? scope.projectId : store.activeProjectId;
    if (cid && !store.conversations.some((c) => c.id === cid && c.projectId === projectId))
      throw Error('会话项目已变化');
    const activeProj = store.projects.find((p) => p.id === projectId);
    const directory = descriptor.workspaceId
      ? sessionManager.terminalDirectory(cid ?? '', descriptor.workspaceId)
      : activeProj?.path ?? '';
    const profile =
      currentConfig.promptProfiles.find((p) => p.id === descriptor.promptProfileId) ??
      currentConfig.promptProfiles.find((p) => p.id === currentConfig.activePromptProfileId) ??
      currentConfig.promptProfiles[0] ??
      DEFAULT_PROMPT_PROFILES[0];

    const mcpTools = mcpManager.getTools();
    const pluginTools = toolRegistry.getDefinitions();
    const collabTools = [
      ...COLLAB_TOOLS,
      ...(cid && descriptor.protocol!=='local-cli' && currentConfig.ensemble.suggestions!=='off' &&
        store.conversations.some(c=>c.id===cid && !c.muteEnsembleSuggestions && c.panes.length===1) ? [proposalTool] : []),
      ...(cid && activeProj && profile.includeWorkspaceRules && descriptor.protocol !== 'local-cli' ? MEMORY_TOOLS : []),
      ...(cid
        ? taskToolsFor(descriptor.role === 'orchestrator' && currentConfig.orchestrator.enabled &&
            descriptor.executionMode !== 'plan')
        : []),
      ...(descriptor.role === 'orchestrator' && currentConfig.orchestrator.enabled
        ? ORCHESTRATOR_TOOLS
        : [])
    ];
    const allTools = [...BUILTIN_TOOLS, ...pluginTools, ...collabTools, ...mcpTools];

    const activeEp =
      currentConfig.endpoints.find((e) => e.id === descriptor.endpointId) ??
      currentConfig.endpoints.find((e) => e.id === currentConfig.defaultEndpointId);
    const projectNotes = profile.includeWorkspaceRules ? sessionManager.notePrompt(activeProj?.id) : '';
    const assembledSystemPrompt = buildSystemPrompt({
      profile,
      projectNotes,
      isolated: !!descriptor.workspaceId,
      workspaceDir: directory,
      defaultScratchDir: currentConfig.defaultScratchDir,
      approvalMode: descriptor.approvalMode,
      executionMode: descriptor.executionMode ?? 'execute',
      paneHandle: descriptor.handle,
      paneRole: descriptor.role,
      peers: sessionManager.listPanes(cid),
      sharedBoard: sessionManager.getSharedBoard(cid),
      ensemble: currentConfig.ensemble,
      orchestrator: currentConfig.orchestrator,
      tools: allTools,
      activeModel: descriptor.model || currentConfig.defaultModel,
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
    const toTok = (c: number) => Math.round(c / 3.2);
    const toolTok = (t: (typeof allTools)[number]) =>
      toTok(JSON.stringify({ name: t.name, desc: t.description, schema: t.inputSchema }).length);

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
        tokens: toTok(chars),
        chars,
        imageCount,
        isCompacted:
          (m.content ?? '').startsWith('[Auto-Compacted') ||
          (m.content ?? '').startsWith('### 上下文压缩摘要')
      };
    });

    const historyChars = messageBreakdown.reduce((s, m) => s + m.chars, 0);

    const sections = [
      {
        id: 'core',
        label: '内置/自定义系统提示词',
        chars: corePromptChars,
        tokens: toTok(corePromptChars),
        color: '#3b82f6'
      },
      {
        id: 'rules',
        label: '项目规则 (AGENTS/CLAUDE.md)',
        chars: rulesChars,
        tokens: toTok(rulesChars),
        color: '#8b5cf6'
      },
      ...(projectNotes
        ? [
            {
              id: 'notes',
              label: '项目笔记',
              chars: projectNotes.length,
              tokens: toTok(projectNotes.length),
              color: '#0ea5e9'
            }
          ]
        : []),
      {
        id: 'memory',
        label: '项目记忆 (MEMORY.md)',
        chars: memoryChars,
        tokens: toTok(memoryChars),
        color: '#ec4899'
      },
      {
        id: 'skills',
        label: 'Skills 技能索引',
        chars: skillsChars,
        tokens: toTok(skillsChars),
        color: '#14b8a6'
      },
      {
        id: 'tools',
        label: `工具 Schema (${allTools.length} 个)`,
        chars: toolsChars,
        tokens: toTok(toolsChars),
        color: '#f59e0b'
      },
      {
        id: 'history',
        label: `对话历史 (${history.length} 条)`,
        chars: historyChars,
        tokens: toTok(historyChars),
        color: '#10b981'
      }
    ];

    const baseTokens = sections.filter((s) => s.id !== 'history').reduce((sum, s) => sum + s.tokens, 0);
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

    const ep = currentConfig.endpoints.find((e) => e.id === descriptor.endpointId);
    const modelMeta = ep?.models.find((m) => m.id === descriptor.model);
    const catMeta = modelCatalog?.lookup(descriptor.model, descriptor.protocol);
    const contextWindow = modelMeta?.contextWindow || catMeta?.contextWindow || 200_000;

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

ipcMain.handle(
  'dialog:exportMarkdown',
  async (_event, opts: { defaultName: string; content: string }) => {
    if (!mainWindow) return { ok: false };
    const safeName = opts.defaultName.replace(/[\\/:*?"<>|]+/g, '-').slice(0, 60) || 'conversation';
    const res = await dialog.showSaveDialog(mainWindow, {
      title: '导出对话为 Markdown',
      defaultPath: `${safeName}.md`,
      filters: [{ name: 'Markdown 文件', extensions: ['md'] }]
    });
    if (res.canceled || !res.filePath) return { ok: false };
    writeFileSync(res.filePath, opts.content, 'utf8');
    return { ok: true, filePath: res.filePath };
  }
);

registerRuntimeIpc({
  terminalDirectory: (id,key) => sessionManager.terminalDirectory(id,key),
  getConfig: () => currentConfig,
  getMainWindow: () => mainWindow,
  terminalManager,
  processManager,
  snapshotStore,
  getUsageStore: () => usageStore
});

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

ipcMain.handle('workspace:action', (_event, id: string, action: import('./core/types').WorkspaceAction) => {
  if (!workspaceStore.getData().conversations.some(c => c.id === id)) throw Error('会话不存在');
  return sessionManager.workspaceAction(id, action);
});

ipcMain.handle('runtime:interruptions',(_event,id:string,remove?:string)=>{
  const conv=workspaceStore.getData().conversations.find(c=>c.id===id);
  if(!conv)return [];
  return ledger.list(id,conv.projectId,remove);
});
ipcMain.handle('tasks:list', (_event, id: string) => sessionManager.listTasks(id));
ipcMain.handle('tasks:act', (_event, id: string, action: import('./core/types').TaskAction) => {
  if (!workspaceStore.getData().conversations.some(c => c.id === id)) throw Error('会话不存在');
  return action.type === 'accept' ? sessionManager.acceptTask(id, action) : sessionManager.taskAction(id, action);
});

ipcMain.handle('tasks:verify', (_event, id: string, request: import('./core/types').VerifyRequest) => {
  if (!workspaceStore.getData().conversations.some(c => c.id === id)) throw Error('会话不存在');
  return sessionManager.verifyTask(id, request, async (cwd, command) => {
    if (!mainWindow || mainWindow.isDestroyed()) return false;
    const result = await dialog.showMessageBox(mainWindow, {
      type: 'question', title: 'Half Harness', message: command, detail: cwd,
      buttons: ['取消 / Cancel', '运行 / Run'], defaultId: 0, cancelId: 0
    });
    return result.response === 1;
  });
});

ipcMain.handle('board:get', (_event, id?: string | null) => sessionManager.getSharedBoard(
  id === undefined ? workspaceStore.getData().activeConversationId : id
));

ipcMain.handle('board:set', (_event, content: string, id: string | null) => {
  sessionManager.setSharedBoard(content, id);
  return { ok: true };
});
