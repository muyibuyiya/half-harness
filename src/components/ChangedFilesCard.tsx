import React, { useState } from 'react';
import { ChevronRight, ExternalLink, FileDiff, FolderSearch, RotateCcw } from 'lucide-react';
import type { FileChangeItem } from '../types';
import { FileTypeIcon, splitDisplayPath } from './FileTypeIcon';

/**
 * Antigravity / DSH turn-footer summary card: "已更改 N 个文件 +X -Y > [审查]"
 * Includes 1-click Reveal in Explorer & Open with Default App per file.
 */
export const ChangedFilesCard: React.FC<{
  files: FileChangeItem[];
  onReview: (file?: FileChangeItem) => void;
  onUndo?: () => void;
}> = ({ files, onReview, onUndo }) => {
  const [expanded, setExpanded] = useState(false);
  if (files.length === 0) return null;

  const totalAdd = files.reduce((s, f) => s + f.additions, 0);
  const totalDel = files.reduce((s, f) => s + f.deletions, 0);

  return (
    <div className="mt-3">
      <div
        className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[12.5px] transition ${
          expanded ? 'rounded-t-xl' : 'rounded-xl'
        }`}
        style={{
          backgroundColor: 'var(--hh-card)',
          border: '1px solid var(--hh-border)'
        }}
      >
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex min-w-0 items-center gap-2 text-left"
        >
          <span className="font-medium" style={{ color: 'var(--hh-fg-secondary)' }}>
            已更改 {files.length} 个文件
          </span>
          <span className="tabular-nums hh-code-font flex items-center gap-1 text-[12px]">
            <span style={{ color: 'var(--hh-green)' }}>+{totalAdd}</span>
            <span style={{ color: 'var(--hh-red)' }}>-{totalDel}</span>
          </span>
          <ChevronRight
            className={`h-3.5 w-3.5 transition-transform duration-200 ${expanded ? 'rotate-90' : ''}`}
            style={{ color: 'var(--hh-fg-muted)' }}
          />
        </button>

        <div className="flex items-center gap-1.5">
          {onUndo && (
            <button
              type="button"
              onClick={onUndo}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11.5px] font-medium transition"
              style={{
                backgroundColor: 'var(--hh-muted)',
                border: '1px solid var(--hh-border)',
                color: 'var(--hh-fg-secondary)'
              }}
            >
              <RotateCcw className="h-3 w-3" />
              撤销
            </button>
          )}
          <button
            type="button"
            onClick={() => onReview(files[0])}
            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11.5px] font-medium transition"
            style={{
              backgroundColor: 'var(--hh-muted)',
              border: '1px solid var(--hh-border)',
              color: 'var(--hh-fg)'
            }}
          >
            <FileDiff className="h-3.5 w-3.5" />
            审查
          </button>
        </div>
      </div>

      {expanded && (
        <div
          className="max-h-64 overflow-y-auto rounded-b-xl p-1.5"
          style={{
            backgroundColor: 'var(--hh-well)',
            border: '1px solid var(--hh-border)',
            borderTop: 0
          }}
        >
          {files.map((f) => {
            const { baseName, dirPath } = splitDisplayPath(f.relPath || f.filePath);
            return (
            <div
              key={f.filePath}
              data-hh-file-path={f.filePath}
              title={f.filePath}
              className="group flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[12px] transition"
              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
            >
              <button
                type="button"
                onClick={() => onReview(f)}
                className="flex min-w-0 flex-1 items-center gap-2 text-left"
              >
                <FileTypeIcon filePath={f.filePath || f.relPath} />
                <span className="shrink-0 font-medium" style={{ color: 'var(--hh-fg)' }}>
                  {baseName}
                </span>
                {dirPath && (
                  <span className="min-w-0 truncate text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                    {dirPath}
                  </span>
                )}
              </button>

              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  title="在资源管理器中定位"
                  onClick={() => void window.halfHarness.revealInExplorer(f.filePath)}
                  className="rounded p-1 opacity-0 transition group-hover:opacity-80 hover:!opacity-100"
                  style={{ color: 'var(--hh-fg-muted)' }}
                >
                  <FolderSearch className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  title="用默认应用打开"
                  onClick={() => void window.halfHarness.openFileWithDefaultApp(f.filePath)}
                  className="rounded p-1 opacity-0 transition group-hover:opacity-80 hover:!opacity-100"
                  style={{ color: 'var(--hh-fg-muted)' }}
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </button>
                <span className="tabular-nums hh-code-font flex items-center gap-1 text-[11.5px]">
                  <span style={{ color: 'var(--hh-green)' }}>+{f.additions}</span>
                  <span style={{ color: 'var(--hh-red)' }}>-{f.deletions}</span>
                </span>
              </div>
            </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
