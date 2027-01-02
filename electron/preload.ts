import type {RemoteIntent,RemoteReceipt} from '../shared/remoteBeta';
import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type {
  AgentEvent, NotesAction, ProjectOverview,
  AgentTask,
  TaskAction,
  VerifyRequest, WorkspaceAction, WorkspaceResult,
  ApiProtocol,
  ApprovalDecision,
  AutomationStatus,
  AutomationTask,
  BackgroundProcessInfo,
  BrowserSiteCookieSummary,
  CatalogSyncResult,
  ContextInspectionResult,
  ConversationRecord,
  DetectedCliInfo,
  ExternalPluginCandidate,
  FileSnapshotItem,
  GitStatusSnapshot,
  HarnessConfig,
  ImageAttachment,
  InstalledPluginRecord,
  LlmMessage,
  MarketplacePluginItem,
  McpImportResult,
  McpStatusItem,
  ModelDiscoveryResult,
  PaneDescriptor,
  PluginPanelDescriptor,
  PluginSourceKind,
  ProjectContextSnapshot,
  ProjectCustomizationSummary,
  ProjectRecord,
  SkillsSnapshot,
  TextFileAttachment,
  TurnRevertPreview,
  UpdateCheckResult,
  UpdateProgressEvent,
  UsageRecord,
  WindowsShellStatus,
  WorkspaceStoreData
} from './core/types';

export interface HalfHarnessApi {
  remotePanel: (action: 'available' | 'lab') => Promise<boolean>;
  onRemoteStatus: (listener:(enabled:boolean,pending:boolean)=>void)=>()=>void;
  remoteSettings: (command: import('../shared/remoteSettings').RemoteCommand) => Promise<import('../shared/remoteSettings').RemoteState>;
  onRemoteIntent: (handler:(intent:RemoteIntent)=>Promise<RemoteReceipt>)=>()=>void;
  platform: NodeJS.Platform;
  minimizeWindow: () => Promise<{ ok: boolean }>;
  toggleMaximizeWindow: () => Promise<{ maximized: boolean }>;
  zoomWindow: (action: 'in' | 'out' | 'reset') => Promise<{ zoomLevel: number }>;
  closeWindow: () => Promise<{ ok: boolean }>;
  isWindowMaximized: () => Promise<boolean>;
  adjustRightDrawer: (action: 'open' | 'close', drawerWidth: number, reduced?: boolean, rail?: boolean, retainCss?: number) => Promise<{ adjusted: boolean; addedCss?: number; expandedBy?: number; targetWidth?: number; reveal?: number }>;
  onDrawerWidthCommitted: (handler: (viewport: number) => void) => () => void;
  drawerReady: (id: number) => void;
  onWindowMaximizedChange: (handler: (maximized: boolean) => void) => () => void;
  getConfig: () => Promise<HarnessConfig>;
  updateConfig: (next: Partial<HarnessConfig>) => Promise<HarnessConfig>;
  discoverModels: (opts: {
    protocol: ApiProtocol;
    baseUrl: string;
    apiKey: string;
  }) => Promise<ModelDiscoveryResult>;
  detectLocalClis: () => Promise<DetectedCliInfo[]>;
  getCatalogInfo: () => Promise<{ count: number; updatedAt: number | null; source: string | null }>;
  syncCatalog: () => Promise<CatalogSyncResult>;
  getSecurityStatus: () => Promise<{ secretEncryptionAvailable: boolean; storageMode: string }>;
  getStore: () => Promise<WorkspaceStoreData>;
  addProject: () => Promise<{ project: ProjectRecord; store: WorkspaceStoreData } | null>;
  createProjectInRoot: (opts?: {
    name?: string;
    bindConversationId?: string | null;
  }) => Promise<{ project: ProjectRecord; store: WorkspaceStoreData; config: HarnessConfig }>;
  bindConversationProject: (
    conversationId: string
  ) => Promise<{ project: ProjectRecord; store: WorkspaceStoreData } | null>;
  assignConversationProject: (
    conversationId: string,
    projectId: string | null
  ) => Promise<{ store: WorkspaceStoreData; config: HarnessConfig }>;
  pickProjectsDir: () => Promise<HarnessConfig | null>;
  pickScratchDir: () => Promise<HarnessConfig | null>;
  deleteProject: (projectId: string) => Promise<WorkspaceStoreData>;
  updateProject: (
    projectId: string,
    patch: Partial<Pick<ProjectRecord, 'name' | 'approvalModeOverride' | 'extraDirectories'>>
  ) => Promise<WorkspaceStoreData>;
  pickExtraProjectDir: (defaultDir?: string) => Promise<string | null>;
  inspectProjectCustomizations: (projectPath: string) => Promise<ProjectCustomizationSummary>;
  saveProjectMemoryAtPath: (projectPath: string, content: string) => Promise<ProjectContextSnapshot>;
  saveConversation: (
    conv: ConversationRecord,
    opts?: { keepActive?: boolean }
  ) => Promise<WorkspaceStoreData>;
  renameConversation: (id: string, title: string) => Promise<WorkspaceStoreData>;
  togglePinConversation: (id: string) => Promise<WorkspaceStoreData>;
  toggleArchiveConversation: (id: string) => Promise<WorkspaceStoreData>;
  deleteConversation: (conversationId: string) => Promise<WorkspaceStoreData>;
  setActive: (projectId: string | null, conversationId: string | null) => Promise<WorkspaceStoreData>;
  openFolder: (folderPath: string) => Promise<{ ok: boolean }>;
  revealInExplorer: (targetPath: string) => Promise<{ ok: boolean }>;
  openFileWithDefaultApp: (targetPath: string) => Promise<{ ok: boolean; error?: string }>;
  openExternalUrl: (url: string) => Promise<{ ok: boolean }>;
  getPathForFile?: (file: File) => string;
  readClipboardFilePaths?: () => Promise<string[]>;
  getUpdateState: () => Promise<{
    result: UpdateCheckResult | null;
    progress: UpdateProgressEvent | null;
  }>;
  checkForUpdates: () => Promise<UpdateCheckResult>;
  downloadUpdate: (opts: {
    downloadUrl: string;
    assetName: string;
    expectedSha256?: string;
  }) => Promise<{ ok: boolean; filePath?: string; sha256?: string; error?: string }>;
  cancelUpdateDownload: () => Promise<{ ok: boolean }>;
  installUpdate: (filePath: string) => Promise<{ ok: boolean; mode?: 'updater' | 'dev_reveal'; message?: string; error?: string }>;
  onUpdateProgress: (handler: (ev: UpdateProgressEvent) => void) => () => void;
  pickBrowserDownloadDir: () => Promise<HarnessConfig | null>;
  listBrowserCookies: () => Promise<BrowserSiteCookieSummary[]>;
  clearBrowserDomainCookies: (domain: string) => Promise<BrowserSiteCookieSummary[]>;
  clearBrowserAllData: () => Promise<{ ok: boolean }>;
  setActiveBrowserWebContents: (webContentsId: number) => Promise<{ ok: boolean }>;
  captureBrowserDataUrl: () => Promise<{ ok: boolean; dataUrl?: string; url?: string; title?: string; error?: string }>;
  listWorkspaceFiles: () => Promise<string[]>;
  openInIde: (targetPath: string, line?: number) => Promise<{ ok: boolean; ide?: string; error?: string }>;
  openExternalTerminal: (dirPath: string) => Promise<{ ok: boolean; error?: string }>;
  readWorkspaceFile: (relPath: string) => Promise<{ ok: boolean; content?: string; fullPath?: string; error?: string }>;
  getMcpStatus: () => Promise<McpStatusItem[]>;
  reconnectMcp: () => Promise<McpStatusItem[]>;
  importLocalMcp: () => Promise<McpImportResult>;
  syncPane: (descriptor: PaneDescriptor, conversationId?: string | null, initialHistory?: LlmMessage[]) => Promise<{ ok: boolean }>;
  removePane: (paneId: string) => Promise<{ ok: boolean }>;
  runPane: (
    paneId: string,
    descriptor: PaneDescriptor,
    history: LlmMessage[],
    relayDepth?: number,
    userMessageId?: string,
    conversationId?: string | null,
    interruptRunId?:string,
    remote?: boolean
  ) => Promise<{ ok: boolean }>;
  computer: import('../shared/computer').ComputerAPI;
  requestAssistant: (req: import('../shared/assistantModels').AssistantRequest) => Promise<string>;
  cancelAssistant: (id: string) => void;
  generateConversationTitle: (opts: {
    conversationId: string;
    paneId: string;
    userText: string;
    assistantText: string;
  }) => Promise<{ title: string; store?: WorkspaceStoreData }>;
  answerQuestions: (paneId: string, input: import('../shared/questions').AnswerInput) => Promise<{ ok: boolean }>;
  instructPane: (paneId: string, input: import('../shared/types').RunInstruction) => Promise<{ ok: boolean }>;
  abortPane: (paneId: string, expected?: {cid:string;run:string}) => Promise<{ ok: boolean }>;
  clearPane: (paneId: string) => Promise<{ ok: boolean }>;
  compactPane: (
    paneId: string,
    descriptor: PaneDescriptor,
    history: LlmMessage[]
  ) => Promise<{ ok: boolean; summaryText?: string; compactedCount?: number; error?: string }>;
  getProjectContext: () => Promise<ProjectContextSnapshot>;
  saveProjectMemory: (content: string) => Promise<ProjectContextSnapshot>;
  appendProjectMemory: (snippet: string) => Promise<ProjectContextSnapshot>;
  showNotification: (opts: {
    title: string;
    body: string;
    conversationId?: string | null;
  }) => Promise<{ ok: boolean }>;
  joinTeam: import('../shared/team').JoinAPI;
  exportPreset: import('../shared/presetFile').ExportPreset;
  ensemblePresets: import('../shared/ensemblePresets').PresetAPI;
  projectNotes: (project:string, action:NotesAction)=>Promise<ProjectOverview>;
  inspectContext: (
    descriptor: PaneDescriptor,
    history: LlmMessage[],
    scope?: {projectId:string|null;conversationId:string|null}
  ) => Promise<ContextInspectionResult>;
  exportMarkdown: (opts: {
    defaultName: string;
    content: string;
  }) => Promise<{ ok: boolean; filePath?: string }>;
  ensureTerminal: () => Promise<{ running: boolean; cwd: string; mode?: 'pty' | 'pipe' }>;
  writeTerminal: (command: string) => Promise<{ ok: boolean }>;
  writeTerminalRaw: (data: string) => Promise<{ ok: boolean }>;
  resizeTerminal: (cols: number, rows: number) => Promise<{ ok: boolean }>;
  interruptTerminal: () => Promise<{ running: boolean; cwd: string; mode?: 'pty' | 'pipe' }>;
  restartTerminal: (target?:{id:string;key:string}) => Promise<{ running: boolean; cwd: string; mode?: 'pty' | 'pipe' }>;
  getTerminalStatus: () => Promise<{ running: boolean; cwd: string; mode?: 'pty' | 'pipe' }>;
  getShellStatus: () => Promise<WindowsShellStatus>;
  installPwsh: () => Promise<{
    ok: boolean;
    status: WindowsShellStatus;
    message: string;
    fallbackUrl?: string;
  }>;
  onPwshInstallLog: (listener: (line: string) => void) => () => void;
  listBackgroundProcesses: () => Promise<BackgroundProcessInfo[]>;
  readBackgroundProcessOutput: (id: string, tailChars?: number) => Promise<{
    ok: boolean;
    id: string;
    label?: string;
    status?: 'running' | 'exited' | 'stopped';
    exitCode?: number | null;
    uptimeSec?: number;
    output?: string;
    error?: string;
  }>;
  stopBackgroundProcess: (id: string) => Promise<{ ok: boolean; message: string }>;
  listUsage: () => Promise<UsageRecord[]>;
  clearUsage: () => Promise<UsageRecord[]>;
  exportUsageCsv: () => Promise<{ ok: boolean; filePath?: string }>;
  getGitStatus: () => Promise<GitStatusSnapshot>;
  getGitDiff: (relPath?: string) => Promise<{ ok: boolean; diff: string; error?: string }>;
  gitCommit: (message: string) => Promise<{ ok: boolean; message: string }>;
  generateCommitMessage: () => Promise<{ ok: boolean; message?: string; error?: string }>;
  createGitWorktree: (
    branchName: string
  ) => Promise<{
    ok: boolean;
    worktreePath?: string;
    branch?: string;
    project?: ProjectRecord;
    store?: WorkspaceStoreData;
    error?: string;
  }>;
  removeGitWorktree: (worktreePath: string) => Promise<{ ok: boolean; error?: string }>;
  listSkills: () => Promise<SkillsSnapshot>;
  listPlugins: () => Promise<{
    installed: InstalledPluginRecord[];
    marketplace: MarketplacePluginItem[];
    external: ExternalPluginCandidate[];
  }>;
  installMarketplacePlugin: (marketplaceId: string) => Promise<{
    installed: InstalledPluginRecord[];
    mcpStatus: McpStatusItem[];
    skills: SkillsSnapshot;
  }>;
  mountPluginDirectory: (opts?: {
    dirPath?: string;
    source?: PluginSourceKind;
    name?: string;
  }) => Promise<{
    installed: InstalledPluginRecord[];
    mcpStatus: McpStatusItem[];
    skills: SkillsSnapshot;
  } | null>;
  togglePlugin: (
    pluginId: string,
    enabled: boolean
  ) => Promise<{
    installed: InstalledPluginRecord[];
    mcpStatus: McpStatusItem[];
    skills: SkillsSnapshot;
  }>;
  uninstallPlugin: (pluginId: string) => Promise<{
    installed: InstalledPluginRecord[];
    mcpStatus: McpStatusItem[];
    skills: SkillsSnapshot;
  }>;
  listPluginPanels: () => Promise<PluginPanelDescriptor[]>;
  invokePluginTool: (
    pluginId: string,
    toolName: string,
    args: Record<string, unknown>
  ) => Promise<{ ok: boolean; output?: string; error?: string }>;
  exportDiagnostics: () => Promise<{ ok: boolean; filePath?: string }>;
  exportPortableConfig: () => Promise<{ ok: boolean; filePath?: string }>;
  importPortableConfig: () => Promise<{
    ok: boolean;
    canceled?: boolean;
    config?: HarnessConfig;
    summary?: string;
    error?: string;
  }>;
  createSkillOrCommand: (opts: {
    kind: 'skill' | 'command';
    scope: 'project' | 'global';
    name: string;
    description: string;
    body: string;
  }) => Promise<{ filePath: string; snapshot: SkillsSnapshot }>;
  pickAttachments: () => Promise<{ images: ImageAttachment[]; files: TextFileAttachment[]; notices?: string[] }>;
  listAutomations: () => Promise<AutomationTask[]>;
  saveAutomation: (task: AutomationTask) => Promise<AutomationTask[]>;
  deleteAutomation: (id: string) => Promise<AutomationTask[]>;
  toggleAutomation: (id: string, status: AutomationStatus) => Promise<AutomationTask[]>;
  runAutomationNow: (id: string) => Promise<{ ok: boolean; conversationId?: string; error?: string }>;
  resolveApproval: (
    paneId: string,
    requestId: string,
    decision: ApprovalDecision
  ) => Promise<{ ok: boolean }>;
  forwardToPane: (opts: {
    fromHandle: string;
    targetPaneId: string;
    content: string;
    autoRun: boolean;
  }) => Promise<{ ok: boolean }>;
  listTasks: (id: string) => Promise<AgentTask[]>;
  interruptions:(id:string,remove?:string)=>Promise<import('./core/types').InterruptedRun[]>;
  workspaceAction: (id: string, action: WorkspaceAction) => Promise<WorkspaceResult>;
  verifyTask: (id: string, request: VerifyRequest) => Promise<void>;
  taskAction: (id: string, action: TaskAction) => Promise<string>;
  getSharedBoard: (conversationId?: string | null) => Promise<string>;
  setSharedBoard: (content: string, conversationId: string | null, silent?: boolean) => Promise<{ ok: boolean }>;
  listSnapshots: () => Promise<FileSnapshotItem[]>;
  undoSnapshot: (snapshotId?: string) => Promise<{ ok: boolean; message: string }>;
  previewTurnRevert: (turnMessageIds: string[]) => Promise<TurnRevertPreview>;
  undoByTurns: (turnMessageIds: string[], revision: string) => Promise<{ ok: boolean; count: number; message: string }>;
  scanDeviceStorage: () => Promise<import('./core/types').StorageStatsSnapshot>;
  scanProjectStorage: () => Promise<import('./core/types').ProjectStorageItem[]>;
  cleanDeviceStorage: (action: import('./core/types').StorageCleanAction) => Promise<{
    ok: boolean;
    freedBytes: number;
    message: string;
    snapshot: import('./core/types').StorageStatsSnapshot;
  }>;
  getVerifyBankInfo: () => Promise<import('./core/types').ModelVerifyBankInfo>;
  runModelVerify: (opts: import('./core/types').ModelVerifyOptions) => Promise<import('./core/types').ModelVerifyResult>;
  cancelModelVerify: () => Promise<{ ok: boolean }>;
  listVerifyBaselines: () => Promise<import('./core/types').ModelVerifyBaseline[]>;
  saveVerifyBaseline: (
    item: Omit<import('./core/types').ModelVerifyBaseline, 'id' | 'createdAt'>
  ) => Promise<import('./core/types').ModelVerifyBaseline[]>;
  deleteVerifyBaseline: (id: string) => Promise<import('./core/types').ModelVerifyBaseline[]>;
  listVerifyHistory: () => Promise<import('./core/types').ModelVerifyResult[]>;
  clearVerifyHistory: () => Promise<{ ok: boolean }>;
  spaceGetSnapshot: (spaceId: string) => Promise<import('./core/types').SpaceSnapshot>;
  spaceSyncPanes: (opts: {
    spaceId: string;
    title: string;
    workspaceDir: string;
    panes: Array<
      Pick<PaneDescriptor, 'id' | 'handle' | 'title' | 'protocol' | 'model' | 'role'> & {
        running?: boolean;
      }
    >;
  }) => Promise<import('./core/types').SpaceSnapshot>;
  spacePostUserMessage: (opts: {
    spaceId: string;
    text: string;
    replyToSeq?: number;
  }) => Promise<import('./core/types').SpaceSnapshot>;
  spaceSetPaused: (opts: {
    spaceId: string;
    paused: boolean;
  }) => Promise<import('./core/types').SpaceSnapshot>;
  spaceResetRelay: (spaceId: string) => Promise<import('./core/types').SpaceSnapshot>;
  spaceSetMaxRelayHops: (opts: {
    spaceId: string;
    hops: number;
  }) => Promise<import('./core/types').SpaceSnapshot>;
  spacePublishDeliverable: (opts: {
    spaceId: string;
    authorHandle: string;
    title: string;
    summary: string;
    reviewerHandle?: string;
  }) => Promise<import('./core/types').SpaceSnapshot>;
  spaceUpdateDeliverableStatus: (opts: {
    spaceId: string;
    deliverableId: string;
    status: import('./core/types').SpaceDeliverableStatus;
    reviewerHandle?: string;
  }) => Promise<import('./core/types').SpaceSnapshot>;
  spaceStartMcpServer: (spaceId: string) => Promise<import('./core/types').SpaceMcpServerInfo>;
  spaceStopMcpServer: () => Promise<{ ok: boolean }>;
  spaceRemoveMember: (opts: {
    spaceId: string;
    handle: string;
  }) => Promise<import('./core/types').SpaceSnapshot>;
  spaceClearMessages: (spaceId: string) => Promise<import('./core/types').SpaceSnapshot>;
  voiceGetStatus: (
    modelId?: import('./core/types').VoiceLocalModelId
  ) => Promise<import('./core/types').VoiceLocalStatus>;
  voiceDownloadLocal: (
    modelId?: import('./core/types').VoiceLocalModelId
  ) => Promise<import('./core/types').VoiceLocalStatus>;
  voiceCancelDownload: () => Promise<{ ok: boolean }>;
  voiceDeleteLocalModel: (
    modelId?: import('./core/types').VoiceLocalModelId
  ) => Promise<import('./core/types').VoiceLocalStatus>;
  voiceTranscribe: (opts: {
    wavBase64: string;
    language?: 'auto' | 'zh' | 'en' | 'ja';
  }) => Promise<import('./core/types').VoiceTranscribeResult>;
  onAgentEvent: (handler: (event: AgentEvent) => void) => () => void;
}

const api: HalfHarnessApi = {
  platform: process.platform,
  minimizeWindow: () => ipcRenderer.invoke('window:minimize'),
  toggleMaximizeWindow: () => ipcRenderer.invoke('window:toggleMaximize'),
  zoomWindow: (action) => ipcRenderer.invoke('window:zoom', action),
  closeWindow: () => ipcRenderer.invoke('window:close'),
  isWindowMaximized: () => ipcRenderer.invoke('window:isMaximized'),
  adjustRightDrawer: (action, drawerWidth, reduced, rail, retainCss) =>
    ipcRenderer.invoke('window:adjustRightDrawer', action, drawerWidth, reduced, rail, retainCss),
  onDrawerWidthCommitted: (handler) => {
    const listener = (_event: Electron.IpcRendererEvent, viewport: number) => handler(viewport);
    ipcRenderer.on('window:drawerWidthCommitted', listener);
    return () => ipcRenderer.removeListener('window:drawerWidthCommitted', listener);
  },
  drawerReady: (id) => ipcRenderer.send('window:drawerReady', id),
  onWindowMaximizedChange: (handler) => {
    const listener = (_event: Electron.IpcRendererEvent, maximized: boolean) => handler(maximized);
    ipcRenderer.on('window:maximized', listener);
    return () => ipcRenderer.removeListener('window:maximized', listener);
  },
  getConfig: () => ipcRenderer.invoke('config:get'),
  updateConfig: (next) => ipcRenderer.invoke('config:update', next),
  discoverModels: (opts) => ipcRenderer.invoke('provider:discoverModels', opts),
  detectLocalClis: () => ipcRenderer.invoke('cli:detect'),
  getCatalogInfo: () => ipcRenderer.invoke('catalog:info'),
  syncCatalog: () => ipcRenderer.invoke('catalog:sync'),
  getSecurityStatus: () => ipcRenderer.invoke('security:status'),
  getStore: () => ipcRenderer.invoke('store:get'),
  addProject: () => ipcRenderer.invoke('store:addProject'),
  createProjectInRoot: (opts) => ipcRenderer.invoke('store:createProjectInRoot', opts),
  bindConversationProject: (conversationId) =>
    ipcRenderer.invoke('store:bindConversationProject', conversationId),
  assignConversationProject: (conversationId, projectId) =>
    ipcRenderer.invoke('store:assignConversationProject', conversationId, projectId),
  pickProjectsDir: () => ipcRenderer.invoke('config:pickProjectsDir'),
  pickScratchDir: () => ipcRenderer.invoke('config:pickScratchDir'),
  deleteProject: (projectId) => ipcRenderer.invoke('store:deleteProject', projectId),
  updateProject: (projectId, patch) => ipcRenderer.invoke('store:updateProject', projectId, patch),
  pickExtraProjectDir: (defaultDir) => ipcRenderer.invoke('project:pickExtraDir', defaultDir),
  inspectProjectCustomizations: (projectPath) =>
    ipcRenderer.invoke('project:inspectCustomizations', projectPath),
  saveProjectMemoryAtPath: (projectPath, content) =>
    ipcRenderer.invoke('project:saveMemoryAtPath', projectPath, content),
  saveConversation: (conv, opts) => ipcRenderer.invoke('store:saveConversation', conv, opts),
  renameConversation: (id, title) => ipcRenderer.invoke('store:renameConversation', id, title),
  togglePinConversation: (id) => ipcRenderer.invoke('store:togglePin', id),
  toggleArchiveConversation: (id) => ipcRenderer.invoke('store:toggleArchive', id),
  deleteConversation: (conversationId) => ipcRenderer.invoke('store:deleteConversation', conversationId),
  setActive: (projectId, conversationId) => ipcRenderer.invoke('store:setActive', projectId, conversationId),
  openFolder: (folderPath) => ipcRenderer.invoke('shell:openFolder', folderPath),
  revealInExplorer: (targetPath) => ipcRenderer.invoke('shell:revealInFolder', targetPath),
  openFileWithDefaultApp: (targetPath) => ipcRenderer.invoke('shell:openPath', targetPath),
  openExternalUrl: (url) => ipcRenderer.invoke('browser:openExternal', url),
  getUpdateState: () => ipcRenderer.invoke('update:getState'),
  checkForUpdates: () => ipcRenderer.invoke('update:check'),
  downloadUpdate: (opts) => ipcRenderer.invoke('update:download', opts),
  cancelUpdateDownload: () => ipcRenderer.invoke('update:cancel'),
  installUpdate: (filePath) => ipcRenderer.invoke('update:install', filePath),
  onUpdateProgress: (handler) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: UpdateProgressEvent) => handler(payload);
    ipcRenderer.on('update:progress', listener);
    return () => ipcRenderer.removeListener('update:progress', listener);
  },
  pickBrowserDownloadDir: () => ipcRenderer.invoke('browser:pickDownloadDir'),
  listBrowserCookies: () => ipcRenderer.invoke('browser:listCookies'),
  clearBrowserDomainCookies: (domain) => ipcRenderer.invoke('browser:clearDomainCookies', domain),
  clearBrowserAllData: () => ipcRenderer.invoke('browser:clearAllData'),
  setActiveBrowserWebContents: (webContentsId) =>
    ipcRenderer.invoke('browser:setActiveWebContents', webContentsId),
  captureBrowserDataUrl: () => ipcRenderer.invoke('browser:captureDataUrl'),
  listWorkspaceFiles: () => ipcRenderer.invoke('workspace:listFiles'),
  openInIde: (targetPath, line) => ipcRenderer.invoke('workspace:openInIde', targetPath, line),
  openExternalTerminal: (dirPath) => ipcRenderer.invoke('workspace:openExternalTerminal', dirPath),
  readWorkspaceFile: (relPath) => ipcRenderer.invoke('workspace:readFile', relPath),
  getMcpStatus: () => ipcRenderer.invoke('mcp:status'),
  reconnectMcp: () => ipcRenderer.invoke('mcp:reconnect'),
  importLocalMcp: () => ipcRenderer.invoke('mcp:importLocal'),
  syncPane: (descriptor, conversationId, initialHistory) =>
    ipcRenderer.invoke('pane:sync', descriptor, conversationId, initialHistory),
  removePane: (paneId) => ipcRenderer.invoke('pane:remove', paneId),
  runPane: (paneId, descriptor, history, relayDepth, userMessageId, conversationId, interruptRunId, remote) =>
    ipcRenderer.invoke('pane:run', paneId, descriptor, history, relayDepth, userMessageId, conversationId, interruptRunId, remote),
  computer: {
    onProposal: listener => {
      const receive = (_: Electron.IpcRendererEvent, proposal: import('../shared/computer').ComputerProposal) => listener(proposal);
      ipcRenderer.on('computer:proposal', receive);
      return () => ipcRenderer.removeListener('computer:proposal', receive);
    },
    onDismiss: listener => {
      const receive = (_: Electron.IpcRendererEvent, id: string) => listener(id);
      ipcRenderer.on('computer:dismiss', receive);
      return () => ipcRenderer.removeListener('computer:dismiss', receive);
    },
    decline: id => ipcRenderer.send('computer:decline', id),
    available: () => ipcRenderer.invoke('computer:available'),
    controls: id => ipcRenderer.invoke('computer:controls', id),
    suggest: (id, goal) => ipcRenderer.invoke('computer:suggest', id, goal),
    next: (id, round) => ipcRenderer.invoke('computer:next', id, round),
    execute: (id, index, text, round, count) => ipcRenderer.invoke('computer:execute', id, index, text, round, count),
    ocr: (id, locale) => ipcRenderer.invoke('computer:ocr', id, locale),
    classify: (action, label, text) => ipcRenderer.invoke('computer:classify', action, label, text),
    instant: (id, goal) => ipcRenderer.invoke('computer:instant', id, goal),
    highlight: (id, targetX, targetY, label) => ipcRenderer.send('computer:highlight', id, targetX, targetY, label),
    list: (id, kind, target, proposalId) => ipcRenderer.invoke('computer:list', id, kind, target, proposalId),
    preview: (id, token) => ipcRenderer.invoke('computer:preview', id, token),
    describe: (id, locale) => ipcRenderer.invoke('computer:describe', id, locale),
    stop: id => ipcRenderer.send('computer:stop', id),
    onStop: listener => {
      const receive = (_: Electron.IpcRendererEvent, id: string) => listener(id);
      ipcRenderer.on('computer:stopped', receive);
      return () => ipcRenderer.removeListener('computer:stopped', receive);
    }
  },
  requestAssistant: req => ipcRenderer.invoke('assistant:request', req),
  cancelAssistant: id => ipcRenderer.send('assistant:cancel', id),
  generateConversationTitle: opts => ipcRenderer.invoke('assistant:generateTitle', opts),
  answerQuestions: (paneId, input) => ipcRenderer.invoke('pane:answer', paneId, input),
  instructPane: (paneId, input) => ipcRenderer.invoke('pane:instruct', paneId, input),
  abortPane: (paneId,expected) => ipcRenderer.invoke('pane:abort', paneId,expected),
  clearPane: (paneId) => ipcRenderer.invoke('pane:clear', paneId),
  compactPane: (paneId, descriptor, history) =>
    ipcRenderer.invoke('pane:compact', paneId, descriptor, history),
  getProjectContext: () => ipcRenderer.invoke('project:context'),
  saveProjectMemory: (content) => ipcRenderer.invoke('project:saveMemory', content),
  appendProjectMemory: (snippet) => ipcRenderer.invoke('project:appendMemory', snippet),
  showNotification: (opts) => ipcRenderer.invoke('notify:show', opts),
  joinTeam: request=>ipcRenderer.invoke('ensemble:join',request),
  exportPreset: preset => ipcRenderer.invoke('ensemble:export', preset),
  ensemblePresets: (project,action)=>ipcRenderer.invoke('ensemble:presets',project,action),
  projectNotes: (project, action) => ipcRenderer.invoke('context:notes',project,action),
  inspectContext: (descriptor, history, scope) => ipcRenderer.invoke('context:inspect', descriptor, history, scope),
  exportMarkdown: (opts) => ipcRenderer.invoke('dialog:exportMarkdown', opts),
  ensureTerminal: () => ipcRenderer.invoke('terminal:ensure'),
  writeTerminal: (command) => ipcRenderer.invoke('terminal:write', command),
  writeTerminalRaw: (data) => ipcRenderer.invoke('terminal:writeRaw', data),
  resizeTerminal: (cols, rows) => ipcRenderer.invoke('terminal:resize', cols, rows),
  interruptTerminal: () => ipcRenderer.invoke('terminal:interrupt'),
  restartTerminal: target => ipcRenderer.invoke('terminal:restart',target),
  getTerminalStatus: () => ipcRenderer.invoke('terminal:status'),
  getShellStatus: () => ipcRenderer.invoke('system:getShellStatus'),
  installPwsh: () => ipcRenderer.invoke('system:installPwsh'),
  onPwshInstallLog: (listener) => {
    const receive = (_: Electron.IpcRendererEvent, line: string) => listener(line);
    ipcRenderer.on('shell:installLog', receive);
    return () => ipcRenderer.removeListener('shell:installLog', receive);
  },
  listBackgroundProcesses: () => ipcRenderer.invoke('process:list'),
  readBackgroundProcessOutput: (id, tailChars) =>
    ipcRenderer.invoke('process:readOutput', id, tailChars),
  stopBackgroundProcess: (id) => ipcRenderer.invoke('process:stop', id),
  listUsage: () => ipcRenderer.invoke('usage:list'),
  clearUsage: () => ipcRenderer.invoke('usage:clear'),
  exportUsageCsv: () => ipcRenderer.invoke('usage:exportCsv'),
  getGitStatus: () => ipcRenderer.invoke('git:status'),
  getGitDiff: (relPath) => ipcRenderer.invoke('git:diff', relPath),
  gitCommit: (message) => ipcRenderer.invoke('git:commit', message),
  generateCommitMessage: () => ipcRenderer.invoke('git:generateCommitMessage'),
  createGitWorktree: (branchName) => ipcRenderer.invoke('git:createWorktree', branchName),
  removeGitWorktree: (worktreePath) => ipcRenderer.invoke('git:removeWorktree', worktreePath),
  listSkills: () => ipcRenderer.invoke('skills:list'),
  listPlugins: () => ipcRenderer.invoke('plugins:list'),
  installMarketplacePlugin: (marketplaceId) =>
    ipcRenderer.invoke('plugins:installMarketplace', marketplaceId),
  mountPluginDirectory: (opts) => ipcRenderer.invoke('plugins:mountDir', opts),
  togglePlugin: (pluginId, enabled) => ipcRenderer.invoke('plugins:toggle', pluginId, enabled),
  uninstallPlugin: (pluginId) => ipcRenderer.invoke('plugins:uninstall', pluginId),
  listPluginPanels: () => ipcRenderer.invoke('plugins:panels'),
  invokePluginTool: (pluginId, toolName, args) =>
    ipcRenderer.invoke('plugins:invokeTool', pluginId, toolName, args),
  exportDiagnostics: () => ipcRenderer.invoke('diagnostics:export'),
  exportPortableConfig: () => ipcRenderer.invoke('config:exportPortable'),
  importPortableConfig: () => ipcRenderer.invoke('config:importPortable'),
  createSkillOrCommand: (opts) => ipcRenderer.invoke('skills:create', opts),
  pickAttachments: () => ipcRenderer.invoke('dialog:pickAttachments'),
  listAutomations: () => ipcRenderer.invoke('automations:list'),
  saveAutomation: (task) => ipcRenderer.invoke('automations:save', task),
  deleteAutomation: (id) => ipcRenderer.invoke('automations:delete', id),
  toggleAutomation: (id, status) => ipcRenderer.invoke('automations:toggle', id, status),
  runAutomationNow: (id) => ipcRenderer.invoke('automations:runNow', id),
  resolveApproval: (paneId, requestId, decision) =>
    ipcRenderer.invoke('pane:approve', paneId, requestId, decision),
  forwardToPane: (opts) => ipcRenderer.invoke('pane:forward', opts),
  listTasks: id => ipcRenderer.invoke('tasks:list', id),
  interruptions:(id,remove)=>ipcRenderer.invoke('runtime:interruptions',id,remove),
  workspaceAction: (id, action) => ipcRenderer.invoke('workspace:action', id, action),
  verifyTask: (id, request) => ipcRenderer.invoke('tasks:verify', id, request),
  taskAction: (id, action) => ipcRenderer.invoke('tasks:act', id, action),
  getSharedBoard: (id) => ipcRenderer.invoke('board:get', id),
  setSharedBoard: (content, id, silent) => ipcRenderer.invoke('board:set', content, id, silent),
  listSnapshots: () => ipcRenderer.invoke('snapshots:list'),
  undoSnapshot: (snapshotId) => ipcRenderer.invoke('snapshots:undo', snapshotId),
  previewTurnRevert: (turnMessageIds) => ipcRenderer.invoke('snapshots:previewTurnRevert', turnMessageIds),
  undoByTurns: (turnMessageIds, revision) => ipcRenderer.invoke('snapshots:undoByTurns', turnMessageIds, revision),
  scanDeviceStorage: () => ipcRenderer.invoke('storage:scan'),
  scanProjectStorage: () => ipcRenderer.invoke('storage:scanProjects'),
  cleanDeviceStorage: (action) => ipcRenderer.invoke('storage:clean', action),
  getVerifyBankInfo: () => ipcRenderer.invoke('verify:bankInfo'),
  runModelVerify: (opts) => ipcRenderer.invoke('verify:run', opts),
  cancelModelVerify: () => ipcRenderer.invoke('verify:cancel'),
  listVerifyBaselines: () => ipcRenderer.invoke('verify:baselines'),
  saveVerifyBaseline: (item) => ipcRenderer.invoke('verify:saveBaseline', item),
  deleteVerifyBaseline: (id) => ipcRenderer.invoke('verify:deleteBaseline', id),
  listVerifyHistory: () => ipcRenderer.invoke('verify:history'),
  clearVerifyHistory: () => ipcRenderer.invoke('verify:clearHistory'),
  spaceGetSnapshot: (spaceId) => ipcRenderer.invoke('space:getSnapshot', spaceId),
  spaceSyncPanes: (opts) => ipcRenderer.invoke('space:syncPanes', opts),
  spacePostUserMessage: (opts) => ipcRenderer.invoke('space:postUserMessage', opts),
  spaceSetPaused: (opts) => ipcRenderer.invoke('space:setPaused', opts),
  spaceResetRelay: (spaceId) => ipcRenderer.invoke('space:resetRelay', spaceId),
  spaceSetMaxRelayHops: (opts) => ipcRenderer.invoke('space:setMaxRelayHops', opts),
  spacePublishDeliverable: (opts) => ipcRenderer.invoke('space:publishDeliverable', opts),
  spaceUpdateDeliverableStatus: (opts) => ipcRenderer.invoke('space:updateDeliverableStatus', opts),
  spaceStartMcpServer: (spaceId) => ipcRenderer.invoke('space:startMcpServer', spaceId),
  spaceStopMcpServer: () => ipcRenderer.invoke('space:stopMcpServer'),
  spaceRemoveMember: (opts) => ipcRenderer.invoke('space:removeMember', opts),
  spaceClearMessages: (spaceId) => ipcRenderer.invoke('space:clearMessages', spaceId),
  voiceGetStatus: (modelId) => ipcRenderer.invoke('voice:getStatus', modelId),
  voiceDownloadLocal: (modelId) => ipcRenderer.invoke('voice:downloadLocal', modelId),
  voiceCancelDownload: () => ipcRenderer.invoke('voice:cancelDownload'),
  voiceDeleteLocalModel: (modelId) => ipcRenderer.invoke('voice:deleteLocalModel', modelId),
  voiceTranscribe: (opts) => ipcRenderer.invoke('voice:transcribe', opts),
  getPathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file) || '';
    } catch {
      return '';
    }
  },
  readClipboardFilePaths: () => ipcRenderer.invoke('clipboard:readFilePaths'),
  onRemoteStatus: (listener) => {
    const receive=(_:Electron.IpcRendererEvent,enabled:boolean,pending:boolean)=>listener(enabled,pending);
    ipcRenderer.on('remote-beta:status',receive);
    return ()=>ipcRenderer.removeListener('remote-beta:status',receive);
  },
  remoteSettings: (command) => ipcRenderer.invoke('remote-beta:settings', command),
  remotePanel: (action) => ipcRenderer.invoke('remote-beta:panel', action),
  onRemoteIntent: (handler)=>{
    const receive=async (_:Electron.IpcRendererEvent,id:string,intent:RemoteIntent)=>{
      try { ipcRenderer.send('remote-beta:receipt',id,await handler(intent)); }
      catch { ipcRenderer.send('remote-beta:receipt',id,{ok:false}); }
    };
    ipcRenderer.on('remote-beta:intent',receive);
    return ()=>ipcRenderer.removeListener('remote-beta:intent',receive);
  },
  onAgentEvent: (handler) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: AgentEvent) => handler(payload);
    ipcRenderer.on('agent:event', listener);
    return () => ipcRenderer.removeListener('agent:event', listener);
  }
};

contextBridge.exposeInMainWorld('halfHarness', api);
