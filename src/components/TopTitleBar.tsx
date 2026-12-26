import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  Copy,
  Download,
  GitBranch,
  Minus,
  PanelLeft,
  PanelRight,
  Plus,
  Search,
  Square,
  X
} from 'lucide-react';
import { useI18n } from '../i18n';
import { BrandLogo } from './BrandLogo';

export type CenterViewMode = 'chat' | 'trajectory' | 'context' | 'ensemble' | 'automations' | 'plugins';

export const TopTitleBar: React.FC<{
  title: string;
  gitBranch?: string;
  gitDirtyCount?: number;
  canGoBack: boolean;
  canGoForward: boolean;
  sidebarOpen: boolean;
  rightDrawerOpen: boolean;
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
  onOpenGitPanel: () => void;
  onSelectCenterView: (view: CenterViewMode) => void;
  onOpenCollabDrawer: () => void;
  onAddSplitPane: () => void;
}> = ({
  title,
  gitBranch,
  gitDirtyCount = 0,
  canGoBack,
  canGoForward,
  sidebarOpen,
  rightDrawerOpen,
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
  onOpenGitPanel,
  onSelectCenterView,
  onOpenCollabDrawer,
  onAddSplitPane
}) => {
  const { t } = useI18n();
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    void window.halfHarness.isWindowMaximized().then(setMaximized).catch(() => undefined);
    return window.halfHarness.onWindowMaximizedChange(setMaximized);
  }, []);

  return (
    <header className="drag-region relative flex h-[40px] w-full shrink-0 select-none items-center justify-between pr-0">
      {/* Left Zone: Brand + Back/Forward + Sidebar Toggle (aligned to 248px sidebar when open) + Left-aligned Conversation Title */}
      <div className="no-drag flex min-w-0 flex-1 items-center">
        <div
          className={`flex shrink-0 items-center justify-between pl-3 pr-2 transition-[width] duration-150 ${
            sidebarOpen ? 'w-[248px]' : 'w-auto gap-2'
          }`}
        >
          <div className="flex items-center gap-2" title="Half Harness v1.1.0">
            <BrandLogo size={18} className="shrink-0" />
            <span className="text-[13px] font-semibold tracking-tight" style={{ color: 'var(--hh-fg)' }}>
              Half Harness
            </span>
          </div>

          <div className="flex items-center gap-0.5">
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
              onClick={onToggleSidebar}
              data-active={sidebarOpen}
              title={t('top.toggleSidebar')}
              className="hh-btn-icon"
            >
              <PanelLeft className="h-4 w-4" />
            </button>
          </div>
        </div>

        {!sidebarOpen && (
          <span className="mr-2.5 h-3.5 w-px shrink-0" style={{ backgroundColor: 'var(--hh-divider)' }} />
        )}

        {/* Left-aligned Conversation Title anchored cleanly to main panel left edge */}
        <span
          title={title || t('top.newChat')}
          className="hidden max-w-[200px] truncate text-[13px] font-medium md:inline lg:max-w-[260px]"
          style={{ color: 'var(--hh-fg)' }}
        >
          {title || t('top.newChat')}
        </span>
      </div>

      {/* Center: Truly Centered Segmented View Switch (never shifts with title length) */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <nav className="no-drag pointer-events-auto hh-segmented text-[11.5px]">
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
        </nav>
      </div>

      {/* Right: Update Pill / Git Branch / Status / Add Pane / Search / Right-Drawer Toggle + Window Controls */}
      <div className="no-drag flex shrink-0 items-center">
        <div className="flex items-center gap-1.5 pr-2">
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
            onClick={onOpenSearch}
            title={`${t('top.search')} (Ctrl+K)`}
            className="hh-btn-icon"
          >
            <Search className="h-3.5 w-3.5" />
          </button>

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

        <span className="h-4 w-px" style={{ backgroundColor: 'var(--hh-divider)' }} />

        <div className="flex items-center">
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
      </div>
    </header>
  );
};
