import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ArrowLeftFromLine,
  ArrowRightFromLine,
  ArrowRightLeft,
  AtSign,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Code2,
  ExternalLink,
  Eye,
  FileCode2,
  FileDiff,
  Folder,
  FolderOpen,
  FolderSearch,
  Globe,
  History,
  Maximize2,
  Minimize2,
  PauseCircle,
  PlayCircle,
  Plug,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Square,
  Terminal as TerminalIcon,
  Trash2,
  X
} from 'lucide-react';
import { useI18n } from '../i18n';
import { FileTypeIcon, splitDisplayPath } from './FileTypeIcon';
import { MarkdownRenderer } from './MarkdownRenderer';
import type {
  ArtifactItem,
  BackgroundProcessInfo,
  CollabBusMessage,
  EnsembleConfig,
  FileChangeItem,
  FileSnapshotItem,
  GitStatusSnapshot,
  McpStatusItem,
  PluginPanelDescriptor,
  ProjectContextSnapshot
} from '../types';
import { BrowserPanel } from './BrowserPanel';
import { DiffView } from './DiffView';
import { GitPanel } from './GitPanel';
import { PluginPanelFrame } from './PluginPanelFrame';

const TerminalView = React.lazy(() => import('./TerminalView').then(m => ({ default: m.TerminalView })));

export type RightDrawerTab =
  | 'review'
  | 'files'
  | 'terminal'
  | 'browser'
  | 'plugins'
  | 'collab'
  | 'undo'
  | 'mcp';

type DynamicTabKind = RightDrawerTab | 'newtab';

interface DynamicDrawerTab {
  id: string;
  kind: DynamicTabKind;
  title?: string;
  url?: string;
  favicon?: string;
  agentOwned?: boolean;
}

function getUrlOrigin(raw?: string): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    return parsed.origin && parsed.origin !== 'null' ? parsed.origin : null;
  } catch {
    return null;
  }
}

export interface TerminalChunk {
  id: number;
  text: string;
  stream: 'stdout' | 'stderr' | 'system';
}

interface FileTreeNode {
  name: string;
  path: string;
  isDir: boolean;
  children: FileTreeNode[];
  fileCount: number;
}

function buildFileTree(paths: string[]): FileTreeNode[] {
  const root: FileTreeNode = { name: '', path: '', isDir: true, children: [], fileCount: 0 };
  for (const rawPath of paths) {
    const segs = rawPath.replace(/\\/g, '/').split('/').filter(Boolean);
    let cur = root;
    let acc = '';
    for (let i = 0; i < segs.length; i++) {
      const seg = segs[i];
      acc = acc ? `${acc}/${seg}` : seg;
      const isDir = i < segs.length - 1;
      let child = cur.children.find((c) => c.name === seg && c.isDir === isDir);
      if (!child) {
        child = { name: seg, path: acc, isDir, children: [], fileCount: 0 };
        cur.children.push(child);
      }
      if (!isDir) {
        // increment ancestor file counts
        let p = root;
        for (let j = 0; j < segs.length - 1; j++) {
          const next = p.children.find((c) => c.name === segs[j] && c.isDir);
          if (next) {
            next.fileCount++;
            p = next;
          }
        }
      }
      cur = child;
    }
  }
  const sortTree = (nodes: FileTreeNode[]) => {
    nodes.sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    for (const n of nodes) if (n.isDir) sortTree(n.children);
  };
  sortTree(root.children);
  return root.children;
}

function stripAnsi(str: string): string {
  // Strip ANSI CSI/OSC escape codes cleanly for readable monospaced terminal output
  return str.replace(/\x1B\[[0-9;]*[A-Za-z]|\x1B\][^\x07]*\x07/g, '');
}

export interface SessionReviewTurn {
  turnId: string;
  turnIndex: number;
  prompt: string;
  files: FileChangeItem[];
}

export const RightDrawer: React.FC<{
  conversationId?: string | null;
  isOpen?: boolean;
  expandMode?: 'outward' | 'inward';
  onVisualOpenChange?: (open: boolean) => void;
  onOutwardLockChange?: (locked: boolean, viewport?: number) => void;
  onInsetChange?: (inset: number) => void;
  onToggleExpandMode?: () => void;
  onOpenDrawer?: () => void;
  onCloseDrawer?: () => void;
  onAttachBrowserScreenshot?: (dataUrl: string, caption: string) => void;
  onSendBrowserRef?: (text: string) => void;
  activeTab: RightDrawerTab;
  onTabChange: (tab: RightDrawerTab) => void;
  focusedFile: FileChangeItem | null;
  focusedTurnId?: string | null;
  reviewFocusNonce?: number;
  sessionReviewTurns?: SessionReviewTurn[];
  externalPreviewFile?: { relPath: string; nonce: number } | null;
  artifacts: ArtifactItem[];
  workspaceFiles: string[];
  projectContext: ProjectContextSnapshot;
  gitStatus: GitStatusSnapshot;
  terminalLogs: TerminalChunk[];
  terminalStatus: { running: boolean; cwd: string; mode?: 'pty' | 'pipe' };
  backgroundProcesses: BackgroundProcessInfo[];
  pluginPanels: PluginPanelDescriptor[];
  activePluginPanelId: string | null;
  onSelectPluginPanel: (id: string) => void;
  themeNonce: string;
  onPluginSendToChat: (text: string) => void;
  browserUrl: string;
  onBrowserUrlChange: (url: string) => void;
  onOpenBrowserSettings: () => void;
  busMessages: CollabBusMessage[];
  sharedBoard: string;
  ensembleConfig: EnsembleConfig;
  snapshots: FileSnapshotItem[];
  mcpStatus: McpStatusItem[];
  onSelectArtifact: (art: ArtifactItem) => void;
  onInsertFileRef: (relPath: string) => void;
  onSaveProjectMemory: (content: string) => Promise<void>;
  onRefreshGit: () => Promise<void>;
  onCreateWorktree: (branchName: string) => Promise<void>;
  onRemoveWorktree: (wtPath: string) => Promise<void>;
  onToast: (msg: string) => void;
  onClearTerminal: () => void;
  onUpdateBoard: (content: string) => void;
  onUpdateEnsemble: (patch: Partial<EnsembleConfig>) => void;
  onUndoSnapshot: (snapshotId?: string) => void;
  onReconnectMcp: () => void;
}> = ({
  conversationId,
  isOpen = true,
  expandMode = 'outward',
  onVisualOpenChange,
  onOutwardLockChange,
  onInsetChange,
  onToggleExpandMode,
  onOpenDrawer,
  onCloseDrawer,
  onAttachBrowserScreenshot,
  onSendBrowserRef,
  activeTab,
  onTabChange,
  focusedFile,
  focusedTurnId = null,
  reviewFocusNonce = 0,
  sessionReviewTurns = [],
  externalPreviewFile,
  artifacts,
  workspaceFiles,
  projectContext,
  gitStatus,
  terminalLogs,
  terminalStatus,
  backgroundProcesses,
  pluginPanels,
  activePluginPanelId,
  onSelectPluginPanel,
  themeNonce,
  onPluginSendToChat,
  browserUrl,
  onBrowserUrlChange,
  onOpenBrowserSettings,
  busMessages,
  sharedBoard,
  ensembleConfig,
  snapshots,
  mcpStatus,
  onSelectArtifact,
  onInsertFileRef,
  onSaveProjectMemory,
  onRefreshGit,
  onCreateWorktree,
  onRemoveWorktree,
  onToast,
  onClearTerminal,
  onUpdateBoard,
  onUpdateEnsemble,
  onUndoSnapshot,
  onReconnectMcp
}) => {
  const { t, locale } = useI18n();
  const [targets,setTargets] = useState<import('../types').WorktreeInfo[]>([]);
  useEffect(()=>{
    let active=true;
    setTargets([]);
    if(conversationId && isOpen && activeTab==='terminal')
      void window.halfHarness.workspaceAction(conversationId,{type:'list'}).then(res=>{
        if(active)setTargets(res.items);
      }).catch(e=>onToast(String(e)));
    return ()=>{active=false};
  },[conversationId,isOpen,activeTab]);
  const preferredWidth = useRef(440);
  const anchor = useRef<number | null>(null);
  const [width, setWidth] = useState(() => {
    try {
      const saved = Number(localStorage.getItem('hh:drawer-width'));
      if (saved >= 120 && saved <= 10000) preferredWidth.current = saved;
    } catch { /* storage unavailable */ }
    return preferredWidth.current;
  });
  const rememberWidth = (value: number) => {
    preferredWidth.current = Math.round(value);
    try { localStorage.setItem('hh:drawer-width', String(preferredWidth.current)); } catch { /* session only */ }
  };
  const [isResizing, setIsResizing] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);
  const [railDismissed, setRailDismissed] = useState(false);
  const [hoveredRailItem, setHoveredRailItem] = useState<{
    top: number;
    left: number;
    title: string;
    subtitle?: string;
    badge?: string;
  } | null>(null);
  const [launcherQuery, setLauncherQuery] = useState('');
  const [tabs, setTabs] = useState<DynamicDrawerTab[]>(() => [
    { id: 'newtab-1', kind: 'newtab' }
  ]);
  const [activeTabId, setActiveTabId] = useState<string>('newtab-1');
  const browserTabSeqRef = useRef(1);
  const newTabSeqRef = useRef(2);
  const nativeRequested = useRef(false);
  const prevContentTabCountRef = useRef(0);
  const prevActiveTabPropRef = useRef<RightDrawerTab>(activeTab);
  const prevBrowserUrlPropRef = useRef(browserUrl);

  const activeContentTabs = useMemo(
    () => tabs.filter((t) => t.kind !== 'newtab'),
    [tabs]
  );
  const runningBgCount = useMemo(
    () => backgroundProcesses.filter((p) => p.status === 'running').length,
    [backgroundProcesses]
  );
  const hasActiveContent = activeContentTabs.length > 0 || runningBgCount > 0;

  useEffect(() => {
    if (isOpen) {
      setRailDismissed(false);
      setHoveredRailItem(null);
    }
  }, [isOpen]);

  useEffect(() => {
    if (activeContentTabs.length > prevContentTabCountRef.current) {
      setRailDismissed(false);
    }
    prevContentTabCountRef.current = activeContentTabs.length;
  }, [activeContentTabs.length]);

  const SLIM_RAIL_WIDTH = 48;
  const SLIM_RAIL_TOTAL = SLIM_RAIL_WIDTH + 8;
  const railNativeHeldRef = useRef(false);
  const [winMaximized, setWinMaximized] = useState(false);

  useEffect(() => {
    void window.halfHarness.isWindowMaximized().then(setWinMaximized).catch(() => undefined);
    return window.halfHarness.onWindowMaximizedChange(setWinMaximized);
  }, []);

  const moving = useRef(false);
  useLayoutEffect(() => () => {
    if (moving.current) onOutwardLockChange?.(false);
    moving.current = false;
  }, [onOutwardLockChange]);
  const [isOutwardWindowResize, setNativeLayout] = useState(false);
  const [effectiveOpen, setVisualOpen] = useState(false);
  const showSlimRail = !effectiveOpen && hasActiveContent && !railDismissed;
  // Account for the workspace gap only while a drawer or docked rail occupies it.
  const inset = effectiveOpen ? width + 8 : showSlimRail ? SLIM_RAIL_WIDTH + 8 : 0;
  useLayoutEffect(() => { onInsetChange?.(inset); }, [inset, onInsetChange]);

  useLayoutEffect(() => {
    onVisualOpenChange?.(effectiveOpen);
  }, [effectiveOpen, onVisualOpenChange]);

  // Anchor the divider to its distance from the left. The outer edge absorbs
  // viewport changes until the 120px minimum is reached.
  useLayoutEffect(() => {
    if (!isOpen || !effectiveOpen || !isOutwardWindowResize || winMaximized || isMaximized) return;
    const sync = () => {
      if (!moving.current && anchor.current !== null) setWidth(Math.max(120, window.innerWidth - anchor.current));
    };
    const unsubscribe = window.halfHarness.onDrawerWidthCommitted?.((viewport) => {
      if (anchor.current !== null) rememberWidth(Math.max(120, viewport - anchor.current));
    });
    window.addEventListener('resize', sync);
    return () => {
      window.removeEventListener('resize', sync);
      unsubscribe?.();
    };
  }, [isOpen, effectiveOpen, isOutwardWindowResize, winMaximized, isMaximized]);

  // Remember the actual mode for this open/close pair, even if the preference changes.
  useLayoutEffect(() => {
    if (!isOpen) setIsMaximized(false);
    const desired = preferredWidth.current;
    const inwardWidth = Math.min(desired, Math.max(320, Math.floor(window.innerWidth * 0.65)));
    const tryOutward = expandMode === 'outward' && !winMaximized;
    if (!nativeRequested.current && (!isOpen || !tryOutward)) {
      if (moving.current) onOutwardLockChange?.(false);
      moving.current = false;
      if (isOpen) setWidth(inwardWidth);
      anchor.current = null;
      setNativeLayout(false);
      setVisualOpen(isOpen);
      return;
    }
    const bridge = window.halfHarness;
    const railTotal = isOpen && showSlimRail ? SLIM_RAIL_TOTAL : 0;
    const willShowSlimRail = !isOpen && hasActiveContent && !railDismissed;
    const retainCss = willShowSlimRail ? SLIM_RAIL_TOTAL : 0;
    const delta = desired + 8 - railTotal;
    if (isOpen && !nativeRequested.current) anchor.current = window.innerWidth + 8 - railTotal;
    if (isOpen) railNativeHeldRef.current = false;
    nativeRequested.current = true;
    // A reversal must keep the original center width, even at a partial viewport.
    if (!moving.current) onOutwardLockChange?.(true, window.innerWidth - inset);
    let stale = false;
    let raf = 0;
    let timeout: number | undefined;
    moving.current = true;
    const unlock = () => { moving.current = false; onOutwardLockChange?.(false); };
    // Never strand the center pane if a native operation stops responding.
    timeout = window.setTimeout(() => {
      stale = true;
      unlock();
      setNativeLayout(false);
      setVisualOpen(isOpen);
    }, 1000);
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    void bridge.adjustRightDrawer(isOpen ? 'open' : 'close', delta, reduced, railTotal > 0 || willShowSlimRail, retainCss)
      .catch(() => ({ adjusted: false, addedCss: undefined, targetWidth: undefined, reveal: undefined }))
      .then(({ adjusted, addedCss, targetWidth, reveal }) => {
        if (stale) return;
        window.clearTimeout(timeout);
        nativeRequested.current = adjusted && isOpen;
        railNativeHeldRef.current = adjusted && !isOpen && retainCss > 0;
        if (isOpen && adjusted && targetWidth !== undefined && addedCss !== undefined) {
          anchor.current ??= Math.round(targetWidth - addedCss) + 8 - railTotal;
          setWidth(Math.max(120, Math.round(targetWidth) - anchor.current));
        } else {
          anchor.current = null;
          if (isOpen) setWidth(inwardWidth);
        }
        setNativeLayout(adjusted);
        setVisualOpen(isOpen);
        if (!adjusted) { unlock(); return; }
        // Paint the full drawer offscreen before moving the native right edge.
        // Keep both panes fixed until Chromium has reached the final viewport.
        const finish = () => {
          cancelAnimationFrame(raf);
          window.clearTimeout(timeout);
          unlock();
          if (isOpen && anchor.current !== null) {
            setWidth(Math.max(120, window.innerWidth - anchor.current));
          }
        };
        const measure = () => {
          raf = requestAnimationFrame(targetWidth === undefined || Math.abs(window.innerWidth - targetWidth) <= 1
            ? finish : measure);
        };
        timeout = window.setTimeout(finish, reveal === undefined ? 300 : 750);
        raf = requestAnimationFrame(() => {
          if (reveal !== undefined) bridge.drawerReady(reveal);
          measure();
        });
      });
    return () => {
      stale = true;
      cancelAnimationFrame(raf);
      window.clearTimeout(timeout);
    };
    // Width, rail and preferences are snapshots at the instant of the toggle.
  }, [isOpen]);

  const openNewTabLauncher = () => {
    const existing = tabs.find((t) => t.kind === 'newtab');
    if (existing) {
      setActiveTabId(existing.id);
      setLauncherQuery('');
      return;
    }
    const id = `newtab-${newTabSeqRef.current++}`;
    setTabs((prev) => [...prev, { id, kind: 'newtab' }]);
    setActiveTabId(id);
    setLauncherQuery('');
  };

  const openOrFocusKind = (
    kind: RightDrawerTab,
    opts?: { newBrowser?: boolean; url?: string; replaceTabId?: string; fromExternal?: boolean }
  ) => {
    if (kind === 'browser') {
      setTabs((prev) => {
        if (!opts?.newBrowser) {
          if (opts?.url) {
            const sameUrl = prev.find((t) => t.kind === 'browser' && t.url === opts.url);
            if (sameUrl) {
              setActiveTabId(sameUrl.id);
              return prev;
            }
            const emptyBrowser = prev.find((t) => t.kind === 'browser' && !t.url);
            if (emptyBrowser) {
              setActiveTabId(emptyBrowser.id);
              return prev.map((t) =>
                t.id === emptyBrowser.id
                  ? { ...t, url: opts.url, agentOwned: opts.fromExternal ? true : t.agentOwned }
                  : t
              );
            }
            const targetOrigin = getUrlOrigin(opts.url);
            if (targetOrigin) {
              const sameOrigin = prev.find(
                (t) => t.kind === 'browser' && getUrlOrigin(t.url) === targetOrigin
              );
              if (sameOrigin) {
                setActiveTabId(sameOrigin.id);
                return prev.map((t) =>
                  t.id === sameOrigin.id
                    ? { ...t, url: opts.url, agentOwned: opts.fromExternal ? true : t.agentOwned }
                    : t
                );
              }
            }
            if (opts.fromExternal) {
              const agentTab = [...prev].reverse().find((t) => t.kind === 'browser' && t.agentOwned);
              if (agentTab) {
                setActiveTabId(agentTab.id);
                return prev.map((t) => (t.id === agentTab.id ? { ...t, url: opts.url } : t));
              }
            }
          } else {
            const existing = prev.find((t) => t.kind === 'browser');
            if (existing) {
              setActiveTabId(existing.id);
              return prev;
            }
          }
        }
        const id = `browser-${browserTabSeqRef.current++}`;
        const created: DynamicDrawerTab = {
          id,
          kind: 'browser',
          url: opts?.url ?? '',
          agentOwned: opts?.fromExternal ? true : undefined
        };
        setActiveTabId(id);
        if (opts?.replaceTabId) {
          return prev.map((t) => (t.id === opts.replaceTabId ? created : t));
        }
        return [...prev, created];
      });
      onTabChange('browser');
      return;
    }
    setTabs((prev) => {
      const existing = prev.find((t) => t.kind === kind);
      if (existing) {
        setActiveTabId(existing.id);
        return opts?.replaceTabId
          ? prev.filter((t) => t.id !== opts.replaceTabId)
          : prev;
      }
      setActiveTabId(kind);
      if (opts?.replaceTabId) {
        return prev.map((t) => (t.id === opts.replaceTabId ? { id: kind, kind } : t));
      }
      return [...prev, { id: kind, kind }];
    });
    onTabChange(kind);
  };

  // Sync external activeTab changes (from TopTitleBar, shortcuts, Agent events, etc.)
  useEffect(() => {
    if (activeTab === prevActiveTabPropRef.current) return;
    prevActiveTabPropRef.current = activeTab;
    const current = tabs.find((t) => t.id === activeTabId);
    if (current?.kind === activeTab) return;
    openOrFocusKind(activeTab, activeTab === 'browser' && browserUrl ? { url: browserUrl } : undefined);
  }, [activeTab]);

  // Sync external browserUrl changes (Agent browser_open or link click in chat)
  useEffect(() => {
    if (!browserUrl || browserUrl === prevBrowserUrlPropRef.current) return;
    prevBrowserUrlPropRef.current = browserUrl;
    const current = tabs.find((t) => t.id === activeTabId);
    if (current?.kind === 'browser' && current.url === browserUrl) return;
    openOrFocusKind('browser', {
      url: browserUrl,
      fromExternal: true,
      replaceTabId: current?.kind === 'newtab' ? current.id : undefined
    });
  }, [browserUrl]);

  // Also jump to review / files when external preview or focusedFile arrives
  useEffect(() => {
    if (!externalPreviewFile?.relPath) return;
    const current = tabs.find((t) => t.id === activeTabId);
    openOrFocusKind('files', {
      replaceTabId: current?.kind === 'newtab' ? current.id : undefined
    });
  }, [externalPreviewFile?.nonce]);

  useEffect(() => {
    if (!focusedFile && !reviewFocusNonce) return;
    const current = tabs.find((t) => t.id === activeTabId);
    openOrFocusKind('review', {
      replaceTabId: current?.kind === 'newtab' ? current.id : undefined
    });
    setReviewSubTab('session');
    if (focusedTurnId) {
      setSelectedReviewTurnId(focusedTurnId);
    } else if (focusedFile) {
      // Search from newest turn backward so the latest edit of that file is selected
      const matched = [...sessionReviewTurns]
        .reverse()
        .find((turn) =>
          turn.files.some((f) => f.filePath === focusedFile.filePath || f.relPath === focusedFile.relPath)
        );
      setSelectedReviewTurnId(matched ? matched.turnId : 'all');
    }
    if (focusedFile) {
      const targetKey = focusedFile.filePath || focusedFile.relPath;
      const targetTurn = focusedTurnId
        ? sessionReviewTurns.find((t) => t.turnId === focusedTurnId)
        : null;
      // When clicking a specific file in a multi-file turn, collapse sibling files so focus stays crisp
      if (targetTurn && targetTurn.files.length > 1) {
        const collapsed = new Set<string>();
        for (const f of targetTurn.files) {
          const k = f.filePath || f.relPath;
          if (k !== targetKey) collapsed.add(k);
        }
        setCollapsedDiffKeys(collapsed);
      } else {
        setCollapsedDiffKeys(new Set());
      }
    }
  }, [focusedFile?.filePath, focusedTurnId, reviewFocusNonce]);

  const closeTab = (id: string) => {
    const idx = tabs.findIndex((t) => t.id === id);
    if (idx < 0) return;
    const next = tabs.filter((t) => t.id !== id);
    if (next.length === 0) {
      const freshId = `newtab-${newTabSeqRef.current++}`;
      setTabs([{ id: freshId, kind: 'newtab' }]);
      setActiveTabId(freshId);
      onCloseDrawer?.();
      return;
    }
    setTabs(next);
    if (activeTabId === id) {
      const fallback = next[Math.min(idx, next.length - 1)];
      setActiveTabId(fallback.id);
      if (fallback.kind !== 'newtab') onTabChange(fallback.kind);
    }
  };

  const tabKindLabel = (kind: DynamicTabKind) => {
    switch (kind) {
      case 'newtab': return '新标签页';
      case 'review': return t('drawer.review');
      case 'files': return t('drawer.files');
      case 'terminal': return t('drawer.terminal');
      case 'browser': return t('drawer.browser');
      case 'plugins': return `扩展 (${pluginPanels.length})`;
      case 'collab': return t('drawer.collab');
      case 'undo': return t('drawer.undo');
      case 'mcp': return t('drawer.mcp');
    }
  };

  const tabKindIcon = (kind: DynamicTabKind) => {
    switch (kind) {
      case 'newtab': return Plus;
      case 'review': return FileDiff;
      case 'files': return FolderOpen;
      case 'terminal': return TerminalIcon;
      case 'browser': return Globe;
      case 'plugins': return Sparkles;
      case 'collab': return ArrowRightLeft;
      case 'undo': return History;
      case 'mcp': return Plug;
    }
  };

  const browserTabs = useMemo(() => tabs.filter((t) => t.kind === 'browser'), [tabs]);
  const currentTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];
  const effectiveKind: DynamicTabKind = currentTab?.kind ?? 'newtab';
  const [reviewSubTab, setReviewSubTab] = useState<'session' | 'git'>('git');
  const [selectedReviewTurnId, setSelectedReviewTurnId] = useState<string>('all');
  const [turnMenuOpen, setTurnMenuOpen] = useState(false);
  const turnMenuRef = useRef<HTMLDivElement | null>(null);
  const [collapsedDiffKeys, setCollapsedDiffKeys] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!turnMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (turnMenuRef.current && !turnMenuRef.current.contains(e.target as Node)) {
        setTurnMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [turnMenuOpen]);

  const sessionChangeCount = useMemo(() => {
    const turnCount = sessionReviewTurns.reduce((sum, turn) => sum + turn.files.length, 0);
    return Math.max(turnCount, artifacts.length, focusedFile ? 1 : 0);
  }, [sessionReviewTurns, artifacts.length, focusedFile]);

  // Reset selected turn if it no longer exists in the active conversation
  useEffect(() => {
    if (selectedReviewTurnId !== 'all' && !sessionReviewTurns.some((t) => t.turnId === selectedReviewTurnId)) {
      setSelectedReviewTurnId('all');
    }
  }, [sessionReviewTurns, selectedReviewTurnId]);

  // Auto-prefer session changes in Review tab when not a Git repo or Git has 0 changes
  useEffect(() => {
    if ((!gitStatus.isRepo || gitStatus.files.length === 0) && sessionChangeCount > 0) {
      setReviewSubTab('session');
    }
  }, [gitStatus.isRepo, gitStatus.files.length, sessionChangeCount]);
  const [fileFilter, setFileFilter] = useState('');
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(new Set());
  const [previewPath, setPreviewPath] = useState<string | null>(null);
  const [previewContent, setPreviewContent] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewMode, setPreviewMode] = useState<'rendered' | 'source'>('rendered');
  const [previewFullHeight, setPreviewFullHeight] = useState(false);

  const [memoryOpen, setMemoryOpen] = useState(false);
  const [memoryDraft, setMemoryDraft] = useState(projectContext.memoryContent);
  const [memorySaved, setMemorySaved] = useState(false);

  const [termClearNonce, setTermClearNonce] = useState(0);
  const [expandedProcId, setExpandedProcId] = useState<string | null>(null);
  const [expandedProcOutput, setExpandedProcOutput] = useState<string>('');

  const inspectBackgroundProcess = async (id: string) => {
    if (expandedProcId === id) {
      setExpandedProcId(null);
      return;
    }
    setExpandedProcId(id);
    setExpandedProcOutput('读取日志中…');
    const res = await window.halfHarness.readBackgroundProcessOutput(id, 4000).catch(() => null);
    setExpandedProcOutput(res?.ok ? (res.output || '(暂无输出)') : (res?.error ?? '读取失败'));
  };

  useEffect(() => {
    setMemoryDraft(projectContext.memoryContent);
  }, [projectContext.memoryContent]);

  useEffect(() => {
    if (isOpen && effectiveKind === 'terminal') {
      void window.halfHarness.ensureTerminal();
    }
  }, [isOpen, effectiveKind]);

  useEffect(() => {
    if (externalPreviewFile?.relPath) {
      setPreviewFullHeight(true);
      void openFilePreview(externalPreviewFile.relPath);
    }
  }, [externalPreviewFile?.nonce]);

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    setIsResizing(true);
    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    const startX = e.clientX;
    const startW = width;
    let last = startW;
    const maxW = Math.max(startW, Math.floor(window.innerWidth * 0.65));
    const onMove = (ev: MouseEvent) => {
      const next = Math.min(maxW, Math.max(120, startW + (startX - ev.clientX)));
      last = next;
      if (anchor.current !== null) anchor.current = window.innerWidth - next;
      setWidth(next);
    };
    const onUp = () => {
      if (last !== startW) rememberWidth(last);
      setIsResizing(false);
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('blur', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    window.addEventListener('blur', onUp);
  };

  const filteredFiles = useMemo(() => {
    const q = fileFilter.trim().toLowerCase();
    return workspaceFiles.filter((f) => (q ? f.toLowerCase().includes(q) : true)).slice(0, 600);
  }, [workspaceFiles, fileFilter]);

  const fileTree = useMemo(() => buildFileTree(filteredFiles), [filteredFiles]);

  const toggleDir = (dirPath: string) => {
    setExpandedDirs((prev) => {
      const next = new Set(prev);
      if (next.has(dirPath)) next.delete(dirPath);
      else next.add(dirPath);
      return next;
    });
  };

  const renderTreeNodes = (nodes: FileTreeNode[], depth = 0): React.ReactNode => {
    const forceExpand = fileFilter.trim().length > 0;
    return nodes.map((node) => {
      if (node.isDir) {
        const isOpen = forceExpand || expandedDirs.has(node.path) || depth === 0 && nodes.length <= 4;
        return (
          <div key={`dir:${node.path}`}>
            <button
              type="button"
              onClick={() => toggleDir(node.path)}
              className="flex w-full items-center gap-1.5 rounded-lg py-1 pr-2 text-left transition hover:bg-black/5 dark:hover:bg-white/5"
              style={{ paddingLeft: 6 + depth * 14 }}
            >
              {isOpen ? (
                <ChevronDown className="h-3 w-3 shrink-0 opacity-60" />
              ) : (
                <ChevronRight className="h-3 w-3 shrink-0 opacity-60" />
              )}
              {isOpen ? (
                <FolderOpen className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--hh-amber)' }} />
              ) : (
                <Folder className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--hh-amber)' }} />
              )}
              <span className="truncate text-[11.5px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                {node.name}
              </span>
              <span className="hh-code-font ml-auto shrink-0 text-[10px]" style={{ color: 'var(--hh-fg-subtle)' }}>
                {node.fileCount}
              </span>
            </button>
            {isOpen && renderTreeNodes(node.children, depth + 1)}
          </div>
        );
      }

      return (
        <div
          key={`file:${node.path}`}
          className="group flex items-center justify-between gap-1 rounded-lg py-1 pr-1.5 transition"
          style={{
            paddingLeft: 20 + depth * 14,
            backgroundColor: previewPath === node.path ? 'var(--hh-selected)' : 'transparent'
          }}
          onMouseEnter={(e) => {
            if (previewPath !== node.path) e.currentTarget.style.backgroundColor = 'var(--hh-muted)';
          }}
          onMouseLeave={(e) => {
            if (previewPath !== node.path) e.currentTarget.style.backgroundColor = 'transparent';
          }}
        >
          <button
            type="button"
            onClick={() => void openFilePreview(node.path)}
            className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
            title={node.path}
          >
            <FileCode2 className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--hh-accent)' }} />
            <span className="hh-code-font truncate text-[11.5px]" style={{ color: 'var(--hh-fg)' }}>
              {node.name}
            </span>
          </button>
          <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition group-hover:opacity-100">
            <button
              type="button"
              title="在资源管理器中定位"
              onClick={() => void window.halfHarness.revealInExplorer(node.path)}
              className="rounded-md p-1"
              style={{ color: 'var(--hh-fg-muted)' }}
            >
              <FolderSearch className="h-3 w-3" />
            </button>
            <button
              type="button"
              title="用默认应用打开"
              onClick={() => void window.halfHarness.openFileWithDefaultApp(node.path)}
              className="rounded-md p-1"
              style={{ color: 'var(--hh-fg-muted)' }}
            >
              <ExternalLink className="h-3 w-3" />
            </button>
            <button
              type="button"
              title="引用此文件到输入框 (@file)"
              onClick={() => onInsertFileRef(node.path)}
              className="rounded-md p-1"
              style={{ color: 'var(--hh-accent)' }}
            >
              <AtSign className="h-3 w-3" />
            </button>
          </div>
        </div>
      );
    });
  };

  const openFilePreview = async (relPath: string) => {
    setPreviewPath(relPath);
    setPreviewMode('rendered');
    setPreviewError(null);
    setPreviewContent(null);
    const res = await window.halfHarness.readWorkspaceFile(relPath);
    if (res.ok) setPreviewContent(res.content ?? '');
    else setPreviewError(res.error ?? '读取失败');
  };

  const drawerPixelWidth = isMaximized
    ? Math.max(width, typeof window !== 'undefined' ? window.innerWidth - 32 : 1100)
    : width;
  const sessionReviewFileCount = useMemo(() => {
    const seen = new Set<string>();
    for (const turn of sessionReviewTurns) {
      for (const f of turn.files) {
        if (f.filePath) seen.add(f.filePath);
      }
    }
    return seen.size;
  }, [sessionReviewTurns]);
  const reviewCount =
    (gitStatus.isRepo ? gitStatus.files.length : 0) +
    Math.max(artifacts.length, sessionReviewFileCount);

  const tabKindShortLabel = (kind: DynamicTabKind): string => {
    const zh = locale.startsWith('zh');
    switch (kind) {
      case 'browser': return zh ? '网页' : 'Web';
      case 'review': return zh ? '审查' : 'Diff';
      case 'files': return zh ? '文件' : 'Files';
      case 'terminal': return zh ? '终端' : 'Term';
      case 'plugins': return zh ? '插件' : 'Ext';
      case 'collab': return zh ? '协作' : 'Bus';
      case 'undo': return zh ? '撤销' : 'Undo';
      case 'mcp': return 'MCP';
      default: return zh ? '面板' : 'Tab';
    }
  };

  const handleDismissSlimRail = () => {
    setHoveredRailItem(null);
    if (!railNativeHeldRef.current) {
      setRailDismissed(true);
      return;
    }
    railNativeHeldRef.current = false;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!moving.current) onOutwardLockChange?.(true, window.innerWidth - SLIM_RAIL_TOTAL);
    moving.current = true;
    void window.halfHarness
      .adjustRightDrawer('close', 0, reduced, false, 0)
      .catch(() => ({ adjusted: false }))
      .finally(() => {
        setRailDismissed(true);
        setNativeLayout(false);
        moving.current = false;
        onOutwardLockChange?.(false);
      });
  };

  const getRailSummary = (tab: DynamicDrawerTab): { title: string; subtitle?: string; badge?: string } => {
    if (tab.kind === 'browser') {
      let host = '';
      if (tab.url) {
        try {
          host = new URL(tab.url).host;
        } catch {
          host = tab.url;
        }
      }
      return {
        title: tab.title || host || t('drawer.browser'),
        subtitle: tab.url || '内置网页预览'
      };
    }
    if (tab.kind === 'review') {
      return {
        title: t('drawer.review'),
        subtitle: reviewCount > 0 ? `${reviewCount} 项变更待查看` : '工作区与会话变更',
        badge: reviewCount > 0 ? String(reviewCount) : undefined
      };
    }
    if (tab.kind === 'files') {
      return {
        title: t('drawer.files'),
        subtitle: previewPath || `${workspaceFiles.length} 个工作区文件`
      };
    }
    if (tab.kind === 'terminal') {
      return {
        title: t('drawer.terminal'),
        subtitle:
          runningBgCount > 0
            ? `${runningBgCount} 个后台任务运行中`
            : terminalStatus.running
              ? `运行中 · ${terminalStatus.cwd || '终端'}`
              : '交互式终端',
        badge: runningBgCount > 0 ? String(runningBgCount) : undefined
      };
    }
    if (tab.kind === 'mcp') {
      const connected = mcpStatus.filter((m) => m.connected).length;
      return {
        title: 'MCP 工具',
        subtitle: `${connected}/${mcpStatus.length} 已连接`
      };
    }
    return { title: tabKindLabel(tab.kind) };
  };

  const narrow = drawerPixelWidth < 240;
  const compact = drawerPixelWidth < 360;
  const containerVisible = effectiveOpen || showSlimRail;

  return (
    <>
      {isMaximized && effectiveOpen && (
        <div
          className="fixed inset-x-0 bottom-0 top-[40px] z-[899]"
          style={{ background: 'var(--hh-shell-bg)' }}
          aria-hidden="true"
        />
      )}
      {hoveredRailItem &&
        showSlimRail &&
        createPortal(
          <div
            className="hh-popover-surface pointer-events-none fixed z-[950] w-56 rounded-xl px-3 py-2 text-[12px]"
            style={{
              top: hoveredRailItem.top,
              left: hoveredRailItem.left,
              transform: 'translate(-100%, -50%)'
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="truncate font-semibold" style={{ color: 'var(--hh-fg)' }}>
                {hoveredRailItem.title}
              </span>
              {hoveredRailItem.badge && (
                <span
                  className="hh-code-font shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold"
                  style={{ backgroundColor: 'var(--hh-accent-soft)', color: 'var(--hh-accent)' }}
                >
                  {hoveredRailItem.badge}
                </span>
              )}
            </div>
            {hoveredRailItem.subtitle && (
              <div
                className="mt-0.5 truncate text-[11px]"
                style={{ color: 'var(--hh-fg-muted)' }}
              >
                {hoveredRailItem.subtitle}
              </div>
            )}
          </div>,
          document.body
        )}
      {isResizing &&
        createPortal(
          <div
            className="fixed inset-0 z-[9999] cursor-col-resize select-none"
            style={{ background: 'transparent' }}
          />,
          document.body
        )}

      {/* Independent Collapsed Slim Rail Dock (direct sibling of center pane — never clipped or interfered with by <aside>/<webview>) */}
      {showSlimRail && (
        <div
          data-hh-slim-rail="true"
          className="hh-sheet-surface relative z-20 flex h-full w-[48px] shrink-0 flex-col items-center gap-1.5 rounded-[14px] py-2"
          style={{ backgroundColor: 'var(--hh-sheet)' }}
          onMouseLeave={() => setHoveredRailItem(null)}
        >
          <button
            type="button"
            title="展开右侧工作台"
            onClick={() => {
              setHoveredRailItem(null);
              onOpenDrawer?.();
            }}
            className="flex h-7 w-7 items-center justify-center rounded-lg transition"
            style={{ color: 'var(--hh-fg-muted)' }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = 'var(--hh-muted)';
              e.currentTarget.style.color = 'var(--hh-fg)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = 'transparent';
              e.currentTarget.style.color = 'var(--hh-fg-muted)';
            }}
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          <div className="h-px w-6 shrink-0" style={{ backgroundColor: 'var(--hh-divider)' }} />

          <div className="flex min-h-0 flex-1 flex-col items-center gap-1.5 overflow-y-auto py-0.5">
            {activeContentTabs.slice(0, 6).map((tab) => {
              const Icon = tabKindIcon(tab.kind);
              const isAct = tab.id === activeTabId;
              const summary = getRailSummary(tab);
              const shortLabel = tabKindShortLabel(tab.kind);
              const showPulse =
                tab.kind === 'terminal' && (terminalStatus.running || runningBgCount > 0);
              const badgeNum =
                tab.kind === 'review' && reviewCount > 0
                  ? reviewCount
                  : tab.kind === 'terminal' && runningBgCount > 0
                    ? runningBgCount
                    : null;
              return (
                <button
                  key={`rail-${tab.id}`}
                  type="button"
                  onClick={() => {
                    setHoveredRailItem(null);
                    setActiveTabId(tab.id);
                    if (tab.kind !== 'newtab') onTabChange(tab.kind);
                    onOpenDrawer?.();
                  }}
                  onMouseEnter={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    setHoveredRailItem({
                      top: rect.top + rect.height / 2,
                      left: rect.left - 10,
                      ...summary
                    });
                  }}
                  onMouseLeave={() => setHoveredRailItem(null)}
                  className="relative flex w-[40px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 transition"
                  style={{
                    backgroundColor: isAct ? 'var(--hh-accent-soft)' : 'transparent',
                    color: isAct ? 'var(--hh-accent)' : 'var(--hh-fg-secondary)'
                  }}
                >
                  {tab.kind === 'browser' && tab.favicon ? (
                    <img src={tab.favicon} alt="" className="h-4 w-4 rounded-sm object-contain" />
                  ) : (
                    <Icon className="h-4 w-4" />
                  )}
                  <span className="max-w-[36px] truncate text-[9.5px] font-medium leading-none">
                    {shortLabel}
                  </span>
                  {showPulse && (
                    <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  )}
                  {badgeNum !== null && (
                    <span
                      className="hh-code-font absolute right-0.5 top-0.5 flex h-3.5 min-w-[14px] items-center justify-center rounded-full px-0.5 text-[9px] font-semibold"
                      style={{
                        backgroundColor: 'var(--hh-accent)',
                        color: 'var(--hh-accent-fg)'
                      }}
                    >
                      {badgeNum > 99 ? '99' : badgeNum}
                    </span>
                  )}
                </button>
              );
            })}
            {runningBgCount > 0 && !activeContentTabs.some((t) => t.kind === 'terminal') && (
              <button
                type="button"
                onClick={() => {
                  setHoveredRailItem(null);
                  onTabChange('terminal');
                  onOpenDrawer?.();
                }}
                onMouseEnter={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  setHoveredRailItem({
                    top: rect.top + rect.height / 2,
                    left: rect.left - 10,
                    title: t('drawer.terminal'),
                    subtitle: `${runningBgCount} 个后台任务运行中`,
                    badge: String(runningBgCount)
                  });
                }}
                onMouseLeave={() => setHoveredRailItem(null)}
                className="relative flex w-[40px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 transition"
                style={{ color: 'var(--hh-fg-secondary)' }}
              >
                <TerminalIcon className="h-4 w-4" />
                <span className="max-w-[36px] truncate text-[9.5px] font-medium leading-none">
                  {tabKindShortLabel('terminal')}
                </span>
                <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-emerald-500" />
              </button>
            )}
          </div>

          <button
            type="button"
            title="隐藏停靠条"
            onClick={handleDismissSlimRail}
            className="mt-auto flex h-6 w-6 items-center justify-center rounded-lg opacity-55 transition hover:opacity-100"
            style={{ color: 'var(--hh-fg-muted)' }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div
        className={`${
          isMaximized && effectiveOpen
            ? 'fixed inset-x-2 bottom-2 top-[44px] z-[900] flex'
            : `relative flex h-full shrink-0 ${effectiveOpen ? 'overflow-visible' : 'overflow-hidden'}`
        }`}
        aria-hidden={!effectiveOpen}
        style={
          isMaximized && effectiveOpen
            ? { opacity: 1, pointerEvents: 'auto' }
            : {
                width: effectiveOpen ? drawerPixelWidth : 0,
                opacity: effectiveOpen ? 1 : 0,
                marginLeft: effectiveOpen ? 0 : -8,
                visibility: effectiveOpen ? 'visible' : 'hidden',
                pointerEvents: effectiveOpen ? 'auto' : 'none',
                transition:
                  isResizing || isOutwardWindowResize
                    ? 'none'
                    : 'width 260ms cubic-bezier(0.16, 1, 0.3, 1), opacity 200ms ease, margin-left 260ms cubic-bezier(0.16, 1, 0.3, 1)'
              }
        }
      >

      {/* Gap-spanning Left-Edge Resize Handle (covers the entire 8px gap between chat pane and drawer) */}
      {isOpen && !isMaximized && (
        <div
          onMouseDown={startResize}
          title="拖拽调整右侧抽屉宽度"
          className="group absolute bottom-3 top-3 z-30 flex cursor-col-resize items-center justify-center"
          style={{ left: -10, width: 14 }}
        >
          <div
            className={`h-12 w-[3px] rounded-full transition-opacity ${
              isResizing ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
            }`}
            style={{ backgroundColor: 'var(--hh-accent)' }}
          />
        </div>
      )}

      <aside
        className={`hh-sheet-surface flex h-full flex-col overflow-hidden rounded-[14px] ${isMaximized ? 'w-full' : 'shrink-0'}`}
        style={
          isMaximized
            ? undefined
            : {
                width: drawerPixelWidth,
                opacity: effectiveOpen ? 1 : 0,
                transform: effectiveOpen || isOutwardWindowResize ? 'translateX(0)' : 'translateX(16px)',
                pointerEvents: effectiveOpen ? 'auto' : 'none',
                transition:
                  isResizing || isOutwardWindowResize
                    ? 'none'
                    : 'transform 260ms cubic-bezier(0.16, 1, 0.3, 1), opacity 180ms ease'
              }
        }
      >
        {/* Unified Dynamic Tab Bar (Antigravity / Codex style) */}
        <div
          className={narrow ? "flex shrink-0 flex-col-reverse items-stretch p-1 gap-1" : "flex shrink-0 items-center gap-1 px-2 py-1.5"}
          style={{ borderBottom: '1px solid var(--hh-divider)' }}
        >
          <div
            className="flex min-w-0 items-center gap-0.5 overflow-x-auto"
            style={{ flex: narrow ? undefined : 1, scrollbarWidth: 'none' }}
            onWheel={(e) => {
              if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                e.currentTarget.scrollLeft += e.deltaY;
              }
            }}
          >
            {tabs.map((tab) => {
              const Icon = tabKindIcon(tab.kind);
              const isAct = tab.id === activeTabId;
              const displayTitle =
                tab.kind === 'browser'
                  ? tab.title ||
                    (tab.url
                      ? (() => {
                          try {
                            return new URL(tab.url).hostname.replace(/^www\./, '');
                          } catch {
                            return tab.url;
                          }
                        })()
                      : t('drawer.browser'))
                  : tabKindLabel(tab.kind);
              return (
                <div
                  key={tab.id}
                  onClick={() => {
                    setActiveTabId(tab.id);
                    if (tab.kind !== 'newtab') onTabChange(tab.kind);
                  }}
                  title={tab.url || displayTitle}
                  className="group flex max-w-[136px] shrink-0 cursor-pointer items-center gap-1 rounded-full px-2 py-1 text-[11.5px] font-medium transition"
                  style={{
                    backgroundColor: isAct ? 'var(--hh-card)' : 'transparent',
                    color: isAct ? 'var(--hh-fg)' : 'var(--hh-fg-muted)',
                    border: isAct ? '1px solid var(--hh-border)' : '1px solid transparent',
                    boxShadow: isAct ? '0 1px 2px rgba(0,0,0,0.05)' : undefined
                  }}
                >
                  {tab.kind === 'browser' && tab.favicon ? (
                    <img
                      src={tab.favicon}
                      alt=""
                      className="h-3.5 w-3.5 shrink-0 rounded-sm object-contain"
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).style.display = 'none';
                      }}
                    />
                  ) : (
                    <Icon className="h-3.5 w-3.5 shrink-0 opacity-80" />
                  )}
                  {!narrow && <span className="truncate">{displayTitle}</span>}
                  <button
                    type="button"
                    aria-label="关闭标签"
                    onClick={(e) => {
                      e.stopPropagation();
                      closeTab(tab.id);
                    }}
                    className={`flex h-3.5 shrink-0 items-center justify-center overflow-hidden rounded-full transition-all hover:bg-black/10 dark:hover:bg-white/10 ${
                      isAct
                        ? 'w-3.5 opacity-65 hover:opacity-100'
                        : 'w-0 opacity-0 group-hover:w-3.5 group-hover:opacity-75'
                    }`}
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                </div>
              );
            })}
          </div>

          {/* Pinned New Tab Launcher Button (always visible outside scrollable tab strip) */}
          <button
            type="button"
            title="新标签页（搜索文件、打开网页或工具面板）"
            onClick={openNewTabLauncher}
            className="hh-btn-icon !h-6 !w-6 shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>

          {/* Right-aligned Window Controls: Expand Mode + Maximize + Close */}
          <div className="flex shrink-0 items-center justify-end gap-0.5 pl-1" style={{ borderLeft: '1px solid var(--hh-divider)' }}>
            {compact && !isMaximized && (
              <button type="button" className="hh-btn-icon !h-6 !w-6"
                title="扩至标准宽度（占用部分对话区）" aria-label="扩至标准宽度"
                onClick={() => {
                  if (anchor.current !== null) anchor.current = window.innerWidth - 440;
                  setWidth(440);
                  rememberWidth(440);
                }}>
                <Maximize2 className="h-3.5 w-3.5 rotate-45" />
              </button>
            )}
            {onToggleExpandMode && !isMaximized && (
              <button
                type="button"
                onClick={onToggleExpandMode}
                title={
                  expandMode === 'outward'
                    ? '展开模式：向右外扩窗口（点击切换为向左挤占对话）'
                    : '展开模式：向左挤占对话（点击切换为向右外扩窗口）'
                }
                className="hh-btn-icon !h-6 !w-6"
              >
                {expandMode === 'outward' ? (
                  <ArrowRightFromLine className="h-3.5 w-3.5" />
                ) : (
                  <ArrowLeftFromLine className="h-3.5 w-3.5" />
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsMaximized((v) => !v)}
              title={isMaximized ? '还原右侧栏' : '最大化右侧栏'}
              className="hh-btn-icon !h-6 !w-6"
            >
              {isMaximized ? (
                <Minimize2 className="h-3.5 w-3.5" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" />
              )}
            </button>
            {onCloseDrawer && (
              <button
                type="button"
                onClick={onCloseDrawer}
                title="收起右侧栏"
                className="hh-btn-icon !h-6 !w-6"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

      {/* New Tab Launcher (Antigravity + Codex inspired) */}
      {effectiveKind === 'newtab' && (() => {
        const q = launcherQuery.trim();
        const looksLikeUrl =
          /^https?:\/\//i.test(q) ||
          /^(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(q) ||
          (/^[^\s]+\.[a-z]{2,}(\/|$)/i.test(q) && !/\.(ts|tsx|js|jsx|json|md|css|py|cs|rs|go)$/i.test(q));
        const quickFiles = q && !looksLikeUrl
          ? workspaceFiles.filter((f) => f.toLowerCase().includes(q.toLowerCase())).slice(0, 6)
          : [];
        const reviewBadge = (gitStatus.isRepo ? gitStatus.files.length : 0) + artifacts.length;
        const connectedMcp = mcpStatus.filter((m) => m.connected).length;
        const replaceId = currentTab?.id;

        const handleLauncherSubmit = (e: React.FormEvent) => {
          e.preventDefault();
          if (!q) return;
          if (looksLikeUrl) {
            const normalized = /^https?:\/\//i.test(q)
              ? q
              : /^(localhost|127\.0\.0\.1)/i.test(q)
                ? `http://${q}`
                : `https://${q}`;
            setLauncherQuery('');
            openOrFocusKind('browser', { url: normalized, replaceTabId: replaceId });
            return;
          }
          if (quickFiles.length > 0) {
            const picked = quickFiles[0];
            setLauncherQuery('');
            openOrFocusKind('files', { replaceTabId: replaceId });
            void openFilePreview(picked);
            return;
          }
          // Fallback: open in browser as search or URL
          const fallbackUrl = `https://www.google.com/search?q=${encodeURIComponent(q)}`;
          setLauncherQuery('');
          openOrFocusKind('browser', { url: fallbackUrl, replaceTabId: replaceId });
        };

        return (
          <div className={narrow ? "flex min-h-0 flex-1 flex-col overflow-y-auto p-2" : "flex min-h-0 flex-1 flex-col overflow-y-auto px-5 py-6"}>
            {/* Omni Search / URL Input */}
            <form onSubmit={handleLauncherSubmit} className="relative">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 opacity-55"
                style={{ color: 'var(--hh-fg-muted)' }}
              />
              <input
                autoFocus
                value={launcherQuery}
                onChange={(e) => setLauncherQuery(e.target.value)}
                aria-label="搜索项目文件或输入网址"
                placeholder={narrow ? "搜索" : compact ? "搜索文件或网址" : "搜索项目文件或输入网址 URL…"}
                className="w-full rounded-full py-2.5 pl-10 pr-4 text-[13px] outline-none transition"
                style={{
                  backgroundColor: 'var(--hh-well)',
                  border: '1px solid var(--hh-border)',
                  color: 'var(--hh-fg)'
                }}
              />
            </form>

            {/* Live File Search Matches */}
            {quickFiles.length > 0 && (
              <div
                className="mt-2 space-y-0.5 rounded-2xl p-1.5"
                style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
              >
                {quickFiles.map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => {
                      setLauncherQuery('');
                      openOrFocusKind('files', { replaceTabId: replaceId });
                      void openFilePreview(f);
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-[12px] transition hover:bg-black/5 dark:hover:bg-white/10"
                    style={{ color: 'var(--hh-fg)' }}
                  >
                    <FileCode2 className="h-3.5 w-3.5 shrink-0 opacity-65" />
                    <span className="hh-code-font truncate">{f}</span>
                  </button>
                ))}
              </div>
            )}

            {/* 2x2 Primary Workspace Cards */}
            <div className="mt-6">
              <div className="mb-2.5 text-[11.5px] font-medium" style={{ color: 'var(--hh-fg-subtle)' }}>
                打开工作面板
              </div>
              <div className={compact ? "grid grid-cols-1 gap-2" : "grid grid-cols-2 gap-2.5"}>
                {[
                  {
                    kind: 'browser' as const,
                    icon: Globe,
                    title: t('drawer.browser'),
                    sub: '网页预览与多标签',
                    badge: browserTabs.length > 0 ? String(browserTabs.length) : undefined
                  },
                  {
                    kind: 'review' as const,
                    icon: FileDiff,
                    title: t('drawer.review'),
                    sub: 'Git Diff 与会话变更',
                    badge: reviewBadge > 0 ? String(reviewBadge) : undefined
                  },
                  {
                    kind: 'files' as const,
                    icon: FolderOpen,
                    title: t('drawer.files'),
                    sub: workspaceFiles.length > 0 ? `${workspaceFiles.length} 个文件` : '浏览项目目录',
                    badge: undefined
                  },
                  {
                    kind: 'terminal' as const,
                    icon: TerminalIcon,
                    title: t('drawer.terminal'),
                    sub: terminalStatus.running ? '运行中' : '交互式终端',
                    badge:
                      backgroundProcesses.filter((p) => p.status === 'running').length > 0
                        ? String(backgroundProcesses.filter((p) => p.status === 'running').length)
                        : undefined
                  }
                ].map(({ kind, icon: Icon, title, sub, badge }) => (
                  <button
                    key={kind}
                    type="button"
                    onClick={() =>
                      openOrFocusKind(kind, {
                        newBrowser: kind === 'browser',
                        replaceTabId: replaceId
                      })
                    }
                    title={sub}
                    className={narrow ? "flex min-w-0 flex-col gap-1.5 rounded-xl p-2 text-left" : "group flex min-w-0 flex-col items-start gap-1.5 rounded-2xl p-3.5 text-left transition hover:brightness-[0.98] dark:hover:brightness-110"}
                    style={{
                      backgroundColor: 'var(--hh-card)',
                      border: '1px solid var(--hh-border)'
                    }}
                  >
                    <div className="flex w-full items-center justify-between">
                      <Icon className="h-4 w-4 opacity-80" style={{ color: 'var(--hh-accent)' }} />
                      {badge && (
                        <span
                          className="hh-code-font rounded-full px-1.5 py-0.5 text-[10px] font-medium"
                          style={{
                            backgroundColor: 'var(--hh-accent-soft)',
                            color: 'var(--hh-accent)'
                          }}
                        >
                          {badge}
                        </span>
                      )}
                    </div>
                    <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                      {title}
                    </div>
                    {!narrow && (
                      <div className="max-w-full truncate text-[11px]" style={{ color: 'var(--hh-fg-muted)' }}>
                        {sub}
                      </div>
                    )}
                  </button>
                ))}
              </div>
            </div>

            {/* Secondary Quick Pills */}
            <div className="mt-4 flex flex-wrap gap-1.5">
              {(
                [
                  ['collab', ArrowRightLeft, t('drawer.collab'), undefined],
                  ['undo', History, t('drawer.undo'), snapshots.length > 0 ? snapshots.length : undefined],
                  ['mcp', Plug, t('drawer.mcp'), connectedMcp > 0 ? connectedMcp : undefined],
                  ...(pluginPanels.length > 0
                    ? ([['plugins', Sparkles, '插件扩展', pluginPanels.length]] as const)
                    : [])
                ] as const
              ).map(([kind, Icon, label, count]) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => openOrFocusKind(kind, { replaceTabId: replaceId })}
                  className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11.5px] font-medium transition hover:opacity-90"
                  style={{
                    backgroundColor: 'var(--hh-well)',
                    border: '1px solid var(--hh-border)',
                    color: 'var(--hh-fg-secondary)'
                  }}
                >
                  <Icon className="h-3.5 w-3.5 opacity-75" />
                  <span>{label}</span>
                  {count !== undefined && (
                    <span className="hh-code-font text-[10px] opacity-65">{count}</span>
                  )}
                </button>
              ))}
            </div>

            {/* Recent Background Tasks / Session Changes */}
            {(backgroundProcesses.length > 0 || artifacts.length > 0) && (
              <div className="mt-6 space-y-2">
                <div className="text-[11.5px] font-medium" style={{ color: 'var(--hh-fg-subtle)' }}>
                  最近动态
                </div>
                <div className="space-y-1">
                  {backgroundProcesses.slice(0, 3).map((proc) => (
                    <button
                      key={proc.id}
                      type="button"
                      onClick={() => openOrFocusKind('terminal', { replaceTabId: replaceId })}
                      className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-[12px] transition hover:bg-black/5 dark:hover:bg-white/10"
                      style={{ color: 'var(--hh-fg-secondary)' }}
                    >
                      <TerminalIcon className="h-3.5 w-3.5 shrink-0 opacity-70" />
                      <span className="hh-code-font min-w-0 flex-1 truncate">{proc.command}</span>
                      <span className="shrink-0 text-[10.5px] opacity-60">
                        {proc.status === 'running' ? '运行中' : '已结束'}
                      </span>
                    </button>
                  ))}
                  {artifacts.slice(-3).reverse().map((art) => (
                    <button
                      key={art.id}
                      type="button"
                      onClick={() => {
                        onSelectArtifact(art);
                        openOrFocusKind('review', { replaceTabId: replaceId });
                      }}
                      className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-[12px] transition hover:bg-black/5 dark:hover:bg-white/10"
                      style={{ color: 'var(--hh-fg-secondary)' }}
                    >
                      <FileDiff className="h-3.5 w-3.5 shrink-0 opacity-70" />
                      <span className="hh-code-font min-w-0 flex-1 truncate">{art.title}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* Keep-alive Embedded Chromium Browser Tabs */}
      {browserTabs.map((bTab) => {
        const isBrowserActive = effectiveKind === 'browser' && bTab.id === activeTabId;
        return (
          <div
            key={bTab.id}
            className="min-h-0 flex-1 flex-col overflow-hidden"
            style={{ display: isBrowserActive ? 'flex' : 'none' }}
          >
            <BrowserPanel
              url={bTab.url || ''}
              active={isOpen && isBrowserActive}
              onUrlChange={(nextUrl) => {
                setTabs((prev) =>
                  prev.map((item) => (item.id === bTab.id ? { ...item, url: nextUrl } : item))
                );
                if (bTab.id === activeTabId) {
                  prevBrowserUrlPropRef.current = nextUrl;
                  onBrowserUrlChange(nextUrl);
                }
              }}
              onMetaChange={(meta) => {
                setTabs((prev) =>
                  prev.map((item) =>
                    item.id === bTab.id
                      ? {
                          ...item,
                          ...(meta.title ? { title: meta.title } : {}),
                          ...(meta.favicon ? { favicon: meta.favicon } : {}),
                          ...(meta.url ? { url: meta.url } : {})
                        }
                      : item
                  )
                );
              }}
              onOpenNewTab={(nextUrl) => openOrFocusKind('browser', { newBrowser: true, url: nextUrl })}
              onAttachScreenshotToChat={onAttachBrowserScreenshot}
              onSendReferenceToChat={onSendBrowserRef}
              onOpenSettings={onOpenBrowserSettings}
            />
          </div>
        );
      })}

      {/* Tab: Sandboxed Programmable Plugin UI Panels */}
      {effectiveKind === 'plugins' && (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {pluginPanels.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-[12.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
              <Sparkles className="mb-2 h-6 w-6 opacity-40" style={{ color: 'var(--hh-accent)' }} />
              <div>暂无已挂载的插件 UI 面板</div>
              <div className="mt-1 text-[11.5px] opacity-80">
                在「插件市场」安装 Creator Mode 套件，或在对话中使用 /create-plugin 现场生成自定义面板。
              </div>
            </div>
          ) : (
            <>
              <div
                className="flex items-center gap-1.5 overflow-x-auto px-3 py-2"
                style={{ borderBottom: '1px solid var(--hh-divider)' }}
              >
                {pluginPanels.map((p) => {
                  const isActive = (activePluginPanelId || pluginPanels[0]?.id) === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => onSelectPluginPanel(p.id)}
                      className="shrink-0 rounded-full px-2.5 py-1 text-[11.5px] font-medium transition"
                      style={{
                        backgroundColor: isActive ? 'var(--hh-accent-soft)' : 'var(--hh-well)',
                        color: isActive ? 'var(--hh-accent)' : 'var(--hh-fg-secondary)'
                      }}
                    >
                      {p.title}
                    </button>
                  );
                })}
              </div>
              {(() => {
                const currentPanel =
                  pluginPanels.find((p) => p.id === activePluginPanelId) ?? pluginPanels[0];
                return currentPanel ? (
                  <PluginPanelFrame
                    key={currentPanel.id}
                    panel={currentPanel}
                    themeNonce={themeNonce}
                    onSendToChat={onPluginSendToChat}
                    onToast={onToast}
                  />
                ) : null;
              })()}
            </>
          )}
        </div>
      )}

      {/* Tab: Diff Review + Real Git Workspace & Worktree */}
      {effectiveKind === 'review' && (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden p-3">
          {(gitStatus.isRepo || gitStatus.files.length > 0) && (
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="hh-segmented text-[11px]">
                <button
                  type="button"
                  data-active={reviewSubTab === 'git'}
                  onClick={() => {
                    setReviewSubTab('git');
                    void onRefreshGit();
                  }}
                  className="hh-segmented-item px-2.5 py-0.5"
                >
                  {t('drawer.gitWorkspace')} ({gitStatus.files.length})
                </button>
                <button
                  type="button"
                  data-active={reviewSubTab === 'session'}
                  onClick={() => setReviewSubTab('session')}
                  className="hh-segmented-item px-2.5 py-0.5"
                >
                  {t('drawer.sessionChanges')} ({sessionChangeCount})
                </button>
              </div>
            </div>
          )}

          {reviewSubTab === 'git' && (gitStatus.isRepo || gitStatus.files.length > 0) ? (
            <GitPanel
              status={gitStatus}
              onRefresh={onRefreshGit}
              onWorktreeCreated={onCreateWorktree}
              onWorktreeRemoved={onRemoveWorktree}
              onToast={onToast}
              onSendReviewComment={onSendBrowserRef}
            />
          ) : (() => {
            const activeTurn =
              selectedReviewTurnId !== 'all'
                ? sessionReviewTurns.find((t) => t.turnId === selectedReviewTurnId) ?? null
                : null;
            // Newest-first when showing all turns so the latest edit stays at the top
            const orderedTurns = [...sessionReviewTurns].reverse();
            const listedFiles: FileChangeItem[] = activeTurn
              ? activeTurn.files
              : orderedTurns.length > 0
                ? orderedTurns.flatMap((t) => t.files)
                : focusedFile
                  ? [focusedFile]
                  : [];

            // Deduplicate by filePath keeping the FIRST (newest) occurrence
            const dedupedFiles: FileChangeItem[] = [];
            const seenKeys = new Set<string>();
            for (const f of listedFiles) {
              const key = f.filePath || f.relPath;
              if (!seenKeys.has(key)) {
                seenKeys.add(key);
                dedupedFiles.push(f);
              }
            }
            if (
              focusedFile &&
              !dedupedFiles.some(
                (f) => f.filePath === focusedFile.filePath || f.relPath === focusedFile.relPath
              )
            ) {
              dedupedFiles.unshift(focusedFile);
            }

            const activeTurnLabel = activeTurn
              ? activeTurn.prompt.length > 18
                ? `${activeTurn.prompt.slice(0, 18)}…`
                : activeTurn.prompt
              : null;

            return (
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                {/* AGY-style Single-Line Turn Dropdown + Active Chip (zero horizontal scrollbar) */}
                {sessionReviewTurns.length > 0 && (
                  <div className="mb-2.5 flex items-center gap-1.5 text-[11.5px]">
                    <div ref={turnMenuRef} className="relative shrink-0">
                      <button
                        type="button"
                        onClick={() => setTurnMenuOpen((v) => !v)}
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 font-medium transition"
                        style={{
                          backgroundColor: 'var(--hh-well)',
                          border: '1px solid var(--hh-border)',
                          color: 'var(--hh-fg-secondary)'
                        }}
                      >
                        <span>按轮次</span>
                        <ChevronDown className="h-3 w-3 opacity-65" />
                      </button>

                      {turnMenuOpen && (
                        <div
                          className="hh-popover-surface absolute left-0 top-full z-40 mt-1.5 max-h-64 w-64 overflow-y-auto rounded-xl p-1 text-[12px]"
                          style={{ color: 'var(--hh-fg)' }}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedReviewTurnId('all');
                              setTurnMenuOpen(false);
                            }}
                            className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition hover:bg-black/5 dark:hover:bg-white/10"
                            style={{
                              backgroundColor:
                                selectedReviewTurnId === 'all' ? 'var(--hh-accent-soft)' : undefined,
                              color:
                                selectedReviewTurnId === 'all' ? 'var(--hh-accent)' : 'var(--hh-fg)'
                            }}
                          >
                            <span className="font-medium">全部轮次（最新优先）</span>
                            <span className="text-[11px] opacity-65">
                              {dedupedFiles.length} 文件
                            </span>
                          </button>
                          <div className="my-1 h-px" style={{ backgroundColor: 'var(--hh-divider)' }} />
                          {orderedTurns.map((turn) => {
                            const active = selectedReviewTurnId === turn.turnId;
                            return (
                              <button
                                key={turn.turnId}
                                type="button"
                                onClick={() => {
                                  setSelectedReviewTurnId(turn.turnId);
                                  setCollapsedDiffKeys(new Set());
                                  setTurnMenuOpen(false);
                                }}
                                className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition hover:bg-black/5 dark:hover:bg-white/10"
                                style={{
                                  backgroundColor: active ? 'var(--hh-accent-soft)' : undefined,
                                  color: active ? 'var(--hh-accent)' : 'var(--hh-fg)'
                                }}
                              >
                                <span className="min-w-0 flex-1 truncate">
                                  {turn.prompt || `第 ${turn.turnIndex} 轮`}
                                </span>
                                <span className="shrink-0 text-[11px] opacity-60">
                                  {turn.files.length}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {activeTurn && activeTurnLabel ? (
                      <span
                        className="inline-flex min-w-0 items-center gap-1 rounded-lg px-2 py-1 text-[11.5px] font-medium"
                        style={{
                          backgroundColor: 'var(--hh-well)',
                          border: '1px solid var(--hh-border)',
                          color: 'var(--hh-fg)'
                        }}
                        title={`第 ${activeTurn.turnIndex} 轮：${activeTurn.prompt}`}
                      >
                        <span className="truncate">{activeTurnLabel}</span>
                        <button
                          type="button"
                          title="显示全部轮次变更"
                          onClick={() => setSelectedReviewTurnId('all')}
                          className="ml-0.5 rounded p-0.5 opacity-60 transition hover:opacity-100"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ) : (
                      <span className="text-[11px]" style={{ color: 'var(--hh-fg-muted)' }}>
                        全部 ({dedupedFiles.length} 个文件)
                      </span>
                    )}
                  </div>
                )}

                {dedupedFiles.length > 0 ? (
                  <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-0.5">
                    {dedupedFiles.map((file, idx) => {
                      const fileKey = file.filePath || file.relPath || `file-${idx}`;
                      const isCollapsed = collapsedDiffKeys.has(fileKey);
                      const { baseName, dirPath } = splitDisplayPath(file.relPath || file.filePath);
                      return (
                        <div
                          key={fileKey}
                          data-hh-file-path={file.filePath}
                          className="overflow-hidden rounded-xl"
                          style={{
                            border: '1px solid var(--hh-border)',
                            backgroundColor: 'var(--hh-card)'
                          }}
                        >
                          <div
                            className="flex items-center justify-between gap-2 px-3 py-2 text-[12px]"
                            style={{
                              borderBottom: isCollapsed ? undefined : '1px solid var(--hh-border)',
                              backgroundColor: 'var(--hh-card)'
                            }}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setCollapsedDiffKeys((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(fileKey)) next.delete(fileKey);
                                  else next.add(fileKey);
                                  return next;
                                })
                              }
                              className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                              title={file.filePath || file.relPath}
                            >
                              <FileTypeIcon filePath={file.filePath || file.relPath} />
                              <span className="shrink-0 font-medium" style={{ color: 'var(--hh-fg)' }}>
                                {baseName}
                              </span>
                              {dirPath && (
                                <span
                                  className="min-w-0 truncate text-[11px]"
                                  style={{ color: 'var(--hh-fg-muted)' }}
                                >
                                  {dirPath}
                                </span>
                              )}
                            </button>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <span className="tabular-nums hh-code-font text-[11.5px]">
                                <span style={{ color: 'var(--hh-green)' }}>+{file.additions}</span>{' '}
                                <span style={{ color: 'var(--hh-red)' }}>-{file.deletions}</span>
                              </span>
                              <button
                                type="button"
                                title="在内置阅读器中打开全文"
                                onClick={() => {
                                  setPreviewFullHeight(true);
                                  openOrFocusKind('files');
                                  void openFilePreview(file.filePath || file.relPath);
                                }}
                                className="rounded p-1 transition hover:bg-black/5 dark:hover:bg-white/10"
                                style={{ color: 'var(--hh-fg-muted)' }}
                              >
                                <Eye className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                title={isCollapsed ? '展开 Diff' : '折叠 Diff'}
                                onClick={() =>
                                  setCollapsedDiffKeys((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(fileKey)) next.delete(fileKey);
                                    else next.add(fileKey);
                                    return next;
                                  })
                                }
                                className="rounded p-0.5 transition hover:bg-black/5 dark:hover:bg-white/10"
                                style={{ color: 'var(--hh-fg-muted)' }}
                              >
                                <ChevronDown
                                  className={`h-3.5 w-3.5 transition-transform duration-150 ${
                                    isCollapsed ? '-rotate-90' : ''
                                  }`}
                                />
                              </button>
                            </div>
                          </div>
                          {!isCollapsed && (
                            <DiffView
                              diff={file.diff}
                              filePath={file.relPath || file.filePath}
                              maxHeightClass="max-h-none"
                              compact
                              onCommentHunk={
                                onSendBrowserRef
                                  ? ({ filePath: fp, header, patch, comment }) => {
                                      const snippet = patch.split('\n').slice(0, 24).join('\n');
                                      onSendBrowserRef(
                                        `[Diff 审查批注] ${fp || file.relPath} (${header})\n修改要求：${comment}\n\`\`\`diff\n${snippet}\n\`\`\``
                                      );
                                    }
                                  : undefined
                              }
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div
                    className="flex flex-1 flex-col items-center justify-center rounded-2xl p-6 text-center text-xs"
                    style={{ color: 'var(--hh-fg-muted)' }}
                  >
                    <FileDiff className="mb-2 h-6 w-6 opacity-40" />
                    <div>暂无本会话文件变更 Diff</div>
                    <p className="mt-1 text-[11.5px] opacity-80">
                      Agent 修改文件后，点击「审查」即可在此查看完整变更。
                    </p>
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {/* Tab: Workspace Files Browser + Project Rules & Memory */}
      {effectiveKind === 'files' && (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden p-3 text-xs">
          {/* Project Rules & Persistent Memory Bar */}
          {workspaceFiles.length > 0 && (
            <div
              className="mb-2.5 rounded-2xl p-2.5"
              style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                  <BookOpen className="h-3.5 w-3.5" style={{ color: 'var(--hh-accent)' }} />
                  项目规则与记忆
                </span>
                <button
                  type="button"
                  onClick={() => setMemoryOpen((v) => !v)}
                  className="hh-btn-secondary px-2 py-0.5 text-[10.5px]"
                >
                  {memoryOpen ? '收起记忆' : '编辑 MEMORY.md'}
                </button>
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {projectContext.rules.length === 0 ? (
                  <span className="text-[11px]" style={{ color: 'var(--hh-fg-subtle)' }}>
                    未检测到 AGENTS.md / CLAUDE.md（支持自动加载）
                  </span>
                ) : (
                  projectContext.rules.map((r) => (
                    <button
                      key={r.relPath}
                      type="button"
                      onClick={() => void openFilePreview(r.relPath)}
                      className="hh-code-font rounded-full px-2 py-0.5 text-[10px]"
                      style={{
                        backgroundColor:
                          r.kind === 'memory' ? 'var(--hh-accent-soft)' : 'var(--hh-card)',
                        color: r.kind === 'memory' ? 'var(--hh-accent)' : 'var(--hh-fg-secondary)',
                        border: '1px solid var(--hh-border)'
                      }}
                    >
                      {r.name}
                    </button>
                  ))
                )}
              </div>
              {memoryOpen && (
                <div className="mt-2 space-y-1.5">
                  <textarea
                    rows={4}
                    value={memoryDraft}
                    onChange={(e) => setMemoryDraft(e.target.value)}
                    placeholder="记录此项目的长期约定、命令或踩坑，自动保存到 .halfharness/MEMORY.md 并在每轮注入…"
                    className="hh-code-font w-full resize-y rounded-xl p-2 text-[11px] leading-5 outline-none"
                    style={{
                      backgroundColor: 'var(--hh-card)',
                      border: '1px solid var(--hh-border-strong)',
                      color: 'var(--hh-fg)'
                    }}
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        void onSaveProjectMemory(memoryDraft).then(() => {
                          setMemorySaved(true);
                          setTimeout(() => setMemorySaved(false), 1600);
                        });
                      }}
                      className="hh-btn-primary px-3 py-1 text-[11px]"
                    >
                      {memorySaved ? <Check className="h-3 w-3" /> : <Save className="h-3 w-3" />}
                      {memorySaved ? '已保存' : '保存项目记忆'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          <div
            className="mb-2.5 flex items-center gap-1.5 rounded-full px-3 py-1.5"
            style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
          >
            <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--hh-fg-subtle)' }} />
            <input
              value={fileFilter}
              onChange={(e) => setFileFilter(e.target.value)}
              placeholder="过滤工作区文件…"
              className="w-full bg-transparent text-[12px] outline-none"
              style={{ color: 'var(--hh-fg)' }}
            />
          </div>

          {workspaceFiles.length === 0 && !previewPath ? (
            <div
              className="flex flex-1 flex-col items-center justify-center text-center text-[12px]"
              style={{ color: 'var(--hh-fg-muted)' }}
            >
              <FolderOpen className="mb-2 h-6 w-6 opacity-40" />
              <div>当前会话未关联本地项目</div>
              <p className="mt-1 text-[11px] opacity-80">在左侧「项目」添加并打开文件夹后即可浏览文件。</p>
            </div>
          ) : (
            <>
              {workspaceFiles.length > 0 && !(previewPath && previewFullHeight) && (
                <div className="max-h-60 space-y-0.5 overflow-y-auto pr-0.5">
                  {renderTreeNodes(fileTree)}
                </div>
              )}

              {previewPath && (() => {
                const { baseName, ext } = splitDisplayPath(previewPath);
                const isMarkdownFile = ext === 'md' || ext === 'markdown' || ext === 'mdx';
                return (
                <div
                  className={`${previewFullHeight ? 'mt-0' : 'mt-2.5'} flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl`}
                  style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
                >
                  <div
                    className="flex items-center justify-between gap-1.5 px-3 py-1.5 text-[11px]"
                    style={{ borderBottom: '1px solid var(--hh-border)', color: 'var(--hh-fg-muted)' }}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-1.5">
                      {workspaceFiles.length > 0 && previewFullHeight && (
                        <button
                          type="button"
                          title="返回文件列表"
                          onClick={() => setPreviewFullHeight(false)}
                          className="rounded p-0.5 hover:bg-black/5 dark:hover:bg-white/5"
                        >
                          <ArrowLeft className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <FileTypeIcon filePath={previewPath} />
                      <span
                        className="min-w-0 flex-1 truncate font-medium"
                        style={{ color: 'var(--hh-fg)' }}
                        title={previewPath}
                      >
                        {baseName}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {isMarkdownFile && (
                        <button
                          type="button"
                          title={previewMode === 'rendered' ? '查看源码' : '切换到 Markdown 预览'}
                          onClick={() => setPreviewMode((m) => (m === 'rendered' ? 'source' : 'rendered'))}
                          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] font-medium transition hover:bg-black/5 dark:hover:bg-white/5"
                          style={{ color: 'var(--hh-fg-secondary)' }}
                        >
                          {previewMode === 'rendered' ? (
                            <>
                              <Code2 className="h-3 w-3" />
                              源码
                            </>
                          ) : (
                            <>
                              <Eye className="h-3 w-3" />
                              预览
                            </>
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        title="在资源管理器中定位"
                        onClick={() => void window.halfHarness.revealInExplorer(previewPath)}
                        className="rounded p-1 hover:bg-black/5 dark:hover:bg-white/5"
                      >
                        <FolderSearch className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        title="用默认应用打开"
                        onClick={() => void window.halfHarness.openFileWithDefaultApp(previewPath)}
                        className="rounded p-1 hover:bg-black/5 dark:hover:bg-white/5"
                      >
                        <ExternalLink className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onInsertFileRef(previewPath)}
                        className="shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-medium"
                        style={{ backgroundColor: 'var(--hh-accent-soft)', color: 'var(--hh-accent)' }}
                      >
                        @ 引用
                      </button>
                    </div>
                  </div>
                  <div className="min-h-0 flex-1 overflow-auto p-3.5">
                    {previewError ? (
                      <div style={{ color: 'var(--hh-red)' }}>{previewError}</div>
                    ) : previewContent === null ? (
                      <div className="text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                        读取中…
                      </div>
                    ) : isMarkdownFile && previewMode === 'rendered' ? (
                      <div className="text-[13px]" style={{ color: 'var(--hh-fg)' }}>
                        <MarkdownRenderer
                          content={previewContent}
                          onOpenFile={(rel) => void openFilePreview(rel)}
                          onOpenLink={(url) => void window.halfHarness.openExternalUrl(url)}
                        />
                      </div>
                    ) : (
                      <pre className="hh-code-font whitespace-pre text-[11.5px] leading-5" style={{ color: 'var(--hh-fg-secondary)' }}>
                        {previewContent}
                      </pre>
                    )}
                  </div>
                </div>
                );
              })()}
            </>
          )}
        </div>
      )}

      {/* Tab: Built-in Real Interactive PTY Terminal (xterm.js + ConPTY) */}
      {effectiveKind === 'terminal' && (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden p-3 text-xs">
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{
                  backgroundColor: terminalStatus.running ? 'var(--hh-green)' : 'var(--hh-fg-subtle)'
                }}
              />
              <span
                className="hh-code-font truncate text-[11px]"
                style={{ color: 'var(--hh-fg-muted)' }}
                title={terminalStatus.cwd}
              >
                {terminalStatus.cwd || 'PowerShell'}
              </span>
              <span
                className="hh-code-font shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px]"
                style={{
                  backgroundColor: 'var(--hh-well)',
                  color: 'var(--hh-fg-subtle)'
                }}
              >
                {terminalStatus.mode === 'pty' ? 'PTY' : 'Shell'}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {conversationId && targets.length>0 && <select className="max-w-32 text-xs bg-[var(--hh-well)]" value="" onChange={e=>{
                const key=e.target.value;
                if(key) void window.halfHarness.restartTerminal({id:conversationId,key}).catch(e=>onToast(String(e)));
              }}>
                <option value="" disabled>{{'zh-CN':'重启到…','zh-TW':'重新啟動至…','en-US':'Restart in…','ja-JP':'再起動先…'}[locale]}</option>
                {targets.map(x=><option key={x.id} value={x.id}>{x.branch}</option>)}
              </select>}
              <button
                type="button"
                title="中断当前命令 (Ctrl+C)"
                onClick={() => void window.halfHarness.interruptTerminal()}
                className="hh-btn-icon"
              >
                <Square className="h-3 w-3" />
              </button>
              <button
                type="button"
                title="重启终端会话"
                onClick={() => void window.halfHarness.restartTerminal()}
                className="hh-btn-icon"
              >
                <RefreshCw className="h-3 w-3" />
              </button>
              <button
                type="button"
                title="清空终端屏幕"
                onClick={() => {
                  onClearTerminal();
                  setTermClearNonce((n) => n + 1);
                }}
                className="hh-btn-icon"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          </div>

          {backgroundProcesses.length > 0 && (
            <div
              className="mb-2 space-y-1.5 rounded-xl p-2"
              style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
            >
              <div className="flex items-center justify-between px-1 text-[10.5px] font-semibold" style={{ color: 'var(--hh-fg-muted)' }}>
                <span>后台进程 ({backgroundProcesses.filter((p) => p.status === 'running').length} 运行中)</span>
              </div>
              <div className="max-h-36 space-y-1 overflow-y-auto">
                {backgroundProcesses.map((proc) => (
                  <div
                    key={proc.id}
                    className="rounded-lg px-2 py-1.5"
                    style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => void inspectBackgroundProcess(proc.id)}
                        className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                        title={proc.command}
                      >
                        <span
                          className="h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{
                            backgroundColor:
                              proc.status === 'running'
                                ? 'var(--hh-green)'
                                : proc.status === 'stopped'
                                  ? 'var(--hh-fg-subtle)'
                                  : 'var(--hh-amber)'
                          }}
                        />
                        <span className="truncate text-[11px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                          {proc.label}
                        </span>
                        <span className="hh-code-font shrink-0 text-[10px]" style={{ color: 'var(--hh-fg-subtle)' }}>
                          {proc.id}
                        </span>
                      </button>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void inspectBackgroundProcess(proc.id)}
                          className="rounded-md px-1.5 py-0.5 text-[10px]"
                          style={{ backgroundColor: 'var(--hh-well)', color: 'var(--hh-fg-muted)' }}
                        >
                          {expandedProcId === proc.id ? '收起' : '日志'}
                        </button>
                        {proc.status === 'running' && (
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await window.halfHarness.stopBackgroundProcess(proc.id);
                              onToast(res.message);
                            }}
                            className="rounded-md px-1.5 py-0.5 text-[10px] font-medium"
                            style={{ backgroundColor: 'var(--hh-red-bg)', color: 'var(--hh-red)' }}
                          >
                            停止
                          </button>
                        )}
                      </div>
                    </div>
                    {expandedProcId === proc.id && (
                      <pre
                        className="hh-code-font mt-1.5 max-h-28 overflow-auto whitespace-pre-wrap break-all rounded-md p-2 text-[10.5px] leading-4"
                        style={{ backgroundColor: '#121318', color: '#d4d4d8' }}
                      >
                        {expandedProcOutput}
                      </pre>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <React.Suspense fallback={<div className="flex-1" aria-busy="true" />}>
            <TerminalView
              chunks={terminalLogs}
              clearNonce={termClearNonce}
              active={effectiveKind === 'terminal'}
            />
          </React.Suspense>
        </div>
      )}

      {/* Tab: Collab Bus & Shared Board */}
      {effectiveKind === 'collab' && (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3 text-xs">
          <div
            className="rounded-2xl p-3"
            style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
          >
            <div className="flex items-center justify-between">
              <span className="font-medium" style={{ color: 'var(--hh-fg)' }}>
                协奏自动接力总线
              </span>
              <button
                type="button"
                onClick={() => onUpdateEnsemble({ busEnabled: !ensembleConfig.busEnabled })}
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                style={{
                  backgroundColor: ensembleConfig.busEnabled ? 'var(--hh-green-bg)' : 'var(--hh-amber-bg)',
                  color: ensembleConfig.busEnabled ? 'var(--hh-green)' : 'var(--hh-amber)'
                }}
              >
                {ensembleConfig.busEnabled ? (
                  <>
                    <PlayCircle className="h-3 w-3" /> 运行中
                  </>
                ) : (
                  <>
                    <PauseCircle className="h-3 w-3" /> 已暂停
                  </>
                )}
              </button>
            </div>
            <div className="mt-2 flex items-center justify-between text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
              <span>最大自动接力轮数</span>
              <span className="hh-code-font font-medium" style={{ color: 'var(--hh-fg)' }}>
                {ensembleConfig.maxAutoRelayHops} 轮
              </span>
            </div>
          </div>

          <div
            className="rounded-2xl p-3"
            style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
          >
            <div className="mb-1.5 flex items-center justify-between">
              <span className="font-medium" style={{ color: 'var(--hh-fg)' }}>
                Shared Board · 公共白板
              </span>
              <span className="text-[10.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                所有分屏共享
              </span>
            </div>
            <textarea
              rows={7}
              value={sharedBoard}
              onChange={(e) => onUpdateBoard(e.target.value)}
              placeholder="在此记录架构目标、接口约定或任务清单，所有协同模型共享可见…"
              className="hh-code-font w-full resize-y rounded-xl p-2.5 text-[11.5px] leading-5 outline-none"
              style={{
                backgroundColor: 'var(--hh-card)',
                border: '1px solid var(--hh-border)',
                color: 'var(--hh-fg)'
              }}
            />
          </div>

          <div className="space-y-2">
            <div className="text-[11.5px] font-medium" style={{ color: 'var(--hh-fg-muted)' }}>
              跨栏消息总线 ({busMessages.length})
            </div>
            {busMessages.length === 0 ? (
              <div
                className="rounded-2xl p-4 text-center text-[11.5px]"
                style={{ border: '1px dashed var(--hh-border-strong)', color: 'var(--hh-fg-muted)' }}
              >
                切到顶部「协奏」开启多个模型席位后，跨席通信和一键转发会显示在这里。
              </div>
            ) : (
              [...busMessages].reverse().map((m) => (
                <div
                  key={m.id}
                  className="rounded-xl p-2.5 text-[11.5px]"
                  style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="hh-code-font font-semibold" style={{ color: 'var(--hh-accent)' }}>
                      @{m.fromHandle} → @{m.toHandle}
                    </span>
                    <span className="tabular-nums text-[10px]" style={{ color: 'var(--hh-fg-muted)' }}>
                      {m.blockedByLimit ? `熔断暂停 (hop ${m.relayDepth})` : `hop ${m.relayDepth}`}
                    </span>
                  </div>
                  <div className="mt-1 line-clamp-4 whitespace-pre-wrap" style={{ color: 'var(--hh-fg-secondary)' }}>
                    {m.content}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Tab: Undo Snapshots */}
      {effectiveKind === 'undo' && (
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3 text-xs">
          {snapshots.length === 0 ? (
            <div className="rounded-2xl p-6 text-center text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
              Agent 每次改写文件前都会自动留存快照，支持撤回消息时同步回滚或在此一键撤销。
            </div>
          ) : (
            snapshots.map((snap) => (
              <div
                key={snap.id}
                className="flex items-center justify-between gap-2 rounded-xl p-2.5"
                style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
              >
                <div className="min-w-0">
                  <div className="hh-code-font truncate text-[12px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                    {snap.relPath}
                  </div>
                  <div className="mt-0.5 text-[10.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                    @{snap.paneHandle} · {snap.existedBefore ? '修改前快照' : '新建前快照'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onUndoSnapshot(snap.id)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium"
                  style={{ backgroundColor: 'var(--hh-amber-bg)', color: 'var(--hh-amber)' }}
                >
                  <RotateCcw className="h-3 w-3" />
                  回滚
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {/* Tab: MCP Servers */}
      {effectiveKind === 'mcp' && (
        <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11.5px] font-medium" style={{ color: 'var(--hh-fg-muted)' }}>
              已连接 MCP 服务 ({mcpStatus.length})
            </span>
            <button
              type="button"
              onClick={onReconnectMcp}
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px]"
              style={{ backgroundColor: 'var(--hh-well)', color: 'var(--hh-fg-secondary)' }}
            >
              <RefreshCw className="h-3 w-3" />
              重连
            </button>
          </div>

          {mcpStatus.length === 0 ? (
            <div className="rounded-2xl p-6 text-center text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
              尚未配置 MCP Server，可在「设置 → 插件与 MCP」中一键导入本机 GDBox / Claude Code / Codex。
            </div>
          ) : (
            mcpStatus.map((s) => (
              <div
                key={s.id}
                className="rounded-2xl p-3"
                style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{
                        backgroundColor: s.connected
                          ? 'var(--hh-green)'
                          : s.enabled
                            ? 'var(--hh-red)'
                            : 'var(--hh-fg-subtle)'
                      }}
                    />
                    <span className="font-medium" style={{ color: 'var(--hh-fg)' }}>
                      {s.name}
                    </span>
                  </div>
                  <span
                    className="tabular-nums hh-code-font rounded-full px-2 py-0.5 text-[10.5px]"
                    style={{ backgroundColor: 'var(--hh-card)', color: 'var(--hh-fg-muted)' }}
                  >
                    {s.toolCount} tools
                  </span>
                </div>
                <div className="hh-code-font mt-1 truncate text-[11px]" style={{ color: 'var(--hh-fg-muted)' }}>
                  {s.transport === 'stdio' ? `stdio: ${s.command || '(未配置命令)'}` : s.url}
                </div>
                {s.error && (
                  <div
                    className="hh-code-font mt-2 rounded-lg p-2 text-[11px]"
                    style={{ backgroundColor: 'var(--hh-red-bg)', color: 'var(--hh-red)' }}
                  >
                    {s.error}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}
    </aside>
    </div>
    </>
  );
};
