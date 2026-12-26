import { useEffect, useState } from 'react';
import type { HarnessConfig, UpdateCheckResult, UpdateProgressEvent } from '../types';

export function useUpdaterFlow(
  config: HarnessConfig | null,
  showToast: (msg: string) => void
) {
  const [updateCheckResult, setUpdateCheckResult] = useState<UpdateCheckResult | null>(null);
  const [updateProgress, setUpdateProgress] = useState<UpdateProgressEvent | null>(null);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);

  useEffect(() => {
    void window.halfHarness
      .getUpdateState()
      .then((st) => {
        if (st.result) setUpdateCheckResult(st.result);
        if (st.progress && st.progress.stage !== 'idle') setUpdateProgress(st.progress);
      })
      .catch(() => undefined);
    return window.halfHarness.onUpdateProgress((ev) => {
      setUpdateProgress(ev.stage === 'idle' ? null : ev);
    });
  }, []);

  const channel = config?.updateChannel ?? 'stable';
  useEffect(() => {
    if (updateCheckResult && (updateCheckResult.channel ?? 'stable') !== channel) {
      setUpdateCheckResult(null);
      setUpdateProgress(null);
      setUpdateModalOpen(false);
    }
  }, [channel, updateCheckResult]);

  const configLoaded = Boolean(config);
  const autoCheckEnabled = config?.autoCheckUpdates !== false;

  useEffect(() => {
    if (!configLoaded || !autoCheckEnabled) return;
    const timer = window.setTimeout(() => {
      void window.halfHarness
        .checkForUpdates()
        .then((res) => {
          if (res.status === 'available' || res.status === 'up-to-date') {
            setUpdateCheckResult(res);
            if (res.status === 'up-to-date') setUpdateProgress(null);
          }
        })
        .catch(() => undefined);
    }, 8000);
    return () => window.clearTimeout(timer);
  }, [configLoaded, autoCheckEnabled, channel]);

  const handleQuickDownloadUpdate = async () => {
    if (!updateCheckResult?.downloadUrl || !updateCheckResult.assetName) return;
    setUpdateModalOpen(false);
    const targetVersion = updateCheckResult.latestVersion ?? '';
    setUpdateProgress({
      stage: 'downloading',
      downloadedBytes: 0,
      totalBytes: updateCheckResult.assetSize ?? 0,
      percent: 0,
      assetName: updateCheckResult.assetName,
      version: targetVersion
    });
    showToast(`正在后台下载 v${targetVersion}，可在左下角查看进度`);
    const res = await window.halfHarness.downloadUpdate({
      downloadUrl: updateCheckResult.downloadUrl,
      assetName: updateCheckResult.assetName,
      expectedSha256: updateCheckResult.expectedSha256
    });
    if (!res.ok) {
      const state = await window.halfHarness.getUpdateState().catch(() => null);
      if (state?.progress) {
        setUpdateProgress(state.progress.stage === 'idle' ? null : state.progress);
      }
      if (state?.result) setUpdateCheckResult(state.result);
      if (res.error && !/取消/.test(res.error)) {
        showToast(res.error);
      }
    }
  };

  const handleQuickCancelUpdate = async () => {
    await window.halfHarness.cancelUpdateDownload();
    setUpdateProgress(null);
    setUpdateModalOpen(false);
    showToast('已取消更新下载');
  };

  const handleQuickInstallUpdate = async () => {
    if (!updateProgress?.filePath) return;
    const res = await window.halfHarness.installUpdate(updateProgress.filePath);
    if (!res.ok && res.error) {
      showToast(res.error);
    } else {
      setUpdateModalOpen(false);
      if (res.message) showToast(res.message);
    }
  };

  const handleUpdateFound = (res: UpdateCheckResult) => {
    if (res.status === 'available' || res.status === 'up-to-date') {
      setUpdateCheckResult(res);
      if (res.status === 'up-to-date') setUpdateProgress(null);
    }
  };

  return {
    updateCheckResult,
    updateProgress,
    updateModalOpen,
    setUpdateModalOpen,
    handleQuickDownloadUpdate,
    handleQuickCancelUpdate,
    handleQuickInstallUpdate,
    handleUpdateFound
  };
}
