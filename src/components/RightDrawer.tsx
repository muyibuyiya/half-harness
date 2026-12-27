import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRightLeft,
  AtSign,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileCode2,
  FileDiff,
  Folder,
  FolderOpen,
  FolderSearch,
  Globe,
  History,
  PauseCircle,
  PlayCircle,
  Plug,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Square,
  Terminal as TerminalIcon,
  Trash2
} from 'lucide-react';
import { useI18n } from '../i18n';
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

export const RightDrawer: React.FC<{
  conversationId?: string | null;
  isOpen?: boolean;
  activeTab: RightDrawerTab;
  onTabChange: (tab: RightDrawerTab) => void;
  focusedFile: FileChangeItem | null;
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
  activeTab,
  onTabChange,
  focusedFile,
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
  const [width, setWidth] = useState(410);
  const [isResizing, setIsResizing] = useState(false);
  const [reviewSubTab, setReviewSubTab] = useState<'session' | 'git'>('git');
  const [fileFilter, setFileFilter] = useState('');
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(new Set());
  const [previewPath, setPreviewPath] = useState<string | null>(null);
  const [previewContent, setPreviewContent] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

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
    if (isOpen && activeTab === 'terminal') {
      void window.halfHarness.ensureTerminal();
    }
  }, [isOpen, activeTab]);

  useEffect(() => {
    if (externalPreviewFile?.relPath) {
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
    const maxW = Math.max(720, Math.floor(window.innerWidth * 0.65));
    const onMove = (ev: MouseEvent) => {
      const next = Math.min(maxW, Math.max(320, startW + (startX - ev.clientX)));
      setWidth(next);
    };
    const onUp = () => {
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
    setPreviewError(null);
    setPreviewContent(null);
    const res = await window.halfHarness.readWorkspaceFile(relPath);
    if (res.ok) setPreviewContent(res.content ?? '');
    else setPreviewError(res.error ?? '读取失败');
  };

  return (
    <div
      className={`relative flex h-full shrink-0 ${isOpen ? 'overflow-visible' : 'overflow-hidden'}`}
      aria-hidden={!isOpen}
      style={{
        width: isOpen ? width : 0,
        opacity: isOpen ? 1 : 0,
        marginLeft: isOpen ? 0 : -8,
        pointerEvents: isOpen ? 'auto' : 'none',
        transition: isResizing
          ? 'none'
          : 'width 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease, margin-left 220ms cubic-bezier(0.22, 1, 0.36, 1)'
      }}
    >
      {isResizing &&
        createPortal(
          <div
            className="fixed inset-0 z-[9999] cursor-col-resize select-none"
            style={{ background: 'transparent' }}
          />,
          document.body
        )}
      {/* Invisible Resizable Left Handle */}
      {isOpen && (
        <div
          onMouseDown={startResize}
          title="拖拽调整右侧抽屉宽度"
          className="group absolute -left-1.5 bottom-3 top-3 z-20 flex w-3 cursor-col-resize items-center justify-center"
        >
          <div
            className={`h-10 w-[3px] rounded-full transition-opacity ${
              isResizing ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
            }`}
            style={{ backgroundColor: 'var(--hh-accent)' }}
          />
        </div>
      )}

      <aside
        className="hh-sheet-surface flex h-full shrink-0 flex-col overflow-hidden rounded-[14px]"
        style={{ width }}
      >
        {/* Header Tabs — Never overlapped because TopTitleBar sits above! */}
        <div
          className="flex items-center justify-between px-2.5 py-2"
          style={{ borderBottom: '1px solid var(--hh-divider)' }}
        >
          <div className="hh-segmented w-full justify-between overflow-x-auto text-[11px]">
            {(
              [
                ['review', FileDiff, t('drawer.review')],
                ['files', FolderOpen, t('drawer.files')],
                ['terminal', TerminalIcon, t('drawer.terminal')],
                ['browser', Globe, t('drawer.browser')],
                ...(pluginPanels.length > 0
                  ? ([['plugins', Sparkles, `扩展 (${pluginPanels.length})`]] as const)
                  : []),
                ['collab', ArrowRightLeft, t('drawer.collab')],
                ['undo', History, t('drawer.undo')],
                ['mcp', Plug, t('drawer.mcp')]
              ] as const
            ).map(([id, Icon, label]) => (
              <button
                key={id}
                type="button"
                data-active={activeTab === id}
                onClick={() => onTabChange(id)}
                className="hh-segmented-item shrink-0 px-2 py-1"
              >
                <Icon className="h-3 w-3" />
                {label}
              </button>
            ))}
          </div>
        </div>

      {/* Tab: Embedded Chromium Browser */}
      {activeTab === 'browser' && (
        <div className="min-h-0 flex-1 overflow-hidden">
          <BrowserPanel
            url={browserUrl}
            onUrlChange={onBrowserUrlChange}
            onOpenSettings={onOpenBrowserSettings}
          />
        </div>
      )}

      {/* Tab: Sandboxed Programmable Plugin UI Panels */}
      {activeTab === 'plugins' && (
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
      {activeTab === 'review' && (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden p-3">
          <div className="mb-2.5 flex items-center justify-between gap-2">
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
                {t('drawer.sessionChanges')} ({artifacts.length})
              </button>
            </div>
          </div>

          {reviewSubTab === 'git' ? (
            <GitPanel
              status={gitStatus}
              onRefresh={onRefreshGit}
              onWorktreeCreated={onCreateWorktree}
              onWorktreeRemoved={onRemoveWorktree}
              onToast={onToast}
            />
          ) : (
            <>
              {artifacts.length > 0 && (
                <div className="mb-2.5 flex gap-1.5 overflow-x-auto pb-1">
                  {artifacts.map((art) => (
                    <button
                      key={art.id}
                      type="button"
                      onClick={() => onSelectArtifact(art)}
                      className="shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium"
                      style={{
                        backgroundColor:
                          focusedFile?.filePath && focusedFile.filePath === art.filePath
                            ? 'var(--hh-accent-soft)'
                            : 'var(--hh-well)',
                        color:
                          focusedFile?.filePath && focusedFile.filePath === art.filePath
                            ? 'var(--hh-accent)'
                            : 'var(--hh-fg-secondary)'
                      }}
                    >
                      {art.title}
                    </button>
                  ))}
                </div>
              )}

              {focusedFile ? (
                <div className="min-h-0 flex-1 overflow-auto">
                  <div className="mb-2 flex items-center justify-between gap-2 text-[12px]">
                    <span className="hh-code-font truncate font-medium" style={{ color: 'var(--hh-fg)' }}>
                      {focusedFile.relPath}
                    </span>
                    <span className="tabular-nums hh-code-font shrink-0 text-[11.5px]">
                      <span style={{ color: 'var(--hh-green)' }}>+{focusedFile.additions}</span>{' '}
                      <span style={{ color: 'var(--hh-red)' }}>-{focusedFile.deletions}</span>
                    </span>
                  </div>
                  <DiffView diff={focusedFile.diff} maxHeightClass="max-h-none" />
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
            </>
          )}
        </div>
      )}

      {/* Tab: Workspace Files Browser + Project Rules & Memory */}
      {activeTab === 'files' && (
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

          {workspaceFiles.length === 0 ? (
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
              <div className="max-h-60 space-y-0.5 overflow-y-auto pr-0.5">
                {renderTreeNodes(fileTree)}
              </div>

              {previewPath && (
                <div
                  className="mt-2.5 flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl"
                  style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
                >
                  <div
                    className="flex items-center justify-between gap-1.5 px-3 py-1.5 text-[11px]"
                    style={{ borderBottom: '1px solid var(--hh-border)', color: 'var(--hh-fg-muted)' }}
                  >
                    <span className="hh-code-font min-w-0 flex-1 truncate" title={previewPath}>
                      {previewPath}
                    </span>
                    <div className="flex shrink-0 items-center gap-1">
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
                  <div className="min-h-0 flex-1 overflow-auto p-2.5">
                    {previewError ? (
                      <div style={{ color: 'var(--hh-red)' }}>{previewError}</div>
                    ) : (
                      <pre className="hh-code-font whitespace-pre text-[11.5px] leading-5" style={{ color: 'var(--hh-fg-secondary)' }}>
                        {previewContent ?? '读取中…'}
                      </pre>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Tab: Built-in Real Interactive PTY Terminal (xterm.js + ConPTY) */}
      {activeTab === 'terminal' && (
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
              active={activeTab === 'terminal'}
            />
          </React.Suspense>
        </div>
      )}

      {/* Tab: Collab Bus & Shared Board */}
      {activeTab === 'collab' && (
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
      {activeTab === 'undo' && (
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
      {activeTab === 'mcp' && (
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
  );
};
