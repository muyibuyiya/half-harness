import React, { useEffect, useState } from 'react';
import { CornerDownLeft, FileCode2, FileMinus2, FilePlus2, RotateCcw, X } from 'lucide-react';
import type { TurnRevertPreview } from '../types';

/**
 * Antigravity-style Message Revert confirmation dialog:
 * Always shows the "还原文件更改" checkbox with live checkpoint diff preview
 * (covering write_file, edit_file, run_command, and local CLI changes across restarts).
 */
export const RevertDialog: React.FC<{
  messagePreview: string;
  preview: TurnRevertPreview | null;
  loadingPreview: boolean;
  wasRunning?: boolean;
  onConfirm: (rollbackFiles: boolean) => void;
  onCancel: () => void;
}> = ({ messagePreview, preview, loadingPreview, wasRunning, onConfirm, onCancel }) => {
  const [rollbackFiles, setRollbackFiles] = useState(true);
  const files = preview?.files ?? [];
  const disabled = rollbackFiles && (loadingPreview || !preview?.revision || !!preview.blockedReason);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      } else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        if (!disabled) onConfirm(rollbackFiles);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onCancel, onConfirm, rollbackFiles, disabled]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/28 p-4 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="hh-popover-surface w-full max-w-md rounded-[22px] p-5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-8 w-8 items-center justify-center rounded-xl"
              style={{ backgroundColor: 'var(--hh-amber-bg)', color: 'var(--hh-amber)' }}
            >
              <RotateCcw className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-[14px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                确认撤销
              </h3>
              <p className="text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                {wasRunning
                  ? '已中止当前回复，确认后将删除此轮消息并把原内容回填到输入框'
                  : '将删除此条消息及之后的回复，并把原内容回填到输入框'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-full p-1"
            style={{ color: 'var(--hh-fg-muted)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div
          className="mt-3 line-clamp-3 rounded-xl px-3 py-2 text-[12.5px] leading-5"
          style={{
            backgroundColor: 'var(--hh-well)',
            border: '1px solid var(--hh-border)',
            color: 'var(--hh-fg-secondary)'
          }}
        >
          {messagePreview}
        </div>

        {/* File rollback status & always-visible Antigravity-style checkbox */}
        <div
          className="mt-3 rounded-xl p-3"
          style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
        >
          <div className="mb-2 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
            {loadingPreview
              ? '正在检查工作区文件改动…'
              : !rollbackFiles
                ? '仅撤回对话，工作区文件将保持不变。'
                : preview?.blockedReason
                  ? preview.blockedReason + ' 可取消勾选，仅撤回对话。'
                  : files.length === 0
                    ? '此撤销操作不会进行任何代码更改。'
                    : `将还原此轮及之后的 ${files.length} 个文件更改：`}
          </div>

          <label
            className="flex cursor-pointer select-none items-center gap-2 text-[12.5px] font-medium"
            style={{ color: 'var(--hh-fg)' }}
          >
            <input
              type="checkbox"
              checked={rollbackFiles}
              onChange={(e) => setRollbackFiles(e.target.checked)}
              className="h-3.5 w-3.5 rounded accent-[var(--hh-accent)]"
            />
            <span>还原文件更改</span>
          </label>

          {!loadingPreview && files.length > 0 && rollbackFiles && (
            <div className="mt-2 max-h-32 space-y-1 overflow-y-auto pl-5">
              {files.map((f) => (
                <div
                  key={`${f.status}:${f.relPath}`}
                  className="hh-code-font flex items-center justify-between gap-2 text-[11px]"
                  style={{ color: 'var(--hh-fg-muted)' }}
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    {f.status === 'added' ? (
                      <FilePlus2 className="h-3 w-3 shrink-0" style={{ color: 'var(--hh-red)' }} />
                    ) : f.status === 'deleted' ? (
                      <FileMinus2 className="h-3 w-3 shrink-0" style={{ color: 'var(--hh-green)' }} />
                    ) : (
                      <FileCode2 className="h-3 w-3 shrink-0" style={{ color: 'var(--hh-amber)' }} />
                    )}
                    <span className="truncate">{f.relPath}</span>
                  </div>
                  <span
                    className="shrink-0 rounded-full px-1.5 py-0.2 text-[9.5px]"
                    style={{
                      backgroundColor:
                        f.status === 'added'
                          ? 'var(--hh-red-bg)'
                          : f.status === 'deleted'
                            ? 'var(--hh-green-bg)'
                            : 'var(--hh-amber-bg)',
                      color:
                        f.status === 'added'
                          ? 'var(--hh-red)'
                          : f.status === 'deleted'
                            ? 'var(--hh-green)'
                            : 'var(--hh-amber)'
                    }}
                  >
                    {f.status === 'added' ? '删除新建' : f.status === 'deleted' ? '恢复删除' : '还原修改'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="mt-4 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-full px-4 py-1.5 text-[12px] font-medium"
            style={{ backgroundColor: 'var(--hh-muted)', color: 'var(--hh-fg-secondary)' }}
          >
            取消
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onConfirm(rollbackFiles)}
            className="disabled:cursor-not-allowed disabled:opacity-50 inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-[12px] font-semibold"
            style={{ backgroundColor: 'var(--hh-accent)', color: 'var(--hh-accent-fg)' }}
          >
            <span>确认</span>
            <CornerDownLeft className="h-3 w-3 opacity-80" />
          </button>
        </div>
      </div>
    </div>
  );
};
