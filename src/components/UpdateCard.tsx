import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  RefreshCw,
  RotateCw,
  ShieldCheck,
  X
} from 'lucide-react';
import { APP_VERSION } from '../../shared/version';
import type { UpdateCheckResult, UpdateProgressEvent } from '../types';
import { MarkdownRenderer } from './MarkdownRenderer';

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const UpdateCard: React.FC<{
  autoCheckUpdates: boolean;
  initialResult?: UpdateCheckResult | null;
  onToggleAutoCheck: (next: boolean) => void;
  onReopenOnboarding?: () => void;
  onUpdateFound?: (res: UpdateCheckResult) => void;
}> = ({
  autoCheckUpdates,
  initialResult = null,
  onToggleAutoCheck,
  onReopenOnboarding,
  onUpdateFound
}) => {
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<UpdateCheckResult | null>(initialResult);
  const [progress, setProgress] = useState<UpdateProgressEvent | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  useEffect(() => {
    if (initialResult) setResult(initialResult);
  }, [initialResult]);

  // Hydrate live/completed download state from Main Process whenever UpdateCard mounts
  useEffect(() => {
    let alive = true;
    void window.halfHarness
      .getUpdateState()
      .then((state) => {
        if (!alive) return;
        if (state.result) setResult(state.result);
        if (state.progress) setProgress(state.progress);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    return window.halfHarness.onUpdateProgress((ev) => {
      if (ev.stage === 'idle') {
        setProgress(null);
        return;
      }
      setProgress(ev);
      if (ev.stage === 'error' && ev.error) {
        setStatusNote(ev.error);
      } else if (ev.stage === 'canceled') {
        setStatusNote('已取消下载');
      }
    });
  }, []);

  const handleCheck = async () => {
    setChecking(true);
    setStatusNote(null);
    try {
      const res = await window.halfHarness.checkForUpdates();
      setResult(res);
      if (res.status === 'available' || res.status === 'up-to-date') {
        onUpdateFound?.(res);
      }
      if (res.status === 'up-to-date') {
        setProgress(null);
      } else if (res.status === 'available') {
        const latestState = await window.halfHarness.getUpdateState().catch(() => null);
        setProgress(
          latestState?.progress && latestState.progress.stage !== 'idle'
            ? latestState.progress
            : null
        );
      } else if (res.status === 'error' && res.error) {
        setStatusNote(res.error);
      }
    } finally {
      setChecking(false);
    }
  };

  const handleDownload = async () => {
    if (!result?.downloadUrl || !result.assetName) return;
    setStatusNote(null);
    setProgress({ stage: 'downloading', downloadedBytes: 0, totalBytes: result.assetSize ?? 0, percent: 0 });
    const res = await window.halfHarness.downloadUpdate({
      downloadUrl: result.downloadUrl,
      assetName: result.assetName,
      expectedSha256: result.expectedSha256
    });
    if (!res.ok && res.error) {
      setStatusNote(res.error);
      const state = await window.halfHarness.getUpdateState();
      setProgress(state.progress);
      if (state.result) setResult(state.result);
    }
  };

  const handleInstall = async () => {
    if (!progress?.filePath) return;
    const res = await window.halfHarness.installUpdate(progress.filePath);
    if (!res.ok && res.error) {
      setStatusNote(res.error);
    } else if (res.message) {
      setStatusNote(res.message);
    }
  };

  const isWindows = !window.halfHarness?.platform || window.halfHarness.platform === 'win32';
  const isMac = window.halfHarness?.platform === 'darwin';
  const isDownloading = progress?.stage === 'downloading' || progress?.stage === 'verifying';
  const isReady =
    progress?.stage === 'ready' &&
    Boolean(progress.filePath) &&
    result?.status === 'available' &&
    Boolean(result.expectedSha256) &&
    progress.sha256 === result.expectedSha256 &&
    progress.assetName === result.assetName && progress.version === result.latestVersion;

  return (
    <div
      className="space-y-3 rounded-2xl p-4 text-[13px]"
      style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="font-medium" style={{ color: 'var(--hh-fg)' }}>
            当前版本
          </span>
          <span
            className="hh-code-font rounded-full px-2.5 py-0.5 text-[12px] font-medium"
            style={{ backgroundColor: 'var(--hh-well)', color: 'var(--hh-fg-secondary)' }}
          >
            v{APP_VERSION}
          </span>
          {result?.status === 'up-to-date' && (
            <span
              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium"
              style={{ backgroundColor: 'var(--hh-green-bg)', color: 'var(--hh-green)' }}
            >
              <CheckCircle2 className="h-3 w-3" />
              已是最新版本
            </span>
          )}
          {result?.status === 'available' && result.latestVersion && (
            <span
              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold"
              style={{ backgroundColor: 'var(--hh-accent-soft)', color: 'var(--hh-accent)' }}
            >
              发现新版本 v{result.latestVersion}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={checking || isDownloading}
            onClick={() => void handleCheck()}
            className="hh-btn-secondary px-3 py-1 text-[11.5px]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} />
            {checking ? '检查中…' : '检查更新'}
          </button>
          {onReopenOnboarding && (
            <button
              type="button"
              onClick={onReopenOnboarding}
              className="hh-btn-secondary px-3 py-1 text-[11.5px]"
            >
              重新查看首次引导
            </button>
          )}
        </div>
      </div>

      {/* Auto-check toggle */}
      <div
        className="flex items-center justify-between gap-4 pt-2.5"
        style={{ borderTop: '1px solid var(--hh-divider)' }}
      >
        <div>
          <div className="text-[12.5px] font-medium" style={{ color: 'var(--hh-fg)' }}>
            启动时自动检查更新
          </div>
          <div className="mt-0.5 text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
            后台静默检测 GitHub Releases 新版本，并在下载后自动校验 SHA-256 完整性
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={autoCheckUpdates}
          onClick={() => onToggleAutoCheck(!autoCheckUpdates)}
          className="relative inline-flex h-[22px] w-[40px] shrink-0 cursor-pointer items-center rounded-full transition-colors duration-200"
          style={{
            backgroundColor: autoCheckUpdates ? 'var(--hh-accent)' : 'var(--hh-border-strong)'
          }}
        >
          <span
            className="inline-block h-[18px] w-[18px] transform rounded-full bg-white shadow-sm transition-transform duration-200"
            style={{ transform: autoCheckUpdates ? 'translateX(20px)' : 'translateX(2px)' }}
          />
        </button>
      </div>

      {/* Available Release Details + Progress + 1-Click Update */}
      {result?.status === 'available' && result.latestVersion && (
        <div
          className="space-y-2.5 rounded-xl p-3"
          style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[12.5px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
              <span>Half Harness v{result.latestVersion}</span>
              {result.assetSize ? (
                <span className="hh-code-font text-[11px] font-normal" style={{ color: 'var(--hh-fg-subtle)' }}>
                  {formatBytes(result.assetSize)}
                </span>
              ) : null}
              {result.expectedSha256 && (
                <span
                  className="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium"
                  style={{ backgroundColor: 'var(--hh-green-bg)', color: 'var(--hh-green)' }}
                >
                  <ShieldCheck className="h-3 w-3" />
                  SHA-256 校验
                </span>
              )}
            </div>
            {result.releaseUrl && (
              <button
                type="button"
                onClick={() => void window.halfHarness.openExternalUrl(result.releaseUrl!)}
                className="inline-flex items-center gap-1 text-[11.5px] hover:underline"
                style={{ color: 'var(--hh-accent)' }}
              >
                查看发布说明
                <ExternalLink className="h-3 w-3" />
              </button>
            )}
          </div>

          {result.releaseNotes && (
            <div
              className="max-h-40 overflow-auto rounded-lg px-3 py-2 text-[12px]"
              style={{ backgroundColor: 'var(--hh-card)', color: 'var(--hh-fg-secondary)' }}
            >
              <MarkdownRenderer content={result.releaseNotes} />
            </div>
          )}

          {isDownloading && progress && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                <span className="flex items-center gap-1.5">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" style={{ color: 'var(--hh-accent)' }} />
                  {progress.stage === 'verifying'
                    ? '正在校验 SHA-256 完整性…'
                    : `正在下载更新包… ${progress.percent}%`}
                </span>
                <span className="hh-code-font tabular-nums text-[11px]">
                  {formatBytes(progress.downloadedBytes)}
                  {progress.totalBytes > 0 ? ` / ${formatBytes(progress.totalBytes)}` : ''}
                  {progress.speedBytesPerSec ? ` · ${formatBytes(progress.speedBytesPerSec)}/s` : ''}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--hh-card)' }}>
                <div
                  className="h-full rounded-full transition-all duration-150"
                  style={{
                    width: `${Math.max(4, progress.percent)}%`,
                    backgroundColor: 'var(--hh-accent)'
                  }}
                />
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-0.5">
            {isDownloading ? (
              <button
                type="button"
                onClick={() => void window.halfHarness.cancelUpdateDownload()}
                className="hh-btn-secondary px-3 py-1 text-[11.5px]"
              >
                <X className="h-3.5 w-3.5" />
                取消下载
              </button>
            ) : isReady ? (
              <button
                type="button"
                onClick={() => void handleInstall()}
                className="hh-btn-primary px-3.5 py-1.5 text-[12px]"
              >
                <RotateCw className="h-3.5 w-3.5" />
                {isWindows ? '立即重启并应用更新' : '在文件管理器中打开更新包'}
              </button>
            ) : result.downloadUrl && !result.expectedSha256 ? (
              <span style={{ color: 'var(--hh-fg-muted)' }}>发布包缺少有效或一致的 SHA-256 校验值，暂不可自动安装。</span>
            ) : result.downloadUrl ? (
              <button
                type="button"
                onClick={() => void handleDownload()}
                className="hh-btn-primary px-3.5 py-1.5 text-[12px]"
              >
                <Download className="h-3.5 w-3.5" />
                {isWindows ? '下载新版本安装包' : '下载当前平台更新包'}
              </button>
            ) : result.releaseUrl ? (
              <div className="flex flex-wrap items-center gap-2">
                {isMac && (
                  <span className="text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                    macOS 可拉取最新源码后运行 <code className="hh-code-font">npm run package:mac</code> 本地打包
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => void window.halfHarness.openExternalUrl(result.releaseUrl!)}
                  className="hh-btn-primary px-3.5 py-1.5 text-[12px]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  前往 GitHub Releases
                </button>
              </div>
            ) : null}
          </div>
        </div>
      )}

      {statusNote && (
        <div
          className="rounded-xl px-3 py-2 text-[11.5px]"
          style={{
            backgroundColor: result?.status === 'error' || progress?.stage === 'error'
              ? 'var(--hh-red-bg)'
              : 'var(--hh-well)',
            color: result?.status === 'error' || progress?.stage === 'error'
              ? 'var(--hh-red)'
              : 'var(--hh-fg-secondary)'
          }}
        >
          {statusNote}
        </div>
      )}
    </div>
  );
};
