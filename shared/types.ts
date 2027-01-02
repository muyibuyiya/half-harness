/**
 * Single source of truth for all Half Harness domain, config, IPC event,
 * tool, plugin, and provider types shared across Electron Main, Preload, and Renderer.
 */

export type ApiProtocol = 'openai-responses' | 'openai-chat' | 'anthropic' | 'local-cli';

export type LocalCliKind = 'dsh' | 'codex' | 'claude' | 'gemini' | 'opencode' | 'custom';

export interface DetectedCliInfo {
  kind: LocalCliKind;
  name: string;
  binaryPath: string;
  found: boolean;
  defaultModel: string;
  description: string;
}

export type ApprovalMode = 'read-only' | 'ask' | 'auto' | 'unrestricted';

export type ToolRisk = 'read' | 'write' | 'exec' | 'mcp' | 'collab';

export type PaneRole = 'standard' | 'orchestrator';

export type ExecutionMode = 'execute' | 'plan';

export interface PlanStepItem {
  id: string;
  title: string;
  status: 'pending' | 'in_progress' | 'done' | 'skipped';
}

export interface TextFileAttachment {
  id: string;
  name: string;
  content: string;
  /** Optional local disk path for dragged/pasted file chips */
  filePath?: string;
}

export type McpTransport = 'http' | 'stdio';

export interface GitFileChange {
  path: string;
  status: string;
  staged: boolean;
  untracked: boolean;
}

export interface GitWorktreeInfo {
  path: string;
  branch: string;
  head: string;
  isMain: boolean;
  locked?: boolean;
}

export interface GitStatusSnapshot {
  isRepo: boolean;
  branch: string;
  files: GitFileChange[];
  worktrees: GitWorktreeInfo[];
  error?: string;
}

export interface SkillEntry {
  id: string;
  name: string;
  description: string;
  filePath: string;
  scope: 'project' | 'global';
  pluginName?: string;
}

export interface CustomCommandEntry {
  id: string;
  cmd: string;
  name: string;
  description: string;
  template: string;
  filePath: string;
  scope: 'project' | 'global';
}

export interface SkillsSnapshot {
  skills: SkillEntry[];
  commands: CustomCommandEntry[];
}

export type ThemeMode = 'light' | 'dark' | 'frosted' | 'liquid';

export type GlassTint = 'prism' | 'snow' | 'warm' | 'obsidian';

export type ReasoningEffort = 'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export type ReasoningProfileKind =
  | 'none'
  | 'toggle'
  | 'lmh'
  | 'lmhx'
  | 'lmhxm'
  | 'off_lhm'
  | 'off_lmh'
  | 'off_lmhx'
  | 'off_lmhxm'
  | 'full';

export type SendShortcut = 'enter' | 'ctrl+enter';

// Keep the historical "steer" preference as interrupt-and-send.
export type QueueBehavior = 'queue' | 'steer' | 'append';
export interface RunInstruction {
  cid: string;
  run: string;
  id: string;
  text?: string; // Omitted when withdrawing a pending instruction.
  images?: ImageAttachment[];
}

export type LayoutDensity = 'engineering' | 'knowledge';

export type StepDetailLevel = 'concise' | 'detailed';

export type FontFamilyOption = 'misans' | 'system' | 'inter' | 'mono' | 'custom';

export type LanguageMode = 'system' | 'zh-CN' | 'zh-TW' | 'en-US' | 'ja-JP';

export type ShortcutActionId =
  | 'search'
  | 'newChat'
  | 'settings'
  | 'toggleSidebar'
  | 'toggleTerminal'
  | 'navBack'
  | 'navForward'
  | 'prevConv'
  | 'nextConv';

export interface NotificationConfig {
  enabled: boolean;
  onlyWhenUnfocused?: boolean;
  soundEnabled: boolean;
  volume: number;
}

export interface PermissionRulesConfig {
  allowCommandPrefixes: string[];
  denyCommandPatterns: string[];
}

export interface HooksConfig {
  enabled: boolean;
  afterFileEditCommand: string;
  afterTurnCommand: string;
}

export type LinkOpenMode = 'builtin' | 'external';

export interface BrowserConfig {
  linkOpenMode: LinkOpenMode;
  downloadDir: string;
  allowUrlPatterns: string[];
  denyUrlPatterns: string[];
}

export interface BrowserSiteCookieSummary {
  domain: string;
  count: number;
}

export interface UpdateCheckResult {
  channel?: 'stable' | 'beta';
  status: 'up-to-date' | 'available' | 'error';
  currentVersion: string;
  latestVersion?: string;
  releaseNotes?: string;
  publishedAt?: string;
  releaseUrl?: string;
  downloadUrl?: string;
  assetName?: string;
  assetSize?: number;
  expectedSha256?: string;
  error?: string;
}

export interface UpdateProgressEvent {
  stage: 'idle' | 'downloading' | 'verifying' | 'ready' | 'error' | 'canceled';
  downloadedBytes: number;
  totalBytes: number;
  percent: number;
  speedBytesPerSec?: number;
  version?: string;
  assetName?: string;
  filePath?: string;
  sha256?: string;
  error?: string;
}

export interface ContextSectionBreakdown {
  id: string;
  label: string;
  tokens: number;
  chars: number;
  color: string;
}

export interface ContextToolGroupItem {
  group: 'builtin' | 'collab' | 'plugin' | 'mcp';
  label: string;
  count: number;
  tokens: number;
  topTools: Array<{ name: string; tokens: number }>;
}

export interface ContextMessageBreakdownItem {
  index: number;
  role: 'user' | 'assistant' | 'tool';
  preview: string;
  tokens: number;
  chars: number;
  imageCount: number;
  isCompacted?: boolean;
}

export interface ContextTurnGrowthPoint {
  turn: number;
  label: string;
  cumulativeTokens: number;
  addedTokens: number;
}

export interface ContextInspectionResult {
  totalTokens: number;
  contextWindow: number;
  model: string;
  sections: ContextSectionBreakdown[];
  assembledSystemPrompt: string;
  toolGroups?: ContextToolGroupItem[];
  messageBreakdown?: ContextMessageBreakdownItem[];
  turnGrowth?: ContextTurnGrowthPoint[];
}

export interface ModelConfigItem {
  id: string;
  enabled: boolean;
  reasoningProfile: ReasoningProfileKind;
  contextWindow?: number;
}

export interface DiscoveredModelInfo {
  id: string;
  reasoningProfile: ReasoningProfileKind;
  contextWindow?: number;
  source: 'api' | 'catalog' | 'heuristic';
}

export interface ApiEndpointConfig {
  id: string;
  name: string;
  protocol: ApiProtocol;
  apiKey: string;
  baseUrl: string;
  maxTokens: number;
  models: ModelConfigItem[];
  enabled: boolean;
  cliKind?: LocalCliKind;
  cliBinaryPath?: string;
  cliArgsTemplate?: string;
}

export interface PromptProfile {
  id: string;
  name: string;
  description: string;
  includeCorePrinciples: boolean;
  includeToolGuidelines: boolean;
  includeWorkspaceRules: boolean;
  customPrompt: string;
  builtin?: boolean;
}

export interface OrchestratorConfig {
  enabled: boolean;
  plannerEndpointId: string | null;
  plannerModel: string;
  workerEndpointId: string | null;
  workerModel: string;
  workerApprovalMode: ApprovalMode;
  plannerInstruction: string;
}

export type SuggestionFrequency = 'active'|'balanced'|'conservative'|'off';
export interface EnsembleSuggestion {
  invite?: {handle:string;model?:string;profile?:string;approval:'ask'|'read-only'};
  joined?:boolean;
  template: 'compare'|'development_review'|'team'|'cross_review';
  reason: string;
  workers: string[];
  presetId?: string;
  dismissed?: boolean;
}
export interface EnsembleConfig {
  workerPool?: {endpointId:string;model:string}[];
  suggestions?: SuggestionFrequency;
  suggestDuringWork?: boolean;
  suggestReview?: boolean;
  preferPresets?: boolean;
  busEnabled: boolean;
  maxAutoRelayHops: number;
  injectSharedBoard: boolean;
}

export type PluginSourceKind =
  | 'marketplace'
  | 'antigravity'
  | 'claude'
  | 'codex'
  | 'cursor'
  | 'local';

export interface PluginPanelDescriptor {
  id: string;
  pluginId: string;
  pluginName: string;
  title: string;
  icon?: string;
  html: string;
  dirPath: string;
}

export interface PluginComponentStats {
  skills: number;
  commands: number;
  rules: number;
  mcpServers: number;
  tools?: number;
  panels?: number;
}

export interface InstalledPluginRecord {
  id: string;
  name: string;
  description: string;
  version?: string;
  source: PluginSourceKind;
  dirPath: string;
  enabled: boolean;
  installedAt: number;
  marketplaceId?: string;
  icon?: string;
  stats: PluginComponentStats;
}

export interface ExternalPluginCandidate {
  id: string;
  name: string;
  description: string;
  source: 'antigravity' | 'claude' | 'codex' | 'cursor';
  dirPath: string;
  alreadyInstalled: boolean;
  stats: PluginComponentStats;
}

export interface MarketplacePluginItem {
  id: string;
  name: string;
  description: string;
  category: string;
  icon: string;
  featured?: boolean;
  tags: string[];
}

export interface McpServerConfig {
  allowToolImages?: boolean;
  id: string;
  name: string;
  transport?: McpTransport;
  url: string;
  headers?: Record<string, string>;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  enabled: boolean;
  source?: 'manual' | 'gdbox' | 'claude' | 'codex' | 'plugin';
  pluginId?: string;
  pluginName?: string;
}

export interface CustomModelPrice {
  inputPerMillion: number;
  outputPerMillion: number;
}

export interface ProjectCustomizationItem {
  id: string;
  name: string;
  tokens: number;
  detail?: string;
  filePath?: string;
  scope?: 'project' | 'global' | 'plugin';
  pluginName?: string;
}

export interface ProjectCustomizationSummary {
  projectPath: string;
  budgetTokens: number;
  totalTokens: number;
  rules: ProjectCustomizationItem[];
  memory: ProjectCustomizationItem[];
  skills: ProjectCustomizationItem[];
  mcpTools: ProjectCustomizationItem[];
  memoryContent: string;
  memoryPath: string;
}

export type WindowsShellPreference = 'auto' | 'pwsh' | 'powershell';

export interface WindowsShellStatus {
  platform: string;
  preference: WindowsShellPreference;
  activeKind: 'pwsh' | 'powershell' | 'posix';
  executable: string;
  pwshInstalled: boolean;
  pwshPath: string | null;
  wingetAvailable: boolean;
}

export interface HarnessConfig {
  assistantModels?: import('./assistantModels').AssistantModels;
  theme: ThemeMode;
  glassTint?: GlassTint;
  /** Glass surface opacity percentage (15-95, default 45) for Frosted & Liquid Glass themes. */
  glassOpacity?: number;
  layoutDensity: LayoutDensity;
  sendShortcut: SendShortcut;
  queueBehavior: QueueBehavior;
  approvalMode: ApprovalMode;
  workspaceDir: string;
  defaultProjectsDir: string;
  defaultScratchDir: string;
  onboardingCompleted: boolean;
  windowsShellPreference?: WindowsShellPreference;
  pwshPromptDismissed?: boolean;
  autoCheckUpdates?: boolean;
  updateChannel?: 'stable' | 'beta';
  hideUnboundProjectBanner?: boolean;
  rightDrawerExpandMode?: 'outward' | 'inward';
  /** Max tool-calling steps per assistant turn (default 200; 0 = unlimited). */
  maxStepsPerTurn?: number;
  customModelPricing?: Record<string, CustomModelPrice>;
  usageCurrency?: 'USD' | 'CNY';
  activePromptProfileId: string;
  promptProfiles: PromptProfile[];
  endpoints: ApiEndpointConfig[];
  defaultEndpointId: string | null;
  defaultModel: string;
  defaultReasoningEffort: ReasoningEffort;
  orchestrator: OrchestratorConfig;
  ensemble: EnsembleConfig;
  mcpServers: McpServerConfig[];
  preventSleep: boolean;
  minimizeToTray: boolean;
  runtimeLimits?: Partial<RuntimeLimits>;
  askBeforeBackground?: boolean;
  stepDetailLevel: StepDetailLevel;
  language: LanguageMode;
  fontFamily: FontFamilyOption;
  customFontFamily: string;
  fontSize: number;
  fontWeight: number;
  highContrast: boolean;
  accentColor: string;
  notifications: NotificationConfig;
  shortcuts: Record<ShortcutActionId, string>;
  permissions: PermissionRulesConfig;
  hooks: HooksConfig;
  browser: BrowserConfig;
  voice?: VoiceConfig;
}

export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  risk: ToolRisk;
  source: 'builtin' | 'mcp' | 'collab' | 'plugin';
  mcpServerId?: string;
  pluginId?: string;
}

export interface FileChangeItem {
  projectId?: string | null;
  workspaceId?: string;
  filePath: string;
  relPath: string;
  additions: number;
  deletions: number;
  diff: string;
}

export interface CommandResult {
  exitCode: number | null;
  timedOut: boolean;
}

export interface ToolCallRecord {
  ensembleSuggestion?: EnsembleSuggestion;
  commandResult?: CommandResult;
  id: string;
  name: string;
  args: Record<string, unknown>;
  status: 'pending_approval' | 'running' | 'done' | 'error' | 'rejected';
  risk: ToolRisk;
  result?: string;
  images?: ImageAttachment[];
  diff?: string;
  filePath?: string;
  additions?: number;
  deletions?: number;
  startedAt: number;
  finishedAt?: number;
}

export interface ImageAttachment {
  id: string;
  name: string;
  mimeType: string;
  dataUrl: string;
  filePath?: string;
}

export interface TurnUsage {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens?: number;
  cacheWriteTokens?: number;
  ttftMs?: number;
  durationMs: number;
  steps: number;
  tokPerSec: number;
  estimatedCostUsd?: number;
}

export interface TraceStepRecord {
  stepIndex: number;
  startedAt: number;
  firstTokenAt?: number;
  completedAt?: number;
  ttftMs?: number;
  decodingMs?: number;
  reasoning?: string;
  content?: string;
  toolCallIds: string[];
  inputTokens?: number;
  outputTokens?: number;
  cachedInputTokens?: number;
  error?: string;
}

export interface CompactionTimelineEvent {
  id: string;
  afterStepIndex: number;
  stage: 'prune' | 'summary';
  beforeTokens: number;
  afterTokens: number;
  compactedCount?: number;
  timestamp: number;
}

export interface ChatMessage {
  instructionFor?: string;
  id: string;
  role: 'user' | 'assistant';
  content: string;
  images?: ImageAttachment[];
  reasoning?: string;
  reasoningDurationMs?: number;
  isCompactionSummary?: boolean;
  toolCalls?: ToolCallRecord[];
  traceSteps?: TraceStepRecord[];
  compactionEvents?: CompactionTimelineEvent[];
  changedFiles?: FileChangeItem[];
  usage?: TurnUsage;
  createdAt: number;
  endpointId?: string;
  protocol?: ApiProtocol;
  model?: string;
  reasoningEffort?: ReasoningEffort;
  error?: string;
  pausedAtStepLimit?: boolean;
  fromPaneHandle?: string;
  relayDepth?: number;
  feedback?: 'up' | 'down' | null;
}

export interface UsageRecord {
  purpose?: 'prediction' | 'vision';
  id: string;
  timestamp: number;
  projectId: string | null;
  projectName: string;
  conversationId: string | null;
  endpointName: string;
  protocol: ApiProtocol;
  model: string;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens?: number;
  cacheWriteTokens?: number;
  steps?: number;
  ttftMs?: number;
  durationMs: number;
  tokPerSec: number;
  estimatedCostUsd?: number;
}

export interface ProjectRuleInfo {
  name: string;
  relPath: string;
  kind: 'rule' | 'memory';
  size: number;
}

export type NoteKind = 'background' | 'decision' | 'constraint' | 'todo' | 'handoff';
export interface ProjectNote {
  id: string;
  kind: NoteKind;
  content: string;
  pinned: boolean;
  searchable?: boolean;
  updatedAt: number;
}
export interface MemoryProposal {
  id: string;
  kind: NoteKind;
  content: string;
  targetId?: string;
  targetUpdatedAt?: number;
  handle: string;
  model: string;
  createdAt: number;
}
export type NotesAction =
  | {type:'list'}
  | {type:'save';revision:number;proposalId?:string;note:Pick<ProjectNote,'kind'|'content'|'pinned'|'searchable'> & {id?:string}}
  | {type:'dismiss';revision:number;id:string}
  | {type:'remove';revision:number;id:string};
export interface ProjectNotes {
  revision:number;
  notes:ProjectNote[];
  proposals?: MemoryProposal[];
}
export interface ProjectActivity {
  conversation:string;
  createdAt:number;
  assignee:string;
  task?:string;
  title?:string;
  status?:TaskStatus;
  isolated?:boolean;
  integrated?:boolean;
  files:string[];
  output?:string;
}
export interface ProjectOverview extends ProjectNotes {
  activity:ProjectActivity[];
  incomplete:boolean;
  promptChars:number;
}

export interface ProjectContextSnapshot {
  rules: ProjectRuleInfo[];
  memoryContent: string;
  memoryPath: string;
}

export interface ApprovalRequest {
  requestId: string;
  paneId: string;
  toolCallId: string;
  toolName: string;
  risk: ToolRisk;
  summary: string;
  matchedDenyRule?: string;
  args: Record<string, unknown>;
  diff?: string;
  filePath?: string;
}

export type ApprovalDecision = 'approve' | 'approve_session' | 'reject';

export interface PaneDescriptor {
  temporary?: boolean;
  workspaceId?: string;
  id: string;
  handle: string;
  title: string;
  endpointId: string | null;
  protocol: ApiProtocol;
  model: string;
  reasoningEffort: ReasoningEffort;
  approvalMode: ApprovalMode;
  executionMode?: ExecutionMode;
  contextWindowOverride?: number;
  promptProfileId: string;
  role: PaneRole;
  running: boolean;
}

export interface SavedPaneRecord {
  temporary?: boolean;
  workspaceId?: string;
  id: string;
  handle: string;
  title: string;
  endpointId: string | null;
  protocol: ApiProtocol;
  model: string;
  reasoningEffort: ReasoningEffort;
  approvalMode: ApprovalMode;
  executionMode?: ExecutionMode;
  contextWindowOverride?: number;
  promptProfileId: string;
  role: PaneRole;
  messages: ChatMessage[];
}

export interface ProjectRecord {
  id: string;
  name: string;
  path: string;
  createdAt: number;
  updatedAt: number;
  approvalModeOverride?: 'inherit' | ApprovalMode;
  extraDirectories?: string[];
}

export interface ConversationRecord {
  muteEnsembleSuggestions?: boolean;
  id: string;
  projectId: string | null;
  /** Lazily allocated dated scratch folder for unassigned chats (<scratchRoot>/<YYYY-MM-DD>/<slug>) */
  scratchDir?: string;
  title: string;
  pinned?: boolean;
  archived?: boolean;
  createdAt: number;
  updatedAt: number;
  sharedBoard: string;
  panes: SavedPaneRecord[];
}

export type AutomationScheduleKind = 'interval' | 'daily' | 'weekdays' | 'weekly' | 'cron';

export type AutomationStatus = 'active' | 'paused' | 'completed';

export interface AutomationRunLog {
  id: string;
  startedAt: number;
  finishedAt?: number;
  status: 'running' | 'done' | 'error';
  conversationId?: string;
  summary?: string;
  error?: string;
}

export interface AutomationTask {
  id: string;
  name: string;
  description: string;
  prompt: string;
  projectId: string | null;
  endpointId: string | null;
  model: string;
  approvalMode: ApprovalMode;
  scheduleKind: AutomationScheduleKind;
  intervalHours?: number;
  timeOfDay?: string;
  dayOfWeek?: number;
  cronExpression?: string;
  status: AutomationStatus;
  createdAt: number;
  updatedAt: number;
  lastRunAt?: number;
  nextRunAt?: number;
  runHistory: AutomationRunLog[];
}

export interface WorkspaceStoreData {
  projects: ProjectRecord[];
  conversations: ConversationRecord[];
  activeProjectId: string | null;
  activeConversationId: string | null;
}

export interface CollabBusMessage {
  id: string;
  fromHandle: string;
  toHandle: string;
  content: string;
  relayDepth: number;
  autoTriggered: boolean;
  blockedByLimit?: boolean;
  createdAt: number;
}

export interface FileSnapshotItem {
  id: string;
  filePath: string;
  relPath: string;
  existedBefore: boolean;
  paneHandle: string;
  turnMessageId?: string;
  createdAt: number;
}

export interface RevertFileChange {
  relPath: string;
  status: 'modified' | 'added' | 'deleted';
}

export interface TurnRevertPreview {
  blockedReason?: string;
  revision?: string;
  hasCheckpoint: boolean;
  files: RevertFileChange[];
}

export interface BackgroundProcessInfo {
  id: string;
  label: string;
  command: string;
  pid: number | null;
  status: 'running' | 'exited' | 'stopped';
  exitCode: number | null;
  uptimeSec: number;
}

export interface McpStatusItem {
  id: string;
  name: string;
  transport?: McpTransport;
  url: string;
  command?: string;
  enabled: boolean;
  connected: boolean;
  toolCount: number;
  tools: string[];
  error?: string;
}

export interface ModelDiscoveryResult {
  ok: boolean;
  models: string[];
  discovered?: DiscoveredModelInfo[];
  error?: string;
}

export interface CatalogSyncResult {
  ok: boolean;
  count: number;
  source?: string;
  updatedAt?: number;
  error?: string;
}

export interface McpImportResult {
  importedCount: number;
  sources: string[];
  config: HarnessConfig;
  status: McpStatusItem[];
}

export type TaskStatus = 'pending' | 'blocked' | 'running' | 'reviewing' | 'completed' | 'failed' | 'cancelled' | 'paused';

export type CheckName = 'diff' | 'typecheck' | 'test' | 'build';
export interface VerificationPlan {
  mode: 'advisory' | 'strict';
  checks: CheckName[];
}
export interface VerificationCheck {
  name: CheckName;
  status: 'passed' | 'failed' | 'skipped' | 'timeout';
  durationMs: number;
  output: string;
  exitCode?: number | null;
}
export interface VerificationReport {
  id: string;
  startedAt: number;
  finishedAt?: number;
  status: 'running' | 'passed' | 'failed' | 'stale' | 'cancelled';
  revision?: string;
  checks: VerificationCheck[];
  error?: string;
  overridden?: boolean;
}
export interface WorktreeInfo {
  undoTag?: string;
  id: string;
  branch: string;
  directory: string;
}
export type WorkspaceAction =
  | { type: 'list' }
  | { type: 'create'; name: string; copy: boolean }
  | { type: 'preview'; workspaceId: string }
  | { type: 'undo'; workspaceId: string; tag: string }
  | { type: 'apply'; workspaceId: string; token: string };
export interface WorkspaceResult {
  items: WorktreeInfo[];
  review?: { id: string; diff: string; token?: string; conflict?: string };
  applied?: string;
}

export interface TaskSpec {
  deliverable?: 'code' | 'report';
  workspaceId?: string;
  verification?: VerificationPlan;
  title: string;
  assignee: string;
  parentId?: string;
  dependencies?: string[];
  priority?: 'low' | 'normal' | 'high';
  criteria?: string;
}

export interface TaskAttempt {
  report?: VerificationReport;
  startedAt: number;
  finishedAt?: number;
  assignee: string;
  model: string;
  messageId?: string;
  output?: string;
  files?: string[];
  error?: string;
}

export interface AgentTask extends TaskSpec {
  recovery?: Pick<InterruptedRun,'completed'|'pending'|'files'>;
  integratedAt?: number;
  acceptedTree?: string;
  id: string;
  paneId: string;
  projectId: string | null;
  status: TaskStatus;
  priority: NonNullable<TaskSpec['priority']>;
  dependencies: string[];
  createdAt: number;
  updatedAt: number;
  ceiling: ApprovalMode;
  relayDepth: number;
  attempts: TaskAttempt[];
}

export type TaskAction =
  | { type: 'create'; spec: TaskSpec }
  | {
      type: 'accept' | 'cancel' | 'retry' | 'reopen';
      id: string;
      resumeId?: string;
      assignee?: string;
      reportId?: string;
      override?: boolean;
    };

export interface VerifyRequest {
  id: string;
  plan?: VerificationPlan;
  stop?: boolean;
}

export interface RuntimeLimits {
  agents: number;
  endpoint: number;
  workers: number;
  automation: number;
  shell: number;
}
export interface RunStamp {
  eventId: string;
  runtimeId: string;
  runId: string;
  taskId?: string;
  sequence: number;
  timestamp: number;
}
export interface InterruptedRun {
  runId: string;
  conversationId: string;
  projectId?: string | null;
  paneId: string;
  handle: string;
  taskId?: string;
  workspaceId?: string;
  inputId?: string;
  updatedAt: number;
  completed: number;
  pending: string[];
  files: string[];
  phase: 'queued' | 'model' | 'tools' | 'approval' | 'finishing';
}
export type AgentEvent = { stamp?: RunStamp } & AgentPayload;
type AgentPayload =
  | { type: 'memory_proposed'; projectId: string; conversationId: string }
  | { type: 'tasks_updated'; conversationId: string; tasks: AgentTask[] }
  | {
      type: 'run_start';
      conversationId?: string | null;
      paneId: string;
      runId: string;
      messageId: string;
      endpointId: string;
      protocol: ApiProtocol;
      model: string;
      reasoningEffort: ReasoningEffort;
    }
  | { type: 'focus'; conversationId?: string | null; paneId: string; focus: string }
  | { type: 'questions'; conversationId?: string | null; paneId: string; questions: import('./questions').QuestionSet[] }
  | { type: 'instructions_applied'; conversationId?: string | null; paneId: string;
      previousId: string; messageId: string; items: ChatMessage[] }
  | { type: 'step_start'; conversationId?: string | null; paneId: string; messageId: string; stepIndex: number; startedAt: number }
  | { type: 'step_end'; conversationId?: string | null; paneId: string; messageId: string; step: TraceStepRecord }
  | { type: 'reasoning_delta'; conversationId?: string | null; paneId: string; messageId: string; delta: string }
  | { type: 'text_delta'; conversationId?: string | null; paneId: string; messageId: string; delta: string }
  | { type: 'tool_start'; conversationId?: string | null; paneId: string; messageId: string; toolCall: ToolCallRecord }
  | { type: 'tool_update'; conversationId?: string | null; paneId: string; messageId: string; toolCall: ToolCallRecord }
  | { type: 'approval_request'; conversationId?: string | null; paneId: string; request: ApprovalRequest }
  | { type: 'approval_resolved'; conversationId?: string | null; paneId: string; requestId: string; decision: ApprovalDecision }
  | { type: 'artifact'; conversationId?: string | null; paneId: string; title: string; kind: 'diff' | 'markdown' | 'output'; content: string; filePath?: string }
  | { type: 'bus_message'; conversationId?: string | null; message: CollabBusMessage }
  | { type: 'board_updated'; conversationId?: string | null; content: string }
  | { type: 'space_updated'; spaceId: string; snapshot: SpaceSnapshot }
  | { type: 'voice_download_progress'; status: VoiceLocalStatus }
  | { type: 'pane_spawned'; conversationId?: string | null; pane: PaneDescriptor; initialMessage?: ChatMessage }
  | { type: 'pane_incoming'; conversationId?: string | null; paneId: string; message: ChatMessage; autoRun: boolean }
  | { type: 'snapshots_updated'; snapshots: FileSnapshotItem[] }
  | {
      type: 'compacted';
      conversationId?: string | null;
      paneId: string;
      messageId?: string;
      stepIndex?: number;
      stage?: 'prune' | 'summary';
      inLoop?: boolean;
      summaryText: string;
      compactedCount: number;
      estimatedBefore: number;
      estimatedAfter: number;
    }
  | { type: 'terminal_data'; data: string; stream: 'stdout' | 'stderr' | 'system' }
  | { type: 'terminal_status'; running: boolean; cwd: string; mode?: 'pty' | 'pipe' }
  | { type: 'processes_updated'; processes: BackgroundProcessInfo[] }
  | { type: 'plugins_updated'; panels: PluginPanelDescriptor[] }
  | { type: 'plan_updated'; conversationId?: string | null; paneId: string; title?: string; steps: PlanStepItem[] }
  | { type: 'automations_updated'; tasks: AutomationTask[] }
  | { type: 'automation_triggered'; taskId: string; conversationId: string; store: WorkspaceStoreData }
  | {
      type: 'project_auto_bound';
      conversationId?: string | null;
      project: ProjectRecord;
      store: WorkspaceStoreData;
      workspaceDir: string;
    }
  | { type: 'focus_conversation'; conversationId: string }
  | { type: 'browser_open_url'; url: string }
  | { type: 'ide_send_to_chat'; text: string }
  | {
      type: 'run_end';
      conversationId?: string | null;
      paneId: string;
      runId: string;
      messageId: string;
      usage?: TurnUsage;
      reasoningDurationMs?: number;
      changedFiles?: FileChangeItem[];
      error?: string;
      pausedAtStepLimit?: boolean;
      aborted?: boolean;
    };

export interface LlmMessage {
  role: 'user' | 'assistant' | 'tool';
  content: string;
  images?: ImageAttachment[];
  reasoningContent?: string;
  toolCalls?: Array<{ id: string; name: string; args: Record<string, unknown> }>;
  toolCallId?: string;
  toolName?: string;
}

export interface LlmTurnResult {
  text: string;
  reasoningContent?: string;
  toolCalls: Array<{ id: string; name: string; args: Record<string, unknown> }>;
  usage?: {
    inputTokens: number;
    outputTokens: number;
    cachedInputTokens?: number;
    cacheWriteTokens?: number;
  };
}

export interface StorageCategoryStats {
  id: 'conversations' | 'attachments' | 'checkpoints' | 'worktrees' | 'cache';
  label: string;
  bytes: number;
  count: number;
  color: string;
  path: string;
}

export interface StorageStatsSnapshot {
  userDataDir: string;
  totalBytes: number;
  categories: StorageCategoryStats[];
  totalConversations: number;
  archivedConversations: number;
  activeWorktrees: number;
  checkpointCount: number;
  scannedAt: number;
}

export type StorageCleanAction =
  | 'clean_archived_conversations'
  | 'clean_checkpoints'
  | 'clean_cache';

export interface ProjectStorageItem {
  id: string;
  name: string;
  path: string;
  category: 'linked' | 'unlinked' | 'external';
  exists: boolean;
  bytes: number;
  partial: boolean;
  conversationCount: number;
}

export interface ModelVerifyOptions {
  endpointId: string;
  model: string;
  runFingerprint: boolean;
  runToolCheck: boolean;
  runReasoningCheck: boolean;
  runCacheCheck: boolean;
  runVisionCheck?: boolean;
  runContextCheck?: boolean;
}

export interface FingerprintMatchItem {
  id: string;
  displayName: string;
  family: string;
  familyName: string;
  score: number;
  confidence: number;
  isLocalBaseline?: boolean;
}

export interface CapabilityCheckItem {
  id: 'metadata' | 'tools' | 'reasoning' | 'cache' | 'vision' | 'context32k';
  label: string;
  status: 'pass' | 'warn' | 'fail' | 'skip';
  summary: string;
  detail?: string;
  durationMs?: number;
}

export interface ModelVerifyBaseline {
  id: string;
  label: string;
  endpointName: string;
  declaredModel: string;
  counts: number[];
  validNumbers: number;
  createdAt: number;
}

export interface ModelVerifyResult {
  id: string;
  timestamp: number;
  endpointId: string;
  endpointName: string;
  protocol: ApiProtocol;
  declaredModel: string;
  verdict: 'match' | 'suspect' | 'unknown' | 'skipped';
  verdictTitle: string;
  verdictDetail: string;
  validNumbers: number;
  challengeCounts: number[];
  rawCounts?: number[];
  topMatches: FingerprintMatchItem[];
  capabilities: CapabilityCheckItem[];
  avgTtftMs?: number;
  avgTokPerSec?: number;
  durationMs: number;
}

export interface ModelVerifyBankInfo {
  modelCount: number;
  familyCount: number;
  builtAt: string;
  license: string;
  baselineCount: number;
}

export type SpaceMemberKind = 'api' | 'cli' | 'mcp';

export type SpaceMemberStatus = 'online' | 'busy' | 'waiting' | 'offline';

export interface SpaceMember {
  handle: string;
  displayName: string;
  kind: SpaceMemberKind;
  model?: string;
  clientName?: string;
  role?: string;
  status: SpaceMemberStatus;
  paneId?: string;
  lastSeenAt: number;
  lastReadSeq: number;
}

export type SpaceDeliverableStatus =
  | 'draft'
  | 'delivered'
  | 'reviewing'
  | 'changes_requested'
  | 'approved';

export interface SpaceDeliverableFile {
  path: string;
  status: string;
  added?: number;
  removed?: number;
}

export interface SpaceDeliverable {
  id: string;
  title: string;
  authorHandle: string;
  summary: string;
  files: SpaceDeliverableFile[];
  status: SpaceDeliverableStatus;
  reviewerHandle?: string;
  createdAt: number;
  updatedAt: number;
}

export interface SpaceMessage {
  seq: number;
  id: string;
  spaceId: string;
  senderHandle: string;
  senderName: string;
  senderKind: 'user' | SpaceMemberKind | 'system';
  text: string;
  mentions: string[];
  deliverable?: SpaceDeliverable;
  replyToSeq?: number;
  createdAt: number;
}

export interface SpaceMcpServerInfo {
  running: boolean;
  url: string;
  token: string;
  port: number;
  activeSpaceId: string | null;
}

export interface SpaceSnapshot {
  spaceId: string;
  title: string;
  workspaceDir: string;
  members: SpaceMember[];
  messages: SpaceMessage[];
  deliverables: SpaceDeliverable[];
  relayCount: number;
  maxRelayHops: number;
  paused: boolean;
  mcpServer: SpaceMcpServerInfo | null;
}

export type VoiceEngineMode = 'local' | 'cloud' | 'auto';

export type VoiceLocalModelId = 'base' | 'small';

export interface VoiceConfig {
  enabled: boolean;
  engine: VoiceEngineMode;
  deviceId: string;
  language: 'auto' | 'zh' | 'en' | 'ja';
  localModel: VoiceLocalModelId;
  cloudEndpointId: string;
  cloudModel: string;
}

export interface VoiceLocalStatus {
  binaryReady: boolean;
  binaryPath: string;
  modelId: VoiceLocalModelId;
  modelReady: boolean;
  modelPath: string;
  modelBytes: number;
  downloading: boolean;
  progress?: number;
  stage?: string;
  error?: string;
}

export interface VoiceTranscribeResult {
  ok: boolean;
  text: string;
  engineUsed?: 'local' | 'cloud';
  durationMs: number;
  error?: string;
}
