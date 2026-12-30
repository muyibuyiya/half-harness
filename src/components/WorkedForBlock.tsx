import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  FileEdit,
  FoldVertical,
  Globe,
  Image as ImageIcon,
  Layers,
  Loader2,
  Plug,
  Search,
  Terminal,
  XCircle
} from 'lucide-react';
import type { CompactionTimelineEvent, ImageAttachment, ToolCallRecord, TraceStepRecord } from '../types';
import { activeWork, elapsed, groupLabel, groupConsecutiveTools } from '../utils/toolProgress';
import { DiffView } from './DiffView';
import { MarkdownRenderer } from './MarkdownRenderer';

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

function ToolOutput({ text }: { text: string }) {
  const [full, show] = useState(false);
  if (full || text.length <= 4000) return <>{text}</>;
  return <>{text.slice(0,2000)}{'\n…\n'}{text.slice(-2000)}{'\n'}
    <button type="button" className="text-[var(--hh-accent)]" onClick={() => show(true)}>
      展开完整输出（{text.length.toLocaleString()} 字符）
    </button></>;
}

export const WorkedForBlock: React.FC<{
  toolCalls: ToolCallRecord[];
  traceSteps?: TraceStepRecord[];
  compactionEvents?: CompactionTimelineEvent[];
  isRunning: boolean;
  durationMs?: number;
  focus?: string | null;
  defaultExpanded?: boolean;
  onPreviewImages?: (images: ImageAttachment[], index: number) => void;
  onOpenLink?: (url: string) => void;
  onOpenFile?: (relPath: string) => void;
  allowBareFilenames?: boolean;
  onInspectTool?: (toolCallId: string) => void;
  onInspectTurn?: () => void;
}> = React.memo(({ toolCalls, traceSteps, compactionEvents, isRunning, durationMs, focus, defaultExpanded = false, onPreviewImages, onOpenLink, onOpenFile, allowBareFilenames = true, onInspectTool, onInspectTurn }) => {
  const [override, setExpanded] = useState<boolean>();
  const [showAllEntries, setShowAllEntries] = useState(false);
  const [expandedNarrations, setExpandedNarrations] = useState<Set<string>>(new Set());
  const [collapsedGalleries, setCollapsedGalleries] = useState<Set<string>>(new Set());
  const [now, tick] = useState(Date.now);
  const prevRunningRef = React.useRef(isRunning);
  // Auto-collapse when a run transitions from running -> completed (Codex behavior)
  useEffect(() => {
    if (prevRunningRef.current && !isRunning) {
      setExpanded(false);
    }
    prevRunningRef.current = isRunning;
  }, [isRunning]);
  // While running, show the compact live interleaved timeline; once done, collapse by default
  // unless the user explicitly enabled detailed mode or clicked to expand.
  const expanded = override ?? (isRunning ? true : defaultExpanded);
  const [openToolId, setOpenToolId] = useState<string | null>(null);
  const [expandedBatches, setExpandedBatches] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!isRunning || !toolCalls.length) return;
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [isRunning, toolCalls.length > 0]);

  type TimelineSegment =
    | { kind: 'narration'; key: string; stepIndex: number; text: string }
    | { kind: 'tools'; key: string; items: ToolCallRecord[] }
    | { kind: 'images'; key: string; items: ToolCallRecord[]; images: ImageAttachment[] }
    | { kind: 'compacted'; key: string; event: CompactionTimelineEvent };

  const timelineSegments = useMemo<TimelineSegment[]>(() => {
    const toolById = new Map(toolCalls.map((t) => [t.id, t]));
    const consumed = new Set<string>();
    const segments: TimelineSegment[] = [];
    let pendingTools: ToolCallRecord[] = [];
    let pendingImageTools: ToolCallRecord[] = [];
    let batchIdx = 0;

    const flushTools = () => {
      if (pendingTools.length === 0) return;
      segments.push({ kind: 'tools', key: `batch-${batchIdx++}-${pendingTools[0].id}`, items: pendingTools });
      pendingTools = [];
    };

    const flushImages = () => {
      if (pendingImageTools.length === 0) return;
      const imgs = pendingImageTools.flatMap((t) => t.images ?? []);
      if (imgs.length > 0) {
        segments.push({
          kind: 'images',
          key: `imgs-${batchIdx++}-${pendingImageTools[0].id}`,
          items: pendingImageTools,
          images: imgs
        });
      }
      pendingImageTools = [];
    };

    const pushTool = (tc: ToolCallRecord) => {
      if (tc.images && tc.images.length > 0) {
        flushTools();
        pendingImageTools.push(tc);
      } else {
        flushImages();
        pendingTools.push(tc);
      }
    };

    const sortedCompactions = [...(compactionEvents ?? [])].sort(
      (a, b) => a.afterStepIndex - b.afterStepIndex || a.timestamp - b.timestamp
    );
    let compIdx = 0;
    const emitCompactionsUpTo = (stepIndex: number) => {
      while (compIdx < sortedCompactions.length && sortedCompactions[compIdx].afterStepIndex <= stepIndex) {
        flushTools();
        flushImages();
        const ev = sortedCompactions[compIdx++];
        segments.push({ kind: 'compacted', key: `compact-${ev.id}`, event: ev });
      }
    };

    const sortedSteps = [...(traceSteps ?? [])].sort((a, b) => a.stepIndex - b.stepIndex);
    for (const step of sortedSteps) {
      const stepTools: ToolCallRecord[] = [];
      for (const id of step.toolCallIds) {
        const tc = toolById.get(id);
        if (tc && !consumed.has(id)) {
          consumed.add(id);
          stepTools.push(tc);
        }
      }
      const text = step.content?.trim();
      if (text && (stepTools.length > 0 || step.toolCallIds.length > 0)) {
        flushTools();
        flushImages();
        segments.push({ kind: 'narration', key: `narr-${step.stepIndex}`, stepIndex: step.stepIndex, text });
      }
      for (const tc of stepTools) {
        pushTool(tc);
      }
      emitCompactionsUpTo(step.stepIndex);
    }

    // Include any live tool calls not yet linked in traceSteps
    for (const tc of toolCalls) {
      if (!consumed.has(tc.id)) {
        pushTool(tc);
      }
    }
    flushTools();
    flushImages();
    while (compIdx < sortedCompactions.length) {
      const ev = sortedCompactions[compIdx++];
      segments.push({ kind: 'compacted', key: `compact-${ev.id}`, event: ev });
    }
    return segments;
  }, [toolCalls, traceSteps, compactionEvents]);

  const summarizeToolBatch = (items: ToolCallRecord[]): { label: string; icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }> } => {
    const groups = groupConsecutiveTools(items);
    if (groups.length === 1) {
      const g = groups[0];
      if (g.kind === 'single') {
        const tc = g.tc;
        const icon =
          tc.name === 'web_search' ? Search : tc.name === 'web_fetch' ? Globe : tc.risk === 'exec' ? Terminal : tc.risk === 'mcp' ? Plug : FileEdit;
        return { label: groupLabel(tc.name, [tc]), icon };
      }
      const first = g.items[0];
      const icon =
        first.name === 'web_search' ? Search : first.name === 'web_fetch' ? Globe : first.risk === 'exec' ? Terminal : first.risk === 'mcp' ? Plug : FileEdit;
      return { label: groupLabel(g.name, g.items), icon };
    }
    const cmds = items.filter((t) => t.name === 'run_command').length;
    const edits = items.filter((t) => t.name === 'edit_file' || t.name === 'write_file').length;
    const reads = items.filter((t) => t.name === 'read_file' || t.name === 'grep_files' || t.name === 'list_dir').length;
    const parts: string[] = [];
    if (cmds > 0) parts.push(`${cmds} 条命令`);
    if (edits > 0) parts.push(`${edits} 次修改`);
    if (reads > 0) parts.push(`${reads} 次查阅`);
    const other = items.length - cmds - edits - reads;
    if (other > 0) parts.push(`${other} 项操作`);
    if (cmds === items.length) return { label: `已运行 ${cmds} 条命令`, icon: Terminal };
    return {
      label: parts.length > 0 ? `已执行 ${parts.join(' · ')}` : `已执行 ${items.length} 项操作`,
      icon: cmds >= edits ? Terminal : Layers
    };
  };

  if (toolCalls.length === 0) return null;

  const errorCount = toolCalls.filter((t) => t.status === 'error' || t.status === 'rejected').length;
  const computedMs = durationMs ?? elapsed(toolCalls, Math.max(now, toolCalls.at(-1)!.startedAt));
  const current = activeWork(toolCalls.find(t => t.status === 'pending_approval' || t.status === 'running'));
  const done = toolCalls.filter(t => t.status === 'done').length;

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
          aria-expanded={isOpen}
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
              <ToolOutput text={JSON.stringify(tc.args, null, 2) || ''}/>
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
                <ToolOutput text={tc.result}/>
              </pre>
            )}
          </div>
        )}
      </div>
    );
  };

  const RECENT_VISIBLE_LIMIT = 12;
  const hiddenEarlierCount =
    !showAllEntries && timelineSegments.length > RECENT_VISIBLE_LIMIT
      ? timelineSegments.length - RECENT_VISIBLE_LIMIT
      : 0;
  const visibleSegments =
    hiddenEarlierCount > 0 ? timelineSegments.slice(-RECENT_VISIBLE_LIMIT) : timelineSegments;

  return (
    <div className="mb-2.5">
      <div
        className={`flex items-center gap-1.5 ${
          expanded ? 'sticky top-0 z-10 -mx-1 rounded-xl px-1 py-0.5 backdrop-blur-md' : ''
        }`}
        style={
          expanded
            ? { backgroundColor: 'color-mix(in srgb, var(--hh-surface) 88%, transparent)' }
            : undefined
        }
      >
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          className="tabular-nums inline-flex min-h-7 min-w-0 max-w-full items-center gap-1.5 rounded-lg px-2 py-1 text-[12.5px] transition"
          style={{ color: 'var(--hh-fg-muted)' }}
          onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
          onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
        >
          {isRunning && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" style={{ color: 'var(--hh-accent)' }} />}
          <span className="min-w-0 truncate whitespace-nowrap">
            {isRunning
              ? `${current || focus || '正在处理'} · 已完成 ${done}/${toolCalls.length} · ${formatDuration(computedMs)}`
              : `已工作 ${formatDuration(computedMs)} · ${toolCalls.length} 步`}
          </span>
          {errorCount > 0 && (
            <span
              className="inline-flex shrink-0 items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10.5px] font-medium"
              style={{ backgroundColor: 'var(--hh-amber-bg)', color: 'var(--hh-amber)' }}
            >
              <AlertTriangle className="h-2.5 w-2.5" />
              {errorCount} 项异常
            </span>
          )}
          <ChevronRight
            className={`h-3.5 w-3.5 shrink-0 transition-transform duration-200 ${expanded ? 'rotate-90' : ''}`}
          />
        </button>

        {onInspectTurn && (
          <button
            type="button"
            onClick={onInspectTurn}
            title="在轨迹视图中检查完整时间轴与详情"
            className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11px] opacity-65 transition hover:opacity-100"
            style={{ color: 'var(--hh-accent)' }}
          >
            <Activity className="h-3 w-3" />
            轨迹
          </button>
        )}
      </div>

      {expanded && (
        <div
          className="mt-1.5 space-y-2 pl-3"
          style={{ borderLeft: '1.5px solid var(--hh-border)' }}
        >
          {hiddenEarlierCount > 0 && (
            <button
              type="button"
              onClick={() => setShowAllEntries(true)}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-[11.5px] font-medium transition hover:opacity-90"
              style={{
                backgroundColor: 'var(--hh-well)',
                border: '1px dashed var(--hh-border-strong)',
                color: 'var(--hh-accent)'
              }}
            >
              展开更早的 {hiddenEarlierCount} 项过程（共 {toolCalls.length} 步）
            </button>
          )}
          {visibleSegments.map((seg) => {
            if (seg.kind === 'narration') {
              const isLong = seg.text.length > 150 || seg.text.split('\n').length > 3;
              const isNarrOpen = expandedNarrations.has(seg.key);
              return (
                <div
                  key={seg.key}
                  onClick={
                    isLong
                      ? (e) => {
                          if ((e.target as HTMLElement | null)?.closest('a,button')) return;
                          setExpandedNarrations((prev) => {
                            const next = new Set(prev);
                            if (next.has(seg.key)) next.delete(seg.key);
                            else next.add(seg.key);
                            return next;
                          });
                        }
                      : undefined
                  }
                  className={`relative break-words text-[13px] [&_.hh-prose]:leading-[1.68] [&_.hh-prose>ol]:my-1 [&_.hh-prose>p]:my-1 [&_.hh-prose>ul]:my-1 ${
                    isLong ? 'cursor-pointer' : ''
                  } ${isLong && !isNarrOpen ? 'max-h-[5.3em] overflow-hidden' : ''}`}
                  style={{
                    color: 'var(--hh-fg)',
                    ...(isLong && !isNarrOpen
                      ? {
                          maskImage: 'linear-gradient(to bottom, #000 68%, transparent 100%)',
                          WebkitMaskImage: 'linear-gradient(to bottom, #000 68%, transparent 100%)'
                        }
                      : {})
                  }}
                  title={isLong && !isNarrOpen ? '点击展开完整说明' : undefined}
                >
                  <MarkdownRenderer
                    content={seg.text}
                    onOpenLink={onOpenLink}
                    onOpenFile={onOpenFile}
                    allowBareFilenames={allowBareFilenames}
                  />
                </div>
              );
            }

            if (seg.kind === 'compacted') {
              const ev = seg.event;
              const fmtK = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}K` : `${n}`);
              const tip = `约 ${fmtK(ev.beforeTokens)} → ${fmtK(ev.afterTokens)} tok${
                ev.compactedCount ? `（处理 ${ev.compactedCount} 项）` : ''
              }`;
              return (
                <div
                  key={seg.key}
                  title={tip}
                  className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[12px]"
                  style={{ color: 'var(--hh-fg-muted)' }}
                >
                  <FoldVertical className="h-3.5 w-3.5 shrink-0 opacity-75" />
                  <span>{ev.stage === 'prune' ? '上下文已自动精简' : '上下文已自动压缩'}</span>
                  <span className="tabular-nums text-[11px] opacity-65">
                    {fmtK(ev.beforeTokens)} → {fmtK(ev.afterTokens)}
                  </span>
                </div>
              );
            }

            if (seg.kind === 'images') {
              const isGalleryOpen = !collapsedGalleries.has(seg.key);
              return (
                <div key={seg.key} className="space-y-1.5">
                  <button
                    type="button"
                    aria-expanded={isGalleryOpen}
                    onClick={() =>
                      setCollapsedGalleries((prev) => {
                        const next = new Set(prev);
                        if (next.has(seg.key)) next.delete(seg.key);
                        else next.add(seg.key);
                        return next;
                      })
                    }
                    className="inline-flex max-w-full items-center gap-1.5 rounded-lg px-2 py-1 text-left text-[12px] transition"
                    style={{ color: 'var(--hh-fg-muted)' }}
                    onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
                    onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                  >
                    <ImageIcon className="h-3.5 w-3.5 shrink-0 opacity-75" />
                    <span>已查看 {seg.images.length} 张图像</span>
                    <ChevronDown
                      className={`h-3 w-3 shrink-0 opacity-55 transition-transform ${isGalleryOpen ? '' : '-rotate-90'}`}
                    />
                  </button>
                  {isGalleryOpen && (
                    <div className="flex flex-wrap gap-2 pl-2">
                      {seg.images.map((img, imgIdx) => (
                        <button
                          key={`${seg.key}-${img.id}-${imgIdx}`}
                          type="button"
                          onClick={() => onPreviewImages?.(seg.images, imgIdx)}
                          title={img.name ? `${img.name}（点击查看大图）` : '点击查看大图'}
                          className="group/thumb relative overflow-hidden rounded-xl transition hover:opacity-95 focus:outline-none"
                          style={{
                            border: '1px solid var(--hh-border)',
                            backgroundColor: 'var(--hh-well)'
                          }}
                        >
                          <img
                            src={img.dataUrl}
                            alt={img.name || `图像 ${imgIdx + 1}`}
                            loading="lazy"
                            className="h-[82px] w-[134px] cursor-zoom-in object-cover transition-transform duration-200 group-hover/thumb:scale-[1.03]"
                          />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            }

            const isBatchOpen = expandedBatches.has(seg.key);
            const batchHasRunning = seg.items.some(
              (t) => t.status === 'running' || t.status === 'pending_approval'
            );
            const batchErrors = seg.items.filter(
              (t) => t.status === 'error' || t.status === 'rejected'
            ).length;
            const { label: batchLabel, icon: BatchIcon } = summarizeToolBatch(seg.items);
            const runningBrief = batchHasRunning
              ? extractToolBrief(
                  seg.items.find((t) => t.status === 'running' || t.status === 'pending_approval')!
                )
              : '';

            return (
              <div key={seg.key} className="space-y-1">
                <button
                  type="button"
                  aria-expanded={isBatchOpen}
                  onClick={() =>
                    setExpandedBatches((prev) => {
                      const next = new Set(prev);
                      if (next.has(seg.key)) next.delete(seg.key);
                      else next.add(seg.key);
                      return next;
                    })
                  }
                  className="inline-flex max-w-full items-center gap-1.5 rounded-lg px-2 py-1 text-left text-[12px] transition"
                  style={{ color: 'var(--hh-fg-muted)' }}
                  onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
                  onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                >
                  {batchHasRunning ? (
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" style={{ color: 'var(--hh-accent)' }} />
                  ) : (
                    <BatchIcon className="h-3.5 w-3.5 shrink-0 opacity-75" />
                  )}
                  <span className="shrink-0">{batchLabel}</span>
                  {runningBrief && (
                    <span className="hh-code-font min-w-0 truncate text-[11px] opacity-75">
                      {runningBrief}
                    </span>
                  )}
                  {batchErrors > 0 && (
                    <span
                      className="inline-flex shrink-0 items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px]"
                      style={{ backgroundColor: 'var(--hh-amber-bg)', color: 'var(--hh-amber)' }}
                    >
                      {batchErrors} 项异常
                    </span>
                  )}
                  <ChevronRight
                    className={`h-3 w-3 shrink-0 opacity-55 transition-transform ${isBatchOpen ? 'rotate-90' : ''}`}
                  />
                </button>
                {isBatchOpen && (
                  <div className="space-y-0.5 pl-3" style={{ borderLeft: '1px dashed var(--hh-border-strong)' }}>
                    {seg.items.map(renderToolRow)}
                  </div>
                )}
              </div>
            );
          })}
          {visibleSegments.length >= 6 && (
            <button
              type="button"
              onClick={() => setExpanded(false)}
              className="mt-1 inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11.5px] font-medium transition hover:opacity-90"
              style={{ color: 'var(--hh-fg-muted)', backgroundColor: 'var(--hh-muted)' }}
            >
              <ChevronUp className="h-3.5 w-3.5" />
              收起执行过程（共 {toolCalls.length} 步）
            </button>
          )}
        </div>
      )}
    </div>
  );
}, (prev, next) =>
  prev.toolCalls === next.toolCalls &&
  prev.traceSteps === next.traceSteps &&
  prev.compactionEvents === next.compactionEvents &&
  prev.isRunning === next.isRunning &&
  prev.durationMs === next.durationMs &&
  prev.focus === next.focus &&
  prev.defaultExpanded === next.defaultExpanded
);
