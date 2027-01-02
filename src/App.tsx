import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChatPane } from './components/ChatPane';
import { CommandPalette } from './components/CommandPalette';
import { CreateProjectModal } from './components/CreateProjectModal';
import { EnsembleLaunchModal } from './components/EnsembleLaunchModal';
import { TaskPanel } from './components/TaskPanel';
import { UpdatePromptModal } from './components/UpdatePromptModal';
import type {SuggestionAction} from './components/EnsembleSuggestion';
import {TeamDialog,teamText,type TeamPreview} from './components/TeamDialog';
import {invitationText,type JoinRequest} from '../shared/team';
import {PresetDialog} from './components/PresetDialog';
import {newEnsemble,provisionGroups} from './utils/presets';
import type {Preset} from '../shared/ensemblePresets';
import { EnsembleHeaderBar, EnsembleUnifiedFooter } from './components/EnsembleHeaderBar';
import { EnsembleSpaceView } from './components/EnsembleSpaceView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { EMPTY_COMPOSER_DRAFT, type ComposerDraft } from './components/FloatingComposer';
import { ImageLightboxModal } from './components/ImageLightboxModal';
import { OnboardingModal } from './components/OnboardingModal';
import { PwshPromptModal } from './components/PwshPromptModal';
import { RevertDialog } from './components/RevertDialog';
import { RightDrawer, type RightDrawerTab, type SessionReviewTurn, type TerminalChunk } from './components/RightDrawer';
import type { SettingsTab } from './components/SettingsModal';
import { Sidebar } from './components/Sidebar';
import { TopTitleBar, type CenterViewMode } from './components/TopTitleBar';
import type { TrajectoryFocusTarget } from './components/TrajectoryView';
import type {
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
  SpaceSnapshot,
  ThemeMode,
  WorkspaceStoreData
} from './types';
import { I18nProvider, resolveEffectiveLocale } from './i18n';
import { useAgentEvents } from './hooks/useAgentEvents';
import { useRevertFlow } from './hooks/useRevertFlow';
import { useThemeCssVars } from './hooks/useThemeCssVars';
import { useUpdaterFlow } from './hooks/useUpdaterFlow';
import {
  createInitialPane,
  fromSavedPane,
  normalizePromptProfileId,
  toDescriptor,
  toSavedPane
} from './utils/paneState';
import { configurationLocked } from './utils/promptQueue';
import { clampEffortForProfile, inferReasoningProfile } from './utils/reasoning';
import type {QueuedPrompt, QueueAction} from './types';
import {dispatchPrompt,recallDraft,paneHistory, returnQueuedPrompt } from './utils/promptQueue';
import { matchesShortcut } from './utils/shortcuts';

const AutomationsView = React.lazy(() => import('./components/AutomationsView').then(m => ({ default: m.AutomationsView })));
const ContextInspectorView = React.lazy(() => import('./components/ContextInspectorView').then(m => ({ default: m.ContextInspectorView })));
const PluginsView = React.lazy(() => import('./components/PluginsView').then(m => ({ default: m.PluginsView })));
const ComputerDialog = React.lazy(() => import('./components/ComputerDialog'));
const SettingsModal = React.lazy(() => import('./components/SettingsModal').then(m => ({ default: m.SettingsModal })));
const TrajectoryView = React.lazy(() => import('./components/TrajectoryView').then(m => ({ default: m.TrajectoryView })));

type CenterView = CenterViewMode;

const THEME_CYCLE: ThemeMode[] = ['light', 'frosted', 'liquid', 'dark'];

export const App: React.FC = () => {
  const [config, setConfig] = useState<HarnessConfig | null>(null);
  const [store, setStore] = useState<WorkspaceStoreData | null>(null);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [panes, setPanes] = useState<PaneState[]>([]);
  const [centerView, setCenterView] = useState<CenterView>('chat');
  const [computerAvailable, setComputerAvailable] = useState(false);
  const [computer, setComputer] = useState<{cid:string|null; paneId:string; proposal?: import('../shared/computer').ComputerProposal}>();
  useEffect(() => {
    void window.halfHarness.computer?.available().then(setComputerAvailable).catch(() => {});
  }, []);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [rightDrawerOpen, setRightDrawerOpen] = useState(false);
  const [drawerTitleOpen, setDrawerTitleOpen] = useState(false);
  const [drawerInset, setDrawerInset] = useState(0);
  const [lockedTitleViewport, setLockedTitleViewport] = useState<number>();
  const centerPaneRef = useRef<HTMLDivElement | null>(null);
  const handleOutwardLockChange = useCallback((locked: boolean, viewport?: number) => {
    setLockedTitleViewport(locked ? viewport : undefined);
    const el = centerPaneRef.current;
    if (!el) return;
    if (locked) {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0) {
        const w = `${rect.width}px`;
        el.style.flex = `0 0 ${w}`;
        el.style.width = w;
        el.style.minWidth = w;
        el.style.maxWidth = w;
      }
    } else {
      el.style.flex = '';
      el.style.width = '';
      el.style.minWidth = '';
      el.style.maxWidth = '';
    }
  }, []);
  const [rightTab, setRightTab] = useState<RightDrawerTab>('review');
  const [focusedFile, setFocusedFile] = useState<FileChangeItem | null>(null);
  const [focusedTurnId, setFocusedTurnId] = useState<string | null>(null);
  const [reviewFocusNonce, setReviewFocusNonce] = useState(0);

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
  useEffect(() => {
    void window.halfHarness.remotePanel('lab').then(lab => {
      if (lab) setSettingsModal({ open: true, tab: 'environment' });
    }).catch(() => {});
  }, []);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [manualOnboardingOpen, setManualOnboardingOpen] = useState(false);
  const [pwshPromptStatus, setPwshPromptStatus] = useState<import('./types').WindowsShellStatus | null>(null);
  const pwshCheckedRef = useRef(false);

  useEffect(() => {
    if (!config || !store || pwshCheckedRef.current) return;
    const onboardingShowing =
      manualOnboardingOpen ||
      (!config.onboardingCompleted &&
        config.endpoints.length === 0 &&
        store.projects.length === 0);
    if (onboardingShowing) return;
    pwshCheckedRef.current = true;
    if (config.pwshPromptDismissed || config.windowsShellPreference === 'powershell') return;
    void window.halfHarness
      .getShellStatus()
      .then((st) => {
        if (st.platform === 'win32' && !st.pwshInstalled) {
          setPwshPromptStatus(st);
        }
      })
      .catch(() => {});
  }, [config, store, manualOnboardingOpen]);
  const [paneDrafts, setPaneDrafts] = useState<
    Record<string, { text: string; images?: ImageAttachment[]; nonce: number }>
  >({});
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
  const [unreadCompletedConvIds, setUnreadCompletedConvIds] = useState<Set<string>>(() => new Set());
  const prevRunningConvIdsRef = useRef<Set<string>>(new Set());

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
  const [ensembleSpaceMode, setEnsembleSpaceMode] = useState(false);
  const [spaceSnapshot, setSpaceSnapshot] = useState<SpaceSnapshot | null>(null);
  const [focusedEnsemblePaneId, setFocusedEnsemblePaneId] = useState<string | null>(null);
  const [ensembleLaunchOpen, setEnsembleLaunchOpen] = useState(false);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3000);
  };

  const pushDraftToPane = (paneId: string, text: string, images?: ImageAttachment[]) => {
    setPaneDrafts((prev) => ({
      ...prev,
      [paneId]: {
        text,
        images: images && images.length > 0 ? images : undefined,
        nonce: Date.now() + Math.random()
      }
    }));
  };

  const {
    updateCheckResult,
    updateProgress,
    updateModalOpen,
    setUpdateModalOpen,
    handleQuickDownloadUpdate,
    handleQuickCancelUpdate,
    handleQuickInstallUpdate,
    handleUpdateFound
  } = useUpdaterFlow(config, showToast);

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

  useThemeCssVars(config);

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
      if (list.some((p) => Boolean(p.pendingApproval || p.questions?.length))) awaitingApproval.add(cid);
    }
    const prevRunning = prevRunningConvIdsRef.current;
    const newlyFinished: string[] = [];
    for (const cid of prevRunning) {
      if (!running.has(cid) && cid !== activeConvIdRef.current) {
        newlyFinished.push(cid);
      }
    }
    prevRunningConvIdsRef.current = running;
    if (newlyFinished.length > 0 || running.size > 0) {
      setUnreadCompletedConvIds((prev) => {
        let changed = false;
        const next = new Set(prev);
        for (const cid of newlyFinished) {
          if (!next.has(cid)) {
            next.add(cid);
            changed = true;
          }
        }
        for (const cid of running) {
          if (next.delete(cid)) changed = true;
        }
        return changed ? next : prev;
      });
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

  const sendQueued = (
    cid: string,
    pane: PaneState,
    next: PaneState,
    item: QueuedPrompt,
    interrupt?: string
  ) => {
    if (next === pane) return Promise.resolve({ ok: false });
    const message = next.messages.at(-1)!;
    const index = pane.queuedPrompts.indexOf(item);
    updateConvPanes(cid, (prev) => prev.map((p) => (p === pane ? next : p)), { persist: true });
    return window.halfHarness
      .runPane(
        next.id,
        toDescriptor(next),
        paneHistory(next),
        0,
        message.id,
        cid,
        interrupt,
        item.id.startsWith('remote-')
      )
      .then((res) => {
        if (!res.ok) throw Error('运行状态已变更，请重新确认');
        return res;
      })
      .catch((err) => {
        updateConvPanes(
          cid,
          (prev) =>
            prev.map((p) => {
              if (p.id !== next.id) return p;
              const restored = returnQueuedPrompt(p, message, item.appendRun ? { ...item, appendRun: undefined } : item, index);
              // A direct remote submission is still in the phone draft on failure.
              return index < 0 ? { ...restored, queuedPrompts: p.queuedPrompts } : restored;
            }),
          { persist: true }
        );
        showToast('排队消息发送失败 · ' + String(err));
        return { ok: false };
      });
  };

  const livePane = (cid: string, pid: string) =>
    (cid === activeConvIdRef.current ? panesRef.current : livePanesByConvRef.current.get(cid))
      ?.find(p => p.id === pid);

  const appendPrompt = async (cid: string, pane: PaneState, item: QueuedPrompt, fresh = false) => {
    const run = pane.activeRunId;
    if (!run || pane.dispatching || pane.protocol === 'local-cli' || pane.temporary ||
        item.appendRun || livePane(cid, pane.id) !== pane) return { ok: false };
    const marked = { ...item, appendRun: run };
    updateConvPanes(cid, prev => prev.map(p => p !== pane ? p : {
      ...p, queuedPrompts: fresh ? [...p.queuedPrompts, marked]
        : p.queuedPrompts.map(q => q === item ? marked : q)
    }));
    const result = await window.halfHarness.instructPane(pane.id, {
      cid, run, id: item.id, text: item.text, images: item.images
    }).catch(() => ({ok: false}));
    if (!result.ok) {
      updateConvPanes(cid, prev => prev.map(p => p.id !== pane.id ? p : {
        ...p, queuedPrompts: fresh ? p.queuedPrompts.filter(q => q.id !== item.id)
          : p.queuedPrompts.map(q => q === marked ? item : q)
      }));
    }
    return result;
  };

  const actOnPrompt = async (cid: string, id: string, item: QueuedPrompt, action: QueueAction) => {
    let pane = livePane(cid, id);
    if (!pane?.queuedPrompts.includes(item)) return {ok: false};
    if (action === 'append') return appendPrompt(cid, pane, item);
    if (item.appendRun) {
      // Cancellation must win at the runner before a draft can be restored or resent.
      const res = await window.halfHarness.instructPane(id, {
        cid, run: item.appendRun, id: item.id
      }).catch(() => ({ok: false}));
      pane = livePane(cid, id);
      if (!res.ok || !pane?.queuedPrompts.includes(item)) return {ok: false};
    }
    if (action === 'send') {
      if (item.appendRun && pane.dispatching) {
        updateConvPanes(cid, list => list.map(t => t === pane ? {
          ...t, queuedPrompts: t.queuedPrompts.map(q => q === item ? {...q, appendRun: undefined} : q)
        } : t));
        return {ok: false};
      }
      return sendQueued(cid, pane, dispatchPrompt(pane, item), item, pane.activeRunId);
    }
    if (action === 'recall') {
      updateComposerDraft(getDraftKey(cid,pane),prev=>recallDraft(prev,item));
      if (cid === activeConvIdRef.current) setEnsembleUnifiedInput(false);
    }
    updateConvPanes(cid,prev=>prev.map(p=>p===pane?{...p,queuedPrompts:p.queuedPrompts.filter(q=>q!==item)}:p));
    return {ok: true};
  };
  const queueAction = (id: string, item: QueuedPrompt, action: QueueAction) => {
    const cid = activeConvIdRef.current;
    if (!cid) return;
    void actOnPrompt(cid, id, item, action).then(result => {
      if (!result.ok && action === 'append') showToast({
        'zh-CN':'本轮无法追加，请查看待发送队列', 'zh-TW':'本回合無法追加，請查看待傳送佇列',
        'en-US':'Could not add to this turn. Check the queue.', 'ja-JP':'追加できません。送信待ちを確認してください。'
      }[resolveEffectiveLocale(configRef.current?.language)]);
    });
  };

  const queuePrompt=(id:string,text:string,images?:ImageAttachment[],draft?:QueuedPrompt['draft'],behavior:HarnessConfig['queueBehavior']='queue')=>{
    const item={id:crypto.randomUUID(),text,images,draft};
    const updated=updateConvPanes(activeConvIdRef.current,prev=>prev.map(p=>
      p.id===id?{...p,queuedPrompts:[...p.queuedPrompts,item]}:p));
    const pane=updated.find(p=>p.id===id);
    if (pane && (behavior === 'steer' || !pane.running)) queueAction(id,item,'send');
    else if (behavior === 'append' && pane?.protocol !== 'local-cli') queueAction(id,item,'append');
  };

  useEffect(
    () =>
      window.halfHarness.onRemoteIntent(async (cmd) => {
        const cfg = configRef.current;
        const record = storeRef.current?.conversations.find(
          (c) => c.id === cmd.cid && c.projectId === cmd.projectId && !c.archived
        );
        const failed = { ok: false };
        if (!cfg || !record) return failed;
        const live =
          cmd.cid === activeConvIdRef.current
            ? panesRef.current
            : livePanesByConvRef.current.get(cmd.cid);
        const panes = live ?? record.panes.map((p) => fromSavedPane(p, cfg));
        if (cmd.kind === 'queue') {
          const visible = panes.filter(t => !t.temporary).slice(0, 8);
          const runs = visible.flatMap(t =>
            t.activeRunId ? [{ pid: t.id, run: t.activeRunId }] : []
          );
          const items = visible.flatMap(t =>
            t.queuedPrompts
              .filter(q => q.id.startsWith('remote-' + cmd.owner + '-'))
              .map(q => ({ pid: t.id, id: q.id, text: q.text, ...(q.appendRun ? {adding: true} : {}) }))
          );
          const { inspectRemote } = await import('./utils/remotePane');
          const tasks = await window.halfHarness.listTasks(record.id);
          const info = await Promise.all(visible.map(async (t): Promise<import('../shared/remoteBeta').RemotePaneInfo> => {
            const assigned = tasks.filter(row => row.projectId === record.projectId && row.paneId === t.id);
            return {
              ...await inspectRemote(t, record.id, record.projectId, cfg),
              questions: t.questions,
              waiting: t.focus === '等待你的回答' ? 'answer' : t.focus?.includes('自动重试') ? 'retry' :
                t.focus === '等待执行名额' ? 'slot' : undefined,
              attention: {
                approval: !!t.pendingApproval,
                plan: !!(!t.running && t.executionMode === 'plan' && t.plan?.steps.length),
                review: assigned.filter(row => row.status === 'reviewing').length,
                paused: Number(!!t.hasPausedInbox) + assigned.filter(row => ['failed','paused'].includes(row.status)).length
              }
            };
          }));
          return { ok: true, items, runs, info };
        }
        const p = panes.find((t) => t.id === cmd.pid && !t.temporary);
        if (!p || p.model !== cmd.model) return failed;
        if (cmd.expected && (p.endpointId !== (cmd.expected.endpointId ?? cfg.defaultEndpointId) ||
            p.reasoningEffort !== (cmd.expected.effort ?? cfg.defaultReasoningEffort))) return failed;
        const cid = record.id;
        if (cmd.kind === 'answer') {
          if (!cmd.run || cmd.run !== p.activeRunId || !cmd.request || !cmd.answers ||
              !p.questions?.some(set => set.id === cmd.request)) return failed;
          return window.halfHarness.answerQuestions(p.id, {
            cid, run: cmd.run, id: cmd.request, remote: true, answers: cmd.answers, note: cmd.note
          });
        }
        if (cmd.kind === 'stop') {
          if (!cmd.run || p.activeRunId !== cmd.run) return failed;
          return window.halfHarness.abortPane(p.id, { cid, run: cmd.run });
        }
        if (cmd.kind === 'approve' || cmd.kind === 'reject') {
          if (
            !cmd.request ||
            p.pendingApproval?.requestId !== cmd.request ||
            !cmd.run ||
            p.activeRunId !== cmd.run
          )
            return failed;
          return window.halfHarness.resolveApproval(p.id, cmd.request, cmd.kind);
        }
        if (cmd.kind === 'withdraw' || cmd.kind === 'interrupt' || (cmd.kind === 'append' && cmd.item)) {
          const item = p.queuedPrompts.find(
            (i) => i.id === cmd.item && i.id.startsWith('remote-' + cmd.owner + '-')
          );
          if (!item) return failed;
          if (cmd.kind === 'withdraw') return actOnPrompt(cid, p.id, item, 'remove');
          if (p.dispatching || p.activeRunId !== cmd.run) return failed;
          if (cmd.kind === 'append') return actOnPrompt(cid, p.id, item, 'append');
          if (p.pendingApproval) return failed;
          return actOnPrompt(cid, p.id, item, 'send');
        }
        const ep = cfg.endpoints.find(
          (e) => e.id === (cmd.target?.endpointId ?? p.endpointId) && e.enabled
        );
        const model = cmd.target?.model ?? p.model;
        if (
          !ep ||
          ep.protocol === 'local-cli' ||
          !ep.models.some((m) => m.enabled && m.id === model)
        )
          return failed;
        const profile = ep.models.find(m => m.id === model)?.reasoningProfile ??
          inferReasoningProfile(model, ep.protocol);
        const reasoningEffort = clampEffortForProfile(cmd.target?.effort ??
          (cmd.kind === 'create' ? cfg.defaultReasoningEffort : p.reasoningEffort), profile);
        if (cmd.target?.effort && cmd.target.effort !== reasoningEffort) return failed;
        if (cmd.kind === 'configure') {
          if (!cmd.target || !cmd.expected || configurationLocked(p)) return failed;
          if (!live) livePanesByConvRef.current.set(cid, panes);
          const changed = { ...p, endpointId: ep.id, protocol: ep.protocol, model, reasoningEffort };
          const next = updateConvPanes(cid, list => list.map(t => t === p ? changed : t));
          await Promise.all([
            window.halfHarness.syncPane(toDescriptor(changed), cid, live ? undefined : paneHistory(p)),
            persistConversationById(cid, next, { keepActive: true })
          ]);
          return { ok: true };
        }
        if (!cmd.text?.trim()) return failed;
        const item: QueuedPrompt = {
          id: 'remote-' + cmd.owner + '-' + crypto.randomUUID(),
          text: cmd.text
        };
        if (cmd.kind === 'create') {
          const id = 'conv-' + crypto.randomUUID();
          const base = {
            ...createInitialPane(cfg),
            endpointId: ep.id,
            protocol: ep.protocol,
            model,
            reasoningEffort,
            approvalMode: 'read-only' as const,
            id: 'pane-' + crypto.randomUUID(),
            queuedPrompts: [item]
          };
          const next = dispatchPrompt(base, item);
          const updated = await window.halfHarness.saveConversation(
            {
              id,
              projectId: record.projectId,
              title: cmd.text.slice(0, 36),
              createdAt: Date.now(),
              updatedAt: Date.now(),
              sharedBoard: '',
              panes: [toSavedPane(next)]
            },
            { keepActive: true }
          );
          storeRef.current = updated;
          setStore(updated);
          livePanesByConvRef.current.set(id, [next]);
          const result = await window.halfHarness
            .runPane(
              next.id,
              toDescriptor(next),
              paneHistory(next),
              0,
              next.messages[0].id,
              id,
              undefined,
              true
            )
            .catch(() => failed);
          if (!result.ok)
            updateConvPanes(id, (list) =>
              list.map((t) => (t === next ? { ...t, running: false, dispatching: undefined } : t))
            );
          return { ok: result.ok, created: id };
        }
        if (
          (cmd.kind !== 'send' && cmd.kind !== 'append') ||
          p.dispatching ||
          p.activeRunId !== cmd.run ||
          p.queuedPrompts.length >= 20
        )
          return failed;
        if (!live) livePanesByConvRef.current.set(cid, panes);
        if (cmd.kind === 'append') return appendPrompt(cid, p, item, true);
        const queued = { ...p, queuedPrompts: [...p.queuedPrompts, item] };
        if (p.running || p.pendingApproval) {
          updateConvPanes(cid, (list) => list.map((t) => (t === p ? queued : t)));
          return { ok: true, queued: item.id };
        }
        return sendQueued(cid, p, dispatchPrompt(queued, item), item);
      }),
    []
  );

  const loadConversationIntoView = async (
    conv: ConversationRecord,
    cfg: HarnessConfig,
    opts?: { skipNavPush?: boolean }
  ) => {
    setUnreadCompletedConvIds((prev) => {
      if (!prev.has(conv.id)) return prev;
      const next = new Set(prev);
      next.delete(conv.id);
      return next;
    });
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
    sharedBoardRef.current = conv.sharedBoard || '';
    setSharedBoard(conv.sharedBoard || '');
    await window.halfHarness.setSharedBoard(conv.sharedBoard || '', conv.id, true);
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

    const reuseDraft =
      draftPanesRef.current &&
      draftPanesRef.current.length > 0 &&
      (hasUnsentDraft || draftPanesRef.current.length > 1);
    const nextPanes = reuseDraft ? draftPanesRef.current! : [createInitialPane(cfg)];

    if(panesRef.current[0])unifiedPrefs.current.set(panesRef.current[0].id,ensembleUnifiedInput);
    setEnsembleUnifiedInput(unifiedPrefs.current.get(nextPanes[0].id)??false);
    draftPanesRef.current = nextPanes;
    setDraftProjectId(targetProjectId);
    draftProjectIdRef.current = targetProjectId;
    setActiveConvId(null);
    activeConvIdRef.current = null;
    panesRef.current = nextPanes;
    setPanes(nextPanes);
    sharedBoardRef.current = '';
    setSharedBoard('');
    setBusMessages([]);
    setArtifacts([]);
    setFocusedFile(null);

    const updatedStore = await window.halfHarness.setActive(targetProjectId, null);
    setStore(updatedStore);
    storeRef.current = updatedStore;
    const updatedCfg = await window.halfHarness.getConfig();
    setConfig(updatedCfg);
    await window.halfHarness.setSharedBoard('', null, true);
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

  useAgentEvents({
    activeConvIdRef,
    configRef,
    storeRef,
    panesRef,
    draftProjectIdRef,
    sharedBoardRef,
    livePanesByConvRef,
    termChunkIdRef,
    updateConvPanes,
    persistCurrentConversation,
    persistConversationById,
    sendQueued,
    loadConversationIntoView,
    refreshWorkspaceMeta,
    showToast,
    setStore,
    setConfig,
    setDraftProjectId,
    setTerminalLogs,
    setTerminalStatus,
    setBackgroundProcesses,
    setPluginPanels,
    setActivePluginPanelId,
    setAutomations,
    setBrowserUrl,
    onIdeSendToChat: (text: string) => {
      const targetPane = panesRef.current[0];
      if (targetPane) {
        setCenterView('chat');
        pushDraftToPane(targetPane.id, text + '\n');
        showToast('已接收来自 IDE 的代码/诊断引用');
      }
    },
    onSpaceUpdated: (spaceId, snapshot) => {
      if (spaceId === (activeConvIdRef.current ?? 'default')) {
        setSpaceSnapshot(snapshot);
      }
    },
    setRightTab,
    setRightDrawerOpen,
    setArtifacts,
    setBusMessages,
    setSharedBoard,
    setSnapshots,
    setGitStatus
  });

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

    if (
      patch.endpointId !== undefined ||
      patch.model !== undefined ||
      patch.reasoningEffort !== undefined
    ) {
      const cfg = configRef.current;
      if (cfg) {
        const cfgPatch: Partial<HarnessConfig> = {};
        if (patch.endpointId !== undefined && patch.endpointId !== cfg.defaultEndpointId) {
          cfgPatch.defaultEndpointId = patch.endpointId;
        }
        if (patch.model !== undefined && patch.model !== cfg.defaultModel) {
          cfgPatch.defaultModel = patch.model;
        }
        if (
          patch.reasoningEffort !== undefined &&
          patch.reasoningEffort !== cfg.defaultReasoningEffort
        ) {
          cfgPatch.defaultReasoningEffort = patch.reasoningEffort;
        }
        if (Object.keys(cfgPatch).length > 0) {
          void window.halfHarness.updateConfig(cfgPatch).then((nextCfg) => {
            setConfig(nextCfg);
            configRef.current = nextCfg;
          });
        }
      }
    }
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
        '我已批准上述计划，请切换到执行模式按步骤依次落地，并在每步完成后调用 update_plan 更新进度。',
        undefined,
        false,
        true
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

  const {
    revertTarget,
    setRevertTarget,
    revertPreview,
    revertPreviewLoading,
    handleRequestRevert,
    handleConfirmRevert
  } = useRevertFlow({
    panesRef,
    setPanes,
    persistCurrentConversation,
    pushDraftToPane,
    setGitStatus,
    setWorkspaceFiles,
    showToast
  });

  const handleSend = async (
    paneId: string,
    raw: string,
    images?: ImageAttachment[],
    unified = false,
    preservePlan = false
  ) => {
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
          .filter(
            (m) =>
              m.content.trim().length > 0 ||
              (m.changedFiles && m.changedFiles.length > 0) ||
              (m.toolCalls && m.toolCalls.length > 0)
          )
          .map((m) => {
            const extras: string[] = [];
            if (m.changedFiles && m.changedFiles.length > 0) {
              extras.push(
                `[Modified files: ${m.changedFiles.map((f) => f.relPath || f.filePath).join(', ')}]`
              );
            }
            if (m.toolCalls && m.toolCalls.length > 0) {
              const names = Array.from(new Set(m.toolCalls.map((tc) => tc.name))).slice(0, 8);
              extras.push(`[Tools used: ${names.join(', ')} (${m.toolCalls.length} calls)]`);
            }
            const combined = [m.content.trim(), ...extras].filter(Boolean).join('\n');
            return { role: m.role, content: combined };
          });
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

    const isContinuePrompt = /^(继续|接着|continue|resume)\b/i.test(raw.trim());
    const nextPanes = panesRef.current.map((p) => {
      if (p.id !== paneId) return p;
      const keepPlan =
        preservePlan ||
        (isContinuePrompt &&
          Boolean(
            p.plan?.steps.some((s) => s.status === 'pending' || s.status === 'in_progress')
          ));
      return {
        ...p,
        messages: [...p.messages, userMsg],
        plan: keepPlan ? p.plan : null,
        hasPausedInbox: false
      };
    });
    panesRef.current=nextPanes;
    setPanes(nextPanes);

    let conversationId = activeConvIdRef.current;
    // Lazy conversation materialization: only enters sidebar on first sent message!
    // Unbound chats stay under "Unassociated" without creating a fake project in the sidebar.
    if (conversationId === null) {
      const boundProjectId = draftProjectIdRef.current;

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
      await window.halfHarness.setSharedBoard(newConv.sharedBoard || '', newConvId, true);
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

  const sessionReviewTurns = useMemo<SessionReviewTurn[]>(() => {
    const turns: SessionReviewTurn[] = [];
    for (const pane of panes) {
      let userTurnIndex = 0;
      let lastUserPrompt = '';
      for (const msg of pane.messages) {
        if (msg.role === 'user') {
          userTurnIndex += 1;
          lastUserPrompt = (msg.content || '').trim().replace(/\s+/g, ' ');
        } else if (msg.role === 'assistant' && msg.changedFiles && msg.changedFiles.length > 0) {
          turns.push({
            turnId: msg.id,
            turnIndex: Math.max(1, userTurnIndex),
            prompt: lastUserPrompt || `第 ${Math.max(1, userTurnIndex)} 轮`,
            files: msg.changedFiles
          });
        }
      }
    }
    return turns;
  }, [panes]);

  const handleReviewFile = (file?: FileChangeItem, turnId?: string) => {
    setFocusedFile(file ?? null);
    setFocusedTurnId(turnId ?? null);
    setReviewFocusNonce((n) => n + 1);
    setRightTab('review');
    setRightDrawerOpen(true);
  };

  const handleOpenLinkInBuiltinBrowser = (url: string) => {
    setBrowserUrl(url);
    setRightTab('browser');
    setRightDrawerOpen(true);
  };

  const handleOpenLink = (url: string) => {
    const mode = configRef.current?.browser?.linkOpenMode ?? 'builtin';
    if (mode === 'external') {
      void window.halfHarness.openExternalUrl(url);
    } else {
      handleOpenLinkInBuiltinBrowser(url);
    }
  };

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
  const computerPanes = (centerView === 'ensemble' ? panes : panes.slice(0,1)).filter(p => !p.temporary);
  useEffect(() => {
    if (!computerAvailable) return;
    const api = window.halfHarness.computer;
    const off = api.onProposal(request => {
      if (computer || request.cid !== activeConvId || !computerPanes.some(p => p.id === request.paneId) ||
          !['chat','ensemble'].includes(centerView) || document.querySelector('dialog[open]')) {
        api.decline(request.id);
        return;
      }
      setComputer({ cid: request.cid, paneId: request.paneId, proposal: request });
    });
    const end = api.onDismiss(id => setComputer(old => old?.proposal?.id === id ? undefined : old));
    return () => { off(); end(); };
  }, [computerAvailable, activeConvId, computer, computerPanes, centerView]);
  useEffect(() => {
    const id = computer?.proposal?.id;
    if (id) return () => window.halfHarness.computer.decline(id);
  }, [computer]);
  const computerPane = computer && computer.cid === activeConvId
    ? computerPanes.find(p => p.id === computer.paneId) : undefined;
  useEffect(() => {
    if (computer && !computerPane) setComputer(undefined);
  }, [computer, computerPane]);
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
      {config && computerPane && <React.Suspense fallback={null}>
        <ComputerDialog key={JSON.stringify([activeConvId, computerPane.id, computerPane.endpointId, computerPane.model,
          config.assistantModels?.vision])}
          config={config} cid={activeConvId} pane={computerPane} proposal={computer?.proposal}
          panes={computer?.proposal ? [computerPane] : computerPanes}
          selectPane={paneId => setComputer({cid:activeConvId,paneId})}
          close={() => setComputer(undefined)}
          settings={() => { setComputer(undefined); setSettingsModal({open:true,tab:'assist'}); }}
          insert={text => {
            updateComposerDraft(getDraftKey(activeConvId,computerPane), draft => ({
              ...draft, text:[draft.text,text].filter(Boolean).join('\n\n')
            }));
            if (centerView === 'ensemble') {
              setEnsembleUnifiedInput(false);
              setFocusedEnsemblePaneId(computerPane.id);
            }
            setComputer(undefined);
            requestAnimationFrame(() => document.getElementById('chat-pane-' + computerPane.id)
              ?.querySelector('textarea')?.focus());
          }}/>
      </React.Suspense>}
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
        onOpenRemote={() => setSettingsModal({open:true,tab:'environment'})}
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
        rightDrawerOpen={drawerTitleOpen}
        drawerInset={drawerInset}
        lockedTitleViewport={lockedTitleViewport}
        centerView={centerView}
        paneCount={panes.length}
        runningCount={runningCount}
        availableUpdateVersion={
          !sidebarOpen && updateCheckResult?.status === 'available'
            ? updateCheckResult.latestVersion
            : null
        }
        onOpenUpdateSettings={() => setUpdateModalOpen(true)}
        onNewChat={() => void startNewConversation(storeRef.current?.activeProjectId ?? null)}
        onCreateProject={() => setCreateProjectModal({ open: true, bindCurrent: false })}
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
            onComputer={computerAvailable && computerPanes.length && (centerView === 'chat' || centerView === 'ensemble')
              ? () => setComputer({cid:activeConvId, paneId:(
                  computerPanes.find(p=>p.id===focusedEnsemblePaneId) ??
                  computerPanes.find(p=>p.role==='orchestrator') ?? computerPanes[0]
                ).id})
              : undefined}
            projects={store.projects}
            conversations={store.conversations}
            activeProjectId={store.activeProjectId}
            activeConversationId={activeConvId}
            runningConversationIds={runningConvIds}
            approvalConversationIds={approvalConvIds}
            unreadCompletedConversationIds={unreadCompletedConvIds}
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
            ref={centerPaneRef}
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
                background={backgroundProcesses.filter(proc => proc.status === 'running').length}
                showBackground={() => { setRightTab('terminal'); setRightDrawerOpen(true); }}
                reveal={pid => {
                  setFocusedEnsemblePaneId(pid);
                  if (panes.length > 1) setCenterView('ensemble');
                  requestAnimationFrame(() => {
                    const pane = document.getElementById('chat-pane-' + pid);
                    pane?.scrollIntoView({block:'nearest', inline:'nearest'});
                    pane?.animate([{outline:'2px solid var(--hh-accent)'},{outline:'2px solid transparent'}], 1300);
                  });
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
                onOpenLinkInBuiltinBrowser={handleOpenLinkInBuiltinBrowser}
                onDismissUnboundBanner={() => void updatePartialConfig({ hideUnboundProjectBanner: true })}
                onInspectTrace={handleInspectTrace}
                onOpenWorkspaceFile={handleOpenWorkspaceFile}
                onToast={showToast}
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

            {config && store && centerView === 'ensemble' && (panes.length >= 2 || ensembleSpaceMode) && (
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
                  spaceMode={ensembleSpaceMode}
                  spaceExternalCount={
                    spaceSnapshot?.members.filter((m) => m.kind === 'mcp').length ?? 0
                  }
                  focusedPaneId={
                    focusedEnsemblePaneId && panes.some((p) => p.id === focusedEnsemblePaneId)
                      ? focusedEnsemblePaneId
                      : (panes.find((p) => p.role === 'orchestrator')?.id ?? panes[0]?.id ?? null)
                  }
                  onSetViewMode={(mode) => {
                    if (mode === 'space') {
                      setEnsembleSpaceMode(true);
                      setEnsembleFocusMode(false);
                    } else if (mode === 'focus') {
                      setEnsembleSpaceMode(false);
                      setEnsembleFocusMode(true);
                      if (!focusedEnsemblePaneId || !panes.some((p) => p.id === focusedEnsemblePaneId)) {
                        setFocusedEnsemblePaneId(
                          panes.find((p) => p.role === 'orchestrator')?.id ?? panes[0]?.id ?? null
                        );
                      }
                    } else {
                      setEnsembleSpaceMode(false);
                      setEnsembleFocusMode(false);
                    }
                  }}
                  onSelectFocusPane={(paneId) => {
                    setFocusedEnsemblePaneId(paneId);
                    if (ensembleSpaceMode) {
                      setEnsembleSpaceMode(false);
                      setEnsembleFocusMode(true);
                    }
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
                {ensembleSpaceMode ? (
                  <EnsembleSpaceView
                    spaceId={activeConvId ?? 'default'}
                    title={activeConv?.title || '协奏空间'}
                    workspaceDir={contextProject?.path ?? config.workspaceDir ?? ''}
                    panes={panes}
                    config={config}
                    sharedBoard={sharedBoard}
                    snapshot={
                      spaceSnapshot?.spaceId === (activeConvId ?? 'default') ? spaceSnapshot : null
                    }
                    onSnapshotChange={setSpaceSnapshot}
                    onUpdateBoard={(content) => {
                      setSharedBoard(content);
                      void window.halfHarness.setSharedBoard(content, activeConvIdRef.current);
                      void persistCurrentConversation(panesRef.current, content);
                    }}
                    onAddPane={() => void addSplitPane()}
                    onFocusPane={(paneId) => {
                      setFocusedEnsemblePaneId(paneId);
                      setEnsembleSpaceMode(false);
                      setEnsembleFocusMode(true);
                    }}
                    onAbortPane={(paneId) => void window.halfHarness.abortPane(paneId)}
                    onOpenGitDiff={() => {
                      setRightTab('review');
                      setRightDrawerOpen(true);
                    }}
                    onToast={showToast}
                  />
                ) : (
                <>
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
                    onOpenLinkInBuiltinBrowser={handleOpenLinkInBuiltinBrowser}
                    onDismissUnboundBanner={() => void updatePartialConfig({ hideUnboundProjectBanner: true })}
                    onInspectTrace={handleInspectTrace}
                    onOpenWorkspaceFile={handleOpenWorkspaceFile}
                    onToast={showToast}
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
                          // A broadcast never interrupts the other seats.
                          queuePrompt(pid,promptText,undefined,undefined,config.queueBehavior === 'append' ? 'append' : 'queue');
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
                </>
                )}
              </div>
            )}
          </div>

          {config && (
            <ErrorBoundary areaName="右侧工作抽屉">
            <RightDrawer
              conversationId={activeConvId}
              isOpen={rightDrawerOpen}
              expandMode={config.rightDrawerExpandMode ?? 'outward'}
              onVisualOpenChange={setDrawerTitleOpen}
              onOutwardLockChange={handleOutwardLockChange}
              onInsetChange={setDrawerInset}
              onToggleExpandMode={() => {
                const nextMode =
                  (config.rightDrawerExpandMode ?? 'outward') === 'outward' ? 'inward' : 'outward';
                void updatePartialConfig({ rightDrawerExpandMode: nextMode });
                showToast(
                  nextMode === 'outward'
                    ? '右侧栏展开模式已切换为：向右外扩窗口'
                    : '右侧栏展开模式已切换为：向左挤占对话'
                );
              }}
              onOpenDrawer={() => setRightDrawerOpen(true)}
              onCloseDrawer={() => setRightDrawerOpen(false)}
              onAttachBrowserScreenshot={(dataUrl) => {
                const targetPane = panesRef.current[0];
                if (!targetPane) return;
                const key = getDraftKey(activeConvIdRef.current, targetPane);
                updateComposerDraft(key, (cur) => ({
                  ...cur,
                  images: [
                    ...cur.images,
                    {
                      id: 'img-' + crypto.randomUUID(),
                      name: `browser-${Date.now()}.png`,
                      mimeType: 'image/png',
                      dataUrl,
                      size: Math.round((dataUrl.length * 3) / 4)
                    }
                  ]
                }));
                showToast('已将网页截图添加到对话输入框');
              }}
              onSendBrowserRef={(text) => {
                const targetPane = panesRef.current[0];
                if (targetPane) {
                  pushDraftToPane(targetPane.id, text + '\n');
                  showToast('已将网页元素引用插入对话输入框');
                }
              }}
              activeTab={rightTab}
              onTabChange={setRightTab}
              focusedFile={focusedFile}
              focusedTurnId={focusedTurnId}
              reviewFocusNonce={reviewFocusNonce}
              sessionReviewTurns={sessionReviewTurns}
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
              onUpdateFound={handleUpdateFound}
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
            setEnsembleSpaceMode(false);
            void startFreshEnsembleConversation();
          }}
          onStartSpace={() => {
            setEnsembleLaunchOpen(false);
            setEnsembleSpaceMode(true);
            setEnsembleFocusMode(false);
            setSidebarOpen(false);
            if (panes.length < 2) {
              void startFreshEnsembleConversation();
            } else {
              setCenterView('ensemble');
            }
          }}
          onOpenPresets={() => {
            setEnsembleLaunchOpen(false);
            openPresets(true);
          }}
          onClose={() => setEnsembleLaunchOpen(false)}
        />
      )}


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

      {pwshPromptStatus && (
        <PwshPromptModal
          initialStatus={pwshPromptStatus}
          onDismissOnce={() => setPwshPromptStatus(null)}
          onDismissForever={() => {
            setPwshPromptStatus(null);
            void updatePartialConfig({ pwshPromptDismissed: true });
          }}
          onInstalled={() => {
            void updatePartialConfig({ pwshPromptDismissed: true });
            void window.halfHarness.restartTerminal().catch(() => {});
          }}
        />
      )}
    </div>
    </I18nProvider>
  );
};
