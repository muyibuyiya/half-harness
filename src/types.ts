import type {RemoteIntent,RemoteReceipt} from '../shared/remoteBeta';
export * from '../shared/types';

import type {
  AgentEvent, NotesAction, ProjectOverview,
  AgentTask,
  TaskAction,
  VerifyRequest, WorkspaceAction, WorkspaceResult,
  ApiProtocol,
  ApprovalDecision,
  ApprovalRequest,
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
  PlanStepItem,
  PluginPanelDescriptor,
  PluginSourceKind,
  ProjectContextSnapshot,
  ProjectCustomizationSummary,
  ProjectRecord,
  SavedPaneRecord,
  SkillsSnapshot,
  TextFileAttachment,
  TurnRevertPreview,
  UpdateCheckResult,
  UpdateProgressEvent,
  UsageRecord,
  WorkspaceStoreData
} from '../shared/types';

export interface QueuedPrompt {
  appendRun?: string;
  id:string;
  text:string;
  images?:ImageAttachment[];
  draft?:{text:string;attachedFiles:import('../shared/types').TextFileAttachment[]};
}
export type QueueAction = 'recall'|'send'|'remove'|'append';
export interface PaneState extends SavedPaneRecord {
  activeRunId?:string;
  predictionFor?: string;
  dispatching?:string;
  running: boolean;
  focus: string | null;
  questions?: import('../shared/questions').QuestionSet[];
  pendingApproval: ApprovalRequest | null;
  hasPausedInbox: boolean;
  queuedPrompts: QueuedPrompt[];
  plan?: { title?: string; steps: PlanStepItem[] } | null;
}

export interface ArtifactItem {
  id: string;
  paneId: string;
  title: string;
  kind: 'diff' | 'markdown' | 'output';
  content: string;
  filePath?: string;
  createdAt: number;
}

export interface HalfHarnessApi {
  remotePanel: (action: 'available' | 'lab') => Promise<boolean>;
  onRemoteStatus: (listener:(enabled:boolean,pending:boolean)=>void)=>()=>void;
  remoteSettings: (command: import('../shared/remoteSettings').RemoteCommand) => Promise<import('../shared/remoteSettings').RemoteState>;
  onRemoteIntent: (handler:(intent:RemoteIntent)=>Promise<RemoteReceipt>)=>()=>void;
  platform?: string;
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
  getShellStatus: () => Promise<import('../shared/types').WindowsShellStatus>;
  installPwsh: () => Promise<{
    ok: boolean;
    status: import('../shared/types').WindowsShellStatus;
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
  interruptions:(id:string,remove?:string)=>Promise<import('../shared/types').InterruptedRun[]>;
  workspaceAction: (id: string, action: WorkspaceAction) => Promise<WorkspaceResult>;
  verifyTask: (id: string, request: VerifyRequest) => Promise<void>;
  taskAction: (id: string, action: TaskAction) => Promise<string>;
  getSharedBoard: (conversationId?: string | null) => Promise<string>;
  setSharedBoard: (content: string, conversationId: string | null, silent?: boolean) => Promise<{ ok: boolean }>;
  listSnapshots: () => Promise<FileSnapshotItem[]>;
  undoSnapshot: (snapshotId?: string) => Promise<{ ok: boolean; message: string }>;
  previewTurnRevert: (turnMessageIds: string[]) => Promise<TurnRevertPreview>;
  undoByTurns: (turnMessageIds: string[], revision: string) => Promise<{ ok: boolean; count: number; message: string }>;
  scanDeviceStorage: () => Promise<import('../shared/types').StorageStatsSnapshot>;
  scanProjectStorage: () => Promise<import('../shared/types').ProjectStorageItem[]>;
  cleanDeviceStorage: (action: import('../shared/types').StorageCleanAction) => Promise<{
    ok: boolean;
    freedBytes: number;
    message: string;
    snapshot: import('../shared/types').StorageStatsSnapshot;
  }>;
  getVerifyBankInfo: () => Promise<import('../shared/types').ModelVerifyBankInfo>;
  runModelVerify: (opts: import('../shared/types').ModelVerifyOptions) => Promise<import('../shared/types').ModelVerifyResult>;
  cancelModelVerify: () => Promise<{ ok: boolean }>;
  listVerifyBaselines: () => Promise<import('../shared/types').ModelVerifyBaseline[]>;
  saveVerifyBaseline: (
    item: Omit<import('../shared/types').ModelVerifyBaseline, 'id' | 'createdAt'>
  ) => Promise<import('../shared/types').ModelVerifyBaseline[]>;
  deleteVerifyBaseline: (id: string) => Promise<import('../shared/types').ModelVerifyBaseline[]>;
  listVerifyHistory: () => Promise<import('../shared/types').ModelVerifyResult[]>;
  clearVerifyHistory: () => Promise<{ ok: boolean }>;
  spaceGetSnapshot: (spaceId: string) => Promise<import('../shared/types').SpaceSnapshot>;
  spaceSyncPanes: (opts: {
    spaceId: string;
    title: string;
    workspaceDir: string;
    panes: Array<
      Pick<PaneDescriptor, 'id' | 'handle' | 'title' | 'protocol' | 'model' | 'role'> & {
        running?: boolean;
      }
    >;
  }) => Promise<import('../shared/types').SpaceSnapshot>;
  spacePostUserMessage: (opts: {
    spaceId: string;
    text: string;
    replyToSeq?: number;
  }) => Promise<import('../shared/types').SpaceSnapshot>;
  spaceSetPaused: (opts: {
    spaceId: string;
    paused: boolean;
  }) => Promise<import('../shared/types').SpaceSnapshot>;
  spaceResetRelay: (spaceId: string) => Promise<import('../shared/types').SpaceSnapshot>;
  spaceSetMaxRelayHops: (opts: {
    spaceId: string;
    hops: number;
  }) => Promise<import('../shared/types').SpaceSnapshot>;
  spacePublishDeliverable: (opts: {
    spaceId: string;
    authorHandle: string;
    title: string;
    summary: string;
    reviewerHandle?: string;
  }) => Promise<import('../shared/types').SpaceSnapshot>;
  spaceUpdateDeliverableStatus: (opts: {
    spaceId: string;
    deliverableId: string;
    status: import('../shared/types').SpaceDeliverableStatus;
    reviewerHandle?: string;
  }) => Promise<import('../shared/types').SpaceSnapshot>;
  spaceStartMcpServer: (spaceId: string) => Promise<import('../shared/types').SpaceMcpServerInfo>;
  spaceStopMcpServer: () => Promise<{ ok: boolean }>;
  spaceRemoveMember: (opts: {
    spaceId: string;
    handle: string;
  }) => Promise<import('../shared/types').SpaceSnapshot>;
  spaceClearMessages: (spaceId: string) => Promise<import('../shared/types').SpaceSnapshot>;
  voiceGetStatus: (
    modelId?: import('../shared/types').VoiceLocalModelId
  ) => Promise<import('../shared/types').VoiceLocalStatus>;
  voiceDownloadLocal: (
    modelId?: import('../shared/types').VoiceLocalModelId
  ) => Promise<import('../shared/types').VoiceLocalStatus>;
  voiceCancelDownload: () => Promise<{ ok: boolean }>;
  voiceDeleteLocalModel: (
    modelId?: import('../shared/types').VoiceLocalModelId
  ) => Promise<import('../shared/types').VoiceLocalStatus>;
  voiceTranscribe: (opts: {
    wavBase64: string;
    language?: 'auto' | 'zh' | 'en' | 'ja';
  }) => Promise<import('../shared/types').VoiceTranscribeResult>;
  onAgentEvent: (handler: (event: AgentEvent) => void) => () => void;
}

declare global {
  interface Window {
    halfHarness: HalfHarnessApi;
  }
}
