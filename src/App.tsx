import React, { useEffect, useRef, useState } from 'react';
import { ChatPane } from './components/ChatPane';
import { CommandPalette } from './components/CommandPalette';
import { CreateProjectModal } from './components/CreateProjectModal';
import { EnsembleLaunchModal } from './components/EnsembleLaunchModal';
import { GlobalTooltip } from './components/GlobalTooltip';
import { TaskPanel } from './components/TaskPanel';
import { UpdatePromptModal } from './components/UpdatePromptModal';
import type {SuggestionAction} from './components/EnsembleSuggestion';
import {TeamDialog,teamText,type TeamPreview} from './components/TeamDialog';
import {invitationText,type JoinRequest} from '../shared/team';
import {PresetDialog} from './components/PresetDialog';
import {newEnsemble,provisionGroups} from './utils/presets';
import type {Preset} from '../shared/ensemblePresets';
import { EnsembleHeaderBar, EnsembleUnifiedFooter } from './components/EnsembleHeaderBar';
import { ErrorBoundary } from './components/ErrorBoundary';
import { EMPTY_COMPOSER_DRAFT, type ComposerDraft } from './components/FloatingComposer';
import { ImageLightboxModal } from './components/ImageLightboxModal';
import { OnboardingModal } from './components/OnboardingModal';
import { RevertDialog } from './components/RevertDialog';
import { RightDrawer, type RightDrawerTab, type TerminalChunk } from './components/RightDrawer';
import type { SettingsTab } from './components/SettingsModal';
import { Sidebar } from './components/Sidebar';
import { TopTitleBar, type CenterViewMode } from './components/TopTitleBar';
import type { TrajectoryFocusTarget } from './components/TrajectoryView';
import type {
  AgentEvent,
  ArtifactItem,
  AutomationTask,
  BackgroundProcessInfo,
  ChatMessage,
  CollabBusMessage,
  ConversationRecord,
  EnsembleConfig,
  FileChangeItem,
  FileSnapshotItem,
  GitStatusSnapshot,
  HarnessConfig,
  ImageAttachment,
  LlmMessage,
  McpStatusItem,
  PaneDescriptor,
  PaneState,
  PluginPanelDescriptor,
  ProjectContextSnapshot,
  SavedPaneRecord,
  SkillsSnapshot,
  ThemeMode,
  TurnRevertPreview,
  UpdateCheckResult,
  UpdateProgressEvent,
  WorkspaceStoreData
} from './types';
import { I18nProvider, resolveEffectiveLocale } from './i18n';
import { clampEffortForProfile, inferReasoningProfile } from './utils/reasoning';
import type {QueuedPrompt, QueueAction} from './types';
import {dispatchPrompt,recallDraft,paneHistory, takeQueuedPrompt, returnQueuedPrompt } from './utils/promptQueue';
import { matchesShortcut } from './utils/shortcuts';
import { playNotificationChime } from './utils/sound';

const AutomationsView = React.lazy(() => import('./components/AutomationsView').then(m => ({ default: m.AutomationsView })));
const ContextInspectorView = React.lazy(() => import('./components/ContextInspectorView').then(m => ({ default: m.ContextInspectorView })));
const PluginsView = React.lazy(() => import('./components/PluginsView').then(m => ({ default: m.PluginsView })));
const SettingsModal = React.lazy(() => import('./components/SettingsModal').then(m => ({ default: m.SettingsModal })));
const TrajectoryView = React.lazy(() => import('./components/TrajectoryView').then(m => ({ default: m.TrajectoryView })));

type CenterView = CenterViewMode;

const THEME_CYCLE: ThemeMode[] = ['light', 'frosted', 'liquid', 'dark'];

function toDescriptor(p: PaneState): PaneDescriptor {
  return {
    id: p.id,
    temporary:p.temporary,
    handle: p.handle,
    title: p.title,
    endpointId: p.endpointId,
    protocol: p.protocol,
    model: p.model,
    reasoningEffort: p.reasoningEffort,
    approvalMode: p.approvalMode,
    executionMode: p.executionMode ?? 'execute',
    workspaceId: p.workspaceId,
    promptProfileId: p.promptProfileId,
    role: p.role,
    running: p.running
  };
}

function toSavedPane(p: PaneState): SavedPaneRecord {
  return {
    id: p.id,
    temporary:p.temporary,
    handle: p.handle,
    title: p.title,
    endpointId: p.endpointId,
    protocol: p.protocol,
    model: p.model,
    reasoningEffort: p.reasoningEffort,
    approvalMode: p.approvalMode,
    executionMode: p.executionMode ?? 'execute',
    workspaceId: p.workspaceId,
    promptProfileId: p.promptProfileId,
    role: p.role,
    messages: p.messages
  };
}

const LEGACY_PROMPT_ID_MAP: Record<string, string> = {
  'claude-engineer': 'engineering',
  'architect-reviewer': 'code-review',
  'minimal-raw': 'minimal'
};

function normalizePromptProfileId(id: string | undefined, cfg: HarnessConfig): string {
  const mapped = id ? LEGACY_PROMPT_ID_MAP[id] ?? id : '';
  if (mapped && cfg.promptProfiles.some((p) => p.id === mapped)) return mapped;
  return cfg.activePromptProfileId || cfg.promptProfiles[0]?.id || 'engineering';
}

function fromSavedPane(s: SavedPaneRecord, cfg: HarnessConfig): PaneState {
  return {
    ...s,
    endpointId: s.endpointId ?? cfg.defaultEndpointId,
    protocol: s.protocol ?? 'openai-responses',
    reasoningEffort: s.reasoningEffort ?? cfg.defaultReasoningEffort,
    executionMode: s.executionMode ?? 'execute',
    promptProfileId: s.temporary?s.promptProfileId:normalizePromptProfileId(s.promptProfileId, cfg),
    running: false,
    focus: null,
    pendingApproval: null,
    hasPausedInbox: false,
    queuedPrompts: [],
    plan: null
  };
}

function createInitialPane(cfg: HarnessConfig): PaneState {
  const defaultEp =
    cfg.endpoints.find((e) => e.id === cfg.defaultEndpointId && e.enabled) ??
    cfg.endpoints.find((e) => e.enabled && e.models.some((m) => m.enabled)) ??
    null;
  const firstModel =
    (defaultEp?.models.some((m) => m.enabled && m.id === cfg.defaultModel)
      ? cfg.defaultModel
      : defaultEp?.models.find((m) => m.enabled)?.id) ?? '';
  const profile = firstModel
    ? defaultEp?.models.find((m) => m.id === firstModel)?.reasoningProfile ??
      inferReasoningProfile(firstModel, defaultEp?.protocol ?? 'openai-responses')
    : 'none';

  return {
    id: `pane-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    handle: 'lead',
    title: 'Primary',
    endpointId: defaultEp?.id ?? null,
    protocol: defaultEp?.protocol ?? 'openai-responses',
    model: firstModel,
    reasoningEffort: clampEffortForProfile(cfg.defaultReasoningEffort, profile),
    approvalMode: cfg.approvalMode,
    executionMode: 'execute',
    promptProfileId: normalizePromptProfileId(cfg.activePromptProfileId, cfg),
    role: 'standard',
    running: false,
    messages: [],
    focus: null,
    pendingApproval: null,
    hasPausedInbox: false,
    queuedPrompts: [],
    plan: null
  };
}

export const App: React.FC = () => {
  const [config, setConfig] = useState<HarnessConfig | null>(null);
  const [store, setStore] = useState<WorkspaceStoreData | null>(null);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [panes, setPanes] = useState<PaneState[]>([]);
  const [centerView, setCenterView] = useState<CenterView>('chat');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [rightDrawerOpen, setRightDrawerOpen] = useState(false);
  const [rightTab, setRightTab] = useState<RightDrawerTab>('review');
  const [focusedFile, setFocusedFile] = useState<FileChangeItem | null>(null);

  const [workspaceFiles, setWorkspaceFiles] = useState<string[]>([]);
  const [projectContext, setProjectContext] = useState<ProjectContextSnapshot>({
    rules: [],
    memoryContent: '',
    memoryPath: ''
  });
  const [gitStatus, setGitStatus] = useState<GitStatusSnapshot>({
    isRepo: false,
    branch: '',
    files: [],
    worktrees: []
  });
  const [skillsSnapshot, setSkillsSnapshot] = useState<SkillsSnapshot>({
    skills: [],
    commands: []
  });
  const [automations, setAutomations] = useState<AutomationTask[]>([]);
  const [pluginsInstalledCount, setPluginsInstalledCount] = useState(0);
  const [terminalLogs, setTerminalLogs] = useState<TerminalChunk[]>([]);
  const [terminalStatus, setTerminalStatus] = useState<{
    running: boolean;
    cwd: string;
    mode?: 'pty' | 'pipe';
  }>({
    running: false,
    cwd: ''
  });
  const [backgroundProcesses, setBackgroundProcesses] = useState<BackgroundProcessInfo[]>([]);
  const [pluginPanels, setPluginPanels] = useState<PluginPanelDescriptor[]>([]);
  const [activePluginPanelId, setActivePluginPanelId] = useState<string | null>(null);
  const [browserUrl, setBrowserUrl] = useState('');
  const termChunkIdRef = useRef(1);
  const [artifacts, setArtifacts] = useState<ArtifactItem[]>([]);
  const [mcpStatus, setMcpStatus] = useState<McpStatusItem[]>([]);
  const [busMessages, setBusMessages] = useState<CollabBusMessage[]>([]);
  const [sharedBoard, setSharedBoard] = useState('');
  const [snapshots, setSnapshots] = useState<FileSnapshotItem[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [settingsModal, setSettingsModal] = useState<{ open: boolean; tab: SettingsTab }>({
    open: false,
    tab: 'general'
  });
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [manualOnboardingOpen, setManualOnboardingOpen] = useState(false);
  const [revertTarget, setRevertTarget] = useState<{
    paneId: string;
    message: ChatMessage;
    wasRunning?: boolean;
  } | null>(null);
  const [revertPreview, setRevertPreview] = useState<TurnRevertPreview | null>(null);
  const [revertPreviewLoading, setRevertPreviewLoading] = useState(false);
  const [paneDrafts, setPaneDrafts] = useState<Record<string, { text: string; nonce: number }>>({});
  const [composerDrafts, setComposerDrafts] = useState<Record<string, ComposerDraft>>({});
  const [inspectedPane,inspectPane]=useState('');
  const [draftProjectId, setDraftProjectId] = useState<string | null>(null);
  const [createProjectModal, setCreateProjectModal] = useState<{
    open: boolean;
    bindCurrent: boolean;
  }>({ open: false, bindCurrent: false });
  const [lightboxState, setLightboxState] = useState<{
    images: ImageAttachment[];
    index: number;
  } | null>(null);
  const [navStack, setNavStack] = useState<string[]>([]);
  const [navIndex, setNavIndex] = useState(-1);
  const [runningConvIds, setRunningConvIds] = useState<Set<string>>(() => new Set());
  const [approvalConvIds, setApprovalConvIds] = useState<Set<string>>(() => new Set());

  const panesRef = useRef<PaneState[]>([]);
  panesRef.current = panes;
  const livePanesByConvRef = useRef<Map<string, PaneState[]>>(new Map());
  const configRef = useRef<HarnessConfig | null>(null);
  configRef.current = config;
  const activeConvIdRef = useRef<string | null>(null);
  activeConvIdRef.current = activeConvId;
  const draftProjectIdRef = useRef<string | null>(null);
  draftProjectIdRef.current = draftProjectId;
  const draftPanesRef = useRef<PaneState[] | null>(null);
  const composerDraftsRef = useRef<Record<string, ComposerDraft>>({});
  composerDraftsRef.current = composerDrafts;
  const storeRef = useRef<WorkspaceStoreData | null>(null);
  storeRef.current = store;
  const sharedBoardRef = useRef<string>('');
  sharedBoardRef.current = sharedBoard;
  const navStackRef = useRef<string[]>([]);
  navStackRef.current = navStack;
  const navIndexRef = useRef<number>(-1);
  navIndexRef.current = navIndex;

  const getDraftKey = (convId: string | null, pane: PaneState): string =>
    convId ? `${convId}:${pane.id}` : `draft:${pane.handle}`;

  const updateComposerDraft = (
    key: string,
    updater: (prev: ComposerDraft) => ComposerDraft
  ) => {
    setComposerDrafts((prev) => {
      const cur = prev[key] ?? EMPTY_COMPOSER_DRAFT;
      const next = updater(cur);
      return { ...prev, [key]: next };
    });
  };

  const [trajectoryFocus, setTrajectoryFocus] = useState<TrajectoryFocusTarget | null>(null);
  const [drawerPreviewFile, setDrawerPreviewFile] = useState<{ relPath: string; nonce: number } | null>(null);
  const [teamPreview,setTeamPreview]=useState<TeamPreview>();
  const [showPresets,openPresets]=useState(false);
  const broadcastDrafts=useRef(new Map<string,{text:string;excludedIds:Set<string>}>());
  const unifiedPrefs=useRef(new Map<string,boolean>());
  const [ensembleUnifiedInput, setEnsembleUnifiedInput] = useState(false);
  const [ensembleFocusMode, setEnsembleFocusMode] = useState(false);
  const [focusedEnsemblePaneId, setFocusedEnsemblePaneId] = useState<string | null>(null);
  const [updateCheckResult, setUpdateCheckResult] = useState<UpdateCheckResult | null>(null);
  const [updateProgress, setUpdateProgress] = useState<UpdateProgressEvent | null>(null);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [ensembleLaunchOpen, setEnsembleLaunchOpen] = useState(false);

  useEffect(() => {
    void window.halfHarness
      .getUpdateState()
      .then((st) => {
        if (st.result) setUpdateCheckResult(st.result);
        if (st.progress && st.progress.stage !== 'idle') setUpdateProgress(st.progress);
      })
      .catch(() => undefined);
    return window.halfHarness.onUpdateProgress((ev) => {
      setUpdateProgress(ev.stage === 'idle' ? null : ev);
    });
  }, []);

  const configLoaded = Boolean(config);
  const autoCheckEnabled = config?.autoCheckUpdates !== false;

  useEffect(() => {
    if (!configLoaded || !autoCheckEnabled) return;
    const timer = window.setTimeout(() => {
      void window.halfHarness
        .checkForUpdates()
        .then((res) => {
          if (res.status === 'available' || res.status === 'up-to-date') {
            setUpdateCheckResult(res);
            if (res.status === 'up-to-date') setUpdateProgress(null);
          }
        })
        .catch(() => undefined);
    }, 8000);
    return () => window.clearTimeout(timer);
  }, [configLoaded, autoCheckEnabled]);

  const handleInspectTrace = (paneId: string, messageId: string, toolCallId?: string) => {
    setTrajectoryFocus({ paneId, messageId, toolCallId, nonce: Date.now() });
    setCenterView('trajectory');
  };

  const handleOpenWorkspaceFile = (relPath: string) => {
    setRightTab('files');
    setRightDrawerOpen(true);
    setDrawerPreviewFile({ relPath, nonce: Date.now() });
  };

  const handleTrimToolOutputs = (paneId: string) => {
    let trimmedCount = 0;
    const next = updateConvPanes(
      activeConvIdRef.current,
      (prev) =>
        prev.map((p) => {
          if (p.id !== paneId) return p;
          return {
            ...p,
            messages: p.messages.map((m) => {
              if (!m.toolCalls?.length) return m;
              return {
                ...m,
                toolCalls: m.toolCalls.map((tc) => {
                  if (!tc.result || tc.result.length <= 2500) return tc;
                  trimmedCount++;
                  const head = tc.result.slice(0, 700);
                  const tail = tc.result.slice(-400);
                  return {
                    ...tc,
                    result: `${head}\n\n... [已裁剪中间 ${tc.result.length - 1100} 字符以释放上下文] ...\n\n${tail}`
                  };
                })
              };
            })
          };
        }),
      { persist: true }
    );
    if (trimmedCount > 0) {
      showToast(`已瘦身 ${trimmedCount} 条超长工具输出，上下文已释放`);
    }
    return next;
  };

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3000);
  };

  const refreshWorkspaceMeta = async () => {
    const [files, projCtx, git, sk] = await Promise.all([
      window.halfHarness.listWorkspaceFiles(),
      window.halfHarness.getProjectContext(),
      window.halfHarness.getGitStatus(),
      window.halfHarness.listSkills()
    ]);
    setWorkspaceFiles(files);
    setProjectContext(projCtx);
    setGitStatus(git);
    setSkillsSnapshot(sk);
  };

  useEffect(() => {
    if (!config) return;
    const root = document.documentElement;
    root.setAttribute('data-theme', config.theme);
    root.setAttribute('data-glass-tint', config.glassTint || 'prism');
    root.setAttribute('data-contrast', config.highContrast ? 'high' : 'default');
    root.style.setProperty('--hh-font-size', `${config.fontSize || 14}px`);
    root.style.setProperty('--hh-font-weight', String(config.fontWeight || 400));

    if (config.fontFamily === 'mono') {
      root.style.setProperty(
        '--hh-font-sans',
        '"SF Mono", "JetBrains Mono", "Cascadia Code", Consolas, "PingFang SC", monospace'
      );
    } else if (config.fontFamily === 'system') {
      root.style.setProperty(
        '--hh-font-sans',
        'system-ui, "Segoe UI", "PingFang SC", "Microsoft YaHei UI", sans-serif'
      );
    } else if (config.fontFamily === 'custom' && config.customFontFamily?.trim()) {
      root.style.setProperty(
        '--hh-font-sans',
        `"${config.customFontFamily.trim()}", "MiSans VF", "PingFang SC", sans-serif`
      );
    } else if (config.fontFamily === 'inter') {
      root.style.setProperty(
        '--hh-font-sans',
        '"Inter", "MiSans VF", "PingFang SC", "Microsoft YaHei UI", sans-serif'
      );
    } else {
      root.style.setProperty(
        '--hh-font-sans',
        '"MiSans VF", "MiSans", "Inter", "Segoe UI", "PingFang SC", "Microsoft YaHei UI", sans-serif'
      );
    }

    if (/^#[0-9a-fA-F]{6}$/.test(config.accentColor || '')) {
      const hex = config.accentColor;
      const r = parseInt(hex.slice(1, 3), 16);
      const g = parseInt(hex.slice(3, 5), 16);
      const b = parseInt(hex.slice(5, 7), 16);
      root.style.setProperty('--hh-accent', hex);
      root.style.setProperty('--hh-accent-soft', `rgba(${r}, ${g}, ${b}, 0.13)`);
    } else {
      root.style.removeProperty('--hh-accent');
      root.style.removeProperty('--hh-accent-soft');
    }
  }, [
    config?.theme,
    config?.highContrast,
    config?.fontSize,
    config?.fontWeight,
    config?.fontFamily,
    config?.customFontFamily,
    config?.accentColor
  ]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if(document.querySelector('dialog[open]'))return;
      const cfg = configRef.current;
      if (!cfg) return;
      const sc = cfg.shortcuts;
      if (matchesShortcut(e, sc.search)) {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if (matchesShortcut(e, sc.settings)) {
        e.preventDefault();
        setSettingsModal({ open: true, tab: 'general' });
      } else if (matchesShortcut(e, sc.newChat)) {
        e.preventDefault();
        void startNewConversation(storeRef.current?.activeProjectId ?? null);
      } else if (matchesShortcut(e, sc.toggleSidebar)) {
        e.preventDefault();
        setSidebarOpen((v) => !v);
      } else if (matchesShortcut(e, sc.toggleTerminal)) {
        e.preventDefault();
        setRightDrawerOpen((open) => {
          if (open && rightTab === 'terminal') return false;
          setRightTab('terminal');
          return true;
        });
      } else if (matchesShortcut(e, sc.navBack)) {
        e.preventDefault();
        void navigateHistory(-1);
      } else if (matchesShortcut(e, sc.navForward)) {
        e.preventDefault();
        void navigateHistory(1);
      } else if (matchesShortcut(e, sc.prevConv) || matchesShortcut(e, sc.nextConv)) {
        const list = storeRef.current?.conversations ?? [];
        if (list.length < 2) return;
        e.preventDefault();
        const curIdx = list.findIndex((c) => c.id === activeConvIdRef.current);
        const dir = matchesShortcut(e, sc.prevConv) ? -1 : 1;
        const nextIdx = (curIdx + dir + list.length) % list.length;
        void loadConversationIntoView(list[nextIdx], cfg);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [rightTab]);

  const syncLiveStatusIndicators = () => {
    const running = new Set<string>();
    const awaitingApproval = new Set<string>();
    for (const [cid, list] of livePanesByConvRef.current.entries()) {
      if (list.some((p) => p.running)) running.add(cid);
      if (list.some((p) => Boolean(p.pendingApproval))) awaitingApproval.add(cid);
    }
    setRunningConvIds(running);
    setApprovalConvIds(awaitingApproval);
  };

  const persistConversationById = async (
    convId: string,
    nextPanes: PaneState[],
    opts?: { boardOverride?: string; keepActive?: boolean; mute?:boolean }
  ) => {
    const st = storeRef.current;
    if (!st || !convId) return;
    const existing = st.conversations.find((c) => c.id === convId);
    const projectId = existing ? existing.projectId : st.activeProjectId;

    const firstUserMsg = nextPanes[0]?.messages.find((m) => m.role === 'user')?.content;
    const isDefaultTitle = !existing?.title || existing.title === '新对话';
    const derivedTitle =
      isDefaultTitle && firstUserMsg && firstUserMsg.trim().length > 0
        ? firstUserMsg.trim().replace(/\s+/g, ' ').slice(0, 36)
        : existing?.title || '新对话';

    const conv: ConversationRecord = {
      id: convId,
      ...(opts?.mute!==undefined?{muteEnsembleSuggestions:opts.mute}:{}),
      projectId,
      title: derivedTitle,
      pinned: existing?.pinned,
      archived: existing?.archived,
      createdAt: existing?.createdAt ?? Date.now(),
      updatedAt: Date.now(),
      sharedBoard:
        opts?.boardOverride ??
        (convId === activeConvIdRef.current
          ? sharedBoardRef.current
          : existing?.sharedBoard ?? ''),
      panes: nextPanes.map(toSavedPane)
    };
    const updatedStore = await window.halfHarness.saveConversation(conv, {
      keepActive: opts?.keepActive
    });
    setStore(updatedStore);
    storeRef.current = updatedStore;
  };

  const persistCurrentConversation = async (nextPanes: PaneState[], boardOverride?: string) => {
    const convId = activeConvIdRef.current;
    if (!convId) return;
    livePanesByConvRef.current.set(convId, nextPanes);
    await persistConversationById(convId, nextPanes, { boardOverride });
  };

  const updateConvPanes = (
    targetConvId: string | null | undefined,
    updater: (prev: PaneState[]) => PaneState[],
    opts?: { persist?: boolean }
  ): PaneState[] => {
    const cid = targetConvId ?? activeConvIdRef.current;
    const isActive = cid === activeConvIdRef.current;
    if (isActive) {
      const next = updater(panesRef.current);
      panesRef.current = next;
      if (cid) livePanesByConvRef.current.set(cid, next);
      setPanes(next);
      if (opts?.persist && cid) {
        void persistConversationById(cid, next);
      }
      syncLiveStatusIndicators();
      return next;
    }
    if (!cid) return [];
    const cur = livePanesByConvRef.current.get(cid);
    if (!cur) return [];
    const next = updater(cur);
    livePanesByConvRef.current.set(cid, next);
    if (opts?.persist) {
      void persistConversationById(cid, next, { keepActive: true });
    }
    syncLiveStatusIndicators();
    return next;
  };

  const sendQueued=(cid:string,pane:PaneState,next:PaneState,item:QueuedPrompt,interrupt?:string)=>{
    if(next===pane)return;
    const message=next.messages.at(-1)!;
    const index=pane.queuedPrompts.indexOf(item);
    updateConvPanes(cid,prev=>prev.map(p=>p===pane?next:p),{persist:true});
    void window.halfHarness.runPane(next.id,toDescriptor(next),paneHistory(next),0,message.id,cid,interrupt)
      .then(res=>{if(!res.ok)throw Error('运行状态已变更，请重新确认')})
      .catch(err=>{
        updateConvPanes(cid,prev=>prev.map(p=>p.id===next.id?returnQueuedPrompt(p,message,item,index):p),{persist:true});
        showToast('排队消息发送失败 · '+String(err));
      })
  };

  const queueAction=(id:string,item:QueuedPrompt,action:QueueAction)=>{
    const cid=activeConvIdRef.current;
    const pane=panesRef.current.find(p=>p.id===id);
    if(!cid||!pane||!pane.queuedPrompts.includes(item))return;
    if(action==='send'){
      sendQueued(cid,pane,dispatchPrompt(pane,item),item,pane.activeRunId);
      return;
    }
    if(action==='recall'){
      updateComposerDraft(getDraftKey(cid,pane),prev=>recallDraft(prev,item));
      setEnsembleUnifiedInput(false);
    }
    updateConvPanes(cid,prev=>prev.map(p=>p===pane?{...p,queuedPrompts:p.queuedPrompts.filter(q=>q!==item)}:p));
  };

  const queuePrompt=(id:string,text:string,images?:ImageAttachment[],draft?:QueuedPrompt['draft'],immediate=false)=>{
    const item={id:crypto.randomUUID(),text,images,draft};
    const updated=updateConvPanes(activeConvIdRef.current,prev=>prev.map(p=>
      p.id===id?{...p,queuedPrompts:[...p.queuedPrompts,item]}:p));
    const pane=updated.find(p=>p.id===id);
    if(pane && (immediate || !pane.running))queueAction(id,item,'send');
  };

  const loadConversationIntoView = async (
    conv: ConversationRecord,
    cfg: HarnessConfig,
    opts?: { skipNavPush?: boolean }
  ) => {
    // Save current view's live panes (including any running background agents) WITHOUT aborting them!
    if (activeConvIdRef.current === null && panesRef.current.length > 0) {
      draftPanesRef.current = panesRef.current;
    } else if (activeConvIdRef.current && panesRef.current.length > 0) {
      livePanesByConvRef.current.set(activeConvIdRef.current, panesRef.current);
    }

    const existingLive = livePanesByConvRef.current.get(conv.id);
    let hydrated: PaneState[];
    if (existingLive && existingLive.length > 0) {
      hydrated = existingLive;
    } else {
      let seenOrch = false;
      hydrated = (
        conv.panes.length > 0
          ? conv.panes.map((s) => fromSavedPane(s, cfg))
          : [createInitialPane(cfg)]
      ).map((p) => {
        if (p.role === 'orchestrator') {
          if (seenOrch) return { ...p, role: 'standard' as const };
          seenOrch = true;
        }
        return p;
      });
      livePanesByConvRef.current.set(conv.id, hydrated);
    }

    if(panesRef.current[0])unifiedPrefs.current.set(panesRef.current[0].id,ensembleUnifiedInput);
    setEnsembleUnifiedInput(unifiedPrefs.current.get(hydrated[0].id)??false);
    setActiveConvId(conv.id);
    activeConvIdRef.current = conv.id;
    if (!opts?.skipNavPush) {
      const curStack = navStackRef.current.slice(0, navIndexRef.current + 1);
      if (curStack[curStack.length - 1] !== conv.id) {
        const nextStack = [...curStack, conv.id].slice(-40);
        setNavStack(nextStack);
        setNavIndex(nextStack.length - 1);
      }
    }
    panesRef.current = hydrated;
    setPanes(hydrated);
    setSharedBoard(conv.sharedBoard || '');
    await window.halfHarness.setSharedBoard(conv.sharedBoard || '', conv.id);
    for (const p of hydrated) {
      await window.halfHarness.syncPane(toDescriptor(p), conv.id, existingLive?.length ? undefined : paneHistory(p));
    }
    setCenterView(hydrated.length > 1 ? 'ensemble' : 'chat');
    const updatedStore = await window.halfHarness.setActive(conv.projectId, conv.id);
    setStore(updatedStore);
    storeRef.current = updatedStore;
    const updatedCfg = await window.halfHarness.getConfig();
    setConfig(updatedCfg);
    syncLiveStatusIndicators();
    await refreshWorkspaceMeta();
  };

  const navigateHistory = async (delta: -1 | 1) => {
    const cfg = configRef.current;
    const st = storeRef.current;
    if (!cfg || !st) return;
    const nextIdx = navIndexRef.current + delta;
    if (nextIdx < 0 || nextIdx >= navStackRef.current.length) return;
    const targetId = navStackRef.current[nextIdx];
    const conv = st.conversations.find((c) => c.id === targetId);
    if (!conv) return;
    setNavIndex(nextIdx);
    await loadConversationIntoView(conv, cfg, { skipNavPush: true });
  };

  /**
   * Enters the singleton Draft New-Chat view without creating an empty row in the sidebar.
   * Preserves any unsent draft text/images/config if the user switched away and came back.
   */
  const startNewConversation = async (
    projectIdOverride?: string | null,
    cfgOverride?: HarnessConfig,
    opts?: { explicitProject?: boolean }
  ) => {
    const cfg = cfgOverride ?? configRef.current ?? config;
    const st = storeRef.current;
    if (!cfg || !st) return;

    const existingLeadDraft = composerDraftsRef.current['draft:lead'];
    const hasUnsentDraft = draftPanesRef.current?.some(p=>{
      const d=composerDraftsRef.current[getDraftKey(null,p)];
      return broadcastDrafts.current.get(p.id)?.text.trim()||d?.text.trim()||d?.images.length||d?.attachedFiles.length;
    }) || Boolean(
      existingLeadDraft &&
        (existingLeadDraft.text.trim() ||
          existingLeadDraft.images.length > 0 ||
          existingLeadDraft.attachedFiles.length > 0)
    );

    const isAutoDatedProject = (projectId: string | null | undefined): boolean => {
      if (!projectId) return false;
      const proj = st.projects.find((p) => p.id === projectId);
      if (!proj || !/^\d{4}-\d{2}-\d{2}(-\d+)?$/.test(proj.name)) return false;
      const normProj = proj.path.replace(/[\\/]+/g, '/').toLowerCase();
      const normRoot = (cfg.defaultProjectsDir || '').replace(/[\\/]+/g, '/').replace(/\/$/, '').toLowerCase();
      return Boolean(normRoot) && normProj.startsWith(`${normRoot}/`);
    };

    const rawFallbackProjectId =
      projectIdOverride !== undefined ? projectIdOverride : st.activeProjectId;

    const targetProjectId = opts?.explicitProject
      ? projectIdOverride ?? null
      : hasUnsentDraft && draftPanesRef.current
        ? draftProjectIdRef.current
        : isAutoDatedProject(rawFallbackProjectId)
          ? null
          : rawFallbackProjectId;

    // Preserve current conversation's running panes in background instead of aborting them!
    if (activeConvIdRef.current && panesRef.current.length > 0) {
      livePanesByConvRef.current.set(activeConvIdRef.current, panesRef.current);
    }

    const nextPanes =
      draftPanesRef.current && draftPanesRef.current.length > 0
        ? draftPanesRef.current
        : [createInitialPane(cfg)];

    if(panesRef.current[0])unifiedPrefs.current.set(panesRef.current[0].id,ensembleUnifiedInput);
    setEnsembleUnifiedInput(unifiedPrefs.current.get(nextPanes[0].id)??false);
    draftPanesRef.current = nextPanes;
    setDraftProjectId(targetProjectId);
    draftProjectIdRef.current = targetProjectId;
    setActiveConvId(null);
    activeConvIdRef.current = null;
    panesRef.current = nextPanes;
    setPanes(nextPanes);
    setSharedBoard('');
    setBusMessages([]);
    setArtifacts([]);
    setFocusedFile(null);

    const updatedStore = await window.halfHarness.setActive(targetProjectId, null);
    setStore(updatedStore);
    storeRef.current = updatedStore;
    const updatedCfg = await window.halfHarness.getConfig();
    setConfig(updatedCfg);
    await window.halfHarness.setSharedBoard('', null);
    for (const p of nextPanes) {
      await window.halfHarness.syncPane(toDescriptor(p), null);
    }
    setCenterView(nextPanes.length > 1 ? 'ensemble' : 'chat');
    syncLiveStatusIndicators();
    await refreshWorkspaceMeta();
  };

  useEffect(() => {
    void (async () => {
      const [cfg, st, status, snaps, autoList, pluginList, panelsRes] = await Promise.all([
        window.halfHarness.getConfig(),
        window.halfHarness.getStore(),
        window.halfHarness.getMcpStatus(),
        window.halfHarness.listSnapshots(),
        window.halfHarness.listAutomations(),
        window.halfHarness.listPlugins().catch(() => ({ installed: [], marketplace: [], external: [] })),
        window.halfHarness.listPluginPanels().catch(() => [])
      ]);
      setConfig(cfg);
      setStore(st);
      storeRef.current = st;
      setMcpStatus(status);
      setPluginPanels(panelsRes);
      setSnapshots(snaps);
      setAutomations(autoList);
      setPluginsInstalledCount(pluginList.installed.filter((p) => p.enabled).length);

      const activeConv =
        st.conversations.find((c) => c.id === st.activeConversationId) ?? st.conversations[0];
      if (activeConv) {
        await loadConversationIntoView(activeConv, cfg);
      } else {
        await startNewConversation(st.activeProjectId, cfg);
      }
    })();
  }, []);

  useEffect(() => {
    const streams=new Map<string,{run:string;sequence:number}>();
    const off = window.halfHarness.onAgentEvent((ev: AgentEvent) => {
      if(ev.stamp && 'paneId' in ev){
        const key=JSON.stringify([ev.conversationId,ev.paneId]);
        const current=streams.get(key);
        const {runId,sequence}=ev.stamp;
        if(current && ((current.run!==runId && ev.type!=='run_start')||
          (current.run===runId && current.sequence>=sequence)))return;
        streams.set(key,{run:runId,sequence:ev.type==='run_end'?Infinity:sequence});
        if(streams.size>1000)streams.delete(streams.keys().next().value!);
      }
      switch (ev.type) {
        case 'memory_proposed':
          if (ev.conversationId === activeConvIdRef.current) {
            showToast({
              'zh-CN': '收到笔记建议，请在「上下文 → 项目上下文」中审阅',
              'zh-TW': '收到筆記建議，請在「上下文 → 專案上下文」中審閱',
              'en-US': 'Review the new note suggestion in Context → Project context.',
              'ja-JP': 'コンテキストのプロジェクト情報でノートの提案を確認してください。'
            }[resolveEffectiveLocale(configRef.current?.language)]);
          }
          break;
        case 'run_start':
          updateConvPanes(ev.conversationId, (prev) =>
            prev.map((p) =>
              p.id === ev.paneId
                ? {
                    ...p,
                    running: true,
                    activeRunId:ev.runId,
                    dispatching:undefined,
                    hasPausedInbox: false,
                    messages: [
                      ...p.messages,
                      {
                        id: ev.messageId,
                        role: 'assistant',
                        content: '',
                        toolCalls: [],
                        createdAt: Date.now(),
                        endpointId: ev.endpointId,
                        protocol: ev.protocol,
                        model: ev.model,
                        reasoningEffort: ev.reasoningEffort
                      }
                    ]
                  }
                : p
            )
          );
          break;

        case 'focus':
          updateConvPanes(ev.conversationId, (prev) =>
            prev.map((p) => (p.id === ev.paneId ? { ...p, focus: ev.focus } : p))
          );
          break;

        case 'reasoning_delta':
          updateConvPanes(ev.conversationId, (prev) =>
            prev.map((p) =>
              p.id === ev.paneId
                ? {
                    ...p,
                    messages: p.messages.map((m) =>
                      m.id === ev.messageId
                        ? { ...m, reasoning: (m.reasoning ?? '') + ev.delta }
                        : m
                    )
                  }
                : p
            )
          );
          break;

        case 'compacted':
          updateConvPanes(
            ev.conversationId,
            (prev) =>
              prev.map((p) => {
                if (p.id !== ev.paneId) return p;
                const keepTail = Math.min(4, Math.max(1, p.messages.length - ev.compactedCount));
                const tail = p.messages.slice(-keepTail);
                const summaryMsg: ChatMessage = {
                  id: `compact-${Date.now()}`,
                  role: 'assistant',
                  content: ev.summaryText,
                  isCompactionSummary: true,
                  createdAt: Date.now()
                };
                return { ...p, messages: [summaryMsg, ...tail] };
              }),
            { persist: true }
          );
          showToast(
            `已压缩 ${ev.compactedCount} 条早期消息（约 ${ev.estimatedBefore.toLocaleString()} → ${ev.estimatedAfter.toLocaleString()} tok）`
          );
          break;

        case 'terminal_data':
          setTerminalLogs((prev) => {
            const next = [
              ...prev,
              { id: termChunkIdRef.current++, text: ev.data, stream: ev.stream }
            ];
            return next.length > 600 ? next.slice(-600) : next;
          });
          break;

        case 'terminal_status':
          setTerminalStatus({ running: ev.running, cwd: ev.cwd, mode: ev.mode });
          break;

        case 'processes_updated':
          setBackgroundProcesses(ev.processes);
          break;

        case 'plugins_updated':
          setPluginPanels(ev.panels);
          if (ev.panels.length > 0) {
            setActivePluginPanelId((cur) =>
              cur && ev.panels.some((p) => p.id === cur) ? cur : ev.panels[ev.panels.length - 1].id
            );
          }
          break;

        case 'plan_updated':
          updateConvPanes(ev.conversationId, (prev) =>
            prev.map((p) =>
              p.id === ev.paneId ? { ...p, plan: { title: ev.title, steps: ev.steps } } : p
            )
          );
          break;

        case 'automations_updated':
          setAutomations(ev.tasks);
          break;

        case 'automation_triggered':
          setStore(ev.store);
          storeRef.current = ev.store;
          showToast('自动化任务已结束，请查看结果对话。');
          break;

        case 'project_auto_bound':
          setStore(ev.store);
          storeRef.current = ev.store;
          setConfig((prev) => (prev ? { ...prev, workspaceDir: ev.workspaceDir } : prev));
          setDraftProjectId(ev.project.id);
          draftProjectIdRef.current = ev.project.id;
          void refreshWorkspaceMeta();
          showToast(`已自动在默认目录新建项目「${ev.project.name}」并关联当前对话`);
          break;

        case 'focus_conversation': {
          const targetConv = storeRef.current?.conversations.find(
            (c) => c.id === ev.conversationId
          );
          if (targetConv && configRef.current) {
            void loadConversationIntoView(targetConv, configRef.current);
          }
          break;
        }

        case 'browser_open_url':
          setBrowserUrl(ev.url);
          setRightTab('browser');
          setRightDrawerOpen(true);
          break;

        case 'step_start':
          updateConvPanes(ev.conversationId, (prev) =>
            prev.map((p) =>
              p.id === ev.paneId
                ? {
                    ...p,
                    messages: p.messages.map((m) => {
                      if (m.id !== ev.messageId) return m;
                      const steps = [...(m.traceSteps ?? [])];
                      const exists = steps.findIndex((s) => s.stepIndex === ev.stepIndex);
                      const draftStep = {
                        stepIndex: ev.stepIndex,
                        startedAt: ev.startedAt,
                        toolCallIds: [] as string[]
                      };
                      if (exists >= 0) steps[exists] = { ...steps[exists], ...draftStep };
                      else steps.push(draftStep);
                      return { ...m, traceSteps: steps };
                    })
                  }
                : p
            )
          );
          break;

        case 'step_end':
          updateConvPanes(ev.conversationId, (prev) =>
            prev.map((p) =>
              p.id === ev.paneId
                ? {
                    ...p,
                    messages: p.messages.map((m) => {
                      if (m.id !== ev.messageId) return m;
                      const steps = [...(m.traceSteps ?? [])];
                      const idx = steps.findIndex((s) => s.stepIndex === ev.step.stepIndex);
                      if (idx >= 0) steps[idx] = ev.step;
                      else steps.push(ev.step);
                      return { ...m, traceSteps: steps };
                    })
                  }
                : p
            )
          );
          break;

        case 'text_delta':
          updateConvPanes(ev.conversationId, (prev) =>
            prev.map((p) =>
              p.id === ev.paneId
                ? {
                    ...p,
                    messages: p.messages.map((m) =>
                      m.id === ev.messageId ? { ...m, content: m.content + ev.delta } : m
                    )
                  }
                : p
            )
          );
          break;

        case 'tool_start':
          updateConvPanes(ev.conversationId, (prev) =>
            prev.map((p) =>
              p.id === ev.paneId
                ? {
                    ...p,
                    messages: p.messages.map((m) =>
                      m.id === ev.messageId
                        ? { ...m, toolCalls: [...(m.toolCalls ?? []), ev.toolCall] }
                        : m
                    )
                  }
                : p
            )
          );
          break;

        case 'tool_update':
          updateConvPanes(ev.conversationId, (prev) =>
            prev.map((p) =>
              p.id === ev.paneId
                ? {
                    ...p,
                    messages: p.messages.map((m) =>
                      m.id === ev.messageId
                        ? {
                            ...m,
                            toolCalls: (m.toolCalls ?? []).map((t) =>
                              t.id === ev.toolCall.id ? ev.toolCall : t
                            )
                          }
                        : m
                    )
                  }
                : p
            )
          );
          break;

        case 'approval_request': {
          const targetCid = ev.conversationId ?? activeConvIdRef.current;
          updateConvPanes(targetCid, (prev) =>
            prev.map((p) => (p.id === ev.paneId ? { ...p, pendingApproval: ev.request } : p))
          );
          if (configRef.current?.notifications.soundEnabled) {
            playNotificationChime(configRef.current.notifications.volume, 'alert');
          }
          const st = storeRef.current;
          const curConv = st?.conversations.find((c) => c.id === targetCid);
          const curProj = st?.projects.find((p) => p.id === (curConv?.projectId ?? draftProjectIdRef.current));
          const scopeName = curProj?.name || curConv?.title || '当前会话';
          const req = ev.request;
          const actionLabel =
            req.toolName === 'run_command'
              ? '运行终端命令'
              : req.toolName === 'edit_file'
                ? '修改文件'
                : req.toolName === 'write_file'
                  ? '写入文件'
                  : req.toolName === 'delete_file'
                    ? '删除文件'
                    : req.toolName.startsWith('mcp_')
                      ? '调用 MCP 工具'
                      : `执行工具 (${req.toolName})`;
          let humanBody = `「${scopeName}」请求${actionLabel}，点击返回查看详情。`;
          if (req.toolName === 'run_command') {
            if (req.matchedDenyRule) {
              humanBody = `「${scopeName}」请求执行终端命令（触发安全规则：${req.matchedDenyRule.trim()}），点击返回查看详情并审批。`;
            } else {
              const rawCmd = String(req.args?.command ?? '').trim();
              const shortCmd = rawCmd.split(/[\r\n;]+/)[0].slice(0, 36);
              humanBody = `「${scopeName}」请求执行命令${shortCmd ? `（${shortCmd}${rawCmd.length > 36 ? '…' : ''}）` : ''}，点击返回审批。`;
            }
          } else if (req.filePath) {
            const base = req.filePath.split(/[\\/]/).pop() || req.filePath;
            humanBody = `「${scopeName}」请求改动 ${base}，点击查看差异并决定是否允许。`;
          }
          if (targetCid && targetCid !== activeConvIdRef.current) {
            showToast(`后台会话「${curConv?.title || scopeName}」等待执行审批`);
          }
          void window.halfHarness.showNotification({
            title: `等待审批 · ${actionLabel}`,
            body: humanBody,
            conversationId: targetCid
          });
          break;
        }

        case 'approval_resolved':
          updateConvPanes(ev.conversationId, (prev) =>
            prev.map((p) =>
              p.id === ev.paneId && p.pendingApproval?.requestId === ev.requestId
                ? { ...p, pendingApproval: null }
                : p
            )
          );
          break;

        case 'artifact':
          if (ev.conversationId && ev.conversationId !== activeConvIdRef.current) break;
          setArtifacts((prev) => [
            ...prev,
            {
              id: `art-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              paneId: ev.paneId,
              title: ev.title,
              kind: ev.kind,
              content: ev.content,
              filePath: ev.filePath,
              createdAt: Date.now()
            }
          ]);
          break;

        case 'bus_message':
          if (ev.conversationId && ev.conversationId !== activeConvIdRef.current) break;
          setBusMessages((prev) => [...prev, ev.message]);
          break;

        case 'board_updated':
          if ((ev.conversationId ?? null) === activeConvIdRef.current) {
            sharedBoardRef.current = ev.content;
            setSharedBoard(ev.content);
            void persistCurrentConversation(panesRef.current, ev.content);
          } else if (ev.conversationId) {
            const background = livePanesByConvRef.current.get(ev.conversationId);
            if (background) void persistConversationById(ev.conversationId, background, {
              boardOverride: ev.content, keepActive: true
            });
          }
          break;

        case 'snapshots_updated':
          setSnapshots(ev.snapshots);
          break;

        case 'pane_incoming':
          updateConvPanes(
            ev.conversationId,
            (prev) =>
              prev.map((p) =>
                p.id === ev.paneId
                  ? {
                      ...p,
                      messages: [...p.messages, ev.message],
                      hasPausedInbox: !ev.autoRun
                    }
                  : p
              ),
            { persist: true }
          );
          break;

        case 'run_end': {
          const targetCid = ev.conversationId ?? activeConvIdRef.current;
          const isBackground = Boolean(targetCid && targetCid !== activeConvIdRef.current);
          const finished = updateConvPanes(
            targetCid,
            (prev) =>
              prev.map((p) => {
                if (p.id !== ev.paneId) return p;
                return {
                  ...p,
                  running: !!p.dispatching,
                  activeRunId:undefined,
                  focus: null,
                  pendingApproval: null,
                  messages: p.messages.map((m) =>
                    m.id === ev.messageId
                      ? {
                          ...m,
                          usage: ev.usage ?? m.usage,
                          reasoningDurationMs: ev.reasoningDurationMs ?? m.reasoningDurationMs,
                          changedFiles:
                            ev.changedFiles && ev.changedFiles.length > 0
                              ? ev.changedFiles
                              : m.changedFiles,
                          error: ev.error ?? m.error
                        }
                      : m
                  )
                };
              }),
            { persist: true }
          );

          const pane = finished.find((p) => p.id === ev.paneId);
          const next = pane && targetCid ? takeQueuedPrompt(pane, ev) : pane;
          if (targetCid && pane && next && next !== pane) {
            sendQueued(targetCid,pane,next,pane.queuedPrompts[0]);
          } else if (!ev.aborted) {
            if (configRef.current?.notifications.soundEnabled) {
              playNotificationChime(
                configRef.current.notifications.volume,
                ev.error ? 'alert' : 'done'
              );
            }
            const targetTitle =
              storeRef.current?.conversations.find((c) => c.id === targetCid)?.title || '当前会话';
            const secs = ev.usage ? Math.max(1, Math.round(ev.usage.durationMs / 1000)) : null;
            if (isBackground) {
              showToast(
                ev.error
                  ? `后台会话「${targetTitle}」执行出错`
                  : `后台会话「${targetTitle}」已完成`
              );
            }
            void window.halfHarness.showNotification({
              title: ev.error ? '执行遇到问题' : '任务已完成',
              body: ev.error
                ? `「${targetTitle}」执行中断，点击返回查看错误信息。`
                : `「${targetTitle}」已回复完毕${ev.usage ? `（${ev.usage.steps} 步 · ${secs}s）` : ''}。`,
              conversationId: targetCid
            });
          }
          if (ev.changedFiles && ev.changedFiles.length > 0) {
            void window.halfHarness.getGitStatus().then(setGitStatus).catch(() => undefined);
          }
          break;
        }
      }
    });
    return off;
  }, []);

  const updatePartialConfig = async (patch: Partial<HarnessConfig>) => {
    const next = await window.halfHarness.updateConfig(patch);
    setConfig(next);

    // Automatically bind first valid enabled model if active pane has none or its endpoint changed protocol
    setPanes((prev) =>
      prev.map((p) => {
        if(p.temporary)return p;
        const matchedEp = next.endpoints.find((e) => e.id === p.endpointId && e.enabled);
        if (matchedEp && matchedEp.models.some((m) => m.enabled && m.id === p.model)) {
          return { ...p, protocol: matchedEp.protocol };
        }
        const fallbackEp =
          next.endpoints.find((e) => e.id === next.defaultEndpointId && e.enabled) ??
          next.endpoints.find((e) => e.enabled && e.models.some((m) => m.enabled));
        if (!fallbackEp) return p;
        const fallbackModel =
          (fallbackEp.models.some((m) => m.enabled && m.id === next.defaultModel)
            ? next.defaultModel
            : fallbackEp.models.find((m) => m.enabled)?.id) ?? '';
        const profile = fallbackModel
          ? fallbackEp.models.find((m) => m.id === fallbackModel)?.reasoningProfile ??
            inferReasoningProfile(fallbackModel, fallbackEp.protocol)
          : 'none';
        return {
          ...p,
          endpointId: fallbackEp.id,
          protocol: fallbackEp.protocol,
          model: fallbackModel,
          reasoningEffort: clampEffortForProfile(p.reasoningEffort, profile)
        };
      })
    );

    if (patch.activePromptProfileId && panesRef.current.length === 1) {
      handleUpdatePane(panesRef.current[0].id, { promptProfileId: patch.activePromptProfileId });
    }

    const status = await window.halfHarness.getMcpStatus();
    setMcpStatus(status);
  };

  const handleUpdatePane = (paneId: string, patch: Partial<PaneState>) => {
    setPanes((prev) => {
      const next = prev.map((p) => {
        if (p.id !== paneId) return p;
        const updated = { ...p, ...patch };
        void window.halfHarness.syncPane(toDescriptor(updated));
        return updated;
      });
      if (activeConvIdRef.current === null) {
        draftPanesRef.current = next;
      } else {
        void persistCurrentConversation(next);
      }
      return next;
    });
  };

  /**
   * Enforces Single-Orchestrator exclusivity across all open panes on screen:
   * promoting one pane automatically demotes any previous Orchestrator to standard.
   */
  const handleToggleOrchestrator = (paneId: string) => {
    const target = panesRef.current.find((p) => p.id === paneId);
    if (!target) return;
    const promoting = target.role !== 'orchestrator';

    setPanes((prev) => {
      const next = prev.map((p) => {
        const nextRole: PaneState['role'] =
          p.id === paneId ? (promoting ? 'orchestrator' : 'standard') : promoting ? 'standard' : p.role;
        if (nextRole === p.role) return p;
        const updated = { ...p, role: nextRole };
        void window.halfHarness.syncPane(toDescriptor(updated));
        return updated;
      });
      void persistCurrentConversation(next);
      return next;
    });

    showToast(
      panesRef.current.length <= 1
        ? promoting
          ? '已开启编排器（单窗无头子代理模式）'
          : '已关闭编排器模式'
        : promoting
          ? `已将唯一总控移交至 @${target.handle}`
          : `已取消 @${target.handle} 的总控身份（恢复平等协奏）`
    );
  };

  const handleApprovePlan = (paneId: string) => {
    handleUpdatePane(paneId, { executionMode: 'execute' });
    setTimeout(() => {
      void handleSend(
        paneId,
        '我已批准上述计划，请切换到执行模式按步骤依次落地，并在每步完成后调用 update_plan 更新进度。'
      );
    }, 60);
  };

  const handleForkFromMessage = async (paneId: string, messageId: string) => {
    const cfg = configRef.current;
    const st = storeRef.current;
    const curConv = st?.conversations.find((c) => c.id === activeConvIdRef.current);
    const sourcePane = panesRef.current.find((p) => p.id === paneId);
    if (!cfg || !st || !sourcePane) return;

    const msgIdx = sourcePane.messages.findIndex((m) => m.id === messageId);
    if (msgIdx === -1) return;

    const forkedMessages = structuredClone(sourcePane.messages.slice(0, msgIdx + 1));
    const forkedPane: SavedPaneRecord = {
      ...toSavedPane(sourcePane),
      id: `pane-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      messages: forkedMessages
    };
    const newConv: ConversationRecord = {
      id: `conv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      projectId: curConv?.projectId ?? st.activeProjectId,
      title: `${curConv?.title || '新对话'} (Fork)`,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      sharedBoard: sharedBoardRef.current,
      panes: [forkedPane]
    };
    const updatedStore = await window.halfHarness.saveConversation(newConv);
    setStore(updatedStore);
    storeRef.current = updatedStore;
    await loadConversationIntoView(newConv, cfg);
    showToast(`已创建分支对话：${newConv.title}`);
  };

  const handleFeedbackMessage = (
    paneId: string,
    messageId: string,
    feedback: 'up' | 'down' | null
  ) => {
    setPanes((prev) => {
      const next = prev.map((p) =>
        p.id === paneId
          ? {
              ...p,
              messages: p.messages.map((m) => (m.id === messageId ? { ...m, feedback } : m))
            }
          : p
      );
      void persistCurrentConversation(next);
      return next;
    });
  };

  const handleRegenerateMessage = async (paneId: string, messageId: string) => {
    const target = panesRef.current.find((p) => p.id === paneId);
    if (!target || target.running) return;
    const idx = target.messages.findIndex((m) => m.id === messageId);
    if (idx <= 0) return;

    const kept = target.messages.slice(0, idx);
    const lastUser = [...kept].reverse().find((m) => m.role === 'user');
    if (!lastUser) return;

    const nextPanes = panesRef.current.map((p) =>
      p.id === paneId ? { ...p, messages: kept } : p
    );
    setPanes(nextPanes);
    void persistCurrentConversation(nextPanes);

    const llmHistory: LlmMessage[] = kept
      .filter((m) => m.content.trim().length > 0 || (m.images && m.images.length > 0))
      .map((m) => ({
        role: m.isCompactionSummary ? 'user' : m.role,
        content: m.isCompactionSummary ? `[Compacted Context Summary]\n${m.content}` : m.content,
        images: m.images
      }));

    await window.halfHarness.runPane(
      paneId,
      toDescriptor(target),
      llmHistory,
      0,
      lastUser.id,
      activeConvIdRef.current
    );
  };

  const handleSaveToMemory = async (content: string) => {
    try {
      const snippet = `### Note (${new Date().toLocaleDateString()})\n${content.trim().slice(0, 1200)}`;
      const snap = await window.halfHarness.appendProjectMemory(snippet);
      setProjectContext(snap);
      showToast('已追加存入项目记忆 (.halfharness/MEMORY.md)');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存项目记忆失败');
    }
  };

  const handleBindCurrentConversation = async () => {
    const convId = activeConvIdRef.current;
    if (!convId) {
      // Draft mode: pick existing folder and assign to draftProjectId
      const res = await window.halfHarness.addProject();
      if (!res) return;
      setStore(res.store);
      storeRef.current = res.store;
      setDraftProjectId(res.project.id);
      draftProjectIdRef.current = res.project.id;
      const updatedCfg = await window.halfHarness.getConfig();
      setConfig(updatedCfg);
      await refreshWorkspaceMeta();
      showToast(`已关联项目「${res.project.name}」`);
      return;
    }
    const res = await window.halfHarness.bindConversationProject(convId);
    if (!res) return;
    setStore(res.store);
    storeRef.current = res.store;
    const updatedCfg = await window.halfHarness.getConfig();
    setConfig(updatedCfg);
    await refreshWorkspaceMeta();
    showToast(`已将当前对话关联至项目「${res.project.name}」`);
  };

  const handleSelectProjectForCurrentView = async (projectId: string | null) => {
    const convId = activeConvIdRef.current;
    if (!convId) {
      setDraftProjectId(projectId);
      draftProjectIdRef.current = projectId;
      const updatedStore = await window.halfHarness.setActive(projectId, null);
      setStore(updatedStore);
      storeRef.current = updatedStore;
      const updatedCfg = await window.halfHarness.getConfig();
      setConfig(updatedCfg);
      await refreshWorkspaceMeta();
      return;
    }
    const res = await window.halfHarness.assignConversationProject(convId, projectId);
    setStore(res.store);
    storeRef.current = res.store;
    setConfig(res.config);
    await refreshWorkspaceMeta();
  };

  const handleCreateProjectInRoot = async (folderName?: string, bindCurrent = true) => {
    const convId = bindCurrent ? activeConvIdRef.current : null;
    const res = await window.halfHarness.createProjectInRoot({
      name: folderName,
      bindConversationId: convId
    });
    setStore(res.store);
    storeRef.current = res.store;
    setConfig(res.config);
    if (activeConvIdRef.current === null) {
      setDraftProjectId(res.project.id);
      draftProjectIdRef.current = res.project.id;
      await window.halfHarness.setActive(res.project.id, null);
    } else if (!bindCurrent) {
      await startNewConversation(res.project.id, res.config, { explicitProject: true });
    }
    await refreshWorkspaceMeta();
    showToast(`已新建项目目录「${res.project.name}」`);
  };

  const handleIgnoreDenyRule = async (paneId: string, rule: string, requestId: string) => {
    const cfg = configRef.current;
    if (cfg) {
      const nextDeny = (cfg.permissions?.denyCommandPatterns ?? []).filter((p) => p !== rule);
      await updatePartialConfig({
        permissions: {
          allowCommandPrefixes: cfg.permissions?.allowCommandPrefixes ?? [],
          denyCommandPatterns: nextDeny
        }
      });
    }
    await window.halfHarness.resolveApproval(paneId, requestId, 'approve');
    showToast(`已移除拦截规则「${rule.trim()}」并放行本次执行`);
  };

  const handleExportConversation = async (conv: ConversationRecord) => {
    const sections: string[] = [`# ${conv.title || '新对话'}\n`];
    for (const p of conv.panes) {
      if (conv.panes.length > 1) {
        sections.push(`\n## @${p.handle} (${p.model || 'default'})\n`);
      }
      for (const m of p.messages) {
        const who = m.role === 'user' ? '### User' : `### Assistant${m.model ? ` (${m.model})` : ''}`;
        sections.push(`${who}\n\n${m.content || ''}\n`);
      }
    }
    const res = await window.halfHarness.exportMarkdown({
      defaultName: conv.title || 'conversation',
      content: sections.join('\n')
    });
    if (res.ok && res.filePath) {
      showToast(`已导出 Markdown：${res.filePath}`);
    }
  };

  const addSplitPane = (opts?: Partial<PaneDescriptor>) => {
    if (!config) return;
    if (panes.length >= 4) {
      showToast('同屏最多打开 4 个协奏席位');
      return;
    }
    const used = new Set(panes.map((p) => p.handle));
    const altEp =
      config.endpoints.find(
        (e) => e.enabled && e.models.some((m) => m.enabled) && e.id !== panes[panes.length - 1]?.endpointId
      ) ??
      config.endpoints.find((e) => e.enabled && e.models.some((m) => m.enabled)) ??
      null;
    const baseHandle = opts?.handle ?? 'peer';
    let handle = baseHandle;
    let i = 2;
    while (used.has(handle)) handle = `${baseHandle}-${i++}`;

    const modelId = opts?.model ?? altEp?.models.find((m) => m.enabled)?.id ?? config.defaultModel ?? '';
    const profile = modelId
      ? altEp?.models.find((m) => m.id === modelId)?.reasoningProfile ??
        inferReasoningProfile(modelId, altEp?.protocol ?? 'openai-responses')
      : 'none';

    const newPane: PaneState = {
      id: `pane-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      handle,
      title: opts?.title ?? handle,
      endpointId: opts?.endpointId ?? altEp?.id ?? null,
      protocol: opts?.protocol ?? altEp?.protocol ?? 'openai-responses',
      model: modelId,
      reasoningEffort: clampEffortForProfile(
        opts?.reasoningEffort ?? config.defaultReasoningEffort,
        profile
      ),
      approvalMode: opts?.approvalMode ?? 'read-only',
      promptProfileId: opts?.promptProfileId ?? 'code-review',
      role: opts?.role ?? 'standard',
      running: false,
      messages: [],
      focus: null,
      pendingApproval: null,
      hasPausedInbox: false,
      queuedPrompts: []
    };

    const next = [...panes, newPane];
    setPanes(next);
    void window.halfHarness.syncPane(toDescriptor(newPane), activeConvIdRef.current);
    void persistCurrentConversation(next);
    setCenterView('ensemble');
  };

  const launchPreset = async (preset:Preset) => {
    const projectId=contextProject?.id??null;
    const cfg=await window.halfHarness.getConfig();
    const conv=newEnsemble(preset,cfg,projectId);
    const groups=[...new Set(preset.seats.map(s=>s.isolation).filter(Boolean))];
    if(groups.length && (!projectId || !(await window.halfHarness.getGitStatus()).isRepo))
      throw Error('Git project required for isolated workspaces.');
    const persist=async()=>{
      const next=await window.halfHarness.saveConversation(conv,{keepActive:true});
      storeRef.current=next;
      setStore(next);
    };
    try {
      await provisionGroups(conv,persist,name=>
        window.halfHarness.workspaceAction(conv.id,{type:'create',name,copy:false}));
    } catch(error) {
      if(groups.length && storeRef.current?.conversations.some(c=>c.id===conv.id)){
        const result=await window.halfHarness.workspaceAction(conv.id,{type:'list'}).catch(()=>null);
        if(result && !result.items.length){
          const next=await window.halfHarness.deleteConversation(conv.id);
          storeRef.current=next;
          setStore(next);
        }else{
          throw Error(String(error)+' · '+conv.title+' · '+({
            'zh-CN':'已保留部分配置，请在会话的工作区中检查绑定。',
            'zh-TW':'已保留部分設定，請在對話工作區檢查綁定。',
            'en-US':'Partial setup retained. Check workspace bindings in this conversation.',
            'ja-JP':'一部の設定が残っています。会話の作業領域を確認してください。'
          }[resolveEffectiveLocale(cfg.language)]));
        }
      }
      throw error;
    }
    unifiedPrefs.current.set(conv.panes[0].id,preset.unified);
    await loadConversationIntoView(conv,cfg);
    setBusMessages([]);
    setArtifacts([]);
    setFocusedFile(null);
    setSidebarOpen(false);
  };

  const openEnsembleView = () => {
    if (panesRef.current.length >= 2) {
      setCenterView('ensemble');
      setSidebarOpen(false);
    } else {
      setEnsembleLaunchOpen(true);
    }
  };

  const handleQuickDownloadUpdate = async () => {
    if (!updateCheckResult?.downloadUrl || !updateCheckResult.assetName) return;
    setUpdateModalOpen(false);
    const targetVersion = updateCheckResult.latestVersion ?? '';
    setUpdateProgress({
      stage: 'downloading',
      downloadedBytes: 0,
      totalBytes: updateCheckResult.assetSize ?? 0,
      percent: 0,
      assetName: updateCheckResult.assetName,
      version: targetVersion
    });
    showToast(`正在后台下载 v${targetVersion}，可在左下角查看进度`);
    const res = await window.halfHarness.downloadUpdate({
      downloadUrl: updateCheckResult.downloadUrl,
      assetName: updateCheckResult.assetName,
      expectedSha256: updateCheckResult.expectedSha256
    });
    if (!res.ok) {
      const state = await window.halfHarness.getUpdateState().catch(() => null);
      if (state?.progress) {
        setUpdateProgress(state.progress.stage === 'idle' ? null : state.progress);
      }
      if (state?.result) setUpdateCheckResult(state.result);
      if (res.error && !/取消/.test(res.error)) {
        showToast(res.error);
      }
    }
  };

  const handleQuickCancelUpdate = async () => {
    await window.halfHarness.cancelUpdateDownload();
    setUpdateProgress(null);
    setUpdateModalOpen(false);
    showToast('已取消更新下载');
  };

  const handleQuickInstallUpdate = async () => {
    if (!updateProgress?.filePath) return;
    const res = await window.halfHarness.installUpdate(updateProgress.filePath);
    if (!res.ok && res.error) {
      showToast(res.error);
    } else {
      setUpdateModalOpen(false);
      if (res.message) showToast(res.message);
    }
  };

  const startFreshEnsembleConversation = async () => {
    if (!config) return;
    await startNewConversation(activeConv ? activeConv.projectId : draftProjectId);
    addSplitPane({
      handle: 'reviewer',
      approvalMode: 'read-only',
      promptProfileId: 'code-review'
    });
    setCenterView('ensemble');
    setSidebarOpen(false);
  };

  const handleClosePane = async (paneId: string) => {
    if (panes.length <= 1) return;
    const target=panes.find(p=>p.id===paneId);
    if(target?.temporary){
      const t=teamText[resolveEffectiveLocale(config?.language)];
      if(target.running||target.pendingApproval||target.queuedPrompts.length){showToast(t[21]);return}
      if(!window.confirm(t[20]))return;
    }
    await window.halfHarness.removePane(paneId);
    const next = panesRef.current.filter((p) => p.id !== paneId);
    setPanes(next);
    if (next.length === 1) setCenterView('chat');
    void persistCurrentConversation(next);
  };

  const handleUndo = async (snapshotId?: string) => {
    const res = await window.halfHarness.undoSnapshot(snapshotId);
    showToast(res.message);
  };

  const pushDraftToPane = (paneId: string, text: string) => {
    setPaneDrafts((prev) => ({
      ...prev,
      [paneId]: { text, nonce: Date.now() + Math.random() }
    }));
  };

  const handleRequestRevert = (paneId: string, message: ChatMessage) => {
    const targetPane = panesRef.current.find((p) => p.id === paneId);
    const wasRunning = Boolean(targetPane?.running);
    if (wasRunning) {
      void window.halfHarness.abortPane(paneId);
      const stopped = panesRef.current.map((p) =>
        p.id === paneId
          ? { ...p, running: false, activeRunId: undefined, focus: null, pendingApproval: null }
          : p
      );
      panesRef.current = stopped;
      setPanes(stopped);
    }
    setRevertTarget({ paneId, message, wasRunning });
  };

  const handleConfirmRevert = async (rollbackFiles: boolean) => {
    if (!revertTarget) return;
    const { paneId, message } = revertTarget;
    const targetPane = panesRef.current.find((p) => p.id === paneId);
    if (!targetPane) {
      setRevertTarget(null);
      return;
    }

    if (targetPane.running) {
      await window.halfHarness.abortPane(paneId);
    }

    const idx = targetPane.messages.findIndex((m) => m.id === message.id);
    if (idx === -1) {
      setRevertTarget(null);
      return;
    }

    const removedMessages = targetPane.messages.slice(idx);
    const keptMessages = targetPane.messages.slice(0, idx);

    if (rollbackFiles) {
      const turnIds = removedMessages.map((m) => m.id);
      if (revertPreviewLoading || !revertPreview?.revision || revertPreview.blockedReason) return;
      const res = await window.halfHarness.undoByTurns(turnIds, revertPreview.revision).catch((err) => ({
        ok: false, message: '文件还原失败：' + String(err)
      }));
      showToast(res.message);
      if (!res.ok) {
        setRevertTarget(null);
        return;
      }
      void window.halfHarness.getGitStatus().then(setGitStatus).catch(() => undefined);
      void window.halfHarness.listWorkspaceFiles().then(setWorkspaceFiles).catch(() => undefined);
    } else {
      showToast('已撤回对话并回填到输入框');
    }

    const nextPanes = panesRef.current.map((p) =>
      p.id === paneId
        ? {
            ...p,
            running: false,
            activeRunId: undefined,
            focus: null,
            pendingApproval: null,
            messages: keptMessages
          }
        : p
    );
    panesRef.current = nextPanes;
    setPanes(nextPanes);
    void persistCurrentConversation(nextPanes);
    pushDraftToPane(paneId, message.content);
    setRevertTarget(null);
  };

  const handleSend = async (paneId: string, raw: string, images?: ImageAttachment[], unified=false) => {
    const target = panesRef.current.find((p) => p.id === paneId);
    if (!target || !config) return;

    // A broadcast has its own composer. Keep the user’s independent drafts.
    if(!unified){
    const sentDraftKey = getDraftKey(activeConvIdRef.current, target);
    setComposerDrafts((prev) =>
      prev[sentDraftKey] ? { ...prev, [sentDraftKey]: EMPTY_COMPOSER_DRAFT } : prev
    );
    setPaneDrafts((prev) => {
      if (!(paneId in prev)) return prev;
      const next = { ...prev };
      delete next[paneId];
      return next;
    });

    }
    if (raw.startsWith('/')) {
      const [cmd, ...restParts] = raw.trim().split(/\s+/);
      const arg = restParts[0];
      const argLine = restParts.join(' ');

      if (cmd === '/plan') {
        const nextMode = (target.executionMode ?? 'execute') === 'plan' ? 'execute' : 'plan';
        handleUpdatePane(paneId, { executionMode: nextMode });
        showToast(nextMode === 'plan' ? '已进入规划模式（Plan Mode · 只读）' : '已切回执行模式');
        if (argLine.trim()) {
          setTimeout(() => void handleSend(paneId, argLine.trim(), images), 40);
        }
        return;
      }
      if (cmd === '/compact') {
        const llmHistory: LlmMessage[] = target.messages
          .filter((m) => m.content.trim().length > 0)
          .map((m) => ({ role: m.role, content: m.content }));
        showToast('正在压缩上下文…');
        const res = await window.halfHarness.compactPane(paneId, toDescriptor(target), llmHistory);
        if (!res.ok && res.error) showToast(res.error);
        return;
      }
      if (cmd === '/clear') {
        await window.halfHarness.clearPane(paneId);
        const next = panesRef.current.map((p) =>
          p.id === paneId
            ? { ...p, messages: [], plan: null, running: false, focus: null, pendingApproval: null, hasPausedInbox: false }
            : p
        );
        setPanes(next);
        void persistCurrentConversation(next);
        return;
      }
      if (cmd === '/undo') {
        await handleUndo();
        return;
      }
      if (cmd === '/settings') {
        setSettingsModal({ open: true, tab: 'general' });
        return;
      }
      if (cmd === '/mcp') {
        const status = await window.halfHarness.reconnectMcp();
        setMcpStatus(status);
        showToast('已重连所有 MCP Server');
        return;
      }
      if (cmd === '/orchestrator') {
        handleToggleOrchestrator(paneId);
        return;
      }
      if (
        cmd === '/mode' &&
        (arg === 'ask' || arg === 'auto' || arg === 'unrestricted' || arg === 'read-only')
      ) {
        handleUpdatePane(paneId, { approvalMode: arg });
        return;
      }

      // Check custom slash commands from .halfharness/commands/*.md
      const customCmd = skillsSnapshot.commands.find((c) => c.cmd === cmd.toLowerCase());
      if (customCmd) {
        const expanded = customCmd.template.includes('$ARGUMENTS')
          ? customCmd.template.replace(/\$ARGUMENTS/g, argLine)
          : argLine
            ? `${customCmd.template}\n\n${argLine}`
            : customCmd.template;
        raw = expanded;
      }
    }

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      role: 'user',
      content: raw,
      images: images && images.length > 0 ? images : undefined,
      createdAt: Date.now()
    };

    const nextPanes = panesRef.current.map((p) =>
      p.id === paneId
        ? { ...p, messages: [...p.messages, userMsg], hasPausedInbox: false }
        : p
    );
    panesRef.current=nextPanes;
    setPanes(nextPanes);

    let conversationId = activeConvIdRef.current;
    // Lazy conversation materialization: only enters sidebar on first sent message!
    if (conversationId === null) {
      // Auto-create an isolated dated folder in defaultProjectsDir when no project was manually selected
      let boundProjectId = draftProjectIdRef.current;
      if (boundProjectId === null) {
        try {
          const created = await window.halfHarness.createProjectInRoot();
          boundProjectId = created.project.id;
          setStore(created.store);
          storeRef.current = created.store;
          setConfig(created.config);
          configRef.current = created.config;
          setDraftProjectId(boundProjectId);
          draftProjectIdRef.current = boundProjectId;
          void refreshWorkspaceMeta();
        } catch {
          // Keep unbound if root folder cannot be created
        }
      }

      const newConvId = `conv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      conversationId = newConvId;
      const derivedTitle =
        raw.trim().length > 0
          ? raw.trim().replace(/\s+/g, ' ').slice(0, 36)
          : images && images.length > 0
            ? '图片对话'
            : '新对话';
      const newConv: ConversationRecord = {
        id: newConvId,
        projectId: boundProjectId,
        title: derivedTitle,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        sharedBoard: sharedBoardRef.current,
        panes: nextPanes.map(toSavedPane)
      };
      activeConvIdRef.current = newConvId;
      setActiveConvId(newConvId);
      draftPanesRef.current = null;
      // Clear singleton new-chat draft slots so next "+ New Chat" starts fresh
      setComposerDrafts((prev) => {
        const cleaned: Record<string, ComposerDraft> = {};
        for (const [k, v] of Object.entries(prev)) {
          if (!k.startsWith('draft:')) cleaned[k] = v;
        }
        for(const p of nextPanes){
          const existing=prev[getDraftKey(null,p)];
          if(existing && (unified || p.id!==paneId))cleaned[getDraftKey(newConvId,p)]=existing;
        }
        return cleaned;
      });
      const curStack = navStackRef.current.slice(0, navIndexRef.current + 1);
      const nextStack = [...curStack, newConvId].slice(-40);
      setNavStack(nextStack);
      setNavIndex(nextStack.length - 1);

      const updatedStore = await window.halfHarness.saveConversation(newConv);
      setStore(updatedStore);
      storeRef.current = updatedStore;
      if(!livePanesByConvRef.current.has(newConvId))livePanesByConvRef.current.set(newConvId, nextPanes);
      await window.halfHarness.setSharedBoard(newConv.sharedBoard || '', newConvId);
      if (activeConvIdRef.current === newConvId) {
        await window.halfHarness.setActive(newConv.projectId, newConvId);
      }
    } else {
      void persistCurrentConversation(nextPanes);
    }

    const updatedPane = nextPanes.find((p) => p.id === paneId)!;
    const llmHistory = paneHistory(updatedPane);

    await window.halfHarness.runPane(
      paneId,
      toDescriptor(updatedPane),
      llmHistory,
      0,
      userMsg.id,
      conversationId
    );
  };

  const handleResumePausedInbox = async (paneId: string) => {
    const target = panesRef.current.find((p) => p.id === paneId);
    if (!target) return;
    setPanes((prev) => prev.map((p) => (p.id === paneId ? { ...p, hasPausedInbox: false } : p)));
    const llmHistory: LlmMessage[] = target.messages
      .filter((m) => m.content.trim().length > 0)
      .map((m) => ({ role: m.role, content: m.content }));
    await window.halfHarness.runPane(
      paneId,
      toDescriptor(target),
      llmHistory,
      0,
      undefined,
      activeConvIdRef.current
    );
  };

  const handleReviewFile = (file?: FileChangeItem) => {
    if (file) setFocusedFile(file);
    setRightTab('review');
    setRightDrawerOpen(true);
  };

  const handleOpenLink = (url: string) => {
    const mode = configRef.current?.browser?.linkOpenMode ?? 'builtin';
    if (mode === 'external') {
      void window.halfHarness.openExternalUrl(url);
    } else {
      setBrowserUrl(url);
      setRightTab('browser');
      setRightDrawerOpen(true);
    }
  };

  useEffect(() => {
    if (!revertTarget) {
      setRevertPreview(null);
      setRevertPreviewLoading(false);
      return;
    }
    const targetPane = panesRef.current.find((p) => p.id === revertTarget.paneId);
    if (!targetPane) {
      setRevertPreview({ hasCheckpoint: false, files: [] });
      return;
    }
    const idx = targetPane.messages.findIndex((m) => m.id === revertTarget.message.id);
    if (idx === -1) {
      setRevertPreview({ hasCheckpoint: false, files: [] });
      return;
    }
    const turnIds = targetPane.messages.slice(idx).map((m) => m.id);
    let cancelled = false;
    setRevertPreviewLoading(true);
    void (async () => {
      try {
        const maxAttempts = revertTarget.wasRunning ? 14 : 1;
        let lastRes: TurnRevertPreview | null = null;
        for (let attempt = 0; attempt < maxAttempts; attempt++) {
          if (cancelled) return;
          const res = await window.halfHarness.previewTurnRevert(turnIds);
          lastRes = res;
          if (!res.blockedReason || !res.blockedReason.includes('正在执行任务') || attempt === maxAttempts - 1) {
            break;
          }
          await new Promise((r) => window.setTimeout(r, 120));
        }
        if (!cancelled && lastRes) setRevertPreview(lastRes);
      } catch {
        if (!cancelled) {
          setRevertPreview({ hasCheckpoint: false, files: [], blockedReason: '无法获取文件预览，请重试。' });
        }
      } finally {
        if (!cancelled) setRevertPreviewLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [revertTarget]);

  const activeConv = store?.conversations.find((c) => c.id === activeConvId);
  const muteSuggestions=(mute:boolean)=>{
    if(activeConvId)void persistConversationById(activeConvId,panesRef.current,{mute,keepActive:true}).catch(e=>showToast(String(e)));
  };
  const onSuggestion:SuggestionAction=(message,s,action)=>{
    if(!activeConvId)return;
    if(action==='preview'){
      const pane=panes.find(p=>p.messages.some(m=>m.id===message));
      if(pane)setTeamPreview({source:pane.id,conversationId:activeConvId,messageId:message,s});
      return;
    }
    if(action==='mute'){muteSuggestions(true);return}
    updateConvPanes(activeConvId,list=>list.map(p=>({...p,messages:p.messages.map(m=>m.id!==message?m:{
      ...m,toolCalls:m.toolCalls?.map(tool=>tool.ensembleSuggestion===s?{...tool,ensembleSuggestion:{...s,dismissed:true}}:tool)
    })})),{persist:true});
  };
  const joinTeam = async (req: JoinRequest) => {
    if (!config || req.conversationId !== activeConvIdRef.current) return;
    const added = await window.halfHarness.joinTeam(req);
    const cid = req.conversationId;
    const fresh = added.map((p) => fromSavedPane(p, config));
    updateConvPanes(
      cid,
      (list) => [
        ...list.map((p) =>
          p.id !== req.source
            ? p
            : {
                ...p,
                role: req.promote ? ('orchestrator' as const) : p.role,
                messages: p.messages.map((m) =>
                  m.id !== req.messageId
                    ? m
                    : {
                        ...m,
                        toolCalls: m.toolCalls?.map((t) =>
                          t.ensembleSuggestion
                            ? { ...t, ensembleSuggestion: { ...t.ensembleSuggestion, joined: true } }
                            : t
                        )
                      }
                )
              }
        ),
        ...fresh
      ],
      { persist: true }
    );
    if (activeConvIdRef.current === cid) {
      setEnsembleUnifiedInput(false);
      setCenterView('ensemble');
      setSidebarOpen(false);
    }
    for (const [i, p] of fresh.entries()) {
      const draft = () =>
        updateComposerDraft(getDraftKey(cid, p), (prev) => ({
          ...prev,
          text: invitationText(req.workers[i].task, req.context)
        }));
      if (!req.send) {
        draft();
        continue;
      }
      void window.halfHarness
        .runPane(p.id, toDescriptor(p), paneHistory(p), 0, p.messages[0].id, cid)
        .then((r) => {
          if (!r.ok) throw Error('Invitation failed');
        })
        .catch((e) => {
          draft();
          showToast(String(e));
        });
    }
  };
  const inspected=panes.find(p=>p.id===inspectedPane) ?? panes[0];
  const contextProject=store?.projects.find(p=>p.id===(activeConvId ? activeConv?.projectId : draftProjectId));
  const runningCount = Array.from(livePanesByConvRef.current.values()).reduce(
    (sum, list) => sum + list.filter((p) => p.running).length,
    0
  );
  const mcpToolCount = mcpStatus.reduce((s, m) => s + m.toolCount, 0);

  return (
    <I18nProvider language={config?.language}>
    <div
      className="hh-shell-backdrop flex h-screen w-screen flex-col overflow-hidden"
      style={{ color: 'var(--hh-fg)' }}
    >
      {/* Hidden GPU SVG optical refraction lens filter for Liquid Glass floating surfaces */}
      <svg
        aria-hidden="true"
        width="0"
        height="0"
        style={{ position: 'fixed', width: 0, height: 0, pointerEvents: 'none' }}
      >
        <defs>
          <filter
            id="hh-liquid-glass-lens"
            x="-4%"
            y="-4%"
            width="108%"
            height="108%"
            colorInterpolationFilters="sRGB"
          >
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.008 0.012"
              numOctaves="2"
              seed="7"
              result="lensNoise"
            />
            <feGaussianBlur in="lensNoise" stdDeviation="6" result="smoothLens" />
            <feDisplacementMap
              in="SourceGraphic"
              in2="smoothLens"
              scale="10"
              xChannelSelector="R"
              yChannelSelector="G"
            />
          </filter>
        </defs>
      </svg>
      {/* Unified Full-Width Transparent Top Title Bar — Zero Window-Control Overlap */}
      {showPresets && config && <PresetDialog config={config} panes={panes} project={contextProject} unified={ensembleUnifiedInput}
        muted={activeConv?.muteEnsembleSuggestions}
        toggleMute={activeConvId?()=>muteSuggestions(!activeConv?.muteEnsembleSuggestions):undefined}
        close={()=>openPresets(false)} launch={launchPreset}/>}
      {teamPreview&&config&&activeConvId===teamPreview.conversationId&&panes.some(p=>p.id===teamPreview.source)&&
        <TeamDialog preview={teamPreview} panes={panes} project={contextProject} config={config}
          close={()=>setTeamPreview(undefined)} submit={joinTeam}
          settings={()=>{setTeamPreview(undefined);setSettingsModal({open:true,tab:'orchestrator'})}}/>}
      <TopTitleBar
        onPresets={()=>openPresets(true)}
        title={activeConv?.title || '新对话'}
        canRenameTitle={Boolean(activeConv)}
        onRenameTitle={(nextTitle) => {
          if (!activeConv) return;
          void window.halfHarness.renameConversation(activeConv.id, nextTitle).then((s) => {
            setStore(s);
            storeRef.current = s;
          });
        }}
        gitBranch={gitStatus.isRepo ? gitStatus.branch : undefined}
        gitDirtyCount={gitStatus.isRepo ? gitStatus.files.length : 0}
        canGoBack={navIndex > 0}
        canGoForward={navIndex >= 0 && navIndex < navStack.length - 1}
        sidebarOpen={sidebarOpen}
        rightDrawerOpen={rightDrawerOpen}
        centerView={centerView}
        paneCount={panes.length}
        runningCount={runningCount}
        availableUpdateVersion={
          !sidebarOpen && updateCheckResult?.status === 'available'
            ? updateCheckResult.latestVersion
            : null
        }
        onOpenUpdateSettings={() => setUpdateModalOpen(true)}
        onGoBack={() => void navigateHistory(-1)}
        onGoForward={() => void navigateHistory(1)}
        onToggleSidebar={() => setSidebarOpen((v) => !v)}
        onToggleRightDrawer={() => setRightDrawerOpen((v) => !v)}
        onOpenSearch={() => setPaletteOpen(true)}
        onOpenGitPanel={() => {
          setRightTab('review');
          setRightDrawerOpen(true);
          void window.halfHarness.getGitStatus().then(setGitStatus);
        }}
        onSelectCenterView={(id) => {
          if (id === 'ensemble') openEnsembleView();
          else setCenterView(id);
        }}
        onOpenCollabDrawer={() => {
          setRightTab('collab');
          setRightDrawerOpen(true);
        }}
        onAddSplitPane={() => addSplitPane()}
      />

      {/* Three-Column Workspace Below Top Title Bar (Perfectly Aligned Top Edge) */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {store && config && (
          <div
            className="hh-sidebar-shell h-full shrink-0 overflow-hidden"
            style={{
              width: sidebarOpen ? 248 : 0,
              opacity: sidebarOpen ? 1 : 0,
              pointerEvents: sidebarOpen ? 'auto' : 'none'
            }}
            aria-hidden={!sidebarOpen}
          >
          <Sidebar
            projects={store.projects}
            conversations={store.conversations}
            activeProjectId={store.activeProjectId}
            activeConversationId={activeConvId}
            runningConversationIds={runningConvIds}
            approvalConversationIds={approvalConvIds}
            automationsActiveCount={automations.filter((t) => t.status === 'active').length}
            isAutomationsOpen={centerView === 'automations'}
            pluginsInstalledCount={pluginsInstalledCount}
            isPluginsOpen={centerView === 'plugins'}
            theme={config.theme}
            mcpToolCount={mcpToolCount}
            availableUpdateVersion={
              updateCheckResult?.status === 'available' ? updateCheckResult.latestVersion : null
            }
            updateProgress={updateProgress}
            onNewConversation={(projId) =>
              void startNewConversation(projId, undefined, {
                explicitProject: projId !== undefined
              })
            }
            onSelectConversation={(conv) => void loadConversationIntoView(conv, config)}
            onRenameConversation={(id, title) =>
              void window.halfHarness.renameConversation(id, title).then((s) => setStore(s))
            }
            onTogglePinConversation={(id) =>
              void window.halfHarness.togglePinConversation(id).then((s) => setStore(s))
            }
            onToggleArchiveConversation={(id) =>
              void window.halfHarness.toggleArchiveConversation(id).then((s) => {
                setStore(s);
                showToast('已更新对话归档状态');
              })
            }
            onExportConversation={(conv) => void handleExportConversation(conv)}
            onDeleteConversation={(id) =>
              void (async () => {
                const liveList = livePanesByConvRef.current.get(id) ?? [];
                for (const p of liveList) {
                  broadcastDrafts.current.delete(p.id);
                  unifiedPrefs.current.delete(p.id);
                  await window.halfHarness.removePane(p.id);
                }
                livePanesByConvRef.current.delete(id);
                syncLiveStatusIndicators();
                const nextStore = await window.halfHarness.deleteConversation(id);
                setStore(nextStore);
                storeRef.current = nextStore;
                if (id === activeConvId) {
                  const fallback = nextStore.conversations[0];
                  if (fallback) await loadConversationIntoView(fallback, config);
                  else await startNewConversation(nextStore.activeProjectId);
                }
              })()
            }
            onAddProject={() => setCreateProjectModal({ open: true, bindCurrent: false })}
            onOpenProjectFolder={(p) => void window.halfHarness.openFolder(p)}
            onDeleteProject={(id) =>
              void window.halfHarness.deleteProject(id).then(async (s) => {
                if(s.projects.some(p=>p.id===id))return;
                setStore(s);
                storeRef.current = s;
                await refreshWorkspaceMeta();
                showToast('已从列表中移除该项目');
              })
            }
            onOpenSettings={(tab) => setSettingsModal({ open: true, tab: tab ?? 'general' })}
            onOpenUpdateModal={() => setUpdateModalOpen(true)}
            onOpenAutomations={() => setCenterView('automations')}
            onOpenPlugins={() => setCenterView('plugins')}
            onOpenSplitCollab={openEnsembleView}
            onCycleTheme={() => {
              const idx = THEME_CYCLE.indexOf(config.theme);
              const next = THEME_CYCLE[(idx + 1) % THEME_CYCLE.length];
              void updatePartialConfig({ theme: next });
              showToast(`主题已切换为 ${next}`);
            }}
          />
          </div>
        )}

        <div
          className="flex min-w-0 flex-1 gap-2 px-2 pb-2 pt-0 transition-[padding] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{ paddingLeft: sidebarOpen ? 0 : 8 }}
        >
          <div
            className={`flex min-w-0 flex-1 flex-col overflow-hidden rounded-[14px] ${
              centerView === 'ensemble' ? '' : 'hh-sheet-surface'
            }`}
          >
            {activeConvId && panes.length > 0 && (centerView === 'chat' || (centerView === 'ensemble' && panes.length > 1)) && (
              <TaskPanel
                key={activeConvId}
                id={activeConvId}
                panes={panes}
                alwaysShow={
                  centerView === 'ensemble' ||
                  panes.length > 1 ||
                  panes.some((p) => p.role === 'orchestrator' || Boolean(p.workspaceId))
                }
                draft={(pane, text) => {
                  if (panes.length > 1) setCenterView('ensemble');
                  pushDraftToPane(pane, text);
                }}
                bind={(id, workspaceId) => handleUpdatePane(id, { workspaceId })}
              />
            )}
            {config && store && centerView === 'chat' && panes[0] && (
              <ChatPane
                onSuggestion={panes.length===1 && !activeConv?.muteEnsembleSuggestions && config.ensemble.suggestions!=='off'?onSuggestion:undefined}
                pane={panes[0]}
                peers={panes}
                config={config}
                projects={store.projects}
                boundProjectId={activeConv ? activeConv.projectId : draftProjectId}
                    conversationId={activeConvId}
                draft={composerDrafts[getDraftKey(activeConvId, panes[0])] ?? EMPTY_COMPOSER_DRAFT}
                workspaceFiles={workspaceFiles}
                customCommands={skillsSnapshot.commands}
                sharedBoard={sharedBoard}
                projectMemory={projectContext.memoryContent}
                isSplitMode={false}
                canClose={false}
                externalDraft={paneDrafts[panes[0].id] ?? null}
                onDraftChange={(updater) =>
                  updateComposerDraft(getDraftKey(activeConvId, panes[0]), updater)
                }
                onSelectProject={(projId) => void handleSelectProjectForCurrentView(projId)}
                onOpenCreateProject={() => setCreateProjectModal({ open: true, bindCurrent: true })}
                onQuickCreateDatedProject={() => void handleCreateProjectInRoot(undefined, true)}
                onPreviewImages={(imgs, idx) => setLightboxState({ images: imgs, index: idx })}
                onIgnoreDenyRule={(rule, reqId) =>
                  void handleIgnoreDenyRule(panes[0].id, rule, reqId)
                }
                onUpdatePane={handleUpdatePane}
                onToggleOrchestrator={handleToggleOrchestrator}
                onApprovePlan={handleApprovePlan}
                onForkFromMessage={(pId, mId) => void handleForkFromMessage(pId, mId)}
                onFeedbackMessage={handleFeedbackMessage}
                onRegenerateMessage={(pId, mId) => void handleRegenerateMessage(pId, mId)}
                onSaveToMemory={(txt) => void handleSaveToMemory(txt)}
                onClosePane={(id) => void handleClosePane(id)}
                onSend={(id, txt, imgs) => void handleSend(id, txt, imgs)}
                onQueuePrompt={queuePrompt}
                onQueueAction={queueAction}
                onAbort={(id) => void window.halfHarness.abortPane(id)}
                onDecideApproval={(id, reqId, d) =>
                  void window.halfHarness.resolveApproval(id, reqId, d)
                }
                onForward={(fromHandle, targetId, content) =>
                  void window.halfHarness.forwardToPane({
                    fromHandle,
                    targetPaneId: targetId,
                    content,
                    autoRun: true
                  })
                }
                onResumePausedInbox={(id) => void handleResumePausedInbox(id)}
                onRequestRevert={handleRequestRevert}
                onQuoteToComposer={pushDraftToPane}
                onReviewFile={handleReviewFile}
                onUndo={() => void handleUndo()}
                onOpenApiSettings={() => setSettingsModal({ open: true, tab: 'models' })}
                onAddProject={() => void handleBindCurrentConversation()}
                onBindWorkspace={() => void handleBindCurrentConversation()}
                onOpenMcpDrawer={() => {
                  setRightTab('mcp');
                  setRightDrawerOpen(true);
                }}
                onOpenMcpSettings={() => setSettingsModal({ open: true, tab: 'mcp' })}
                onOpenLink={handleOpenLink}
                onDismissUnboundBanner={() => void updatePartialConfig({ hideUnboundProjectBanner: true })}
                onInspectTrace={handleInspectTrace}
                onOpenWorkspaceFile={handleOpenWorkspaceFile}
              />
            )}

            <React.Suspense fallback={<div className="flex-1" aria-busy="true" />}>
              {centerView === 'trajectory' && (
                <div className="flex min-h-0 flex-1 overflow-hidden">
                  <TrajectoryView
                    panes={panes}
                    focusTarget={trajectoryFocus}
                    onJumpToMessage={(paneId, messageId) => {
                      setCenterView(panes.length > 1 ? 'ensemble' : 'chat');
                      setTimeout(() => {
                        document
                          .getElementById(`msg-${paneId}-${messageId}`)
                          ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                      }, 80);
                    }}
                  />
                </div>
              )}

              {centerView === 'context' && panes[0] && (
                <div className="min-h-0 flex-1 overflow-y-auto">
                  <ContextInspectorView
                    key={JSON.stringify([activeConvId,contextProject?.id])}
                    projectId={contextProject?.id ?? null}
                    projectName={contextProject?.name ?? ''}
                    conversationId={activeConvId}
                    rulesEnabled={config?.promptProfiles.find(p=>p.id===inspected.promptProfileId)?.includeWorkspaceRules ?? true}
                    panes={panes}
                    onInspectPane={inspectPane}
                    pane={inspected}
                    descriptor={toDescriptor(inspected)}
                    onCompactNow={() => void handleSend(inspected.id, '/compact')}
                    onTrimToolOutputs={() => handleTrimToolOutputs(inspected.id)}
                    onJumpToMessageIndex={(paneId, msgIdx) => {
                      const targetPane = panes.find((p) => p.id === paneId);
                      const targetMsg = targetPane?.messages[msgIdx];
                      setCenterView(panes.length > 1 ? 'ensemble' : 'chat');
                      if (targetMsg) {
                        setTimeout(() => {
                          document
                            .getElementById(`msg-${paneId}-${targetMsg.id}`)
                            ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        }, 80);
                      }
                    }}
                  />
                </div>
              )}

              {centerView === 'plugins' && (
                <div className="min-h-0 flex-1 overflow-y-auto">
                  <PluginsView
                    onPluginsUpdated={(res) => {
                      setPluginsInstalledCount(res.installed.filter((p) => p.enabled).length);
                      setMcpStatus(res.mcpStatus);
                      setSkillsSnapshot(res.skills);
                      void window.halfHarness.listPluginPanels().then(setPluginPanels).catch(() => undefined);
                    }}
                    onOpenPluginPanel={(pluginId) => {
                      const match = pluginPanels.find((p) => p.pluginId === pluginId);
                      if (match) setActivePluginPanelId(match.id);
                      setRightTab('plugins');
                      setRightDrawerOpen(true);
                    }}
                    onOpenFolder={(p) => void window.halfHarness.openFolder(p)}
                    onOpenMcpSettings={() => setSettingsModal({ open: true, tab: 'mcp' })}
                    onToast={showToast}
                  />
                </div>
              )}

              {centerView === 'automations' && config && store && (
                <div className="min-h-0 flex-1 overflow-y-auto">
                  <AutomationsView
                    tasks={automations}
                    projects={store.projects}
                    config={config}
                    onSaveTask={async (task) => {
                      const next = await window.halfHarness.saveAutomation(task);
                      setAutomations(next);
                      showToast(`已保存自动化任务「${task.name}」`);
                    }}
                    onDeleteTask={async (id) => {
                      const next = await window.halfHarness.deleteAutomation(id);
                      setAutomations(next);
                      showToast('已删除自动化任务');
                    }}
                    onToggleTask={async (id, status) => {
                      const next = await window.halfHarness.toggleAutomation(id, status).catch((err) => {
                        showToast(String(err).split('Error: ').pop() || '切换任务状态失败');
                        return null;
                      });
                      if (!next) return;
                      setAutomations(next);
                      showToast(status === 'active' ? '已开启自动化任务' : '已暂停自动化任务');
                    }}
                    onRunNow={async (id) => {
                      const res = await window.halfHarness.runAutomationNow(id);
                      if (!res.ok && res.error) showToast(res.error);
                    }}
                    onOpenConversation={(convId) => {
                      const conv = storeRef.current?.conversations.find((c) => c.id === convId);
                      if (conv && configRef.current) {
                        void loadConversationIntoView(conv, configRef.current);
                      }
                    }}
                  />
                </div>
              )}
            </React.Suspense>

            {config && store && centerView === 'ensemble' && panes.length >= 2 && (
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                <EnsembleHeaderBar
                  onPresets={()=>openPresets(true)}
                  hasConversation={!!activeConvId}
                  onToggleLead={handleToggleOrchestrator}
                  panes={panes}
                  config={config}
                  sharedBoard={sharedBoard}
                  busMessages={busMessages}
                  ensembleConfig={config.ensemble}
                  unifiedInputMode={ensembleUnifiedInput}
                  focusMode={ensembleFocusMode && panes.length > 1}
                  focusedPaneId={
                    focusedEnsemblePaneId && panes.some((p) => p.id === focusedEnsemblePaneId)
                      ? focusedEnsemblePaneId
                      : (panes.find((p) => p.role === 'orchestrator')?.id ?? panes[0]?.id ?? null)
                  }
                  onToggleFocusMode={() => {
                    setEnsembleFocusMode((prev) => {
                      const next = !prev;
                      if (next && (!focusedEnsemblePaneId || !panes.some((p) => p.id === focusedEnsemblePaneId))) {
                        setFocusedEnsemblePaneId(
                          panes.find((p) => p.role === 'orchestrator')?.id ?? panes[0]?.id ?? null
                        );
                      }
                      return next;
                    });
                  }}
                  onSelectFocusPane={(paneId) => {
                    setFocusedEnsemblePaneId(paneId);
                  }}
                  onToggleUnifiedInput={() => setEnsembleUnifiedInput((v) => !v)}
                  onAddPane={() => void addSplitPane()}
                  onUpdateBoard={(content) => {
                    setSharedBoard(content);
                    void window.halfHarness.setSharedBoard(content, activeConvIdRef.current);
                    void persistCurrentConversation(panesRef.current, content);
                  }}
                  onUpdateEnsemble={(patch) => {
                    if (!config) return;
                    void updatePartialConfig({ ensemble: { ...config.ensemble, ...patch } });
                  }}
                />
                <div className="flex min-h-0 flex-1 gap-2 overflow-x-auto">
                {(ensembleFocusMode && panes.length > 1
                  ? [
                      panes.find((p) => p.id === focusedEnsemblePaneId) ??
                        panes.find((p) => p.role === 'orchestrator') ??
                        panes[0]
                    ].filter(Boolean)
                  : panes
                ).map((pane) => (
                  <ChatPane
                    onSuggestion={panes.length<4&&!activeConv?.muteEnsembleSuggestions&&config.ensemble.suggestions!=='off'?onSuggestion:undefined}
                    key={pane.id}
                    pane={pane}
                    peers={panes}
                    config={config}
                    projects={store.projects}
                    boundProjectId={activeConv ? activeConv.projectId : draftProjectId}
                    conversationId={activeConvId}
                    draft={composerDrafts[getDraftKey(activeConvId, pane)] ?? EMPTY_COMPOSER_DRAFT}
                    workspaceFiles={workspaceFiles}
                    customCommands={skillsSnapshot.commands}
                    sharedBoard={sharedBoard}
                    projectMemory={projectContext.memoryContent}
                    isSplitMode={true}
                    fullWidthFocus={ensembleFocusMode && panes.length > 1}
                    hideComposer={ensembleUnifiedInput}
                    canClose={panes.length > 1}
                    externalDraft={paneDrafts[pane.id] ?? null}
                    onDraftChange={(updater) =>
                      updateComposerDraft(getDraftKey(activeConvId, pane), updater)
                    }
                    onSelectProject={(projId) => void handleSelectProjectForCurrentView(projId)}
                    onOpenCreateProject={() =>
                      setCreateProjectModal({ open: true, bindCurrent: true })
                    }
                    onQuickCreateDatedProject={() => void handleCreateProjectInRoot(undefined, true)}
                    onPreviewImages={(imgs, idx) => setLightboxState({ images: imgs, index: idx })}
                    onIgnoreDenyRule={(rule, reqId) =>
                      void handleIgnoreDenyRule(pane.id, rule, reqId)
                    }
                    onUpdatePane={handleUpdatePane}
                    onToggleOrchestrator={handleToggleOrchestrator}
                    onApprovePlan={handleApprovePlan}
                    onForkFromMessage={(pId, mId) => void handleForkFromMessage(pId, mId)}
                    onFeedbackMessage={handleFeedbackMessage}
                    onRegenerateMessage={(pId, mId) => void handleRegenerateMessage(pId, mId)}
                    onSaveToMemory={(txt) => void handleSaveToMemory(txt)}
                    onClosePane={(id) => void handleClosePane(id)}
                    onSend={(id, txt, imgs) => void handleSend(id, txt, imgs)}
                    onQueuePrompt={queuePrompt}
                    onQueueAction={queueAction}
                    onAbort={(id) => void window.halfHarness.abortPane(id)}
                    onDecideApproval={(id, reqId, d) =>
                      void window.halfHarness.resolveApproval(id, reqId, d)
                    }
                    onForward={(fromHandle, targetId, content) =>
                      void window.halfHarness.forwardToPane({
                        fromHandle,
                        targetPaneId: targetId,
                        content,
                        autoRun: true
                      })
                    }
                    onResumePausedInbox={(id) => void handleResumePausedInbox(id)}
                    onRequestRevert={handleRequestRevert}
                    onQuoteToComposer={pushDraftToPane}
                    onReviewFile={handleReviewFile}
                    onUndo={() => void handleUndo()}
                    onOpenApiSettings={() => setSettingsModal({ open: true, tab: 'models' })}
                    onAddProject={() => void handleBindCurrentConversation()}
                    onBindWorkspace={() => void handleBindCurrentConversation()}
                    onOpenMcpDrawer={() => {
                      setRightTab('mcp');
                      setRightDrawerOpen(true);
                    }}
                    onOpenMcpSettings={() => setSettingsModal({ open: true, tab: 'mcp' })}
                    onOpenLink={handleOpenLink}
                    onDismissUnboundBanner={() => void updatePartialConfig({ hideUnboundProjectBanner: true })}
                    onInspectTrace={handleInspectTrace}
                    onOpenWorkspaceFile={handleOpenWorkspaceFile}
                  />
                ))}
                </div>
                <EnsembleUnifiedFooter
                    visible={ensembleUnifiedInput}
                    drafts={broadcastDrafts.current}
                    key={panes[0]?.id}
                    sendShortcut={config.sendShortcut}
                    panes={panes}
                    onBroadcast={async (paneIds, promptText) => {
                      let cid=activeConvIdRef.current;
                      let queued=0,sent=0;
                      for(const pid of paneIds){
                        if(activeConvIdRef.current!==cid)break;
                        const target=panesRef.current.find(p=>p.id===pid);
                        if(!target)continue;
                        if(target.running && !promptText.startsWith('/')){
                          queuePrompt(pid,promptText);
                          queued++;
                        }else{
                          const pending=handleSend(pid,promptText,undefined,true);
                          if(!cid)cid=activeConvIdRef.current;
                          await pending;
                          sent++;
                        }
                      }
                      showToast(`已发送 ${sent} 个席位${queued?' · 已排队 '+queued+' 个席位':''}`);
                    }}
                    onExitUnifiedMode={() => setEnsembleUnifiedInput(false)}
                  />
              </div>
            )}
          </div>

          {config && (
            <ErrorBoundary areaName="右侧工作抽屉">
            <RightDrawer
              conversationId={activeConvId}
              isOpen={rightDrawerOpen}
              activeTab={rightTab}
              onTabChange={setRightTab}
              focusedFile={focusedFile}
              externalPreviewFile={drawerPreviewFile}
              artifacts={artifacts}
              workspaceFiles={workspaceFiles}
              projectContext={projectContext}
              gitStatus={gitStatus}
              terminalLogs={terminalLogs}
              terminalStatus={terminalStatus}
              backgroundProcesses={backgroundProcesses}
              pluginPanels={pluginPanels}
              activePluginPanelId={activePluginPanelId}
              onSelectPluginPanel={setActivePluginPanelId}
              themeNonce={`${config.theme}:${config.accentColor}:${config.highContrast}`}
              onPluginSendToChat={(text) => {
                const targetPane = panes[0];
                if (targetPane) {
                  setCenterView('chat');
                  pushDraftToPane(targetPane.id, text);
                }
              }}
              browserUrl={browserUrl}
              onBrowserUrlChange={setBrowserUrl}
              onOpenBrowserSettings={() => setSettingsModal({ open: true, tab: 'browser' })}
              busMessages={busMessages}
              sharedBoard={sharedBoard}
              ensembleConfig={config.ensemble}
              snapshots={snapshots}
              mcpStatus={mcpStatus}
              onSelectArtifact={(art) =>
                setFocusedFile({
                  filePath: art.filePath ?? art.title,
                  relPath: art.title,
                  additions: 0,
                  deletions: 0,
                  diff: art.content
                })
              }
              onInsertFileRef={(relPath) => {
                const targetPane = panes[0];
                if (targetPane) pushDraftToPane(targetPane.id, `@${relPath} `);
              }}
              onSaveProjectMemory={async (content) => {
                const snap = await window.halfHarness.saveProjectMemory(content);
                setProjectContext(snap);
                showToast('已保存项目记忆至 .halfharness/MEMORY.md');
              }}
              onRefreshGit={async () => {
                const st = await window.halfHarness.getGitStatus();
                setGitStatus(st);
              }}
              onCreateWorktree={async (branchName) => {
                const res = await window.halfHarness.createGitWorktree(branchName);
                if (!res.ok) {
                  showToast(res.error ?? '创建 Worktree 失败');
                  return;
                }
                if (res.store) {
                  setStore(res.store);
                  storeRef.current = res.store;
                }
                if (res.project) {
                  await startNewConversation(res.project.id);
                }
                showToast(`已创建隔离 Worktree 分支 ${res.branch} 并切换到新工作区`);
              }}
              onRemoveWorktree={async (wtPath) => {
                const res = await window.halfHarness.removeGitWorktree(wtPath);
                if (!res.ok) {
                  showToast(res.error ?? '移除 Worktree 失败');
                  return;
                }
                const st = await window.halfHarness.getGitStatus();
                setGitStatus(st);
                showToast('已移除该 Git Worktree');
              }}
              onToast={showToast}
              onClearTerminal={() => setTerminalLogs([])}
              onUpdateBoard={(content) => {
                setSharedBoard(content);
                void window.halfHarness.setSharedBoard(content, activeConvIdRef.current);
              }}
              onUpdateEnsemble={(patch: Partial<EnsembleConfig>) =>
                void updatePartialConfig({ ensemble: { ...config.ensemble, ...patch } })
              }
              onUndoSnapshot={(id) => void handleUndo(id)}
              onReconnectMcp={() =>
                void window.halfHarness.reconnectMcp().then((s) => {
                  setMcpStatus(s);
                  showToast('已重连所有 MCP Server');
                })
              }
            />
            </ErrorBoundary>
          )}
        </div>
      </div>

      {toast && (
        <div
          className="hh-toast-enter pointer-events-none fixed bottom-6 left-1/2 z-50 rounded-full px-4 py-1.5 text-[12px] font-medium"
          style={{
            backgroundColor: 'var(--hh-fg)',
            color: 'var(--hh-sheet)',
            boxShadow: 'var(--hh-popover-shadow)'
          }}
        >
          {toast}
        </div>
      )}

      {settingsModal.open && config && store && (
        <ErrorBoundary areaName="设置面板">
          <React.Suspense fallback={null}>
            <SettingsModal
              config={config}
              projects={store.projects}
              initialTab={settingsModal.tab}
              onUpdateConfig={updatePartialConfig}
              onImportLocalMcp={async () => {
                const res = await window.halfHarness.importLocalMcp();
                setConfig(res.config);
                setMcpStatus(res.status);
                return { importedCount: res.importedCount, sources: res.sources };
              }}
              onSkillsChanged={setSkillsSnapshot}
              onOpenProjectFolder={(p) => void window.halfHarness.openFolder(p)}
              onUpdateProject={async (projectId, patch) => {
                const nextStore = await window.halfHarness.updateProject(projectId, patch);
                setStore(nextStore);
                storeRef.current = nextStore;
              }}
              onDeleteProject={async (projectId) => {
                const nextStore = await window.halfHarness.deleteProject(projectId);
                if(nextStore.projects.some(p=>p.id===projectId))return;
                setStore(nextStore);
                storeRef.current = nextStore;
                await refreshWorkspaceMeta();
                showToast('已从列表中移除该项目');
              }}
              onJumpToConversation={(convId) => {
                const conv = store.conversations.find((c) => c.id === convId);
                if (conv && config) {
                  void loadConversationIntoView(conv, config);
                }
              }}
              onReopenOnboarding={() => setManualOnboardingOpen(true)}
              initialUpdateCheck={updateCheckResult}
              onUpdateFound={(res) => {
                if (res.status === 'available' || res.status === 'up-to-date') {
                  setUpdateCheckResult(res);
                  if (res.status === 'up-to-date') setUpdateProgress(null);
                }
              }}
              onClose={() => setSettingsModal((s) => ({ ...s, open: false }))}
            />
          </React.Suspense>
        </ErrorBoundary>
      )}

      {paletteOpen && store && config && (
        <CommandPalette
          projects={store.projects}
          conversations={store.conversations}
          onSelectConversation={(conv) => void loadConversationIntoView(conv, config)}
          onNewConversation={(projId) => void startNewConversation(projId)}
          onOpenSettings={(tab) => setSettingsModal({ open: true, tab: tab ?? 'general' })}
          onClose={() => setPaletteOpen(false)}
        />
      )}

      {revertTarget && (
        <RevertDialog
          messagePreview={revertTarget.message.content}
          preview={revertPreview}
          loadingPreview={revertPreviewLoading}
          wasRunning={revertTarget.wasRunning}
          onConfirm={(rollbackFiles) => void handleConfirmRevert(rollbackFiles)}
          onCancel={() => setRevertTarget(null)}
        />
      )}

      {updateModalOpen && (
        <UpdatePromptModal
          result={updateCheckResult}
          progress={updateProgress}
          runningCount={runningCount}
          onDownload={() => void handleQuickDownloadUpdate()}
          onCancelDownload={() => void handleQuickCancelUpdate()}
          onInstall={() => void handleQuickInstallUpdate()}
          onOpenReleasePage={(url) => void window.halfHarness.openExternalUrl(url)}
          onOpenUpdateSettings={() => {
            setUpdateModalOpen(false);
            setSettingsModal({ open: true, tab: 'general' });
          }}
          onClose={() => setUpdateModalOpen(false)}
        />
      )}

      {ensembleLaunchOpen && (
        <EnsembleLaunchModal
          onExpandCurrent={() => {
            setEnsembleLaunchOpen(false);
            addSplitPane({
              handle: 'reviewer',
              approvalMode: 'read-only',
              promptProfileId: 'code-review'
            });
            setCenterView('ensemble');
            setSidebarOpen(false);
          }}
          onStartFresh={() => {
            setEnsembleLaunchOpen(false);
            void startFreshEnsembleConversation();
          }}
          onOpenPresets={() => {
            setEnsembleLaunchOpen(false);
            openPresets(true);
          }}
          onClose={() => setEnsembleLaunchOpen(false)}
        />
      )}

      <GlobalTooltip />

      {config && createProjectModal.open && (
        <CreateProjectModal
          defaultProjectsDir={config.defaultProjectsDir || '~/HalfHarnessProjects'}
          onCreateInRoot={async (folderName) => {
            await handleCreateProjectInRoot(folderName, createProjectModal.bindCurrent);
          }}
          onPickExistingFolder={async () => {
            if (createProjectModal.bindCurrent) {
              await handleBindCurrentConversation();
            } else {
              const res = await window.halfHarness.addProject();
              if (!res) return;
              setStore(res.store);
              storeRef.current = res.store;
              await startNewConversation(res.project.id, undefined, { explicitProject: true });
            }
          }}
          onSkip={
            createProjectModal.bindCurrent
              ? () => void handleSelectProjectForCurrentView(null)
              : undefined
          }
          onClose={() => setCreateProjectModal({ open: false, bindCurrent: false })}
        />
      )}

      {lightboxState && (
        <ImageLightboxModal
          images={lightboxState.images}
          initialIndex={lightboxState.index}
          onClose={() => setLightboxState(null)}
        />
      )}

      {config &&
        store &&
        (manualOnboardingOpen ||
          (!config.onboardingCompleted &&
            config.endpoints.length === 0 &&
            store.projects.length === 0)) && (
          <OnboardingModal
            config={config}
            projectCount={store.projects.length}
            onUpdateConfig={updatePartialConfig}
            onAddProject={async () => {
              await handleBindCurrentConversation();
            }}
            onFinish={(openModels) => {
              setManualOnboardingOpen(false);
              void updatePartialConfig({ onboardingCompleted: true });
              if (openModels) {
                setSettingsModal({ open: true, tab: 'models' });
              }
            }}
          />
        )}
    </div>
    </I18nProvider>
  );
};
