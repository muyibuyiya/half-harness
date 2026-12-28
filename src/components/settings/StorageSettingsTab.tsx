import React, { useEffect, useState } from 'react';
import { FolderOpen, HardDrive, RefreshCw, Trash2 } from 'lucide-react';
import type { StorageCleanAction, StorageStatsSnapshot } from '../../types';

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
  onNotice: (msg: string) => void;
}> = ({ onNotice }) => {
  const [snap, setSnap] = useState<StorageStatsSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<StorageCleanAction | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await window.halfHarness.scanDeviceStorage();
      setSnap(res);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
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

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-[18px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
          设备存储
        </h2>
        <p className="mt-1 text-[12.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
          查看此电脑上 Half Harness 的本地存储空间占用情况并安全清理缓存数据。
        </p>
      </div>

      {/* Overview & Segmented Storage Bar */}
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
              Half Harness 占用{' '}
              <span className="tabular-nums">
                {snap ? formatBytes(snap.totalBytes) : '计算中…'}
              </span>
            </span>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void load()}
            className="hh-btn-secondary px-3 py-1 text-[11.5px]"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
            {loading ? '扫描中…' : '重新扫描'}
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
        className="divide-y rounded-2xl"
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

      {/* Folder Locations */}
      {snap && (
        <div>
          <h3 className="mb-2 text-[13px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
            本地数据目录
          </h3>
          <div
            className="flex items-center justify-between gap-3 rounded-2xl px-4 py-3"
            style={{
              backgroundColor: 'var(--hh-card)',
              border: '1px solid var(--hh-border)'
            }}
          >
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
              className="hh-btn-secondary shrink-0 px-3 py-1.5 text-[12px]"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              浏览
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
