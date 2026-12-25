import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronRight,
  Clock,
  FileEdit,
  Loader2,
  Plug,
  Terminal,
  XCircle
} from 'lucide-react';
import type { ToolCallRecord } from '../types';
import { DiffView } from './DiffView';

function formatDuration(ms?: number): string {
  if (!ms || ms < 1000) return `${Math.max(1, Math.round((ms ?? 500) / 100) / 10)}s`;
  const sec = Math.round(ms / 1000);
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${s}s`;
}

/**
 * Antigravity signature "已工作 Xs >" auto-collapsing tool timeline.
 * Expanded while running, automatically folds into a quiet 1-line summary once settled.
 */
export const WorkedForBlock: React.FC<{
  toolCalls: ToolCallRecord[];
  isRunning: boolean;
  durationMs?: number;
  defaultExpanded?: boolean;
}> = ({ toolCalls, isRunning, durationMs, defaultExpanded = false }) => {
  const [expanded, setExpanded] = useState(isRunning || defaultExpanded);
  const [openToolId, setOpenToolId] = useState<string | null>(null);

  useEffect(() => {
    if (isRunning) {
      setExpanded(true);
    } else {
      const hasError = toolCalls.some((t) => t.status === 'error');
      setExpanded(hasError || defaultExpanded);
    }
  }, [isRunning, toolCalls, defaultExpanded]);

  if (toolCalls.length === 0) return null;

  const computedMs =
    durationMs ??
    toolCalls.reduce(
      (sum, t) => sum + Math.max(0, (t.finishedAt ?? Date.now()) - t.startedAt),
      0
    );

  return (
    <div className="mb-2.5">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="tabular-nums inline-flex min-h-7 items-center gap-1 rounded-lg px-2 py-1 text-[12.5px] transition"
        style={{ color: 'var(--hh-fg-muted)' }}
        onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
        onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
      >
        {isRunning && <Loader2 className="h-3.5 w-3.5 animate-spin" style={{ color: 'var(--hh-accent)' }} />}
        <span>
          {isRunning
            ? `正在执行 · ${toolCalls.length} 个步骤`
            : `已工作 ${formatDuration(computedMs)} · ${toolCalls.length} 步`}
        </span>
        <ChevronRight
          className={`h-3.5 w-3.5 transition-transform duration-200 ${expanded ? 'rotate-90' : ''}`}
        />
      </button>

      {expanded && (
        <div
          className="mt-1 space-y-1 pl-3"
          style={{ borderLeft: '1.5px solid var(--hh-border)' }}
        >
          {toolCalls.map((tc) => {
            const isOpen = openToolId === tc.id || tc.status === 'error';
            const brief =
              typeof tc.args.path === 'string'
                ? tc.args.path
                : typeof tc.args.command === 'string'
                  ? tc.args.command
                  : typeof tc.args.target_handle === 'string'
                    ? `@${tc.args.target_handle}`
                    : typeof tc.args.pattern === 'string'
                      ? tc.args.pattern
                      : '';
            const stepMs = tc.finishedAt ? tc.finishedAt - tc.startedAt : null;

            return (
              <div
                key={tc.id}
                className="overflow-hidden rounded-xl"
                style={{
                  backgroundColor: isOpen ? 'var(--hh-well)' : 'transparent',
                  border: isOpen ? '1px solid var(--hh-border)' : '1px solid transparent'
                }}
              >
                <button
                  type="button"
                  onClick={() => setOpenToolId((cur) => (cur === tc.id ? null : tc.id))}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12px] transition"
                  onMouseEnter={(e) => {
                    if (!isOpen) e.currentTarget.style.backgroundColor = 'var(--hh-muted)';
                  }}
                  onMouseLeave={(e) => {
                    if (!isOpen) e.currentTarget.style.backgroundColor = 'transparent';
                  }}
                >
                  {tc.status === 'running' ? (
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" style={{ color: 'var(--hh-accent)' }} />
                  ) : tc.status === 'pending_approval' ? (
                    <Clock className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--hh-amber)' }} />
                  ) : tc.status === 'done' ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--hh-green)' }} />
                  ) : (
                    <XCircle className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--hh-red)' }} />
                  )}

                  {tc.risk === 'exec' ? (
                    <Terminal className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--hh-fg-muted)' }} />
                  ) : tc.risk === 'mcp' ? (
                    <Plug className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--hh-accent)' }} />
                  ) : (
                    <FileEdit className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--hh-fg-muted)' }} />
                  )}

                  <span className="hh-code-font font-medium" style={{ color: 'var(--hh-fg)' }}>
                    {tc.name}
                  </span>
                  {brief && (
                    <span className="hh-code-font truncate text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                      {brief}
                    </span>
                  )}
                  {stepMs !== null && (
                    <span
                      className="tabular-nums ml-auto shrink-0 text-[11px]"
                      style={{ color: 'var(--hh-fg-subtle)' }}
                    >
                      {stepMs}ms
                    </span>
                  )}
                </button>

                {isOpen && (
                  <div
                    className="space-y-2 px-3 pb-3 pt-1 text-[11.5px]"
                    style={{ borderTop: '1px solid var(--hh-border)' }}
                  >
                    <pre
                      className="hh-code-font max-h-36 overflow-auto rounded-lg p-2 text-[11px]"
                      style={{
                        backgroundColor: 'var(--hh-card)',
                        color: 'var(--hh-fg-secondary)',
                        border: '1px solid var(--hh-border)'
                      }}
                    >
                      {JSON.stringify(tc.args, null, 2)}
                    </pre>
                    {tc.diff && <DiffView diff={tc.diff} maxHeightClass="max-h-52" />}
                    {tc.result && (
                      <pre
                        className="hh-code-font max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-lg p-2 text-[11px]"
                        style={{
                          backgroundColor: 'var(--hh-card)',
                          color: 'var(--hh-fg-secondary)',
                          border: '1px solid var(--hh-border)'
                        }}
                      >
                        {tc.result}
                      </pre>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
