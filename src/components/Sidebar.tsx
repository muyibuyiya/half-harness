import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Archive,
  ChevronDown,
  ChevronRight,
  Clock,
  Columns2,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Folder,
  FolderOpen,
  FolderPlus,
  LayoutGrid,
  Loader2,
  MessageSquare,
  MoreHorizontal,
  Palette,
  Pin,
  Plug,
  Plus,
  RotateCw,
  Settings,
  SlidersHorizontal,
  SquareTerminal,
  Trash2
} from 'lucide-react';
import { useI18n } from '../i18n';
import type { ConversationRecord, ProjectRecord, ThemeMode, UpdateProgressEvent } from '../types';
import { useContextMenu } from './ContextMenu';
import type { SettingsTab } from './SettingsModal';
import { HalfSkyIcon } from './HalfSkyIcon';

type GroupByMode = 'project' | 'time' | 'none';
type SortByMode = 'updated' | 'created' | 'title';
type FilterMode = 'all' | 'pinned' | 'liked' | 'running';

const UNASSIGNED_KEY = '__unassigned__';
const COLLAPSED_STORAGE_KEY = 'hh:sidebar-collapsed';

function loadCollapsedProjects(): Set<string> {
  try {
    const raw = window.localStorage.getItem(COLLAPSED_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter((v): v is string => typeof v === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

const confirmCopy = {
  'zh-CN': {
    more: '更多操作',
    copyName: '复制项目名称',
    deleteConvTitle: '删除对话',
    deleteConvDesc: (name: string) => `确定要永久删除对话「${name}」吗？此操作无法撤销。`,
    removeProjTitle: '从列表中移除项目',
    removeProjDesc: (name: string) => `确定要从侧栏移除项目「${name}」吗？这不会删除你磁盘上的任何本地文件。`,
    cancel: '取消',
    confirmDelete: '确认删除',
    confirmRemove: '确认移除'
  },
  'zh-TW': {
    more: '更多操作',
    copyName: '複製專案名稱',
    deleteConvTitle: '刪除對話',
    deleteConvDesc: (name: string) => `確定要永久刪除對話「${name}」嗎？此操作無法復原。`,
    removeProjTitle: '從清單中移除專案',
    removeProjDesc: (name: string) => `確定要從側欄移除專案「${name}」嗎？這不會刪除磁碟上的任何本機檔案。`,
    cancel: '取消',
    confirmDelete: '確認刪除',
    confirmRemove: '確認移除'
  },
  'en-US': {
    more: 'More actions',
    copyName: 'Copy project name',
    deleteConvTitle: 'Delete conversation',
    deleteConvDesc: (name: string) => `Permanently delete "${name}"? This action cannot be undone.`,
    removeProjTitle: 'Remove project from list',
    removeProjDesc: (name: string) => `Remove "${name}" from the sidebar? Your local files on disk will not be deleted.`,
    cancel: 'Cancel',
    confirmDelete: 'Delete',
    confirmRemove: 'Remove'
  },
  'ja-JP': {
    more: 'その他の操作',
    copyName: 'プロジェクト名をコピー',
    deleteConvTitle: '会話を削除',
    deleteConvDesc: (name: string) => `会話「${name}」を完全に削除しますか？この操作は元に戻せません。`,
    removeProjTitle: 'リストからプロジェクトを削除',
    removeProjDesc: (name: string) => `サイドバーから「${name}」を削除しますか？ディスク上のローカルファイルは削除されません。`,
    cancel: 'キャンセル',
    confirmDelete: '削除する',
    confirmRemove: 'リストから削除'
  }
} as const;

type PendingDelete =
  | { kind: 'conversation'; id: string; name: string }
  | { kind: 'project'; id: string; name: string };

function formatRelativeTime(ts: number): string {
  const diff = Math.max(0, Date.now() - ts);
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return '刚刚';
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d`;
  return `${Math.floor(days / 30)}mo`;
}

export const Sidebar: React.FC<{
  projects: ProjectRecord[];
  conversations: ConversationRecord[];
  activeProjectId: string | null;
  activeConversationId: string | null;
  runningConversationIds: Set<string>;
  approvalConversationIds?: Set<string>;
  unreadCompletedConversationIds?: Set<string>;
  automationsActiveCount: number;
  isAutomationsOpen: boolean;
  pluginsInstalledCount: number;
  isPluginsOpen: boolean;
  theme: ThemeMode;
  mcpToolCount: number;
  availableUpdateVersion?: string | null;
  updateProgress?: UpdateProgressEvent | null;
  onNewConversation: (projectId?: string | null) => void;
  onSelectConversation: (conv: ConversationRecord) => void;
  onRenameConversation: (id: string, title: string) => void;
  onTogglePinConversation: (id: string) => void;
  onToggleArchiveConversation: (id: string) => void;
  onExportConversation: (conv: ConversationRecord) => void;
  onDeleteConversation: (id: string) => void;
  onAddProject: () => void;
  onOpenProjectFolder: (path: string) => void;
  onDeleteProject: (id: string) => void;
  onOpenSettings: (tab?: SettingsTab) => void;
  onOpenUpdateModal: () => void;
  onOpenAutomations: () => void;
  onOpenPlugins: () => void;
  onOpenSplitCollab: () => void;
  onComputer?: () => void;
  onCycleTheme: () => void;
}> = ({
  projects,
  conversations,
  activeProjectId,
  activeConversationId,
  runningConversationIds,
  approvalConversationIds,
  unreadCompletedConversationIds,
  automationsActiveCount,
  isAutomationsOpen,
  pluginsInstalledCount,
  isPluginsOpen,
  theme,
  mcpToolCount,
  availableUpdateVersion,
  updateProgress,
  onNewConversation,
  onSelectConversation,
  onRenameConversation,
  onTogglePinConversation,
  onToggleArchiveConversation,
  onExportConversation,
  onDeleteConversation,
  onAddProject,
  onOpenProjectFolder,
  onDeleteProject,
  onOpenSettings,
  onOpenUpdateModal,
  onOpenAutomations,
  onOpenPlugins,
  onOpenSplitCollab,
  onComputer,
  onCycleTheme
}) => {
  const { t, locale } = useI18n();
  const c = confirmCopy[locale];
  const { openContextMenu, openContextMenuAt } = useContextMenu();
  const [collapsedProjects, setCollapsedProjects] = useState<Set<string>>(() => loadCollapsedProjects());
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
  const [expandedLimits, setExpandedLimits] = useState<Record<string, number>>({});
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');

  // AGY-style Sidebar Grouping / Sorting / Filtering / Archive state
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const [filterMenuPos, setFilterMenuPos] = useState<{ top: number; left: number } | null>(null);
  const [groupBy, setGroupBy] = useState<GroupByMode>('project');
  const [sortBy, setSortBy] = useState<SortByMode>('updated');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [archivedOnly, setArchivedOnly] = useState(false);
  const filterPopoverRef = useRef<HTMLDivElement | null>(null);
  const filterMenuPortalRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!filterMenuOpen) return;
    const updatePos = () => {
      const rect = filterPopoverRef.current?.getBoundingClientRect();
      if (!rect) return;
      const menuW = 224;
      const left = Math.max(10, Math.min(rect.right - menuW, window.innerWidth - menuW - 10));
      const top = Math.min(rect.bottom + 6, window.innerHeight - 220);
      setFilterMenuPos({ top, left });
    };
    updatePos();
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      const inTrigger = filterPopoverRef.current?.contains(target);
      const inPortal = filterMenuPortalRef.current?.contains(target);
      if (!inTrigger && !inPortal) {
        setFilterMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFilterMenuOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', updatePos);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', updatePos);
    };
  }, [filterMenuOpen]);

  const toggleProject = (id: string) => {
    setCollapsedProjects((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      try {
        window.localStorage.setItem(COLLAPSED_STORAGE_KEY, JSON.stringify(Array.from(next)));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  };

  useEffect(() => {
    if (!pendingDelete) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPendingDelete(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pendingDelete]);

  const commitRename = () => {
    if (renamingId && renameText.trim()) {
      onRenameConversation(renamingId, renameText.trim());
    }
    setRenamingId(null);
    setRenameText('');
  };

  const filteredAndSorted = useMemo(() => {
    const base = conversations.filter((c) => {
      const isArch = Boolean(c.archived);
      if (archivedOnly ? !isArch : isArch) return false;
      if (filterMode === 'pinned') return Boolean(c.pinned);
      if (filterMode === 'running') return runningConversationIds.has(c.id);
      if (filterMode === 'liked') {
        return c.panes.some((p) => p.messages.some((m) => m.feedback === 'up'));
      }
      return true;
    });

    return [...base].sort((a, b) => {
      const pinDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
      if (pinDiff !== 0) return pinDiff;
      if (sortBy === 'created') return b.createdAt - a.createdAt;
      if (sortBy === 'title') return (a.title || '').localeCompare(b.title || '');
      return b.updatedAt - a.updatedAt;
    });
  }, [conversations, archivedOnly, filterMode, sortBy, runningConversationIds]);

  const hasNonDefaultFilter =
    groupBy !== 'project' || sortBy !== 'updated' || filterMode !== 'all' || archivedOnly;

  const renderConvRow = (conv: ConversationRecord) => {
    const isActive = !isAutomationsOpen && !isPluginsOpen && activeConversationId === conv.id;
    const isRunning = runningConversationIds.has(conv.id);
    const isAwaitingApproval = Boolean(approvalConversationIds?.has(conv.id));
    const isUnreadCompleted = Boolean(unreadCompletedConversationIds?.has(conv.id));
    const isRenaming = renamingId === conv.id;

    const convMenuItems = [
      {
        id: 'rename',
        label: t('side.rename'),
        icon: <Edit3 className="h-3.5 w-3.5" />,
        onClick: () => {
          setRenamingId(conv.id);
          setRenameText(conv.title || t('top.newChat'));
        }
      },
      {
        id: 'pin',
        label: conv.pinned ? t('side.unpin') : t('side.pin'),
        icon: <Pin className="h-3.5 w-3.5" />,
        onClick: () => onTogglePinConversation(conv.id)
      },
      {
        id: 'archive',
        label: conv.archived ? '取消归档' : '归档对话',
        icon: <Archive className="h-3.5 w-3.5" />,
        onClick: () => onToggleArchiveConversation(conv.id)
      },
      {
        id: 'export-md',
        label: t('side.exportMd'),
        icon: <Download className="h-3.5 w-3.5" />,
        onClick: () => onExportConversation(conv)
      },
      {
        id: 'delete',
        label: t('side.delete'),
        icon: <Trash2 className="h-3.5 w-3.5" />,
        danger: true,
        dividerBefore: true,
        onClick: () =>
          setPendingDelete({
            kind: 'conversation',
            id: conv.id,
            name: conv.title || t('top.newChat')
          })
      }
    ];

    return (
      <div
        key={conv.id}
        onContextMenu={(e) => openContextMenu(e, convMenuItems)}
        className="group flex items-center justify-between gap-1.5 rounded-xl px-2.5 py-1.5 text-[12.5px] transition"
        style={{
          backgroundColor: isActive ? 'var(--hh-selected)' : 'transparent',
          color: isActive ? 'var(--hh-fg)' : 'var(--hh-fg-secondary)',
          fontWeight: isActive ? 500 : 400
        }}
        onMouseEnter={(e) => {
          if (!isActive) e.currentTarget.style.backgroundColor = 'var(--hh-muted)';
        }}
        onMouseLeave={(e) => {
          if (!isActive) e.currentTarget.style.backgroundColor = 'transparent';
        }}
      >
        {isRenaming ? (
          <input
            autoFocus
            value={renameText}
            onChange={(e) => setRenameText(e.target.value)}
            onBlur={commitRename}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitRename();
              if (e.key === 'Escape') setRenamingId(null);
            }}
            className="w-full rounded-md px-1.5 py-0.5 text-[12.5px] outline-none"
            style={{
              backgroundColor: 'var(--hh-card)',
              border: '1px solid var(--hh-accent)',
              color: 'var(--hh-fg)'
            }}
          />
        ) : (
          <>
            <button
              type="button"
              onClick={() => onSelectConversation(conv)}
              className="flex min-w-0 flex-1 items-center gap-1.5 truncate text-left"
            >
              {conv.pinned && <Pin className="h-3 w-3 shrink-0 opacity-60" />}
              {conv.archived && <Archive className="h-3 w-3 shrink-0 opacity-50" />}
              <span className="truncate">{conv.title || t('top.newChat')}</span>
            </button>

            <div className="flex shrink-0 items-center gap-1">
              {isAwaitingApproval ? (
                <span
                  title="等待你确认（审批或提问）"
                  className="h-2 w-2 animate-pulse rounded-full"
                  style={{ backgroundColor: 'var(--hh-amber)' }}
                />
              ) : isRunning ? (
                <span
                  title="后台运行中"
                  className="h-2 w-2 animate-pulse rounded-full"
                  style={{ backgroundColor: 'var(--hh-accent)' }}
                />
              ) : isUnreadCompleted ? (
                <span
                  title="后台已完成，点击查看"
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: '#10b981' }}
                />
              ) : (
                <span
                  className="tabular-nums text-[11px] group-hover:hidden"
                  style={{ color: 'var(--hh-fg-subtle)' }}
                >
                  {formatRelativeTime(conv.updatedAt)}
                </span>
              )}
              <button
                type="button"
                title={c.more}
                aria-label={c.more}
                onClick={(e) => {
                  e.stopPropagation();
                  openContextMenuAt(e.currentTarget, convMenuItems);
                }}
                className="hidden rounded-md p-0.5 transition hover:bg-black/10 dark:hover:bg-white/10 group-hover:block"
                style={{ color: 'var(--hh-fg-muted)' }}
              >
                <MoreHorizontal className="h-3.5 w-3.5" />
              </button>
            </div>
          </>
        )}
      </div>
    );
  };

  const timeBuckets = useMemo(() => {
    const now = Date.now();
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const todayTs = startOfToday.getTime();
    const weekTs = now - 7 * 86_400_000;

    return [
      { key: 'today', label: t('side.today'), items: filteredAndSorted.filter((c) => c.updatedAt >= todayTs) },
      {
        key: 'week',
        label: t('side.week'),
        items: filteredAndSorted.filter((c) => c.updatedAt < todayTs && c.updatedAt >= weekTs)
      },
      { key: 'older', label: t('side.older'), items: filteredAndSorted.filter((c) => c.updatedAt < weekTs) }
    ].filter((b) => b.items.length > 0);
  }, [filteredAndSorted, t]);

  const unassociatedConvs = filteredAndSorted.filter((c) => !c.projectId);

  const cycleGroupBy = () => {
    const order: GroupByMode[] = ['project', 'time', 'none'];
    setGroupBy(order[(order.indexOf(groupBy) + 1) % order.length]);
  };
  const cycleSortBy = () => {
    const order: SortByMode[] = ['updated', 'created', 'title'];
    setSortBy(order[(order.indexOf(sortBy) + 1) % order.length]);
  };
  const cycleFilterMode = () => {
    const order: FilterMode[] = ['all', 'pinned', 'liked', 'running'];
    setFilterMode(order[(order.indexOf(filterMode) + 1) % order.length]);
  };

  const groupLabel =
    groupBy === 'project'
      ? t('side.groupProject')
      : groupBy === 'time'
        ? t('side.groupTime')
        : t('side.groupNone');
  const sortLabel =
    sortBy === 'updated'
      ? t('side.sortUpdated')
      : sortBy === 'created'
        ? t('side.sortCreated')
        : t('side.sortTitle');
  const filterLabel =
    filterMode === 'all'
      ? t('side.filterAll')
      : filterMode === 'pinned'
        ? t('side.filterPinned')
        : filterMode === 'liked'
          ? t('side.filterLiked')
          : t('side.filterRunning');

  return (
    <aside
      className="flex h-full w-[248px] shrink-0 flex-col select-none"
      style={{ backgroundColor: 'transparent', color: 'var(--hh-fg-secondary)' }}
    >
      {/* Primary CTA & Quick Nav */}
      <div className="space-y-1 px-2.5 pb-2 pt-0.5">
        <button
          type="button"
          onClick={() => onNewConversation(undefined)}
          className="hh-btn-secondary w-full justify-start px-3.5 py-2 text-[12.5px]"
        >
          <Plus className="h-4 w-4" style={{ color: 'var(--hh-fg-muted)' }} />
          <span>{t('side.newChat')}</span>
        </button>

        <div className="pt-1">
          <button
            type="button"
            onClick={onOpenAutomations}
            className="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-[13px] transition"
            style={{
              backgroundColor: isAutomationsOpen ? 'var(--hh-selected)' : 'transparent',
              color: isAutomationsOpen ? 'var(--hh-fg)' : undefined,
              fontWeight: isAutomationsOpen ? 500 : 400
            }}
            onMouseEnter={(e) => {
              if (!isAutomationsOpen) e.currentTarget.style.backgroundColor = 'var(--hh-muted)';
            }}
            onMouseLeave={(e) => {
              if (!isAutomationsOpen) e.currentTarget.style.backgroundColor = 'transparent';
            }}
          >
            <span className="flex items-center gap-2.5">
              <Clock className="h-4 w-4" style={{ color: 'var(--hh-fg-muted)' }} />
              <span>{t('side.automations')}</span>
            </span>
            {automationsActiveCount > 0 && (
              <span
                className="tabular-nums rounded-full px-1.5 py-0.5 text-[10px] font-medium"
                style={{ backgroundColor: 'var(--hh-accent-soft)', color: 'var(--hh-accent)' }}
              >
                {automationsActiveCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onOpenPlugins}
            className="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-[13px] transition"
            style={{
              backgroundColor: isPluginsOpen ? 'var(--hh-selected)' : 'transparent',
              color: isPluginsOpen ? 'var(--hh-fg)' : undefined,
              fontWeight: isPluginsOpen ? 500 : 400
            }}
            onMouseEnter={(e) => {
              if (!isPluginsOpen) e.currentTarget.style.backgroundColor = 'var(--hh-muted)';
            }}
            onMouseLeave={(e) => {
              if (!isPluginsOpen) e.currentTarget.style.backgroundColor = 'transparent';
            }}
          >
            <span className="flex items-center gap-2.5">
              <LayoutGrid className="h-4 w-4" style={{ color: 'var(--hh-fg-muted)' }} />
              <span>{t('side.plugins')}</span>
            </span>
            {pluginsInstalledCount > 0 && (
              <span
                className="tabular-nums rounded-full px-1.5 py-0.5 text-[10px] font-medium"
                style={{ backgroundColor: 'var(--hh-accent-soft)', color: 'var(--hh-accent)' }}
              >
                {pluginsInstalledCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onOpenSplitCollab}
            className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-[13px] transition"
            onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
            onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
          >
            <Columns2 className="h-4 w-4" style={{ color: 'var(--hh-fg-muted)' }} />
            <span>{t('side.ensemble')}</span>
          </button>
        </div>
      </div>

      {/* Projects & Conversations Tree + Filter/Group/Sort/Archive Popover */}
      <div className="hh-sidebar-scroll min-h-0 flex-1 space-y-4 overflow-y-auto px-2.5 pb-7 pt-2">
        <div>
          <div className="relative mb-1.5 flex items-center justify-between px-2">
            <span className="text-[11.5px] font-medium" style={{ color: 'var(--hh-fg-muted)' }}>
              {archivedOnly ? t('side.archivedChats') : groupBy === 'project' ? t('side.projects') : t('side.convList')}
            </span>

            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={onAddProject}
                title="添加本地工作区文件夹"
                className="hh-btn-icon !h-6 !w-6"
              >
                <FolderPlus className="h-3.5 w-3.5" />
              </button>

              <div ref={filterPopoverRef} className="relative">
                <button
                  type="button"
                  data-active={filterMenuOpen || hasNonDefaultFilter}
                  onClick={() => setFilterMenuOpen((v) => !v)}
                  title="分组、排序、筛选与归档"
                  className="hh-btn-icon !h-6 !w-6"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                </button>

                {filterMenuOpen &&
                  filterMenuPos &&
                  createPortal(
                    <div
                      ref={filterMenuPortalRef}
                      style={{ top: filterMenuPos.top, left: filterMenuPos.left }}
                      className="hh-popover-surface fixed z-[9999] w-[224px] overflow-hidden rounded-2xl p-1.5 text-[12.5px]"
                    >
                      <button
                        type="button"
                        onClick={cycleGroupBy}
                        className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 transition"
                        style={{ color: 'var(--hh-fg)' }}
                        onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
                        onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                      >
                        <span>{t('side.groupBy')}</span>
                        <span className="flex items-center gap-1 text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                          {groupLabel}
                          <ChevronRight className="h-3.5 w-3.5 opacity-60" />
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={cycleSortBy}
                        className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 transition"
                        style={{ color: 'var(--hh-fg)' }}
                        onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
                        onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                      >
                        <span>{t('side.sortBy')}</span>
                        <span className="flex items-center gap-1 text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                          {sortLabel}
                          <ChevronRight className="h-3.5 w-3.5 opacity-60" />
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={cycleFilterMode}
                        className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 transition"
                        style={{ color: 'var(--hh-fg)' }}
                        onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
                        onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                      >
                        <span>{t('side.filter')}</span>
                        <span className="flex items-center gap-1 text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                          {filterLabel}
                          <ChevronRight className="h-3.5 w-3.5 opacity-60" />
                        </span>
                      </button>

                      <div
                        className="mt-1 flex items-center justify-between rounded-xl px-2.5 py-2"
                        style={{ borderTop: '1px solid var(--hh-divider)', color: 'var(--hh-fg)' }}
                      >
                        <span>{t('side.archivedOnly')}</span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={archivedOnly}
                          onClick={() => setArchivedOnly((v) => !v)}
                          className="relative inline-flex h-[20px] w-[36px] shrink-0 cursor-pointer items-center rounded-full transition-colors"
                          style={{
                            backgroundColor: archivedOnly ? 'var(--hh-accent)' : 'var(--hh-border-strong)'
                          }}
                        >
                          <span
                            className="inline-block h-[16px] w-[16px] transform rounded-full bg-white shadow-sm transition-transform"
                            style={{ transform: archivedOnly ? 'translateX(18px)' : 'translateX(2px)' }}
                          />
                        </button>
                      </div>

                      {hasNonDefaultFilter && (
                        <button
                          type="button"
                          onClick={() => {
                            setGroupBy('project');
                            setSortBy('updated');
                            setFilterMode('all');
                            setArchivedOnly(false);
                          }}
                          className="mt-1 w-full rounded-xl px-2.5 py-1.5 text-center text-[11.5px] font-medium transition"
                          style={{ color: 'var(--hh-accent)' }}
                          onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-accent-soft)')}
                          onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                        >
                          重置筛选条件
                        </button>
                      )}
                    </div>,
                    document.body
                  )}
              </div>
            </div>
          </div>

          {/* Render Mode A: Grouped by Project */}
          {groupBy === 'project' && !archivedOnly && (
            <>
              {projects.length === 0 ? (
                <button
                  type="button"
                  onClick={onAddProject}
                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[12px] transition"
                  style={{
                    color: 'var(--hh-fg-muted)',
                    border: '1px dashed var(--hh-border-strong)'
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
                  onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                >
                  <FolderPlus className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('side.addProject')}</span>
                </button>
              ) : (
                <div className="space-y-1">
                  {projects.map((proj) => {
                    const isCollapsed = collapsedProjects.has(proj.id);
                    const projConvs = filteredAndSorted.filter((c) => c.projectId === proj.id);
                    const limit = expandedLimits[proj.id] ?? 5;
                    const visibleConvs = projConvs.slice(0, limit);
                    const hiddenCount = Math.max(0, projConvs.length - visibleConvs.length);

                    const projectMenuItems = [
                      {
                        id: 'new-in-proj',
                        label: '在此项目中新建对话',
                        icon: <Plus className="h-3.5 w-3.5" />,
                        onClick: () => onNewConversation(proj.id)
                      },
                      {
                        id: 'open-ide',
                        label: '在外部 IDE 中打开',
                        icon: <ExternalLink className="h-3.5 w-3.5" />,
                        onClick: () => void window.halfHarness.openInIde(proj.path)
                      },
                      {
                        id: 'open-ext-term',
                        label: '在外部终端中打开',
                        icon: <SquareTerminal className="h-3.5 w-3.5" />,
                        onClick: () => void window.halfHarness.openExternalTerminal(proj.path)
                      },
                      {
                        id: 'open-folder',
                        label: '在资源管理器中打开',
                        icon: <ExternalLink className="h-3.5 w-3.5" />,
                        onClick: () => onOpenProjectFolder(proj.path)
                      },
                      {
                        id: 'copy-name',
                        label: c.copyName,
                        icon: <Copy className="h-3.5 w-3.5" />,
                        onClick: () => void navigator.clipboard.writeText(proj.name)
                      },
                      {
                        id: 'copy-path',
                        label: '复制项目路径',
                        icon: <Copy className="h-3.5 w-3.5" />,
                        onClick: () => void navigator.clipboard.writeText(proj.path)
                      },
                      {
                        id: 'remove-proj',
                        label: '从列表中移除项目',
                        icon: <Trash2 className="h-3.5 w-3.5" />,
                        danger: true,
                        dividerBefore: true,
                        onClick: () =>
                          setPendingDelete({
                            kind: 'project',
                            id: proj.id,
                            name: proj.name
                          })
                      }
                    ];

                    return (
                      <div key={proj.id}>
                        <div
                          onContextMenu={(e) => openContextMenu(e, projectMenuItems)}
                          className="group flex items-center justify-between rounded-xl px-2 py-1.5 text-[12.5px] font-medium transition"
                          style={{
                            color:
                              activeProjectId === proj.id ? 'var(--hh-fg)' : 'var(--hh-fg-secondary)'
                          }}
                          onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
                          onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                        >
                          <button
                            type="button"
                            onClick={() => toggleProject(proj.id)}
                            title={proj.path}
                            className="flex min-w-0 flex-1 items-center gap-2 text-left"
                          >
                            {isCollapsed ? (
                              <Folder className="h-4 w-4 shrink-0" style={{ color: 'var(--hh-fg-muted)' }} />
                            ) : (
                              <FolderOpen className="h-4 w-4 shrink-0" style={{ color: 'var(--hh-fg-muted)' }} />
                            )}
                            <span className="truncate">{proj.name}</span>
                          </button>

                          <div className="flex items-center gap-0.5 opacity-0 transition group-hover:opacity-100">
                            <button
                              type="button"
                              title={c.more}
                              aria-label={c.more}
                              onClick={(e) => {
                                e.stopPropagation();
                                openContextMenuAt(e.currentTarget, projectMenuItems);
                              }}
                              className="rounded-md p-0.5 transition hover:bg-black/10 dark:hover:bg-white/10"
                              style={{ color: 'var(--hh-fg-muted)' }}
                            >
                              <MoreHorizontal className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              title="在此项目中新建对话"
                              onClick={(e) => {
                                e.stopPropagation();
                                onNewConversation(proj.id);
                              }}
                              className="rounded-md p-0.5 transition hover:bg-black/10 dark:hover:bg-white/10"
                              style={{ color: 'var(--hh-fg-muted)' }}
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        {!isCollapsed && (
                          <div className="mt-0.5 space-y-0.5 pl-2">
                            {visibleConvs.map(renderConvRow)}
                            {hiddenCount > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedLimits((prev) => ({ ...prev, [proj.id]: limit + 5 }))
                                }
                                className="w-full rounded-lg px-2.5 py-1 text-left text-[11.5px]"
                                style={{ color: 'var(--hh-fg-muted)' }}
                              >
                                展开其余 {hiddenCount} 个会话
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {unassociatedConvs.length > 0 && (() => {
                const isUnassignedCollapsed = collapsedProjects.has(UNASSIGNED_KEY);
                return (
                  <div className="mt-2">
                    <div
                      className="group flex items-center justify-between rounded-xl px-2 py-1.5 text-[12.5px] font-medium transition"
                      style={{ color: 'var(--hh-fg-secondary)' }}
                      onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
                      onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                    >
                      <button
                        type="button"
                        onClick={() => toggleProject(UNASSIGNED_KEY)}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      >
                        <MessageSquare className="h-4 w-4 shrink-0" style={{ color: 'var(--hh-fg-muted)' }} />
                        <span className="truncate">{t('side.unassociated')}</span>
                        {isUnassignedCollapsed && (
                          <span
                            className="tabular-nums rounded-full px-1.5 py-0.2 text-[10px]"
                            style={{ backgroundColor: 'var(--hh-well)', color: 'var(--hh-fg-subtle)' }}
                          >
                            {unassociatedConvs.length}
                          </span>
                        )}
                      </button>
                      <div className="flex items-center gap-0.5 opacity-0 transition group-hover:opacity-100">
                        <button
                          type="button"
                          title="新建自由对话"
                          onClick={(e) => {
                            e.stopPropagation();
                            onNewConversation(null);
                          }}
                          className="rounded-md p-0.5 transition hover:bg-black/10 dark:hover:bg-white/10"
                          style={{ color: 'var(--hh-fg-muted)' }}
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    {!isUnassignedCollapsed && (
                      <div className="mt-0.5 space-y-0.5 pl-2">{unassociatedConvs.map(renderConvRow)}</div>
                    )}
                  </div>
                );
              })()}
            </>
          )}

          {/* Render Mode B: Grouped by Time */}
          {groupBy === 'time' && !archivedOnly && (
            <div className="space-y-3">
              {timeBuckets.length === 0 ? (
                <div className="px-2 py-4 text-center text-[11.5px]" style={{ color: 'var(--hh-fg-subtle)' }}>
                  暂无匹配对话
                </div>
              ) : (
                timeBuckets.map((b) => (
                  <div key={b.key}>
                    <div className="mb-1 px-2 text-[11px] font-medium" style={{ color: 'var(--hh-fg-subtle)' }}>
                      {b.label}
                    </div>
                    <div className="space-y-0.5">{b.items.map(renderConvRow)}</div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* Render Mode C: Flat List or Archived Only */}
          {(groupBy === 'none' || archivedOnly) && (
            <div className="space-y-0.5">
              {filteredAndSorted.length === 0 ? (
                <div className="px-2 py-4 text-center text-[11.5px]" style={{ color: 'var(--hh-fg-subtle)' }}>
                  {archivedOnly ? '暂无已归档对话' : '暂无匹配对话'}
                </div>
              ) : (
                filteredAndSorted.map(renderConvRow)
              )}
            </div>
          )}
        </div>
      </div>

      {/* Sidebar Footer (borderless — list above fades cleanly via alpha mask) */}
      <div className="flex items-center justify-between gap-1.5 px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => onOpenSettings('general')}
            className="inline-flex shrink-0 items-center gap-2 rounded-xl px-2.5 py-1.5 text-[13px] font-medium transition"
            style={{ color: 'var(--hh-fg-secondary)' }}
            onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
            onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
          >
            <Settings className="h-4 w-4" />
            <span>{t('side.settings')}</span>
          </button>

          {(() => {
            const isReady = updateProgress?.stage === 'ready' && Boolean(updateProgress.filePath);
            const isDownloading =
              updateProgress?.stage === 'downloading' || updateProgress?.stage === 'verifying';
            if (!isReady && !isDownloading && !availableUpdateVersion) return null;

            return (
              <button
                type="button"
                onClick={onOpenUpdateModal}
                title={
                  isReady
                    ? `新版本 v${availableUpdateVersion ?? ''} 已下载就绪，点击立即重启并更新`
                    : isDownloading
                      ? `正在后台下载更新… ${updateProgress?.percent ?? 0}%（点击查看进度）`
                      : `发现新版本 v${availableUpdateVersion}，点击查看更新并下载`
                }
                className="inline-flex min-w-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold transition hover:opacity-90"
                style={
                  isReady
                    ? { backgroundColor: 'var(--hh-green-bg)', color: 'var(--hh-green)' }
                    : { backgroundColor: 'var(--hh-accent-soft)', color: 'var(--hh-accent)' }
                }
              >
                {isReady ? (
                  <>
                    <RotateCw className="h-3 w-3 shrink-0" />
                    <span className="truncate">重启更新</span>
                  </>
                ) : isDownloading ? (
                  <>
                    <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
                    <span className="tabular-nums truncate">
                      {updateProgress?.stage === 'verifying'
                        ? '校验中'
                        : `${updateProgress?.percent ?? 0}%`}
                    </span>
                  </>
                ) : (
                  <>
                    <span
                      className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full"
                      style={{ backgroundColor: 'var(--hh-accent)' }}
                    />
                    <span className="truncate">v{availableUpdateVersion}</span>
                  </>
                )}
              </button>
            );
          })()}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onCycleTheme}
            title={`当前主题: ${theme}（点击快速切换）`}
            className="hh-btn-icon shrink-0"
          >
            <Palette className="h-3.5 w-3.5" />
          </button>
          {onComputer && (
            <button type="button" onClick={onComputer} className="hh-btn-icon"
              title={locale === 'en-US' ? 'HalfSky · Computer Use' : locale === 'ja-JP' ? 'HalfSky · デスクトップ操作' : 'HalfSky · 桌面操控'}
              aria-label="HalfSky" aria-haspopup="dialog">
              <HalfSkyIcon size={17} />
            </button>
          )}
        </div>
      </div>
      {pendingDelete &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-[10020] flex items-center justify-center bg-black/30 p-4 backdrop-blur-xs"
            onClick={() => setPendingDelete(null)}
          >
            <div
              className="hh-popover-surface w-full max-w-[360px] rounded-2xl p-5 shadow-2xl"
              style={{ color: 'var(--hh-fg)' }}
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className="text-[15px] font-semibold">
                {pendingDelete.kind === 'conversation' ? c.deleteConvTitle : c.removeProjTitle}
              </h3>
              <p className="mt-2 text-[13px] leading-relaxed" style={{ color: 'var(--hh-fg-secondary)' }}>
                {pendingDelete.kind === 'conversation'
                  ? c.deleteConvDesc(pendingDelete.name)
                  : c.removeProjDesc(pendingDelete.name)}
              </p>
              <div className="mt-5 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingDelete(null)}
                  className="hh-btn-secondary px-3.5 py-1.5 text-[12.5px]"
                >
                  {c.cancel}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const target = pendingDelete;
                    setPendingDelete(null);
                    if (target.kind === 'conversation') onDeleteConversation(target.id);
                    else onDeleteProject(target.id);
                  }}
                  className="rounded-full bg-red-600 px-4 py-1.5 text-[12.5px] font-medium text-white transition hover:bg-red-700"
                >
                  {pendingDelete.kind === 'conversation' ? c.confirmDelete : c.confirmRemove}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </aside>
  );
};
