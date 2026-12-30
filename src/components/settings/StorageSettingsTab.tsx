import React, { useEffect, useState } from 'react';
import { Folder, FolderOpen, HardDrive, Loader2, RefreshCw, Trash2 } from 'lucide-react';
import type {
  HarnessConfig,
  ProjectStorageItem,
  StorageCleanAction,
  StorageStatsSnapshot
} from '../../types';

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val >= 100 || idx === 0 ? Math.round(val) : val.toFixed(1)} ${units[idx]}`;
}

export const StorageSettingsTab: React.FC<{
  config: HarnessConfig;
  onUpdateConfig: (patch: Partial<HarnessConfig>) => Promise<void>;
  onNotice: (msg: string) => void;
}> = ({ config, onUpdateConfig, onNotice }) => {
  const [snap, setSnap] = useState<StorageStatsSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [projects, setProjects] = useState<ProjectStorageItem[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [projectTab, setProjectTab] = useState<'linked' | 'unlinked' | 'external'>('linked');
  const [busyAction, setBusyAction] = useState<StorageCleanAction | null>(null);

  const loadAppStorage = async () => {
    setLoading(true);
    try {
      const res = await window.halfHarness.scanDeviceStorage();
      setSnap(res);
    } finally {
      setLoading(false);
    }
  };

  const loadProjectStorage = async () => {
    setProjectsLoading(true);
    try {
      const list = await window.halfHarness.scanProjectStorage();
      setProjects(list);
    } finally {
      setProjectsLoading(false);
    }
  };

  const loadAll = () => {
    void loadAppStorage();
    void loadProjectStorage();
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleClean = async (action: StorageCleanAction, confirmText: string) => {
    if (!window.confirm(confirmText)) return;
    setBusyAction(action);
    try {
      const res = await window.halfHarness.cleanDeviceStorage(action);
      setSnap(res.snapshot);
      onNotice(
        res.freedBytes > 0
          ? `${res.message}（释放 ${formatBytes(res.freedBytes)}）`
          : res.message
      );
    } catch (err) {
      onNotice(err instanceof Error ? err.message : '清理失败');
    } finally {
      setBusyAction(null);
    }
  };

  const total = Math.max(1, snap?.totalBytes ?? 0);
  const ckptCat = snap?.categories.find((c) => c.id === 'checkpoints');
  const cacheCat = snap?.categories.find((c) => c.id === 'cache');
  const linkedProjects = projects.filter((p) => p.category === 'linked');
  const unlinkedProjects = projects.filter((p) => p.category === 'unlinked');
  const externalProjects = projects.filter((p) => p.category === 'external');
  const visibleProjects =
    projectTab === 'linked'
      ? linkedProjects
      : projectTab === 'unlinked'
        ? unlinkedProjects
        : externalProjects;
  const visibleTotalBytes = visibleProjects.reduce((sum, p) => sum + p.bytes, 0);
  const visibleHasPartial = visibleProjects.some((p) => p.partial);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-[18px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
          设备存储
        </h2>
        <p className="mt-1 text-[12.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
          查看此电脑上 Half Harness 应用数据与关联项目目录的本地存储占用情况。
        </p>
      </div>

      {/* Section 1: Half Harness App Data Overview */}
      <div
        className="rounded-2xl p-4"
        style={{
          backgroundColor: 'var(--hh-card)',
          border: '1px solid var(--hh-border)',
          boxShadow: 'var(--hh-bevel)'
        }}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <HardDrive className="h-4 w-4" style={{ color: 'var(--hh-accent)' }} />
            <span className="text-[14px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
              Half Harness 应用数据占用{' '}
              <span className="tabular-nums">
                {snap ? formatBytes(snap.totalBytes) : '计算中…'}
              </span>
            </span>
          </div>
          <button
            type="button"
            disabled={loading || projectsLoading}
            onClick={loadAll}
            className="hh-btn-secondary px-3 py-1 text-[11.5px]"
          >
            <RefreshCw className={`h-3 w-3 ${loading || projectsLoading ? 'animate-spin' : ''}`} />
            {loading || projectsLoading ? '扫描中…' : '重新扫描'}
          </button>
        </div>

        {/* Segmented bar */}
        <div
          className="mt-3.5 flex h-2.5 w-full overflow-hidden rounded-full"
          style={{ backgroundColor: 'var(--hh-well)' }}
        >
          {(snap?.categories ?? []).map((cat) => {
            const pct = (cat.bytes / total) * 100;
            if (pct <= 0) return null;
            return (
              <div
                key={cat.id}
                style={{
                  width: `${Math.max(1.2, pct)}%`,
                  backgroundColor: cat.color
                }}
                title={`${cat.label}: ${formatBytes(cat.bytes)}`}
              />
            );
          })}
        </div>

        {/* Legend breakdown */}
        <div className="mt-3.5 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {(snap?.categories ?? []).map((cat) => (
            <div key={cat.id} className="flex items-start gap-2 text-[12px]">
              <span
                className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: cat.color }}
              />
              <div className="min-w-0">
                <div className="truncate font-medium" style={{ color: 'var(--hh-fg-secondary)' }}>
                  {cat.label}
                </div>
                <div className="tabular-nums text-[11px]" style={{ color: 'var(--hh-fg-muted)' }}>
                  {formatBytes(cat.bytes)} · {cat.count} 项
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Quick Maintenance Actions */}
      <div
        className="divide-y divide-[var(--hh-border)] rounded-2xl"
        style={{
          backgroundColor: 'var(--hh-card)',
          border: '1px solid var(--hh-border)',
          borderColor: 'var(--hh-divider)'
        }}
      >
        <div className="flex items-center justify-between gap-4 px-4 py-3.5">
          <div>
            <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
              清理已归档对话
            </div>
            <div className="mt-0.5 text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
              当前有 {snap?.archivedConversations ?? 0} 个已归档对话（总对话 {snap?.totalConversations ?? 0} 个），清理后无法恢复。
            </div>
          </div>
          <button
            type="button"
            disabled={busyAction !== null || !snap || snap.archivedConversations === 0}
            onClick={() =>
              void handleClean(
                'clean_archived_conversations',
                `确定永久删除全部 ${snap?.archivedConversations ?? 0} 个已归档对话吗？此操作不可撤销。`
              )
            }
            className="hh-btn-secondary shrink-0 px-3 py-1.5 text-[12px]"
          >
            <Trash2 className="h-3.5 w-3.5" />
            {busyAction === 'clean_archived_conversations' ? '清理中…' : '清理归档'}
          </button>
        </div>

        <div className="flex items-center justify-between gap-4 px-4 py-3.5">
          <div>
            <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
              清理检查点快照
            </div>
            <div className="mt-0.5 text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
              当前占用 {formatBytes(ckptCat?.bytes ?? 0)}，清理后不影响当前工作区文件，但会清空历史撤回快照。
            </div>
          </div>
          <button
            type="button"
            disabled={busyAction !== null || !ckptCat || ckptCat.bytes === 0}
            onClick={() =>
              void handleClean(
                'clean_checkpoints',
                '确定清空所有本地检查点快照吗？这不会修改你当前项目中的文件，但旧对话将无法一键回滚。'
              )
            }
            className="hh-btn-secondary shrink-0 px-3 py-1.5 text-[12px]"
          >
            <Trash2 className="h-3.5 w-3.5" />
            {busyAction === 'clean_checkpoints' ? '清理中…' : '清理快照'}
          </button>
        </div>

        <div className="flex items-center justify-between gap-4 px-4 py-3.5">
          <div>
            <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
              清理应用缓存与日志
            </div>
            <div className="mt-0.5 text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
              清理 Electron 渲染缓存与旧日志文件（不影响对话、配置与 API 密钥）。
            </div>
          </div>
          <button
            type="button"
            disabled={busyAction !== null || !cacheCat || cacheCat.bytes === 0}
            onClick={() =>
              void handleClean('clean_cache', '确定清理应用缓存与旧日志吗？不会影响对话与配置。')
            }
            className="hh-btn-secondary shrink-0 px-3 py-1.5 text-[12px]"
          >
            <Trash2 className="h-3.5 w-3.5" />
            {busyAction === 'clean_cache' ? '清理中…' : '清理缓存'}
          </button>
        </div>
      </div>

      {/* Section 2: Project Folders (Horizontal 3-Category Tabs) */}
      <div>
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-[13.5px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
              项目空间
            </h3>
            <p className="mt-0.5 text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
              项目代码与素材位于你本机硬盘，不计入上方应用数据；按目录分类展示体积以便按需打开整理。
            </p>
          </div>
          {!projectsLoading && visibleProjects.length > 0 && (
            <span className="tabular-nums shrink-0 text-[11.5px] font-medium" style={{ color: 'var(--hh-fg-muted)' }}>
              本类合计 {visibleHasPartial ? '>' : ''}
              {formatBytes(visibleTotalBytes)}
            </span>
          )}
        </div>

        <div className="mb-2.5 flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'linked', label: '关联项目', count: linkedProjects.length },
              { id: 'unlinked', label: '未关联目录', count: unlinkedProjects.length },
              { id: 'external', label: '外部项目', count: externalProjects.length }
            ] as const
          ).map((tabItem) => {
            const active = projectTab === tabItem.id;
            return (
              <button
                key={tabItem.id}
                type="button"
                onClick={() => setProjectTab(tabItem.id)}
                className="rounded-full px-3 py-1 text-[12px] font-medium transition"
                style={{
                  backgroundColor: active ? 'var(--hh-accent-soft)' : 'var(--hh-well)',
                  color: active ? 'var(--hh-accent)' : 'var(--hh-fg-secondary)',
                  border: active ? '1px solid var(--hh-accent)' : '1px solid var(--hh-border)'
                }}
              >
                {tabItem.label}
                {!projectsLoading ? ` (${tabItem.count})` : ''}
              </button>
            );
          })}
        </div>

        <div
          className="divide-y divide-[var(--hh-border)] rounded-2xl"
          style={{
            backgroundColor: 'var(--hh-card)',
            border: '1px solid var(--hh-border)',
            borderColor: 'var(--hh-divider)'
          }}
        >
          {projectsLoading ? (
            <div
              className="flex items-center justify-center gap-2 py-6 text-[12px]"
              style={{ color: 'var(--hh-fg-muted)' }}
            >
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              正在异步计算各项目目录体积…
            </div>
          ) : visibleProjects.length === 0 ? (
            <div className="py-6 text-center text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
              {projectTab === 'linked'
                ? '默认项目目录下暂无已关联项目'
                : projectTab === 'unlinked'
                  ? '默认项目目录与临时目录下没有未关联的子文件夹'
                  : '暂无位于默认项目目录之外的外部关联项目'}
            </div>
          ) : (
            visibleProjects.map((proj) => (
              <div key={proj.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="flex min-w-0 flex-1 items-start gap-2.5">
                  <Folder
                    className="mt-0.5 h-4 w-4 shrink-0"
                    style={{
                      color: !proj.exists
                        ? 'var(--hh-fg-subtle)'
                        : proj.category === 'unlinked'
                          ? 'var(--hh-fg-muted)'
                          : 'var(--hh-accent)'
                    }}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                        {proj.name}
                      </span>
                      {proj.category === 'unlinked' ? (
                        <span
                          className="shrink-0 rounded-full px-1.5 py-0.5 text-[10px]"
                          style={{ backgroundColor: 'var(--hh-well)', color: 'var(--hh-fg-subtle)' }}
                        >
                          未关联
                        </span>
                      ) : (
                        <span
                          className="shrink-0 rounded-full px-1.5 py-0.5 text-[10px]"
                          style={{ backgroundColor: 'var(--hh-well)', color: 'var(--hh-fg-muted)' }}
                        >
                          {proj.conversationCount} 个对话
                        </span>
                      )}
                    </div>
                    <div
                      className="hh-code-font mt-0.5 truncate text-[11px]"
                      style={{ color: 'var(--hh-fg-muted)' }}
                      title={proj.path}
                    >
                      {proj.path}
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2.5">
                  <span
                    className="tabular-nums text-[12px] font-medium"
                    style={{ color: proj.exists ? 'var(--hh-fg-secondary)' : 'var(--hh-fg-subtle)' }}
                    title={proj.partial ? '目录文件较多，已达快速扫描上限，实际体积更大' : undefined}
                  >
                    {!proj.exists
                      ? '目录不存在'
                      : `${proj.partial ? '> ' : ''}${formatBytes(proj.bytes)}`}
                  </span>
                  <button
                    type="button"
                    disabled={!proj.exists}
                    onClick={() => void window.halfHarness.openFolder(proj.path)}
                    className="hh-btn-secondary px-2.5 py-1 text-[11.5px]"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    打开
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Section 3: Unified Local Directories */}
      <div>
        <h3 className="mb-2 text-[13.5px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
          本地数据与默认目录
        </h3>
        <div
          className="divide-y divide-[var(--hh-border)] rounded-2xl"
          style={{
            backgroundColor: 'var(--hh-card)',
            border: '1px solid var(--hh-border)',
            borderColor: 'var(--hh-divider)'
          }}
        >
          {snap && (
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <div className="text-[12.5px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                  应用数据文件夹
                </div>
                <div
                  className="hh-code-font mt-0.5 truncate text-[11px]"
                  style={{ color: 'var(--hh-fg-muted)' }}
                  title={snap.userDataDir}
                >
                  {snap.userDataDir}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void window.halfHarness.openFolder(snap.userDataDir)}
                className="hh-btn-secondary shrink-0 px-3 py-1 text-[11.5px]"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                浏览
              </button>
            </div>
          )}

          <div className="flex items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0">
              <div className="text-[12.5px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                默认项目目录
              </div>
              <div
                className="hh-code-font mt-0.5 truncate text-[11px]"
                style={{ color: 'var(--hh-fg-muted)' }}
                title={config.defaultProjectsDir}
              >
                {config.defaultProjectsDir}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => void window.halfHarness.openFolder(config.defaultProjectsDir)}
                className="hh-btn-secondary px-2.5 py-1 text-[11.5px]"
              >
                打开
              </button>
              <button
                type="button"
                onClick={async () => {
                  const nextCfg = await window.halfHarness.pickProjectsDir();
                  if (nextCfg) {
                    void onUpdateConfig({ defaultProjectsDir: nextCfg.defaultProjectsDir });
                    onNotice(`默认项目目录已更新：${nextCfg.defaultProjectsDir}`);
                  }
                }}
                className="hh-btn-secondary px-2.5 py-1 text-[11.5px]"
              >
                更改
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0">
              <div className="text-[12.5px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                临时工作目录
              </div>
              <div
                className="hh-code-font mt-0.5 truncate text-[11px]"
                style={{ color: 'var(--hh-fg-muted)' }}
                title={config.defaultScratchDir}
              >
                {config.defaultScratchDir}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => void window.halfHarness.openFolder(config.defaultScratchDir)}
                className="hh-btn-secondary px-2.5 py-1 text-[11.5px]"
              >
                打开
              </button>
              <button
                type="button"
                onClick={async () => {
                  const nextCfg = await window.halfHarness.pickScratchDir();
                  if (nextCfg) {
                    void onUpdateConfig({ defaultScratchDir: nextCfg.defaultScratchDir });
                    onNotice(`临时工作目录已更新：${nextCfg.defaultScratchDir}`);
                  }
                }}
                className="hh-btn-secondary px-2.5 py-1 text-[11.5px]"
              >
                更改
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
