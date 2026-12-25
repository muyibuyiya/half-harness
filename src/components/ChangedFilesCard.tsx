import React, { useState } from 'react';
import { ChevronRight, FileCode2, FileDiff, RotateCcw } from 'lucide-react';
import type { FileChangeItem } from '../types';

/**
 * Antigravity / ZCode turn-footer summary card: "已更改 N 个文件 +X -Y > [审查]"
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
          {files.map((f) => (
            <button
              key={f.filePath}
              type="button"
              onClick={() => onReview(f)}
              className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] transition"
              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <FileCode2 className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--hh-accent)' }} />
                <span className="hh-code-font truncate" style={{ color: 'var(--hh-fg)' }}>
                  {f.relPath}
                </span>
              </span>
              <span className="tabular-nums hh-code-font flex shrink-0 items-center gap-1 text-[11.5px]">
                <span style={{ color: 'var(--hh-green)' }}>+{f.additions}</span>
                <span style={{ color: 'var(--hh-red)' }}>-{f.deletions}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
