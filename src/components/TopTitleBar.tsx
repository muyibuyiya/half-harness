import React, { useEffect, useRef, useState } from 'react';
import {
  Layers,
  Activity,
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  Copy,
  Download,
  Edit3,
  GitBranch,
  Minus,
  Plus,
  Search,
  Smartphone,
  Square,
  X
} from 'lucide-react';
import { APP_VERSION } from '../../shared/version';
import { useI18n } from '../i18n';
import {presetLabels} from './presetLabels';
import { BrandLogo, PrereleaseLogo, titleBrandStage } from './BrandLogo';

const brandStage = titleBrandStage(APP_VERSION);

const PanelToggleIcon: React.FC<{ side: 'left' | 'right'; open: boolean }> = ({ side, open }) => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 18 18"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
  >
    <rect
      x="2.25"
      y="2.75"
      width="13.5"
      height="12.5"
      rx="2.25"
      stroke="currentColor"
      strokeWidth="1.5"
    />
    {side === 'left' ? (
      open ? (
        <path
          d="M4.5 2.75H6.75V15.25H4.5C3.25736 15.25 2.25 14.2426 2.25 13V5C2.25 3.75736 3.25736 2.75 4.5 2.75Z"
          fill="currentColor"
        />
      ) : (
        <line x1="6.75" y1="3" x2="6.75" y2="15" stroke="currentColor" strokeWidth="1.5" />
      )
    ) : open ? (
      <path
        d="M11.25 2.75H13.5C14.7426 2.75 15.75 3.75736 15.75 5V13C15.75 14.2426 14.7426 15.25 13.5 15.25H11.25V2.75Z"
        fill="currentColor"
      />
    ) : (
      <line x1="11.25" y1="3" x2="11.25" y2="15" stroke="currentColor" strokeWidth="1.5" />
    )}
  </svg>
);

export type CenterViewMode = 'chat' | 'trajectory' | 'context' | 'ensemble' | 'automations' | 'plugins';

export const TopTitleBar: React.FC<{
  title: string;
  canRenameTitle?: boolean;
  onRenameTitle?: (nextTitle: string) => void;
  gitBranch?: string;
  gitDirtyCount?: number;
  canGoBack: boolean;
  canGoForward: boolean;
  sidebarOpen: boolean;
  rightDrawerOpen: boolean;
  rightDrawerWidth?: number;
  centerView: CenterViewMode;
  paneCount: number;
  runningCount: number;
  availableUpdateVersion?: string | null;
  onOpenUpdateSettings?: () => void;
  onNewChat?: () => void;
  onCreateProject?: () => void;
  onGoBack: () => void;
  onGoForward: () => void;
  onToggleSidebar: () => void;
  onToggleRightDrawer: () => void;
  onOpenSearch: () => void;
  onOpenRemote: () => void;
  onOpenGitPanel: () => void;
  onPresets:()=>void;
  onSelectCenterView: (view: CenterViewMode) => void;
  onOpenCollabDrawer: () => void;
  onAddSplitPane: () => void;
}> = ({
  title,
  canRenameTitle = false,
  onRenameTitle,
  gitBranch,
  gitDirtyCount = 0,
  canGoBack,
  canGoForward,
  sidebarOpen,
  rightDrawerOpen,
  rightDrawerWidth = 440,
  centerView,
  paneCount,
  runningCount,
  availableUpdateVersion,
  onOpenUpdateSettings,
  onNewChat,
  onCreateProject,
  onGoBack,
  onGoForward,
  onToggleSidebar,
  onToggleRightDrawer,
  onOpenSearch,
  onOpenRemote,
  onOpenGitPanel,
  onPresets,
  onSelectCenterView,
  onOpenCollabDrawer,
  onAddSplitPane
}) => {
  const { t,locale } = useI18n();
  const isMac = window.halfHarness?.platform === 'darwin';
  const brandLayout = isMac ? 'w-[308px] pl-[78px] pr-2' : 'w-[248px] pl-2.5 pr-2';
  const modKey = isMac ? '⌘' : 'Ctrl';
  const [remote,setRemote]=useState('');
  useEffect(()=>window.halfHarness.onRemoteStatus((enabled,pending)=>{
    setRemote(enabled?(pending?'等待配对':'共享中'):'');
  }),[]);
  const [maximized, setMaximized] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(title);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const [appMenuOpen, setAppMenuOpen] = useState(false);
  const [appSubmenu, setAppSubmenu] = useState<'file' | 'zoom' | null>(null);
  const appMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!appMenuOpen) {
      setAppSubmenu(null);
      return;
    }
    const onMouseDown = (e: MouseEvent) => {
      if (appMenuRef.current && !appMenuRef.current.contains(e.target as Node)) {
        setAppMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAppMenuOpen(false);
    };
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [appMenuOpen]);

  useEffect(() => {
    void window.halfHarness.isWindowMaximized().then(setMaximized).catch(() => undefined);
    return window.halfHarness.onWindowMaximizedChange(setMaximized);
  }, []);

  useEffect(() => {
    if (!editingTitle) setTitleDraft(title);
  }, [title, editingTitle]);

  const startEditingTitle = () => {
    if (!canRenameTitle || !onRenameTitle) return;
    setTitleDraft(title || '');
    setEditingTitle(true);
    requestAnimationFrame(() => {
      titleInputRef.current?.focus();
      titleInputRef.current?.select();
    });
  };

  const commitTitleEdit = () => {
    const trimmed = titleDraft.trim();
    setEditingTitle(false);
    if (trimmed && trimmed !== title && onRenameTitle) {
      onRenameTitle(trimmed);
    } else {
      setTitleDraft(title);
    }
  };

  return (
    <header className="drag-region relative flex h-[40px] w-full shrink-0 select-none items-center pr-0">
      {/* Fixed Brand + Nav block — constant spacing whether sidebar is open or collapsed; leaves traffic-light inset on macOS */}
      <div className="flex shrink-0 items-center">
        <div className={`flex shrink-0 items-center justify-between ${brandLayout}`}>
          <div ref={appMenuRef} className="no-drag relative flex items-center">
            <button
              type="button"
              onClick={() => setAppMenuOpen((v) => !v)}
              title={`Half Harness v${APP_VERSION}${brandStage ? ` · ${brandStage === 'beta' ? 'Beta' : 'RC'}` : ''}`}
              className="flex items-center rounded-lg px-1.5 py-1 transition"
              style={{
                backgroundColor: appMenuOpen ? 'var(--hh-muted)' : 'transparent'
              }}
              onMouseEnter={(e) => {
                if (!appMenuOpen) e.currentTarget.style.backgroundColor = 'var(--hh-muted)';
              }}
              onMouseLeave={(e) => {
                if (!appMenuOpen) e.currentTarget.style.backgroundColor = 'transparent';
              }}
            >
              {brandStage ? (
                <PrereleaseLogo stage={brandStage} />
              ) : (
                <BrandLogo variant="lockup" size={16} className="shrink-0" />
              )}
            </button>

            {appMenuOpen && (
              <div
                className="hh-popover-surface absolute left-0 top-full z-50 mt-1.5 w-[176px] rounded-2xl p-1.5 text-[12.5px]"
                style={{ color: 'var(--hh-fg)' }}
              >
                {/* 文件 submenu trigger */}
                <div
                  className="relative"
                  onMouseEnter={() => setAppSubmenu('file')}
                >
                  <button
                    type="button"
                    onClick={() => setAppSubmenu((cur) => (cur === 'file' ? null : 'file'))}
                    className="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left transition"
                    style={{
                      backgroundColor: appSubmenu === 'file' ? 'var(--hh-muted)' : 'transparent'
                    }}
                  >
                    <span>文件</span>
                    <ChevronRight className="h-3.5 w-3.5 opacity-55" />
                  </button>
                  {appSubmenu === 'file' && (
                    <div
                      className="hh-popover-surface absolute left-full top-0 z-50 ml-1.5 w-[196px] rounded-2xl p-1.5 text-[12.5px]"
                      style={{ color: 'var(--hh-fg)' }}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setAppMenuOpen(false);
                          onNewChat?.();
                        }}
                        className="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left transition hover:bg-black/5 dark:hover:bg-white/10"
                      >
                        <span>新建对话</span>
                        <span className="text-[11px] opacity-55">{modKey}+N</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAppMenuOpen(false);
                          onCreateProject?.();
                        }}
                        className="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left transition hover:bg-black/5 dark:hover:bg-white/10"
                      >
                        <span>创建项目</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAppMenuOpen(false);
                          onOpenSearch();
                        }}
                        className="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left transition hover:bg-black/5 dark:hover:bg-white/10"
                      >
                        <span>打开命令面板</span>
                        <span className="text-[11px] opacity-55">{modKey}+K</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* 缩放 submenu trigger */}
                <div
                  className="relative"
                  onMouseEnter={() => setAppSubmenu('zoom')}
                >
                  <button
                    type="button"
                    onClick={() => setAppSubmenu((cur) => (cur === 'zoom' ? null : 'zoom'))}
                    className="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left transition"
                    style={{
                      backgroundColor: appSubmenu === 'zoom' ? 'var(--hh-muted)' : 'transparent'
                    }}
                  >
                    <span>缩放</span>
                    <ChevronRight className="h-3.5 w-3.5 opacity-55" />
                  </button>
                  {appSubmenu === 'zoom' && (
                    <div
                      className="hh-popover-surface absolute left-full top-0 z-50 ml-1.5 w-[148px] rounded-2xl p-1.5 text-[12.5px]"
                      style={{ color: 'var(--hh-fg)' }}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          void window.halfHarness.zoomWindow('in');
                          setAppMenuOpen(false);
                        }}
                        className="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left transition hover:bg-black/5 dark:hover:bg-white/10"
                      >
                        <span>放大</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void window.halfHarness.zoomWindow('out');
                          setAppMenuOpen(false);
                        }}
                        className="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left transition hover:bg-black/5 dark:hover:bg-white/10"
                      >
                        <span>缩小</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void window.halfHarness.zoomWindow('reset');
                          setAppMenuOpen(false);
                        }}
                        className="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left transition hover:bg-black/5 dark:hover:bg-white/10"
                      >
                        <span>重置缩放</span>
                      </button>
                    </div>
                  )}
                </div>

                <div className="my-1 h-px" style={{ backgroundColor: 'var(--hh-border)' }} />

                <div
                  className="px-2.5 py-1.5 text-[12px]"
                  style={{ color: 'var(--hh-fg-muted)' }}
                  onMouseEnter={() => setAppSubmenu(null)}
                >
                  版本 {APP_VERSION}
                </div>

                <button
                  type="button"
                  onMouseEnter={() => setAppSubmenu(null)}
                  onClick={() => {
                    setAppMenuOpen(false);
                    onOpenUpdateSettings?.();
                  }}
                  className="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left transition hover:bg-black/5 dark:hover:bg-white/10"
                >
                  <span>检查更新</span>
                </button>
              </div>
            )}
          </div>

          <div className="no-drag flex items-center gap-0.5">
            <button
              type="button"
              onClick={onToggleSidebar}
              title={t('top.toggleSidebar')}
              className="hh-btn-icon !rounded-full"
            >
              <PanelToggleIcon side="left" open={sidebarOpen} />
            </button>

            <button
              type="button"
              disabled={!canGoBack}
              onClick={onGoBack}
              title={`${t('top.back')} (Alt+←)`}
              className="hh-btn-icon disabled:opacity-30"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              disabled={!canGoForward}
              onClick={onGoForward}
              title={`${t('top.forward')} (Alt+→)`}
              className="hh-btn-icon disabled:opacity-30"
            >
              <ArrowRight className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={onOpenSearch}
              title={`${t('top.search')} (${modKey}+K)`}
              className="hh-btn-icon"
            >
              <Search className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <span
          className="mr-2 h-3.5 w-px shrink-0 transition-opacity duration-200"
          style={{
            backgroundColor: 'var(--hh-divider)',
            opacity: sidebarOpen ? 0.55 : 0.9
          }}
        />
      </div>

      {/* Pure CSS Flex Workspace Header — zero JS/ResizeObserver, centers segmented bar over chat area & prevents title collision */}
      <div className="flex min-w-0 flex-1 items-center">
        {/* Left flank: Conversation Title (auto-shrinks in flex flow, never collides with segmented bar) */}
        <div className="flex min-w-0 flex-1 items-center overflow-hidden pr-2">
          {editingTitle ? (
            <input
              ref={titleInputRef}
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={commitTitleEdit}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitTitleEdit();
                if (e.key === 'Escape') {
                  setTitleDraft(title);
                  setEditingTitle(false);
                }
              }}
              className="no-drag w-full max-w-[180px] rounded-lg px-2 py-0.5 text-[13px] font-medium outline-none"
              style={{
                backgroundColor: 'var(--hh-card)',
                border: '1px solid var(--hh-accent)',
                color: 'var(--hh-fg)'
              }}
            />
          ) : (
            <button
              type="button"
              onClick={startEditingTitle}
              title={
                canRenameTitle
                  ? `${title || t('top.newChat')}（点击编辑标题）`
                  : title || t('top.newChat')
              }
              className={`no-drag group inline-flex min-w-0 max-w-[180px] items-center gap-1.5 rounded-lg px-2 py-1 text-left text-[13px] font-medium transition ${
                canRenameTitle ? 'cursor-text' : 'cursor-default'
              }`}
              style={{ color: 'var(--hh-fg)' }}
              onMouseEnter={(e) => {
                if (canRenameTitle) e.currentTarget.style.backgroundColor = 'var(--hh-muted)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = 'transparent';
              }}
            >
              <span className="truncate">{title || t('top.newChat')}</span>
              {canRenameTitle && (
                <Edit3
                  className="h-3 w-3 shrink-0 opacity-0 transition-opacity duration-150 group-hover:opacity-55"
                  style={{ color: 'var(--hh-fg-muted)' }}
                />
              )}
            </button>
          )}
        </div>

        {/* Center: Segmented View Switch centered over the chat pane */}
        <nav className="no-drag hh-segmented shrink-0 text-[11.5px]">
          {(
            [
              ['chat', t('top.chat')],
              ['trajectory', t('top.trajectory')],
              ['context', t('top.context')],
              ['ensemble', paneCount > 1 ? `${t('top.ensemble')} (${paneCount})` : t('top.ensemble')]
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              data-active={centerView === id}
              onClick={() => onSelectCenterView(id)}
              className="hh-segmented-item px-2.5 py-[3px]"
            >
              {label}
            </button>
          ))}
          <button className="hh-segmented-item px-2 py-[3px]" title={presetLabels[locale].title} aria-label={presetLabels[locale].title} onClick={onPresets}><Layers size={14}/></button>
        </nav>

        {/* Right flank: equal flex-1 width to left flank so segmented bar sits dead-center over chat pane */}
        <div className="flex min-w-0 flex-1 items-center justify-end">
          {!rightDrawerOpen && (
            <>
        <div className="no-drag flex shrink-0 items-center gap-1.5 pr-2">
          {remote && (
            <button type="button" title="管理远程控制" onClick={onOpenRemote}
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold"
              style={{backgroundColor:'var(--hh-accent-soft)',color:'var(--hh-accent)'}}>
              <Smartphone size={13}/>{remote}
            </button>
          )}
          {availableUpdateVersion && onOpenUpdateSettings && (
            <button
              type="button"
              onClick={onOpenUpdateSettings}
              title={`检测到新版本 v${availableUpdateVersion}，点击查看更新详情`}
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition hover:opacity-90"
              style={{
                backgroundColor: 'var(--hh-accent-soft)',
                color: 'var(--hh-accent)'
              }}
            >
              <Download className="h-3 w-3" />
              <span>v{availableUpdateVersion}</span>
            </button>
          )}
          {gitBranch && (
            <button
              type="button"
              onClick={onOpenGitPanel}
              title={`当前 Git 分支：${gitBranch}${gitDirtyCount ? `（${gitDirtyCount} 个未提交改动）` : ''}`}
              className="hh-btn-secondary hidden max-w-[150px] px-2.5 py-1 text-[11px] lg:inline-flex"
            >
              <GitBranch className="h-3 w-3 shrink-0" style={{ color: 'var(--hh-accent)' }} />
              <span className="hh-code-font truncate">{gitBranch}</span>
              {gitDirtyCount > 0 && (
                <span
                  className="tabular-nums rounded-full px-1 text-[10px]"
                  style={{ backgroundColor: 'var(--hh-amber-bg)', color: 'var(--hh-amber)' }}
                >
                  {gitDirtyCount}
                </span>
              )}
            </button>
          )}

          {(runningCount > 0 || paneCount > 1) && (
            <button
              type="button"
              onClick={onOpenCollabDrawer}
              className="hh-btn-secondary px-2.5 py-1 text-[11px]"
              style={
                runningCount > 0
                  ? {
                      backgroundColor: 'var(--hh-accent-soft)',
                      borderColor: 'transparent',
                      color: 'var(--hh-accent)'
                    }
                  : undefined
              }
            >
              <Activity className={`h-3 w-3 ${runningCount > 0 ? 'animate-pulse' : ''}`} />
              <span>
                {runningCount > 0
                  ? `${runningCount} ${t('top.running')}`
                  : `${t('top.ensemble')} ${paneCount} ${t('top.seats')}`}
              </span>
            </button>
          )}

          {centerView === 'ensemble' && paneCount < 4 && (
            <button
              type="button"
              onClick={onAddSplitPane}
              className="hh-btn-secondary px-2.5 py-1 text-[11px]"
            >
              <Plus className="h-3 w-3" />
              {t('top.addPane')}
            </button>
          )}

          <button
            type="button"
            onClick={onToggleRightDrawer}
            title={t('top.toggleDrawer')}
            className="hh-btn-icon !rounded-full"
          >
            <PanelToggleIcon side="right" open={rightDrawerOpen} />
          </button>
        </div>

        {!isMac && (
          <>
            <span className="h-4 w-px" style={{ backgroundColor: 'var(--hh-divider)' }} />

            <div className="no-drag flex shrink-0 items-center">
              <button
                type="button"
                aria-label="最小化"
                onClick={() => void window.halfHarness.minimizeWindow()}
                className="hh-win-btn"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label={maximized ? '还原窗口' : '最大化'}
                onClick={() => void window.halfHarness.toggleMaximizeWindow()}
                className="hh-win-btn"
              >
                {maximized ? <Copy className="h-3 w-3" /> : <Square className="h-3 w-3" />}
              </button>
              <button
                type="button"
                aria-label="关闭窗口"
                onClick={() => void window.halfHarness.closeWindow()}
                className="hh-win-btn hh-win-close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </>
        )}
            </>
          )}
        </div>
      </div>

      {rightDrawerOpen && (
        <div
          className="flex shrink-0 items-center justify-end"
          style={{ width: Math.max(260, rightDrawerWidth + 8) }}
        >
          <div className="no-drag flex shrink-0 items-center gap-1.5 pr-2">
            {remote && (
              <button type="button" title="管理远程控制" onClick={onOpenRemote}
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold"
                style={{backgroundColor:'var(--hh-accent-soft)',color:'var(--hh-accent)'}}>
                <Smartphone size={13}/>{remote}
              </button>
            )}
            {availableUpdateVersion && onOpenUpdateSettings && (
              <button
                type="button"
                onClick={onOpenUpdateSettings}
                title={`检测到新版本 v${availableUpdateVersion}，点击查看更新详情`}
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition hover:opacity-90"
                style={{
                  backgroundColor: 'var(--hh-accent-soft)',
                  color: 'var(--hh-accent)'
                }}
              >
                <Download className="h-3 w-3" />
                <span>v{availableUpdateVersion}</span>
              </button>
            )}
            {gitBranch && (
              <button
                type="button"
                onClick={onOpenGitPanel}
                title={`当前 Git 分支：${gitBranch}${gitDirtyCount ? `（${gitDirtyCount} 个未提交改动）` : ''}`}
                className="hh-btn-secondary hidden max-w-[150px] px-2.5 py-1 text-[11px] lg:inline-flex"
              >
                <GitBranch className="h-3 w-3 shrink-0" style={{ color: 'var(--hh-accent)' }} />
                <span className="hh-code-font truncate">{gitBranch}</span>
                {gitDirtyCount > 0 && (
                  <span
                    className="tabular-nums rounded-full px-1 text-[10px]"
                    style={{ backgroundColor: 'var(--hh-amber-bg)', color: 'var(--hh-amber)' }}
                  >
                    {gitDirtyCount}
                  </span>
                )}
              </button>
            )}
            {runningCount > 0 && (
              <button
                type="button"
                onClick={onOpenCollabDrawer}
                title="查看运行中的并行 Agent"
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium"
                style={{
                  backgroundColor: 'var(--hh-accent-soft)',
                  color: 'var(--hh-accent)'
                }}
              >
                <Activity className="h-3 w-3 animate-pulse" />
                <span>{runningCount}</span>
              </button>
            )}
            {centerView === 'ensemble' && (
              <button
                type="button"
                onClick={onAddSplitPane}
                title="新增协奏分屏"
                className="hh-btn-icon"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={onToggleRightDrawer}
              title={t('top.toggleDrawer')}
              className="hh-btn-icon"
              style={{
                color: rightDrawerOpen ? 'var(--hh-fg)' : undefined
              }}
            >
              <PanelToggleIcon side="right" open={rightDrawerOpen} />
            </button>
          </div>
          {!isMac && (
            <>
              <span className="h-4 w-px" style={{ backgroundColor: 'var(--hh-divider)' }} />
              <div className="no-drag flex shrink-0 items-center">
                <button
                  type="button"
                  aria-label="最小化"
                  onClick={() => void window.halfHarness.minimizeWindow()}
                  className="hh-win-btn"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  aria-label={maximized ? '还原窗口' : '最大化'}
                  onClick={() => void window.halfHarness.toggleMaximizeWindow()}
                  className="hh-win-btn"
                >
                  {maximized ? <Copy className="h-3 w-3" /> : <Square className="h-3 w-3" />}
                </button>
                <button
                  type="button"
                  aria-label="关闭窗口"
                  onClick={() => void window.halfHarness.closeWindow()}
                  className="hh-win-btn hh-win-close"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </header>
  );
};
