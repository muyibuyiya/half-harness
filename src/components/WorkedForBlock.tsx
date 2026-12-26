import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Clock,
  FileEdit,
  Globe,
  Layers,
  Loader2,
  Plug,
  Search,
  Terminal,
  XCircle
} from 'lucide-react';
import type { ToolCallRecord } from '../types';
import { DiffView } from './DiffView';

function formatDuration(ms?: number): string {
  if (!ms || ms < 1000) return `${Math.max(0.1, Math.round((ms ?? 500) / 100) / 10)}s`;
  const sec = Math.round(ms / 1000);
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${s}s`;
}

function extractToolBrief(tc: ToolCallRecord): string {
  const args = tc.args ?? {};
  if (typeof args.query === 'string' && args.query.trim()) return `"${args.query.trim()}"`;
  if (typeof args.url === 'string' && args.url.trim()) return args.url.trim();
  if (typeof args.path === 'string' && args.path.trim()) return args.path.trim();
  if (typeof args.command === 'string' && args.command.trim()) return args.command.trim();
  if (typeof args.target_handle === 'string' && args.target_handle.trim()) return `@${args.target_handle.trim()}`;
  if (typeof args.pattern === 'string' && args.pattern.trim()) return args.pattern.trim();
  if (typeof args.goal === 'string' && args.goal.trim()) return args.goal.trim();
  if (typeof args.title === 'string' && args.title.trim()) return args.title.trim();
  return '';
}

function friendlyGroupLabel(toolName: string, count: number): string {
  if (toolName === 'web_search') return `已完成 ${count} 次网页搜索`;
  if (toolName === 'web_fetch') return `已抓取 ${count} 个网页`;
  if (toolName === 'read_file') return `已读取 ${count} 个文件`;
  if (toolName === 'search_files') return `已执行 ${count} 次代码检索`;
  if (toolName === 'list_dir') return `已浏览 ${count} 个目录`;
  return `已执行 ${count} 次 ${toolName}`;
}

type ToolDisplayItem =
  | { kind: 'single'; tc: ToolCallRecord }
  | { kind: 'batch'; key: string; name: string; items: ToolCallRecord[] };

/**
 * Collapse consecutive runs of >= 3 identical read-only tool calls (like 6x web_search)
 * into a single clean summary pill while preserving 1-click drilldown.
 */
function groupConsecutiveTools(toolCalls: ToolCallRecord[]): ToolDisplayItem[] {
  const out: ToolDisplayItem[] = [];
  let i = 0;
  while (i < toolCalls.length) {
    const cur = toolCalls[i];
    if (cur.risk === 'read') {
      let j = i + 1;
      while (j < toolCalls.length && toolCalls[j].name === cur.name && toolCalls[j].risk === 'read') {
        j++;
      }
      if (j - i >= 3) {
        out.push({
          kind: 'batch',
          key: `batch-${cur.id}-${j}`,
          name: cur.name,
          items: toolCalls.slice(i, j)
        });
        i = j;
        continue;
      }
    }
    out.push({ kind: 'single', tc: cur });
    i++;
  }
  return out;
}

/**
 * Antigravity / Codex signature "已工作 Xs >" auto-collapsing tool timeline:
 * - Inline keyword/path/URL summaries on every row
 * - Consecutive >=3 identical read-only calls collapsed into a crisp summary pill
 * - Failed calls show a clean warning badge instead of dumping raw HTTP 403 blobs inline
 */
export const WorkedForBlock: React.FC<{
  toolCalls: ToolCallRecord[];
  isRunning: boolean;
  durationMs?: number;
  defaultExpanded?: boolean;
  onInspectTool?: (toolCallId: string) => void;
  onInspectTurn?: () => void;
}> = ({ toolCalls, isRunning, durationMs, defaultExpanded = false, onInspectTool, onInspectTurn }) => {
  const [expanded, setExpanded] = useState(isRunning || defaultExpanded);
  const [openToolId, setOpenToolId] = useState<string | null>(null);
  const [expandedBatches, setExpandedBatches] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (isRunning) {
      setExpanded(true);
    } else {
      setExpanded(defaultExpanded);
    }
  }, [isRunning, defaultExpanded]);

  const grouped = useMemo(() => groupConsecutiveTools(toolCalls), [toolCalls]);

  if (toolCalls.length === 0) return null;

  const errorCount = toolCalls.filter((t) => t.status === 'error' || t.status === 'rejected').length;
  const computedMs =
    durationMs ??
    toolCalls.reduce(
      (sum, t) => sum + Math.max(0, (t.finishedAt ?? Date.now()) - t.startedAt),
      0
    );

  const renderToolRow = (tc: ToolCallRecord) => {
    const isOpen = openToolId === tc.id;
    const brief = extractToolBrief(tc);
    const stepMs = tc.finishedAt ? tc.finishedAt - tc.startedAt : null;
    const errBadge =
      tc.status === 'error' && tc.result
        ? tc.result.match(/HTTP\s+\d{3}/i)?.[0] || '失败'
        : null;

    const ToolIcon =
      tc.name === 'web_search'
        ? Search
        : tc.name === 'web_fetch'
          ? Globe
          : tc.risk === 'exec'
            ? Terminal
            : tc.risk === 'mcp'
              ? Plug
              : FileEdit;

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

          <ToolIcon
            className="h-3.5 w-3.5 shrink-0"
            style={{ color: tc.risk === 'mcp' ? 'var(--hh-accent)' : 'var(--hh-fg-muted)' }}
          />

          <span className="hh-code-font shrink-0 font-medium" style={{ color: 'var(--hh-fg)' }}>
            {tc.name}
          </span>
          {brief && (
            <span
              className="hh-code-font min-w-0 flex-1 truncate text-[11.5px]"
              style={{ color: 'var(--hh-fg-muted)' }}
              title={brief}
            >
              {brief}
            </span>
          )}
          {errBadge && (
            <span
              className="shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium"
              style={{ backgroundColor: 'var(--hh-red-bg)', color: 'var(--hh-red)' }}
            >
              {errBadge}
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
          {onInspectTool && (
            <span
              role="button"
              tabIndex={0}
              title="在轨迹检查器中打开此工具调用"
              onClick={(e) => {
                e.stopPropagation();
                onInspectTool(tc.id);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.stopPropagation();
                  onInspectTool(tc.id);
                }
              }}
              className="ml-0.5 shrink-0 rounded p-0.5 opacity-55 transition hover:opacity-100"
              style={{ color: 'var(--hh-accent)' }}
            >
              <Activity className="h-3 w-3" />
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

            {tc.diff && <DiffView diff={tc.diff} maxHeightClass="max-h-56" />}

            {tc.result && (
              <pre
                className="hh-code-font max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-lg p-2 text-[11px]"
                style={{
                  backgroundColor: 'var(--hh-card)',
                  color: tc.status === 'error' ? 'var(--hh-red)' : 'var(--hh-fg-secondary)',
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
  };

  return (
    <div className="mb-2.5">
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="tabular-nums inline-flex min-h-7 items-center gap-1.5 rounded-lg px-2 py-1 text-[12.5px] transition"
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
          {errorCount > 0 && (
            <span
              className="inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10.5px] font-medium"
              style={{ backgroundColor: 'var(--hh-amber-bg)', color: 'var(--hh-amber)' }}
            >
              <AlertTriangle className="h-2.5 w-2.5" />
              {errorCount} 项异常
            </span>
          )}
          <ChevronRight
            className={`h-3.5 w-3.5 transition-transform duration-200 ${expanded ? 'rotate-90' : ''}`}
          />
        </button>

        {onInspectTurn && (
          <button
            type="button"
            onClick={onInspectTurn}
            title="在轨迹视图中检查完整时间轴与详情"
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] opacity-65 transition hover:opacity-100"
            style={{ color: 'var(--hh-accent)' }}
          >
            <Activity className="h-3 w-3" />
            轨迹
          </button>
        )}
      </div>

      {expanded && (
        <div
          className="mt-1 space-y-1 pl-3"
          style={{ borderLeft: '1.5px solid var(--hh-border)' }}
        >
          {grouped.map((entry) => {
            if (entry.kind === 'single') {
              return renderToolRow(entry.tc);
            }
            const isBatchOpen = expandedBatches.has(entry.key);
            const batchMs = entry.items.reduce(
              (s, t) => s + Math.max(0, (t.finishedAt ?? Date.now()) - t.startedAt),
              0
            );
            const batchErrors = entry.items.filter((t) => t.status === 'error' || t.status === 'rejected').length;
            const batchRunning = entry.items.some((t) => t.status === 'running');
            const firstBrief = extractToolBrief(entry.items[0]);

            return (
              <div key={entry.key} className="space-y-1">
                <button
                  type="button"
                  onClick={() =>
                    setExpandedBatches((prev) => {
                      const next = new Set(prev);
                      if (next.has(entry.key)) next.delete(entry.key);
                      else next.add(entry.key);
                      return next;
                    })
                  }
                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-[12px] transition"
                  style={{
                    backgroundColor: 'var(--hh-well)',
                    border: '1px solid var(--hh-border)'
                  }}
                >
                  {batchRunning ? (
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" style={{ color: 'var(--hh-accent)' }} />
                  ) : (
                    <Layers className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--hh-accent)' }} />
                  )}
                  <span className="shrink-0 font-medium" style={{ color: 'var(--hh-fg)' }}>
                    {friendlyGroupLabel(entry.name, entry.items.length)}
                  </span>
                  {firstBrief && (
                    <span className="hh-code-font min-w-0 flex-1 truncate text-[11px]" style={{ color: 'var(--hh-fg-muted)' }}>
                      {firstBrief} 等
                    </span>
                  )}
                  {batchErrors > 0 && (
                    <span
                      className="shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium"
                      style={{ backgroundColor: 'var(--hh-amber-bg)', color: 'var(--hh-amber)' }}
                    >
                      {batchErrors} 项失败
                    </span>
                  )}
                  <span className="tabular-nums shrink-0 text-[11px]" style={{ color: 'var(--hh-fg-subtle)' }}>
                    {formatDuration(batchMs)}
                  </span>
                  <ChevronRight
                    className={`h-3.5 w-3.5 shrink-0 opacity-60 transition-transform ${isBatchOpen ? 'rotate-90' : ''}`}
                  />
                </button>
                {isBatchOpen && (
                  <div className="space-y-0.5 pl-3" style={{ borderLeft: '1px dashed var(--hh-border-strong)' }}>
                    {entry.items.map(renderToolRow)}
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
