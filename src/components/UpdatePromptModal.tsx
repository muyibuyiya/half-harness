import React, { useEffect } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  FolderOpen,
  Loader2,
  RotateCw,
  Settings,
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

export const UpdatePromptModal: React.FC<{
  result: UpdateCheckResult | null;
  progress: UpdateProgressEvent | null;
  runningCount: number;
  onDownload: () => void;
  onCancelDownload: () => void;
  onInstall: () => void;
  onOpenReleasePage: (url: string) => void;
  onOpenUpdateSettings: () => void;
  onClose: () => void;
}> = ({
  result,
  progress,
  runningCount,
  onDownload,
  onCancelDownload,
  onInstall,
  onOpenReleasePage,
  onOpenUpdateSettings,
  onClose
}) => {
  const isWindows = !window.halfHarness?.platform || window.halfHarness.platform === 'win32';
  const isMac = window.halfHarness?.platform === 'darwin';
  const isDownloading = progress?.stage === 'downloading' || progress?.stage === 'verifying';
  const isReady =
    progress?.stage === 'ready' &&
    Boolean(progress.filePath) &&
    result?.status === 'available' &&
    Boolean(result.expectedSha256) &&
    progress.sha256 === result.expectedSha256 &&
    progress.assetName === result.assetName &&
    progress.version === result.latestVersion;

  const canDirectDownload = Boolean(result?.downloadUrl && result?.assetName && result?.expectedSha256);
  const latestVersion = result?.latestVersion ?? progress?.version ?? '';
  const hasError = progress?.stage === 'error' && Boolean(progress.error);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/28 p-4 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="hh-popover-surface w-full max-w-[480px] rounded-[22px] p-5">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl"
              style={
                isReady
                  ? { backgroundColor: 'var(--hh-green-bg)', color: 'var(--hh-green)' }
                  : { backgroundColor: 'var(--hh-accent-soft)', color: 'var(--hh-accent)' }
              }
            >
              {isReady ? (
                <CheckCircle2 className="h-5 w-5" />
              ) : isDownloading ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <Download className="h-5 w-5" />
              )}
            </div>
            <div>
              <h3 className="text-[15px] font-semibold tracking-tight" style={{ color: 'var(--hh-fg)' }}>
                {isReady
                  ? '新版本已下载就绪'
                  : isDownloading
                    ? progress?.stage === 'verifying'
                      ? '正在校验安装包…'
                      : '正在下载新版本…'
                    : `发现新版本 v${latestVersion}`}
              </h3>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                <span className="hh-code-font">
                  v{APP_VERSION} → v{latestVersion}
                </span>
                {result?.assetSize ? (
                  <>
                    <span>·</span>
                    <span className="hh-code-font">{formatBytes(result.assetSize)}</span>
                  </>
                ) : null}
                {result?.expectedSha256 && (
                  <span
                    className="inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.2 text-[10px] font-medium"
                    style={{ backgroundColor: 'var(--hh-green-bg)', color: 'var(--hh-green)' }}
                  >
                    <ShieldCheck className="h-2.5 w-2.5" />
                    SHA-256
                  </span>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="hh-btn-icon !h-7 !w-7 shrink-0"
            aria-label="关闭"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body by state */}
        {isReady ? (
          <div className="mt-4 space-y-3">
            <div
              className="rounded-xl px-3.5 py-3 text-[12.5px] leading-5"
              style={{
                backgroundColor: 'var(--hh-well)',
                border: '1px solid var(--hh-border)',
                color: 'var(--hh-fg-secondary)'
              }}
            >
              {isWindows
                ? `Half Harness v${latestVersion} 已通过 SHA-256 完整性校验。点击「立即重启并更新」将退出当前窗口并启动增量覆盖安装，所有个人配置与历史会话都会自动保留。`
                : `Half Harness v${latestVersion} 已通过 SHA-256 完整性校验。点击下方按钮打开安装包所在目录即可完成替换或安装。`}
            </div>

            {runningCount > 0 && (
              <div
                className="flex items-start gap-2 rounded-xl px-3 py-2 text-[12px]"
                style={{ backgroundColor: 'var(--hh-amber-bg)', color: 'var(--hh-amber)' }}
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>当前仍有 {runningCount} 个对话任务正在运行，建议稍后等任务完成后再重启。</span>
              </div>
            )}
          </div>
        ) : isDownloading ? (
          <div
            className="mt-4 space-y-2.5 rounded-xl p-3.5"
            style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
          >
            <div className="flex items-center justify-between text-[12px]">
              <span style={{ color: 'var(--hh-fg-secondary)' }}>
                {progress?.stage === 'verifying'
                  ? '正在校验 SHA-256 完整性…'
                  : `已下载 ${formatBytes(progress?.downloadedBytes ?? 0)}${
                      progress?.totalBytes ? ` / ${formatBytes(progress.totalBytes)}` : ''
                    }`}
              </span>
              <span className="hh-code-font font-semibold" style={{ color: 'var(--hh-accent)' }}>
                {progress?.stage === 'verifying' ? '99%' : `${progress?.percent ?? 0}%`}
              </span>
            </div>
            <div
              className="h-2 w-full overflow-hidden rounded-full"
              style={{ backgroundColor: 'var(--hh-muted)' }}
            >
              <div
                className="h-full rounded-full transition-all duration-200"
                style={{
                  width: `${progress?.stage === 'verifying' ? 100 : Math.max(4, progress?.percent ?? 0)}%`,
                  backgroundColor: 'var(--hh-accent)'
                }}
              />
            </div>
            <p className="text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
              下载在后台继续进行，关闭此弹窗不会中断进度。
            </p>
          </div>
        ) : (
          <div className="mt-4 space-y-2.5">
            {hasError && (
              <div
                className="rounded-xl px-3 py-2 text-[12px]"
                style={{ backgroundColor: 'var(--hh-red-bg)', color: 'var(--hh-red)' }}
              >
                {progress?.error}
              </div>
            )}

            {result?.releaseNotes ? (
              <div
                className="max-h-56 overflow-y-auto rounded-xl px-3.5 py-2.5 text-[12px]"
                style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
              >
                <MarkdownRenderer content={result.releaseNotes} onOpenLink={onOpenReleasePage} />
              </div>
            ) : (
              <div
                className="rounded-xl px-3.5 py-3 text-[12.5px] leading-5"
                style={{
                  backgroundColor: 'var(--hh-well)',
                  border: '1px solid var(--hh-border)',
                  color: 'var(--hh-fg-secondary)'
                }}
              >
                检测到新的正式版本 v{latestVersion}，是否立即在后台下载更新？
              </div>
            )}

            {isMac && !canDirectDownload && (
              <p className="text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                macOS 版本当前通过源码本机打包发布，请前往 Release 页面查看变更并拉取源码构建。
              </p>
            )}
          </div>
        )}

        {/* Footer */}
        <div className="mt-5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onOpenUpdateSettings}
              className="inline-flex items-center gap-1 text-[11.5px] transition hover:opacity-80"
              style={{ color: 'var(--hh-fg-muted)' }}
            >
              <Settings className="h-3 w-3" />
              更新设置
            </button>
            {result?.releaseUrl && !isDownloading && (
              <button
                type="button"
                onClick={() => onOpenReleasePage(result.releaseUrl!)}
                className="inline-flex items-center gap-1 text-[11.5px] transition hover:opacity-80"
                style={{ color: 'var(--hh-fg-muted)' }}
              >
                <ExternalLink className="h-3 w-3" />
                Release 页
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {isReady ? (
              <>
                <button
                  type="button"
                  onClick={onClose}
                  className="hh-btn-secondary px-3.5 py-1.5 text-[12px]"
                >
                  稍后重启
                </button>
                <button
                  type="button"
                  onClick={onInstall}
                  className="hh-btn-primary px-4 py-1.5 text-[12px]"
                >
                  {isWindows ? (
                    <>
                      <RotateCw className="h-3.5 w-3.5" />
                      立即重启并更新
                    </>
                  ) : (
                    <>
                      <FolderOpen className="h-3.5 w-3.5" />
                      打开所在目录
                    </>
                  )}
                </button>
              </>
            ) : isDownloading ? (
              <>
                <button
                  type="button"
                  onClick={onCancelDownload}
                  className="hh-btn-secondary px-3.5 py-1.5 text-[12px]"
                  style={{ color: 'var(--hh-red)' }}
                >
                  取消下载
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="hh-btn-primary px-4 py-1.5 text-[12px]"
                >
                  后台继续
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onClose}
                  className="hh-btn-secondary px-3.5 py-1.5 text-[12px]"
                >
                  稍后再说
                </button>
                {canDirectDownload ? (
                  <button
                    type="button"
                    onClick={onDownload}
                    className="hh-btn-primary px-4 py-1.5 text-[12px]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {hasError ? '重试下载' : '立即下载更新'}
                  </button>
                ) : result?.releaseUrl ? (
                  <button
                    type="button"
                    onClick={() => onOpenReleasePage(result.releaseUrl!)}
                    className="hh-btn-primary px-4 py-1.5 text-[12px]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    前往 GitHub Releases
                  </button>
                ) : null}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
