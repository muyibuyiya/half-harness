import React, { useEffect, useRef, useState } from 'react';
import {
  Layers,
  Activity,
  ArrowLeft,
  ArrowRight,
  Copy,
  Download,
  Edit3,
  GitBranch,
  Minus,
  PanelLeft,
  PanelRight,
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
  const brandLayout = brandStage
    ? (isMac ? 'w-[318px] pl-[78px] pr-[6px]' : 'w-[248px] pl-2 pr-[6px]')
    : (isMac ? 'w-[308px] pl-[78px] pr-2' : 'w-[248px] pl-3 pr-2');
  const modKey = isMac ? '⌘' : 'Ctrl';
  const [remote,setRemote]=useState('');
  useEffect(()=>window.halfHarness.onRemoteStatus((enabled,pending)=>{
    setRemote(enabled?(pending?'等待配对':'共享中'):'');
  }),[]);
  const [maximized, setMaximized] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(title);
  const titleInputRef = useRef<HTMLInputElement | null>(null);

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
          <div className="flex items-center gap-2" title={`Half Harness v${APP_VERSION}`}>
            {brandStage ? (
              <PrereleaseLogo stage={brandStage} />
            ) : (
              <BrandLogo variant="lockup" size={16} className="shrink-0" />
            )}
          </div>

          <div className={`no-drag flex items-center ${brandStage ? 'hh-compact-nav' : 'gap-0.5'}`}>
            <button
              type="button"
              onClick={onToggleSidebar}
              data-active={sidebarOpen}
              title={t('top.toggleSidebar')}
              className="hh-btn-icon"
            >
              <PanelLeft className="h-4 w-4" />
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
            data-active={rightDrawerOpen}
            title={t('top.toggleDrawer')}
            className="hh-btn-icon"
          >
            <PanelRight className="h-4 w-4" />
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
              <PanelRight className="h-3.5 w-3.5" />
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
