import { useEffect, useState } from 'react';
import type { ChatMessage, GitStatusSnapshot, ImageAttachment, PaneState, TurnRevertPreview } from '../types';

export interface RevertTarget {
  paneId: string;
  message: ChatMessage;
  wasRunning?: boolean;
}

export function useRevertFlow(deps: {
  panesRef: React.MutableRefObject<PaneState[]>;
  setPanes: React.Dispatch<React.SetStateAction<PaneState[]>>;
  persistCurrentConversation: (nextPanes: PaneState[]) => Promise<void>;
  pushDraftToPane: (paneId: string, text: string, images?: ImageAttachment[]) => void;
  setGitStatus: React.Dispatch<React.SetStateAction<GitStatusSnapshot>>;
  setWorkspaceFiles: React.Dispatch<React.SetStateAction<string[]>>;
  showToast: (msg: string) => void;
}) {
  const {
    panesRef,
    setPanes,
    persistCurrentConversation,
    pushDraftToPane,
    setGitStatus,
    setWorkspaceFiles,
    showToast
  } = deps;

  const [revertTarget, setRevertTarget] = useState<RevertTarget | null>(null);
  const [revertPreview, setRevertPreview] = useState<TurnRevertPreview | null>(null);
  const [revertPreviewLoading, setRevertPreviewLoading] = useState(false);

  const handleRequestRevert = (paneId: string, message: ChatMessage) => {
    const targetPane = panesRef.current.find((p) => p.id === paneId);
    // Inline instructions share the original turn's file checkpoint.
    if (message.instructionFor)
      message = targetPane?.messages.find(m => m.id === message.instructionFor) ?? message;
    const wasRunning = Boolean(targetPane?.running);
    if (wasRunning) {
      void window.halfHarness.abortPane(paneId);
      const stopped = panesRef.current.map((p) =>
        p.id === paneId
          ? { ...p, running: false, activeRunId: undefined, focus: null, pendingApproval: null }
          : p
      );
      panesRef.current = stopped;
      setPanes(stopped);
    }
    setRevertTarget({ paneId, message, wasRunning });
  };

  useEffect(() => {
    if (!revertTarget) {
      setRevertPreview(null);
      setRevertPreviewLoading(false);
      return;
    }
    const targetPane = panesRef.current.find((p) => p.id === revertTarget.paneId);
    if (!targetPane) {
      setRevertPreview({ hasCheckpoint: false, files: [] });
      return;
    }
    const idx = targetPane.messages.findIndex((m) => m.id === revertTarget.message.id);
    if (idx === -1) {
      setRevertPreview({ hasCheckpoint: false, files: [] });
      return;
    }
    const turnIds = targetPane.messages.slice(idx).map((m) => m.id);
    let cancelled = false;
    setRevertPreviewLoading(true);
    void (async () => {
      try {
        const maxAttempts = revertTarget.wasRunning ? 14 : 1;
        let lastRes: TurnRevertPreview | null = null;
        for (let attempt = 0; attempt < maxAttempts; attempt++) {
          if (cancelled) return;
          const res = await window.halfHarness.previewTurnRevert(turnIds);
          lastRes = res;
          if (!res.blockedReason || !res.blockedReason.includes('正在执行任务') || attempt === maxAttempts - 1) {
            break;
          }
          await new Promise((r) => window.setTimeout(r, 120));
        }
        if (!cancelled && lastRes) setRevertPreview(lastRes);
      } catch {
        if (!cancelled) {
          setRevertPreview({
            hasCheckpoint: false,
            files: [],
            blockedReason: '无法获取文件预览，请重试。'
          });
        }
      } finally {
        if (!cancelled) setRevertPreviewLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [revertTarget]);

  const handleConfirmRevert = async (rollbackFiles: boolean) => {
    if (!revertTarget) return;
    const { paneId, message } = revertTarget;
    const targetPane = panesRef.current.find((p) => p.id === paneId);
    if (!targetPane) {
      setRevertTarget(null);
      return;
    }

    if (targetPane.running) {
      await window.halfHarness.abortPane(paneId);
    }

    const idx = targetPane.messages.findIndex((m) => m.id === message.id);
    if (idx === -1) {
      setRevertTarget(null);
      return;
    }

    const removedMessages = targetPane.messages.slice(idx);
    const keptMessages = targetPane.messages.slice(0, idx);

    if (rollbackFiles) {
      const turnIds = removedMessages.map((m) => m.id);
      if (revertPreviewLoading || !revertPreview?.revision || revertPreview.blockedReason) return;
      const res = await window.halfHarness
        .undoByTurns(turnIds, revertPreview.revision)
        .catch((err) => ({
          ok: false,
          message: '文件还原失败：' + String(err)
        }));
      showToast(res.message);
      if (!res.ok) {
        setRevertTarget(null);
        return;
      }
      void window.halfHarness.getGitStatus().then(setGitStatus).catch(() => undefined);
      void window.halfHarness.listWorkspaceFiles().then(setWorkspaceFiles).catch(() => undefined);
    } else {
      showToast('已撤回对话并回填到输入框');
    }

    const nextPanes = panesRef.current.map((p) =>
      p.id === paneId
        ? {
            ...p,
            running: false,
            activeRunId: undefined,
            focus: null,
            pendingApproval: null,
            messages: keptMessages
          }
        : p
    );
    panesRef.current = nextPanes;
    setPanes(nextPanes);
    void persistCurrentConversation(nextPanes);
    pushDraftToPane(paneId, message.content, message.images);
    setRevertTarget(null);
  };

  return {
    revertTarget,
    setRevertTarget,
    revertPreview,
    revertPreviewLoading,
    handleRequestRevert,
    handleConfirmRevert
  };
}
