import React, { useEffect, useRef, useState } from 'react';
import { FolderOpen, FolderPlus, Plus, X } from 'lucide-react';

function todayDateFolder(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const CreateProjectModal: React.FC<{
  defaultProjectsDir: string;
  onCreateInRoot: (folderName: string) => Promise<void>;
  onPickExistingFolder: () => Promise<void>;
  onSkip?: () => void;
  onClose: () => void;
}> = ({ defaultProjectsDir, onCreateInRoot, onPickExistingFolder, onSkip, onClose }) => {
  const [tab, setTab] = useState<'quick' | 'existing'>('quick');
  const [folderName, setFolderName] = useState(todayDateFolder);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (tab === 'quick') {
      setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 30);
    }
  }, [tab]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleQuickCreate = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onCreateInRoot(folderName.trim() || todayDateFolder());
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const handlePickExisting = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onPickExistingFolder();
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const sep = defaultProjectsDir.includes('\\') ? '\\' : '/';
  const previewPath = `${defaultProjectsDir.replace(/[\\/]+$/, '')}${sep}${folderName.trim() || todayDateFolder()}`;

  return (
    <div
      className="hh-modal-backdrop fixed inset-0 z-[90] flex items-center justify-center p-4"
      style={{
        backgroundColor: 'rgba(15, 23, 42, 0.36)',
        backdropFilter: 'blur(6px)',
        WebkitBackdropFilter: 'blur(6px)'
      }}
      onClick={onClose}
    >
      <div
        className="hh-popover-surface hh-modal-panel w-full max-w-[468px] rounded-[22px] p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-[16px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
            创建项目
          </h2>
          <button type="button" onClick={onClose} className="hh-btn-icon" title="关闭">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="hh-segmented mt-4 grid grid-cols-2 p-1 text-[12.5px]">
          <button
            type="button"
            data-active={tab === 'quick'}
            onClick={() => setTab('quick')}
            className="hh-segmented-item flex items-center justify-center gap-1.5 py-1.5"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            <span>在默认目录新建</span>
          </button>
          <button
            type="button"
            data-active={tab === 'existing'}
            onClick={() => setTab('existing')}
            className="hh-segmented-item flex items-center justify-center gap-1.5 py-1.5"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            <span>选择已有文件夹</span>
          </button>
        </div>

        {tab === 'quick' ? (
          <div className="mt-4 space-y-3">
            <div>
              <label
                className="mb-1.5 block text-[12px] font-medium"
                style={{ color: 'var(--hh-fg-secondary)' }}
              >
                新文件夹名称（默认按今日日期命名，可直接修改）
              </label>
              <input
                ref={inputRef}
                value={folderName}
                onChange={(e) => setFolderName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleQuickCreate();
                }}
                placeholder={todayDateFolder()}
                className="w-full rounded-xl px-3.5 py-2 text-[13.5px] outline-none"
                style={{
                  backgroundColor: 'var(--hh-well)',
                  border: '1px solid var(--hh-border-strong)',
                  color: 'var(--hh-fg)'
                }}
              />
            </div>

            <div
              className="hh-code-font truncate rounded-xl px-3 py-2 text-[11px]"
              style={{
                backgroundColor: 'var(--hh-well)',
                color: 'var(--hh-fg-muted)',
                border: '1px solid var(--hh-divider)'
              }}
              title={previewPath}
            >
              将创建：{previewPath}
            </div>
          </div>
        ) : (
          <div className="mt-4">
            <div className="mb-2 text-[12.5px]" style={{ color: 'var(--hh-fg-secondary)' }}>
              选择文件夹
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handlePickExisting()}
              className="flex w-full items-center justify-center gap-2 rounded-2xl py-3 text-[13px] font-medium transition"
              style={{
                backgroundColor: 'var(--hh-well)',
                border: '1px solid var(--hh-border)',
                color: 'var(--hh-fg)'
              }}
              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-well)')}
            >
              <Plus className="h-4 w-4" />
              <span>添加文件夹</span>
            </button>
          </div>
        )}

        <div className="mt-5 flex items-center justify-end gap-2">
          {onSkip && (
            <button
              type="button"
              onClick={() => {
                onSkip();
                onClose();
              }}
              className="hh-btn-secondary px-4 py-1.5 text-[12.5px]"
            >
              跳过
            </button>
          )}
          {tab === 'quick' ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleQuickCreate()}
              className="hh-btn-primary px-4 py-1.5 text-[12.5px]"
            >
              {busy ? '创建中…' : '创建并绑定'}
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="hh-btn-secondary px-4 py-1.5 text-[12.5px]"
            >
              取消
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
