import { windowMotion } from './core/windowMotion';
import { getAllowedEfforts, inferReasoningProfile } from './core/reasoning';
import type { RemoteIntent, RemoteReceipt } from '../shared/remoteBeta';
import {randomUUID as remoteId} from 'node:crypto';
import {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  clipboard,
  safeStorage,
  Menu,
  nativeImage,
  Notification,
  powerSaveBlocker,
  powerMonitor,
  Tray
} from 'electron';
import { existsSync, mkdirSync, statSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { APP_VERSION } from '../shared/version';
import { AutomationManager } from './core/automations';
import { EmbeddedBrowserController } from './core/browserController';
import { IdeBridgeServer } from './core/ideBridge';
import { ModelCatalog } from './core/catalog';
import { cliSessionStore } from './core/cliSessionStore';
import { defaultConfig, loadConfig, saveConfig } from './core/configStore';
import { McpManager } from './core/mcp';
import { hydratePosixPath, setWindowsShellPreference } from './core/platform';
import { PluginRuntime } from './core/pluginRuntime';
import { PluginManager } from './core/plugins';
import { PresetStore } from './core/presetStore';
import { BackgroundProcessManager } from './core/processManager';
import { configureProjectMemoryStorage } from './core/projectContext';
import { registerPluginRulesProvider } from './core/prompts';
import { runtimeHost } from './core/runtimeHost';
import { ledger } from './core/runtimeLedger';
import { closeAction, exitAction } from './core/runtimeLifecycle';
import { scheduler } from './core/scheduler';
import { SessionManager } from './core/sessionManager';
import { allocateDatedScratchDir } from './core/scratchDir';
import { SpaceHub } from './core/spaceHub';
import { VoiceService } from './core/voiceService';
import { registerPluginSkillsProvider } from './core/skills';
import { SnapshotStore } from './core/snapshots';
import { WorkspaceStore } from './core/store';
import { TerminalManager } from './core/terminal';
import {
  registerBrowserController,
  registerPluginCreator,
  registerProcessManager
} from './core/tools';
import type { HarnessConfig, ThemeMode } from './core/types';
import { AppUpdater } from './core/updater';
import { UsageStore } from './core/usageStore';
import { registerComputerIpc } from './ipc/registerComputerIpc';
import { registerPaneIpc } from './ipc/registerPaneIpc';
import { registerPluginsMcpIpc } from './ipc/registerPluginsMcpIpc';
import { registerRuntimeIpc } from './ipc/registerRuntimeIpc';
import { registerSpaceIpc } from './ipc/registerSpaceIpc';
import { registerVoiceIpc } from './ipc/registerVoiceIpc';
import { registerWorkspaceIpc } from './ipc/registerWorkspaceIpc';

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let powerSaveId: number | null = null;
let isQuitting = false;
let currentConfig: HarnessConfig = defaultConfig();

// Clean Windows notification identity (replaces raw "electron.app.Half Harness")
app.setName('Half Harness');
if (process.platform === 'win32') {
  app.setAppUserModelId('Half Harness');
} else {
  hydratePosixPath();
}

const persistConfig = (cfg: HarnessConfig) => {
  setWindowsShellPreference(cfg.windowsShellPreference);
  return saveConfig(app.getPath('userData'), cfg);
};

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
      persistConfig(currentConfig);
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
const getPresetStore = () => new PresetStore(path.join(app.getPath('userData'), 'ensemble-presets.json'));
let modelCatalog: ModelCatalog;
let usageStore: UsageStore;
let automationManager: AutomationManager;
let pluginManager: PluginManager;
const pluginRuntime = new PluginRuntime();
let browserController: EmbeddedBrowserController;
let ideBridge: IdeBridgeServer | null = null;
let spaceHub: SpaceHub;
let voiceService: VoiceService;
const spaceRunBuffers = new Map<string, string>();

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

const appUpdater = new AppUpdater(app.getVersion() || APP_VERSION, (ev) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('update:progress', ev);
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
  mainWindow.setBackgroundColor(getChromeColors(theme).bg);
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
  const action = exitAction(sessionManager.committing, hasWork());
  if (action === 'wait') {
    dialog.showMessageBoxSync({ type: 'info', message: '正在应用或撤回工作区更改，请完成后再退出。' });
    return false;
  }
  return (
    action === 'exit' ||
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

  if (cfg.minimizeToTray) {
    if (!tray) {
      try {
        const smallIcon = path.join(__dirname, '../dist/icon.png');
        const iconPath = existsSync(smallIcon) ? smallIcon : resolveAppIconPath();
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
}): {
  project: ReturnType<WorkspaceStore['upsertProject']>;
  store: ReturnType<WorkspaceStore['getData']>;
  config: HarnessConfig;
} {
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
  persistConfig(currentConfig);
  return { project, store: workspaceStore.getData(), config: currentConfig };
}

let previewEvent: ((event: import('../shared/types').AgentEvent) => void) | undefined;
const sessionManager = new SessionManager(
  () => currentConfig,
  mcpManager,
  snapshotStore,
  (event) => {
    previewEvent?.(event);
    if (spaceHub) {
      if (event.type === 'run_start' && spaceHub.isTrackingPane(event.paneId)) {
        spaceRunBuffers.set(event.paneId, '');
      } else if (event.type === 'text_delta' && spaceHub.isTrackingPane(event.paneId)) {
        spaceRunBuffers.set(event.paneId, (spaceRunBuffers.get(event.paneId) ?? '') + event.delta);
      } else if (event.type === 'run_end' && spaceHub.isTrackingPane(event.paneId)) {
        const text = spaceRunBuffers.get(event.paneId) ?? '';
        spaceRunBuffers.delete(event.paneId);
        spaceHub.handleInternalPaneFinished(event.paneId, text);
      }
    }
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
      workspaceDir: proj?.path ?? conv?.scratchDir ?? (conv ? '' : currentConfig.workspaceDir),
      conversationId: conv?.id ?? conversationId ?? data?.activeConversationId ?? null,
      approvalModeOverride: proj?.approvalModeOverride,
      extraDirectories: proj?.extraDirectories
    };
  },
  (conversationId) => {
    // Allocate a per-conversation dated scratch directory (<scratchRoot>/<YYYY-MM-DD>/<slug>)
    // on demand without registering a fake project in the sidebar projects list.
    const data = workspaceStore?.getData();
    const conv = conversationId
      ? data?.conversations.find((c) => c.id === conversationId)
      : data?.conversations.find((c) => c.id === data.activeConversationId);
    if (conv?.scratchDir) {
      try {
        mkdirSync(conv.scratchDir, { recursive: true });
        return { workspaceDir: conv.scratchDir };
      } catch {
        // fall through to reallocate if old path is inaccessible
      }
    }
    const scratchRoot = currentConfig.defaultScratchDir || path.join(os.homedir(), '.halfharness', 'scratch');
    try {
      const scratchDir = allocateDatedScratchDir(scratchRoot, conv?.title);
      if (conv?.id) {
        workspaceStore.setConversationScratchDir(conv.id, scratchDir);
      }
      return { workspaceDir: scratchDir };
    } catch {
      return null;
    }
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

  windowMotion(mainWindow);
  if (process.platform === 'win32' && app.isPackaged) {
    mainWindow.setAppDetails({
      appId: 'Half Harness',
      appIconPath: process.execPath,
      appIconIndex: 0,
      relaunchCommand: '"' + process.execPath + '"',
      relaunchDisplayName: 'Half Harness'
    });
  }

  mainWindow.on('close', (e) => {
    const action = closeAction(currentConfig, hasWork(), isQuitting);
    if (action === 'ask') {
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
      } else if (choice === 2) {
        confirmExit();
      }
      return;
    }
    if (action === 'hide') {
      e.preventDefault();
      mainWindow?.hide();
      return;
    }
    if (action === 'requestQuit') {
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

// --- Register Modular IPC Routers ---
registerWorkspaceIpc({
  getMainWindow: () => mainWindow,
  getConfig: () => currentConfig,
  setConfig: (next) => {
    currentConfig = next;
    appUpdater.setChannel(next.updateChannel ?? 'stable');
  },
  persistConfig,
  applySystemBehaviors,
  applyWindowChrome,
  syncAllMcpServers,
  createProjectInsideRoot,
  resolveAppIconPath,
  getWorkspaceStore: () => workspaceStore,
  getPresetStore,
  getModelCatalog: () => modelCatalog,
  getAutomationManager: () => automationManager,
  getBrowserController: () => browserController,
  getPluginManager: () => pluginManager,
  sessionManager,
  snapshotStore,
  mcpManager
});

registerPluginsMcpIpc({
  getMainWindow: () => mainWindow,
  getConfig: () => currentConfig,
  setConfig: (next) => {
    currentConfig = next;
  },
  persistConfig,
  applySystemBehaviors,
  applyWindowChrome,
  syncAllMcpServers,
  confirmExit,
  markQuitting: () => {
    isQuitting = true;
  },
  mcpManager,
  pluginRuntime,
  appUpdater,
  getPluginManager: () => pluginManager,
  getWorkspaceStore: () => workspaceStore
});

const assistant = registerPaneIpc({
  recordUsage: record => usageStore?.record(record),
  getMainWindow: () => mainWindow,
  getConfig: () => currentConfig,
  getWorkspaceStore: () => workspaceStore,
  getPresetStore,
  getModelCatalog: () => modelCatalog,
  sessionManager,
  mcpManager
});

registerRuntimeIpc({
  terminalDirectory: (id, key) => sessionManager.terminalDirectory(id, key),
  getConfig: () => currentConfig,
  getWorkspaceStore: () => workspaceStore,
  getMainWindow: () => mainWindow,
  terminalManager,
  processManager,
  snapshotStore,
  getUsageStore: () => usageStore
});

registerSpaceIpc({
  getSpaceHub: () => spaceHub
});

registerVoiceIpc({
  getVoiceService: () => voiceService,
  getConfig: () => currentConfig
});

// --- Electron App Lifecycle ---
app.whenReady().then(async () => {
  const userData = app.getPath('userData');
  currentConfig = loadConfig(userData);
  setWindowsShellPreference(currentConfig.windowsShellPreference);
  ledger.configure(path.join(userData, 'runtime-interruptions'));
  runtimeHost.configure(path.join(__dirname, 'runtime.cjs'));
  sessionManager.configureWorktrees(path.join(userData, 'worktrees.json'));
  sessionManager.configureSuggestions({
    conversation: (id) => workspaceStore.getData().conversations.find((c) => c.id === id),
    presets: (project) => getPresetStore().act(project, { type: 'list' }, currentConfig).items
  });
  sessionManager.configureContext(path.join(userData, 'project-notes'));
  configureProjectMemoryStorage(path.join(userData, 'project-memory'), () => [
    currentConfig.defaultProjectsDir,
    currentConfig.defaultScratchDir
  ]);
  sessionManager.configureTasks(path.join(userData, 'agent-tasks'));
  snapshotStore.configureStorage(path.join(userData, 'checkpoints'));
  cliSessionStore.configure(path.join(userData, 'cli-sessions.json'));
  workspaceStore = new WorkspaceStore(path.join(userData, 'sessions-v2.json'));
  spaceHub = new SpaceHub(
    {
      onSpaceUpdated: (spaceId, snapshot) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('agent:event', { type: 'space_updated', spaceId, snapshot });
        }
      },
      onTriggerInternalPane: (payload) => {
        void sessionManager
          .humanForward({
            fromHandle: 'space',
            targetPaneId: payload.paneId,
            content: payload.prompt,
            autoRun: true
          })
          .catch(() => {
            spaceHub.handleInternalPaneFinished(payload.paneId, '');
          });
      },
      getSharedBoard: (spaceId) => sessionManager.getSharedBoard(spaceId),
      setSharedBoard: (spaceId, content) => sessionManager.setSharedBoard(content, spaceId)
    },
    path.join(userData, 'spaces')
  );
  voiceService = new VoiceService(userData, (status) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('agent:event', { type: 'voice_download_progress', status });
    }
  });
  const remoteMode = process.env.HH_REMOTE_BETA_PANEL;
  const packagedFlags = app.isPackaged && process.platform === 'win32'
    ? JSON.parse(readFileSync(path.join(app.getAppPath(), 'package.json'), 'utf8')) : {};
  const packagedBeta = packagedFlags.hhRemoteBeta === true || /-beta\./i.test(APP_VERSION);
  registerComputerIpc({
    enabled: process.platform === 'win32',
    window: () => mainWindow, config: () => currentConfig, store: () => workspaceStore.getData(), assistant
  });
  const unifiedRelay = packagedFlags.hhUnifiedRelay === true;
  currentConfig.updateChannel ??= packagedBeta ? 'beta' : 'stable';
  appUpdater.setChannel(currentConfig.updateChannel, packagedBeta);
  // Installed clients only need their own userData. A redirected Windows profile
  // can have a valid userData directory without a roaming AppData folder.
  const labEnabled = !app.isPackaged && process.env.HH_REMOTE_LAB === '1';
  let trialDir = '';
  if (labEnabled && remoteMode === 'public-lab') {
    try {
      trialDir = path.join(app.getPath('appData'), 'Half Harness Beta Relay Lab');
    } catch {
      // Leave the public lab disabled when its dedicated profile cannot be verified.
    }
  }
  const publicRelayLab = !!trialDir && userData === path.join(trialDir, 'enrollment');
  const localRelayLab = labEnabled && (remoteMode === 'encrypted-lab' || publicRelayLab);
  const available = unifiedRelay || packagedBeta || localRelayLab || (!app.isPackaged && (remoteMode === '1' || remoteMode === 'settings'));
  const fromDesktop = (e: Electron.IpcMainInvokeEvent) =>
    e.sender === mainWindow?.webContents && e.senderFrame === e.sender.mainFrame;
  ipcMain.handle('remote-beta:panel', (event, action) =>
    available && fromDesktop(event) && (action === 'available' || (!app.isPackaged && action === 'lab' && process.env.HH_REMOTE_LAB === '1'))
  );
  if (available) {
    const dispatch = (intent: RemoteIntent) =>
      new Promise<RemoteReceipt>((resolve) => {
        const window = mainWindow;
        if (!window || window.isDestroyed() || window.webContents.isLoadingMainFrame())
          return resolve({ ok: false });
        const id = remoteId();
        function done(result: RemoteReceipt) {
          clearTimeout(timer);
          ipcMain.removeListener('remote-beta:receipt', receive);
          resolve(result);
        }
        function receive(event: Electron.IpcMainEvent, key: string, result: RemoteReceipt) {
          if (key !== id || window!.isDestroyed() || event.sender !== window!.webContents) return;
          if (intent.kind === 'queue' && result.runs) {
            result.runs = result.runs.filter(({ pid, run }) =>
              sessionManager.isCurrentRun(pid, intent.cid, run)
            );
          }
          done(result);
        }
        const timer = setTimeout(() => done({ ok: false }), 4500);
        ipcMain.on('remote-beta:receipt', receive);
        window.webContents.send('remote-beta:intent', id, intent);
      });
    const load = async () => {
      const url = (file: string) => pathToFileURL(path.join(__dirname, '../scripts/remote-beta',file)).href;
      const [{ createRemoteSettings }, transport] = await Promise.all([
        import(url('settings.mjs')), import(url(unifiedRelay ? 'relay/client.mjs' : packagedBeta ? 'windows.mjs' : localRelayLab ? 'relay/lab.mjs' : 'panel.cjs'))
      ]);
      const enrollment = unifiedRelay
        ? transport.enrollment(path.join(userData, 'remote-beta-v2'), safeStorage) : undefined;
      const service = createRemoteSettings({
        enrollment,
        profile: userData,dispatch,
        changed: (enabled:boolean,pending:boolean) => {
          if(mainWindow && !mainWindow.isDestroyed())
            mainWindow.webContents.send('remote-beta:status',enabled,pending);
        },
        models: () => currentConfig.endpoints
          .filter(ep => ep.enabled && ep.protocol !== 'local-cli')
          .flatMap(ep => ep.models.filter(m => m.enabled).map(m => ({
            endpointId: ep.id, model: m.id,
            efforts: getAllowedEfforts(m.reasoningProfile ?? inferReasoningProfile(m.id, ep.protocol))
          }))),
        getStore: () => workspaceStore.getData(),
        connect: (notify: (message:string)=>void) => enrollment ? enrollment.connect(notify) : packagedBeta
          ? transport.deviceBridge(path.join(app.getAppPath(), 'scripts/remote-beta/hh-tunwg.exe'),
              path.join(userData, 'remote-beta-v1'), safeStorage, notify)
          : localRelayLab ? transport.localBridge(publicRelayLab ? trialDir : path.join(userData,'remote-v2-lab'),safeStorage,notify,publicRelayLab)
          : transport.default.connectRelay(
          path.join(__dirname,'../release/board-test/tunwg-win-122a6d0.exe'),notify),
        copy: (link:string) => clipboard.writeText(link),
      });
      previewEvent=service.event;
      powerMonitor.on('resume', service.resume);
      app.once('will-quit', () => {
        powerMonitor.removeListener('resume', service.resume);
        service.stop();
      });
      return service;
    };
    let service: ReturnType<typeof load> | undefined;
    ipcMain.handle('remote-beta:settings',async (event,cmd)=>{
      if(!fromDesktop(event))throw Error('无权访问');
      service ??= load().catch(err=>{service=undefined;throw err});
      return (await service).command(cmd);
    });
  } else if (!app.isPackaged && process.env.HH_READER_PROJECT && process.env.HH_READER_CONVERSATION) {
    const reader = pathToFileURL(path.join(__dirname, '../scripts/remote-beta/live.mjs')).href;
    void import(reader)
      .then(({ startReader }) => startReader({
        dir: userData,
        getStore: () => workspaceStore.getData(),
        projectId: process.env.HH_READER_PROJECT,
        conversationId: process.env.HH_READER_CONVERSATION
      }))
      .then((handler) => { previewEvent = handler; })
      .catch(() => console.error('Remote Beta 本机只读预览未启动，请检查会话和端口'));
  }
  const startupFolder = extractStartupFolderArg(process.argv);
  if (startupFolder) {
    const proj = workspaceStore.upsertProject(startupFolder);
    currentConfig = { ...currentConfig, workspaceDir: proj.path };
    persistConfig(currentConfig);
  }
  modelCatalog = new ModelCatalog(path.join(userData, 'model-catalog.json'));
  usageStore = new UsageStore(path.join(userData, 'usage-log.json'));
  pluginManager = new PluginManager(path.join(userData, 'plugins-v1.json'));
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
    },
    path.join(userData, 'screenshots')
  );
  browserController.ensureSessionConfigured();
  registerBrowserController(browserController);

  ideBridge = new IdeBridgeServer({
    onSendToChat: ({ text, focusWindow }) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (focusWindow) {
          if (mainWindow.isMinimized()) mainWindow.restore();
          mainWindow.show();
          mainWindow.focus();
        }
        mainWindow.webContents.send('agent:event', { type: 'ide_send_to_chat', text });
      }
    }
  });
  void ideBridge.start().catch(() => undefined);

  app.on('web-contents-created', (_event, wc) => {
    if (wc.getType() === 'webview') {
      browserController.registerWebview(wc);
    }
  });
  automationManager = new AutomationManager(
    path.join(userData, 'automations.json'),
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

  if (
    currentConfig.mcpServers.length > 0 ||
    pluginManager.getActiveBundle().mcpServers.length > 0
  ) {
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
  void ideBridge?.stop();
  void spaceHub?.stopMcpServer();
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
