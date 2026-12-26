import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  ExternalLink,
  GitBranch,
  Layers,
  Loader2,
  RotateCcw,
  Scissors,
  Search,
  Sparkles,
  User,
  Wrench,
  X,
  XCircle
} from 'lucide-react';
import type { ChatMessage, PaneState, ToolCallRecord, TraceStepRecord } from '../types';
import { DiffView } from './DiffView';
import { MarkdownRenderer } from './MarkdownRenderer';

export interface TrajectoryFocusTarget {
  paneId: string;
  messageId: string;
  toolCallId?: string;
  nonce: number;
}

type TraceRecordKind = 'user' | 'compacted' | 'model' | 'tool' | 'subtool';

interface TraceRecord {
  index: number;
  id: string;
  turnNum: number;
  paneId: string;
  paneHandle: string;
  messageId: string;
  kind: TraceRecordKind;
  lane: 0 | 1 | 2;
  title: string;
  summary: string;
  startedAt: number;
  durationMs: number;
  ttftMs?: number;
  decodingMs?: number;
  isError?: boolean;
  isRunning?: boolean;
  inputTokens?: number;
  outputTokens?: number;
  cachedInputTokens?: number;
  model?: string;
  content?: string;
  reasoning?: string;
  imageCount?: number;
  toolCall?: ToolCallRecord;
  stepIndex?: number;
  parentStepKey?: string;
  searchText: string;
}

interface TurnGroup {
  turnNum: number;
  paneId: string;
  paneHandle: string;
  messageId: string;
  startedAt: number;
  durationMs: number;
  totalTokens: number;
  records: TraceRecord[];
}

interface TimelineSpan {
  record: TraceRecord;
  start: number;
  end: number;
}

interface TimelineModel {
  start: number;
  end: number;
  spans: TimelineSpan[];
  turnBoundaries: Array<{ turnNum: number; pos: number }>;
}

const SUBTOOL_NAMES = new Set([
  'research_subagent',
  'spawn_pane',
  'send_to_pane',
  'read_pane_summary'
]);

function formatMs(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0ms';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(ms >= 10_000 ? 1 : 2)}s`;
  const m = Math.floor(ms / 60_000);
  const s = ((ms % 60_000) / 1000).toFixed(1);
  return `${m}m ${s}s`;
}

function formatClock(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number, len = 2) => String(n).padStart(len, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}

/**
 * Interactive collapsible JSON tree for tool args / JSON outputs (DSH Inspector style).
 */
const JsonTreeNode: React.FC<{
  name?: string;
  value: unknown;
  depth?: number;
}> = ({ name, value, depth = 0 }) => {
  const [open, setOpen] = useState(depth < 2);

  if (value === null || value === undefined || typeof value !== 'object') {
    const color =
      typeof value === 'string'
        ? 'var(--hh-green)'
        : typeof value === 'number'
          ? 'var(--hh-accent)'
          : typeof value === 'boolean'
            ? '#8b5cf6'
            : 'var(--hh-fg-subtle)';
    const display =
      typeof value === 'string'
        ? JSON.stringify(value.length > 320 ? `${value.slice(0, 320)}… (${value.length} chars)` : value)
        : String(value);
    return (
      <div className="hh-code-font flex items-start gap-1 py-[1px] text-[11.5px] leading-5" style={{ paddingLeft: depth * 12 }}>
        {name !== undefined && (
          <span className="shrink-0" style={{ color: 'var(--hh-fg-muted)' }}>
            {name}:
          </span>
        )}
        <span className="break-all" style={{ color }}>
          {display}
        </span>
      </div>
    );
  }

  const isArr = Array.isArray(value);
  const entries = isArr
    ? (value as unknown[]).map((v, i) => [String(i), v] as const)
    : Object.entries(value as Record<string, unknown>);

  return (
    <div className="hh-code-font text-[11.5px] leading-5">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-1 rounded px-1 py-[1px] text-left transition hover:bg-black/5 dark:hover:bg-white/5"
        style={{ paddingLeft: depth * 12 }}
      >
        {open ? (
          <ChevronDown className="h-3 w-3 shrink-0 opacity-60" />
        ) : (
          <ChevronRight className="h-3 w-3 shrink-0 opacity-60" />
        )}
        {name !== undefined && (
          <span style={{ color: 'var(--hh-fg-muted)' }}>{name}:</span>
        )}
        <span style={{ color: 'var(--hh-fg-subtle)' }}>
          {isArr ? `Array(${entries.length})` : `{${entries.length} keys}`}
        </span>
      </button>
      {open &&
        entries.slice(0, 80).map(([k, v]) => (
          <JsonTreeNode key={k} name={k} value={v} depth={depth + 1} />
        ))}
      {open && entries.length > 80 && (
        <div
          className="py-0.5 text-[10.5px]"
          style={{ paddingLeft: (depth + 1) * 12, color: 'var(--hh-fg-subtle)' }}
        >
          … 其余 {entries.length - 80} 项已省略，可切换原始 JSON 查看
        </div>
      )}
    </div>
  );
};

function tryParseJson(raw?: string): { ok: true; value: unknown } | { ok: false } {
  if (!raw) return { ok: false };
  const trimmed = raw.trim();
  if (!(trimmed.startsWith('{') || trimmed.startsWith('['))) return { ok: false };
  try {
    return { ok: true, value: JSON.parse(trimmed) };
  } catch {
    return { ok: false };
  }
}

/**
 * Build chronological TurnGroups & step-interleaved TraceRecords from panes.
 * Uses real `traceSteps` when present, and intelligently reconstructs interleaved
 * model/tool waves for legacy messages created before 1.1.0.
 */
function buildTrajectoryTurns(panes: PaneState[]): { turns: TurnGroup[]; records: TraceRecord[] } {
  const turns: TurnGroup[] = [];
  const allRecords: TraceRecord[] = [];
  let turnCounter = 0;
  let globalIdx = 0;

  const pushRec = (turnRecs: TraceRecord[], partial: Omit<TraceRecord, 'index'>): TraceRecord => {
    const rec: TraceRecord = { ...partial, index: globalIdx++ };
    turnRecs.push(rec);
    allRecords.push(rec);
    return rec;
  };

  for (const pane of panes) {
    let i = 0;
    while (i < pane.messages.length) {
      const msg = pane.messages[i];
      if (msg.isCompactionSummary) {
        turnCounter++;
        const turnRecs: TraceRecord[] = [];
        pushRec(turnRecs, {
          id: `${pane.id}:${msg.id}:compact`,
          turnNum: turnCounter,
          paneId: pane.id,
          paneHandle: pane.handle,
          messageId: msg.id,
          kind: 'compacted',
          lane: 1,
          title: '上下文压缩',
          summary: msg.content.replace(/\s+/g, ' ').slice(0, 120),
          startedAt: msg.createdAt,
          durationMs: 350,
          content: msg.content,
          searchText: `compaction 压缩 ${msg.content}`.toLowerCase()
        });
        turns.push({
          turnNum: turnCounter,
          paneId: pane.id,
          paneHandle: pane.handle,
          messageId: msg.id,
          startedAt: msg.createdAt,
          durationMs: 350,
          totalTokens: 0,
          records: turnRecs
        });
        i++;
        continue;
      }

      let userMsg: ChatMessage | undefined;
      let assistantMsg: ChatMessage | undefined;

      if (msg.role === 'user') {
        userMsg = msg;
        if (i + 1 < pane.messages.length && pane.messages[i + 1].role === 'assistant' && !pane.messages[i + 1].isCompactionSummary) {
          assistantMsg = pane.messages[i + 1];
          i += 2;
        } else {
          i += 1;
        }
      } else {
        assistantMsg = msg;
        i += 1;
      }

      turnCounter++;
      const turnRecs: TraceRecord[] = [];
      const primaryMsgId = (assistantMsg ?? userMsg)!.id;
      const baseTime = userMsg?.createdAt ?? assistantMsg?.createdAt ?? Date.now();

      if (userMsg) {
        const imgCount = userMsg.images?.length ?? 0;
        const summary = userMsg.content
          ? userMsg.content.replace(/\s+/g, ' ').slice(0, 140)
          : imgCount > 0
            ? `[${imgCount} 张图片附件]`
            : '(空消息)';
        pushRec(turnRecs, {
          id: `${pane.id}:${userMsg.id}:user`,
          turnNum: turnCounter,
          paneId: pane.id,
          paneHandle: pane.handle,
          messageId: userMsg.id,
          kind: 'user',
          lane: 0,
          title: userMsg.fromPaneHandle ? `来自 ${userMsg.fromPaneHandle}` : '用户输入',
          summary,
          startedAt: userMsg.createdAt,
          durationMs: 120,
          content: userMsg.content,
          imageCount: imgCount,
          searchText: `user 用户 ${userMsg.content} ${userMsg.fromPaneHandle ?? ''}`.toLowerCase()
        });
      }

      if (assistantMsg) {
        const toolMap = new Map<string, ToolCallRecord>();
        for (const tc of assistantMsg.toolCalls ?? []) {
          toolMap.set(tc.id, tc);
        }
        const usedToolIds = new Set<string>();
        const traceSteps: TraceStepRecord[] = assistantMsg.traceSteps ?? [];

        const pushToolRecord = (tc: ToolCallRecord, parentStepKey: string) => {
          const isSub = SUBTOOL_NAMES.has(tc.name);
          const dur = Math.max(
            20,
            (tc.finishedAt ?? (tc.status === 'running' ? Date.now() : tc.startedAt + 120)) - tc.startedAt
          );
          const argPreview = Object.entries(tc.args ?? {})
            .slice(0, 2)
            .map(([k, v]) => `${k}=${typeof v === 'string' ? v.slice(0, 42) : JSON.stringify(v).slice(0, 32)}`)
            .join(', ');
          pushRec(turnRecs, {
            id: `${pane.id}:${assistantMsg!.id}:tool:${tc.id}`,
            turnNum: turnCounter,
            paneId: pane.id,
            paneHandle: pane.handle,
            messageId: assistantMsg!.id,
            kind: isSub ? 'subtool' : 'tool',
            lane: 2,
            title: tc.name,
            summary: argPreview || (tc.result ?? '').replace(/\s+/g, ' ').slice(0, 90),
            startedAt: tc.startedAt,
            durationMs: dur,
            isError: tc.status === 'error' || tc.status === 'rejected',
            isRunning: tc.status === 'running' || tc.status === 'pending_approval',
            toolCall: tc,
            parentStepKey,
            searchText: `${tc.name} ${JSON.stringify(tc.args)} ${tc.result ?? ''} ${tc.filePath ?? ''}`.toLowerCase()
          });
        };

        if (traceSteps.length > 0) {
          for (const st of traceSteps) {
            const stepKey = `${pane.id}:${assistantMsg.id}:step:${st.stepIndex}`;
            const endAt = st.completedAt ?? Date.now();
            const dur = Math.max(40, endAt - st.startedAt);
            const ttftMs = st.ttftMs ?? Math.round(dur * 0.45);
            const decodingMs = st.decodingMs ?? Math.max(1, dur - ttftMs);
            const stepSummary = st.error
              ? `错误: ${st.error.slice(0, 100)}`
              : st.content?.trim()
                ? st.content.replace(/\s+/g, ' ').slice(0, 140)
                : st.toolCallIds.length > 0
                  ? `调用 ${st.toolCallIds.length} 个工具: ${st.toolCallIds
                      .map((id) => toolMap.get(id)?.name ?? id)
                      .join(', ')}`
                  : st.reasoning?.trim()
                    ? st.reasoning.replace(/\s+/g, ' ').slice(0, 120)
                    : st.completedAt
                      ? '(模型响应)'
                      : '正在推理生成…';

            pushRec(turnRecs, {
              id: stepKey,
              turnNum: turnCounter,
              paneId: pane.id,
              paneHandle: pane.handle,
              messageId: assistantMsg.id,
              kind: 'model',
              lane: 1,
              title: `${assistantMsg.model || '模型'} · Step ${st.stepIndex + 1}`,
              summary: stepSummary,
              startedAt: st.startedAt,
              durationMs: dur,
              ttftMs,
              decodingMs,
              isError: Boolean(st.error),
              isRunning: !st.completedAt && !st.error,
              inputTokens: st.inputTokens,
              outputTokens: st.outputTokens,
              cachedInputTokens: st.cachedInputTokens,
              model: assistantMsg.model,
              content: st.content,
              reasoning: st.reasoning,
              stepIndex: st.stepIndex,
              searchText: `model step ${st.stepIndex + 1} ${assistantMsg.model ?? ''} ${st.content ?? ''} ${st.reasoning ?? ''} ${st.error ?? ''}`.toLowerCase()
            });

            for (const tid of st.toolCallIds) {
              const tc = toolMap.get(tid);
              if (tc) {
                usedToolIds.add(tid);
                pushToolRecord(tc, stepKey);
              }
            }
          }

          // Any extra tools (e.g. after_turn hooks) not linked to a step
          const lastStepKey = `${pane.id}:${assistantMsg.id}:step:${traceSteps[traceSteps.length - 1].stepIndex}`;
          for (const tc of assistantMsg.toolCalls ?? []) {
            if (!usedToolIds.has(tc.id)) {
              pushToolRecord(tc, lastStepKey);
            }
          }
        } else {
          // Legacy fallback: reconstruct interleaved waves from tool timestamps so old sessions still look crisp!
          const tools = [...(assistantMsg.toolCalls ?? [])].sort((a, b) => a.startedAt - b.startedAt);
          if (tools.length === 0) {
            const totalMs = Math.max(150, assistantMsg.usage?.durationMs ?? 800);
            const ttftMs = assistantMsg.usage?.ttftMs ?? Math.round(totalMs * 0.4);
            const decodingMs = Math.max(1, totalMs - ttftMs);
            pushRec(turnRecs, {
              id: `${pane.id}:${assistantMsg.id}:step:0`,
              turnNum: turnCounter,
              paneId: pane.id,
              paneHandle: pane.handle,
              messageId: assistantMsg.id,
              kind: 'model',
              lane: 1,
              title: `${assistantMsg.model || '模型'} · Step 1`,
              summary:
                assistantMsg.error ||
                assistantMsg.content.replace(/\s+/g, ' ').slice(0, 140) ||
                '(空回复)',
              startedAt: assistantMsg.createdAt,
              durationMs: totalMs,
              ttftMs,
              decodingMs,
              isError: Boolean(assistantMsg.error),
              inputTokens: assistantMsg.usage?.inputTokens,
              outputTokens: assistantMsg.usage?.outputTokens,
              cachedInputTokens: assistantMsg.usage?.cachedInputTokens,
              model: assistantMsg.model,
              content: assistantMsg.content,
              reasoning: assistantMsg.reasoning,
              stepIndex: 0,
              searchText: `model ${assistantMsg.model ?? ''} ${assistantMsg.content} ${assistantMsg.reasoning ?? ''}`.toLowerCase()
            });
          } else {
            // Group tools into waves separated by >= 350ms gaps (representing intermediate LLM steps)
            const waves: ToolCallRecord[][] = [];
            for (const tc of tools) {
              const lastWave = waves[waves.length - 1];
              if (!lastWave) {
                waves.push([tc]);
              } else {
                const prevEnd = Math.max(...lastWave.map((x) => x.finishedAt ?? x.startedAt + 120));
                if (tc.startedAt - prevEnd >= 350) waves.push([tc]);
                else lastWave.push(tc);
              }
            }

            let cursor = assistantMsg.createdAt;
            waves.forEach((wave, wIdx) => {
              const waveStart = Math.min(...wave.map((x) => x.startedAt));
              const waveEnd = Math.max(...wave.map((x) => x.finishedAt ?? x.startedAt + 150));
              const llmDur = Math.max(180, waveStart - cursor);
              const stepKey = `${pane.id}:${assistantMsg!.id}:step:${wIdx}`;
              pushRec(turnRecs, {
                id: stepKey,
                turnNum: turnCounter,
                paneId: pane.id,
                paneHandle: pane.handle,
                messageId: assistantMsg!.id,
                kind: 'model',
                lane: 1,
                title: `${assistantMsg!.model || '模型'} · Step ${wIdx + 1}`,
                summary: `调用 ${wave.length} 个工具: ${wave.map((x) => x.name).join(', ')}`,
                startedAt: Math.min(cursor, waveStart),
                durationMs: llmDur,
                ttftMs: Math.round(llmDur * 0.55),
                decodingMs: Math.round(llmDur * 0.45),
                model: assistantMsg!.model,
                reasoning: wIdx === 0 ? assistantMsg!.reasoning : undefined,
                stepIndex: wIdx,
                searchText: `model step ${wIdx + 1} ${assistantMsg!.model ?? ''} ${wIdx === 0 ? assistantMsg!.reasoning ?? '' : ''}`.toLowerCase()
              });
              for (const tc of wave) pushToolRecord(tc, stepKey);
              cursor = waveEnd;
            });

            // Final answer model step
            const finalStepIdx = waves.length;
            const totalTurnEnd = assistantMsg.createdAt + (assistantMsg.usage?.durationMs ?? 1200);
            const finalDur = Math.max(220, totalTurnEnd - cursor);
            pushRec(turnRecs, {
              id: `${pane.id}:${assistantMsg.id}:step:${finalStepIdx}`,
              turnNum: turnCounter,
              paneId: pane.id,
              paneHandle: pane.handle,
              messageId: assistantMsg.id,
              kind: 'model',
              lane: 1,
              title: `${assistantMsg.model || '模型'} · Step ${finalStepIdx + 1}`,
              summary:
                assistantMsg.error ||
                assistantMsg.content.replace(/\s+/g, ' ').slice(0, 140) ||
                '(完成回复)',
              startedAt: cursor,
              durationMs: finalDur,
              ttftMs: Math.round(finalDur * 0.35),
              decodingMs: Math.round(finalDur * 0.65),
              isError: Boolean(assistantMsg.error),
              inputTokens: assistantMsg.usage?.inputTokens,
              outputTokens: assistantMsg.usage?.outputTokens,
              cachedInputTokens: assistantMsg.usage?.cachedInputTokens,
              model: assistantMsg.model,
              content: assistantMsg.content,
              stepIndex: finalStepIdx,
              searchText: `model step ${finalStepIdx + 1} ${assistantMsg.model ?? ''} ${assistantMsg.content}`.toLowerCase()
            });
          }
        }
      }

      const turnDurationMs =
        assistantMsg?.usage?.durationMs ??
        turnRecs.reduce((s, r) => s + r.durationMs, 0);
      const totalTokens = assistantMsg?.usage
        ? assistantMsg.usage.inputTokens + assistantMsg.usage.outputTokens
        : turnRecs.reduce((s, r) => s + (r.inputTokens ?? 0) + (r.outputTokens ?? 0), 0);

      turns.push({
        turnNum: turnCounter,
        paneId: pane.id,
        paneHandle: pane.handle,
        messageId: primaryMsgId,
        startedAt: baseTime,
        durationMs: Math.max(100, turnDurationMs),
        totalTokens,
        records: turnRecs
      });
    }
  }

  return { turns, records: allRecords };
}

/**
 * Project records into either equal-width operation sequence or idle-compressed real duration.
 */
function buildTimelineModel(turns: TurnGroup[], actualDuration: boolean): TimelineModel | null {
  if (!actualDuration) {
    const spans: TimelineSpan[] = [];
    const turnBoundaries: Array<{ turnNum: number; pos: number }> = [];
    let cursor = 0;
    for (const turn of turns) {
      if (turn.records.length === 0) continue;
      if (cursor > 0) turnBoundaries.push({ turnNum: turn.turnNum, pos: cursor });
      for (const rec of turn.records) {
        spans.push({ record: rec, start: cursor, end: cursor + 1 });
        cursor += 1;
      }
    }
    if (spans.length === 0) return null;
    return { start: 0, end: Math.max(1, cursor), spans, turnBoundaries };
  }

  // Real-duration mode with idle gap compression (DSH `deriveTimedTimeline` algorithm)
  const raw: Array<{ record: TraceRecord; start: number; end: number }> = [];
  for (const turn of turns) {
    for (const rec of turn.records) {
      const start = rec.startedAt;
      const end = start + Math.max(30, rec.durationMs);
      raw.push({ record: rec, start, end });
    }
  }
  if (raw.length === 0) return null;

  const sorted = [...raw].sort((a, b) => a.start - b.start || a.end - b.end);
  const idleOffsetById = new Map<string, number>();
  let removedIdle = 0;
  let coveredUntil: number | null = null;
  for (const item of sorted) {
    if (coveredUntil !== null && item.start > coveredUntil + 120) {
      // Compress long user idle gaps down to a crisp 120ms visual breather
      removedIdle += item.start - (coveredUntil + 120);
    }
    idleOffsetById.set(item.record.id, removedIdle);
    coveredUntil = coveredUntil === null ? item.end : Math.max(coveredUntil, item.end);
  }

  const spans: TimelineSpan[] = [];
  const turnBoundaries: Array<{ turnNum: number; pos: number }> = [];
  let minStart = Infinity;
  let maxEnd = -Infinity;

  for (const turn of turns) {
    let turnMin = Infinity;
    for (const rec of turn.records) {
      const off = idleOffsetById.get(rec.id) ?? 0;
      const start = rec.startedAt - off;
      const end = rec.startedAt + Math.max(30, rec.durationMs) - off;
      spans.push({ record: rec, start, end });
      if (start < turnMin) turnMin = start;
      if (start < minStart) minStart = start;
      if (end > maxEnd) maxEnd = end;
    }
    if (turnMin < Infinity && turn.turnNum > 1) {
      turnBoundaries.push({ turnNum: turn.turnNum, pos: turnMin });
    }
  }

  if (!Number.isFinite(minStart) || !Number.isFinite(maxEnd)) return null;
  return {
    start: minStart,
    end: Math.max(minStart + 100, maxEnd),
    spans,
    turnBoundaries
  };
}

export const TrajectoryView: React.FC<{
  panes: PaneState[];
  focusTarget?: TrajectoryFocusTarget | null;
  onJumpToMessage?: (paneId: string, messageId: string) => void;
}> = ({ panes, focusTarget, onJumpToMessage }) => {
  const [actualDuration, setActualDuration] = useState(false);
  const [query, setQuery] = useState('');
  const [collapsedTurns, setCollapsedTurns] = useState<Set<number>>(new Set());
  const [collapsedCalls, setCollapsedCalls] = useState<Set<string>>(new Set());
  const [collapseSubCalls, setCollapseSubCalls] = useState(false);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [inspectorWidth, setInspectorWidth] = useState(400);
  const [inspectorTab, setInspectorTab] = useState<'overview' | 'io' | 'thinking' | 'raw'>('overview');
  const [rawJsonMode, setRawJsonMode] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Timeline interactive viewport (zoom/pan) & brush range filter
  const [viewport, setViewport] = useState<{ start: number; end: number } | null>(null);
  const [rangeFilter, setRangeFilter] = useState<{ start: number; end: number } | null>(null);
  const [draftRange, setDraftRange] = useState<{ start: number; end: number } | null>(null);
  const [hoverInfo, setHoverInfo] = useState<{
    fraction: number;
    record: TraceRecord | null;
    clientX: number;
  } | null>(null);
  const [isPanning, setIsPanning] = useState(false);

  const timelineRootRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ pointerId: number; anchorTime: number; anchorX: number; recId: string | null } | null>(null);
  const panRef = useRef<{ pointerId: number; anchorX: number; anchorStart: number; moved: boolean } | null>(null);

  const { turns, records } = useMemo(() => buildTrajectoryTurns(panes), [panes]);
  const model = useMemo(() => buildTimelineModel(turns, actualDuration), [turns, actualDuration]);

  // Reset zoom/range cleanly when switching scale mode
  useEffect(() => {
    setViewport(null);
    setRangeFilter(null);
    setDraftRange(null);
  }, [actualDuration]);

  // Handle bidirectional jump from ChatPane ("在轨迹中检查")
  useEffect(() => {
    if (!focusTarget) return;
    let match: TraceRecord | undefined;
    if (focusTarget.toolCallId) {
      match = records.find(
        (r) =>
          r.paneId === focusTarget.paneId &&
          r.messageId === focusTarget.messageId &&
          r.toolCall?.id === focusTarget.toolCallId
      );
    }
    if (!match) {
      match = records.find(
        (r) =>
          r.paneId === focusTarget.paneId &&
          r.messageId === focusTarget.messageId &&
          r.kind === 'model'
      ) ?? records.find((r) => r.paneId === focusTarget.paneId && r.messageId === focusTarget.messageId);
    }
    if (match) {
      setRangeFilter(null);
      setQuery('');
      setCollapsedTurns((prev) => {
        const next = new Set(prev);
        next.delete(match!.turnNum);
        return next;
      });
      if (match.parentStepKey) {
        setCollapsedCalls((prev) => {
          const next = new Set(prev);
          next.delete(match!.parentStepKey!);
          return next;
        });
      }
      if (match.kind === 'subtool') setCollapseSubCalls(false);
      setSelectedId(match.id);
      setInspectorOpen(true);
      setInspectorTab(match.toolCall ? 'io' : 'overview');
      setTimeout(() => {
        document.getElementById(`traj-rec-${match!.index}`)?.scrollIntoView({
          behavior: 'smooth',
          block: 'center'
        });
      }, 60);
    }
  }, [focusTarget?.nonce]);

  const searchMatchIds = useMemo<Set<string> | null>(() => {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    const set = new Set<string>();
    for (const rec of records) {
      if (rec.searchText.includes(q)) set.add(rec.id);
    }
    return set;
  }, [records, query]);

  const rangeMatchIds = useMemo<Set<string> | null>(() => {
    if (!rangeFilter || !model) return null;
    const set = new Set<string>();
    for (const sp of model.spans) {
      if (sp.start <= rangeFilter.end && sp.end >= rangeFilter.start) {
        set.add(sp.record.id);
      }
    }
    return set;
  }, [rangeFilter, model]);

  // All collapsible step keys (model steps that have child tool calls)
  const stepKeysWithTools = useMemo(() => {
    const set = new Set<string>();
    for (const rec of records) {
      if (rec.parentStepKey) set.add(rec.parentStepKey);
    }
    return Array.from(set);
  }, [records]);

  const allTurnsCollapsed = turns.length > 0 && turns.every((t) => collapsedTurns.has(t.turnNum));
  const allCallsCollapsed =
    stepKeysWithTools.length > 0 && stepKeysWithTools.every((k) => collapsedCalls.has(k));

  const toggleAllTurns = () => {
    if (allTurnsCollapsed) setCollapsedTurns(new Set());
    else setCollapsedTurns(new Set(turns.map((t) => t.turnNum)));
  };

  const toggleAllCalls = () => {
    if (allCallsCollapsed) setCollapsedCalls(new Set());
    else setCollapsedCalls(new Set(stepKeysWithTools));
  };

  const domainStart = viewport ? viewport.start : (model?.start ?? 0);
  const domainEnd = viewport ? viewport.end : (model?.end ?? 1);
  const domainDuration = Math.max(0.001, domainEnd - domainStart);
  const fullDuration = model ? Math.max(0.001, model.end - model.start) : 1;

  // Wheel zoom anchored at cursor (Chrome Network style)
  useEffect(() => {
    const root = timelineRootRef.current;
    if (!root || !model) return;
    const onWheel = (ev: WheelEvent) => {
      const track = trackRef.current;
      if (!track) return;
      ev.preventDefault();
      const rect = track.getBoundingClientRect();
      const anchorFrac = Math.min(1, Math.max(0, (ev.clientX - rect.left) / Math.max(1, rect.width)));
      const minDur = Math.min(actualDuration ? 80 : 4, fullDuration);
      const nextDur = Math.min(fullDuration, Math.max(minDur, domainDuration * Math.exp(ev.deltaY * 0.0016)));
      if (nextDur >= fullDuration * 0.995) {
        setViewport(null);
        return;
      }
      const anchorTime = domainStart + anchorFrac * domainDuration;
      const nextStart = Math.min(
        Math.max(anchorTime - anchorFrac * nextDur, model.start),
        model.end - nextDur
      );
      setViewport({ start: nextStart, end: nextStart + nextDur });
    };
    root.addEventListener('wheel', onWheel, { passive: false });
    return () => root.removeEventListener('wheel', onWheel);
  }, [model, actualDuration, fullDuration, domainDuration, domainStart]);

  const selectRecord = useCallback((rec: TraceRecord, openPanel = true) => {
    setSelectedId(rec.id);
    if (openPanel) {
      setInspectorOpen(true);
      setInspectorTab(rec.toolCall ? 'io' : 'overview');
    }
    setCollapsedTurns((prev) => {
      if (!prev.has(rec.turnNum)) return prev;
      const next = new Set(prev);
      next.delete(rec.turnNum);
      return next;
    });
    setTimeout(() => {
      document.getElementById(`traj-rec-${rec.index}`)?.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest'
      });
    }, 30);
  }, []);

  const selectedRecord = useMemo(
    () => records.find((r) => r.id === selectedId) ?? null,
    [records, selectedId]
  );

  const visibleTurns = useMemo(() => {
    return turns
      .map((turn) => {
        const recs = turn.records.filter((r) => {
          if (searchMatchIds && !searchMatchIds.has(r.id)) return false;
          if (rangeMatchIds && !rangeMatchIds.has(r.id)) return false;
          return true;
        });
        return { ...turn, records: recs };
      })
      .filter((t) => t.records.length > 0);
  }, [turns, searchMatchIds, rangeMatchIds]);

  const totalDurationMs = useMemo(
    () => turns.reduce((s, t) => s + t.durationMs, 0),
    [turns]
  );

  const copyText = (key: string, val: string) => {
    void navigator.clipboard.writeText(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  const startInspectorResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = inspectorWidth;
    const onMove = (ev: MouseEvent) => {
      setInspectorWidth(Math.min(680, Math.max(300, startW + (startX - ev.clientX))));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Pointer handlers for Chrome-Network timeline brush/click/pan
  const fractionAt = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return Math.min(1, Math.max(0, (e.clientX - rect.left) / Math.max(1, rect.width)));
  };

  const onTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!model) return;
    if (e.button === 2) {
      panRef.current = {
        pointerId: e.pointerId,
        anchorX: e.clientX,
        anchorStart: domainStart,
        moved: false
      };
      setIsPanning(true);
      e.currentTarget.setPointerCapture?.(e.pointerId);
      return;
    }
    if (e.button !== 0) return;
    const frac = fractionAt(e);
    const anchorTime = domainStart + frac * domainDuration;
    const hitId = (e.target as HTMLElement).closest<HTMLElement>('[data-rec-id]')?.dataset.recId ?? null;
    dragRef.current = { pointerId: e.pointerId, anchorTime, anchorX: e.clientX, recId: hitId };
    setDraftRange({ start: anchorTime, end: anchorTime });
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const onTrackPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!model) return;
    const frac = fractionAt(e);
    const hitId = (e.target as HTMLElement).closest<HTMLElement>('[data-rec-id]')?.dataset.recId ?? null;
    const hitRec = hitId ? records.find((r) => r.id === hitId) ?? null : null;
    setHoverInfo({ fraction: frac, record: hitRec, clientX: e.clientX });

    const pan = panRef.current;
    if (pan && pan.pointerId === e.pointerId) {
      if (Math.abs(e.clientX - pan.anchorX) >= 3) pan.moved = true;
      if (viewport) {
        const rect = e.currentTarget.getBoundingClientRect();
        const deltaFrac = (e.clientX - pan.anchorX) / Math.max(1, rect.width);
        const nextStart = Math.min(
          Math.max(pan.anchorStart - deltaFrac * domainDuration, model.start),
          model.end - domainDuration
        );
        setViewport({ start: nextStart, end: nextStart + domainDuration });
      }
      return;
    }

    const drag = dragRef.current;
    if (drag && drag.pointerId === e.pointerId) {
      const pointTime = domainStart + frac * domainDuration;
      setDraftRange({
        start: Math.min(drag.anchorTime, pointTime),
        end: Math.max(drag.anchorTime, pointTime)
      });
    }
  };

  const onTrackPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!model) return;
    const pan = panRef.current;
    if (pan && pan.pointerId === e.pointerId) {
      const moved = pan.moved;
      panRef.current = null;
      setIsPanning(false);
      if (!moved) setRangeFilter(null);
      return;
    }

    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const frac = fractionAt(e);
    const pointTime = domainStart + frac * domainDuration;
    const movedPx = Math.abs(e.clientX - drag.anchorX);
    dragRef.current = null;
    setDraftRange(null);

    if (movedPx < 4) {
      if (drag.recId) {
        const rec = records.find((r) => r.id === drag.recId);
        if (rec) {
          setRangeFilter(null);
          selectRecord(rec, true);
        }
      } else {
        setRangeFilter(null);
      }
      return;
    }

    setRangeFilter({
      start: Math.min(drag.anchorTime, pointTime),
      end: Math.max(drag.anchorTime, pointTime)
    });
  };

  const activeSelectionRange = draftRange ?? rangeFilter;
  const selectionOverlay = useMemo(() => {
    if (!activeSelectionRange || !model) return null;
    const s = Math.max(0, Math.min(1, (activeSelectionRange.start - domainStart) / domainDuration));
    const e = Math.max(0, Math.min(1, (activeSelectionRange.end - domainStart) / domainDuration));
    if (e <= s) return null;
    return { leftPct: s * 100, widthPct: (e - s) * 100 };
  }, [activeSelectionRange, model, domainStart, domainDuration]);

  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden">
      {/* 1. Sticky DSH-style Toolbar: Duration + Turn/Call/SubCall Fold Controls + Search */}
      <div
        className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-4 py-2"
        style={{ borderBottom: '1px solid var(--hh-divider)' }}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActualDuration((v) => !v)}
            title={actualDuration ? '当前：按真实耗时比例（点击切换为等宽序列）' : '当前：等宽操作序列（点击切换为按真实耗时）'}
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[12px] font-medium transition"
            style={{
              backgroundColor: actualDuration ? 'var(--hh-accent-soft)' : 'transparent',
              color: actualDuration ? 'var(--hh-accent)' : 'var(--hh-fg-secondary)',
              border: actualDuration ? '1px solid var(--hh-accent)' : '1px solid transparent'
            }}
          >
            <Clock className="h-3.5 w-3.5" />
            时长
          </button>

          <span className="mx-0.5 h-3.5 w-px" style={{ backgroundColor: 'var(--hh-divider)' }} />

          <button
            type="button"
            onClick={toggleAllTurns}
            title={allTurnsCollapsed ? '展开全部轮次' : '折叠全部轮次'}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[12px] font-medium transition hover:bg-black/5 dark:hover:bg-white/5"
            style={{ color: allTurnsCollapsed ? 'var(--hh-accent)' : 'var(--hh-fg-secondary)' }}
          >
            <span className="text-[13px] leading-none">{allTurnsCollapsed ? '⊞' : '⊟'}</span>
            轮次
          </button>

          <button
            type="button"
            onClick={toggleAllCalls}
            title={allCallsCollapsed ? '展开全部工具调用' : '折叠全部工具调用'}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[12px] font-medium transition hover:bg-black/5 dark:hover:bg-white/5"
            style={{ color: allCallsCollapsed ? 'var(--hh-accent)' : 'var(--hh-fg-secondary)' }}
          >
            <span className="text-[13px] leading-none">{allCallsCollapsed ? '⊞' : '⊟'}</span>
            调用
          </button>

          <button
            type="button"
            onClick={() => setCollapseSubCalls((v) => !v)}
            title={collapseSubCalls ? '展开子代理/协奏子调用' : '折叠子代理/协奏子调用'}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[12px] font-medium transition hover:bg-black/5 dark:hover:bg-white/5"
            style={{ color: collapseSubCalls ? 'var(--hh-accent)' : 'var(--hh-fg-secondary)' }}
          >
            <span className="text-[13px] leading-none">{collapseSubCalls ? '⊞' : '⊟'}</span>
            子调用
          </button>

          <span
            className="tabular-nums ml-2 hidden text-[11.5px] sm:inline"
            style={{ color: 'var(--hh-fg-subtle)' }}
          >
            {turns.length} 轮 · {records.length} 条记录 · {formatMs(totalDurationMs)}
          </span>

          {viewport && (
            <button
              type="button"
              onClick={() => setViewport(null)}
              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium"
              style={{ backgroundColor: 'var(--hh-well)', color: 'var(--hh-fg-secondary)' }}
            >
              <RotateCcw className="h-3 w-3" />
              重置缩放
            </button>
          )}

          {rangeFilter && (
            <button
              type="button"
              onClick={() => setRangeFilter(null)}
              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium"
              style={{ backgroundColor: 'var(--hh-accent-soft)', color: 'var(--hh-accent)' }}
            >
              区间已筛选 ({rangeMatchIds?.size ?? 0} 条)
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        <div
          className="flex items-center gap-1.5 rounded-full px-3 py-1"
          style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
        >
          <Search className="h-3.5 w-3.5" style={{ color: 'var(--hh-fg-subtle)' }} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索模型、工具、参数或输出…"
            className="w-44 bg-transparent text-[12px] outline-none"
            style={{ color: 'var(--hh-fg)' }}
          />
          {query && (
            <button type="button" onClick={() => setQuery('')} className="opacity-60 hover:opacity-100">
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {/* 2. Chrome-Network-Style Interactive 3-Swimlane Overview Timeline */}
      {model && (
        <div
          ref={timelineRootRef}
          className="relative shrink-0 select-none px-4 py-2"
          style={{
            borderBottom: '1px solid var(--hh-divider)',
            backgroundColor: 'var(--hh-card)'
          }}
        >
          <div className="flex items-stretch gap-2.5">
            {/* Fixed 3-lane labels */}
            <div
              className="flex w-9 shrink-0 flex-col justify-between py-0.5 text-right text-[11px] font-medium"
              style={{ color: 'var(--hh-fg-subtle)', height: 60 }}
            >
              <span className="leading-[18px]">输入</span>
              <span className="leading-[18px]">模型</span>
              <span className="leading-[18px]">工具</span>
            </div>

            {/* Interactive Track Canvas */}
            <div
              ref={trackRef}
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setRangeFilter(null);
                  setViewport(null);
                }
              }}
              onPointerDown={onTrackPointerDown}
              onPointerMove={onTrackPointerMove}
              onPointerUp={onTrackPointerUp}
              onPointerLeave={() => {
                if (!dragRef.current && !panRef.current) setHoverInfo(null);
              }}
              onDoubleClick={() => {
                setRangeFilter(null);
                setViewport(null);
              }}
              onContextMenu={(e) => e.preventDefault()}
              className="relative min-w-0 flex-1 overflow-hidden rounded-lg outline-none"
              style={{
                height: 60,
                backgroundColor: 'var(--hh-well)',
                cursor: isPanning ? 'grabbing' : 'crosshair'
              }}
            >
              {/* Subtle horizontal lane guides */}
              <div
                className="pointer-events-none absolute inset-x-0 top-[20px] h-px opacity-50"
                style={{ backgroundColor: 'var(--hh-divider)' }}
              />
              <div
                className="pointer-events-none absolute inset-x-0 top-[40px] h-px opacity-50"
                style={{ backgroundColor: 'var(--hh-divider)' }}
              />

              {/* Turn Boundary Vertical Lines */}
              {model.turnBoundaries.map((b) => {
                const leftPct = ((b.pos - domainStart) / domainDuration) * 100;
                if (leftPct < 0 || leftPct > 100) return null;
                return (
                  <div
                    key={b.turnNum}
                    className="pointer-events-none absolute inset-y-0 w-px"
                    style={{
                      left: `${leftPct}%`,
                      backgroundColor: 'var(--hh-border-strong)'
                    }}
                  />
                );
              })}

              {/* Brush Range Selection Overlay */}
              {selectionOverlay && (
                <div
                  className="pointer-events-none absolute inset-y-0 z-10"
                  style={{
                    left: `${selectionOverlay.leftPct}%`,
                    width: `${selectionOverlay.widthPct}%`,
                    backgroundColor: 'rgba(59, 130, 246, 0.14)',
                    borderLeft: '1.5px solid var(--hh-accent)',
                    borderRight: '1.5px solid var(--hh-accent)'
                  }}
                />
              )}

              {/* Hover Hairline */}
              {hoverInfo && !draftRange && (
                <div
                  className="pointer-events-none absolute inset-y-0 z-20 w-px"
                  style={{
                    left: `${hoverInfo.fraction * 100}%`,
                    backgroundColor: 'var(--hh-accent)',
                    opacity: 0.45
                  }}
                />
              )}

              {/* Projected Spans across 3 lanes */}
              {model.spans.map((sp) => {
                if (sp.end < domainStart || sp.start > domainEnd) return null;
                const leftPct = ((sp.start - domainStart) / domainDuration) * 100;
                const rawWidthPct = ((sp.end - sp.start) / domainDuration) * 100;
                const gapPx = actualDuration ? 1 : 2;
                const topPx = sp.record.lane * 20 + 4;
                const isSelected = selectedId === sp.record.id;
                const isDimmedBySearch = searchMatchIds !== null && !searchMatchIds.has(sp.record.id);
                const isDimmedByRange = rangeMatchIds !== null && !rangeMatchIds.has(sp.record.id);
                const dimmed = isDimmedBySearch || isDimmedByRange;

                // Dual-tone TTFT (light purple) + Decoding (deep purple) for model steps!
                const isModel = sp.record.kind === 'model';
                const ttftFrac =
                  isModel && sp.record.ttftMs && sp.record.decodingMs && sp.record.ttftMs + sp.record.decodingMs > 0
                    ? Math.min(92, Math.max(8, (sp.record.ttftMs / (sp.record.ttftMs + sp.record.decodingMs)) * 100))
                    : null;

                let bg = '#5b8def';
                if (sp.record.kind === 'compacted') bg = '#14b8a6';
                else if (sp.record.kind === 'model') {
                  bg = sp.record.isError
                    ? '#ef4444'
                    : ttftFrac !== null
                      ? `linear-gradient(to right, #c4b5fd 0%, #c4b5fd ${ttftFrac}%, #7c3aed ${ttftFrac}%, #7c3aed 100%)`
                      : '#8b5cf6';
                } else if (sp.record.lane === 2) {
                  bg = sp.record.isError
                    ? '#ef4444'
                    : sp.record.kind === 'subtool'
                      ? '#f59e0b'
                      : '#e58e26';
                }

                return (
                  <div
                    key={sp.record.id}
                    data-rec-id={sp.record.id}
                    className="absolute rounded-[3px] transition-opacity"
                    style={{
                      left: `calc(${leftPct}% + ${gapPx / 2}px)`,
                      width: `max(4px, calc(${rawWidthPct}% - ${gapPx}px))`,
                      top: topPx,
                      height: 12,
                      background: bg,
                      opacity: dimmed ? 0.22 : 1,
                      outline: isSelected ? '2px solid var(--hh-accent)' : undefined,
                      outlineOffset: isSelected ? '1px' : undefined,
                      zIndex: isSelected ? 15 : 5,
                      cursor: 'pointer'
                    }}
                  />
                );
              })}
            </div>
          </div>

          {/* Subtle Hint & Hover Detail Bar */}
          <div
            className="mt-1.5 flex items-center justify-between text-[10.5px]"
            style={{ color: 'var(--hh-fg-subtle)' }}
          >
            <div className="flex min-w-0 items-center gap-3 truncate">
              {hoverInfo?.record ? (
                <>
                  <span className="font-semibold" style={{ color: 'var(--hh-fg)' }}>
                    #{hoverInfo.record.index + 1} {hoverInfo.record.title}
                  </span>
                  <span className="hh-code-font tabular-nums">
                    {formatClock(hoverInfo.record.startedAt)} · {formatMs(hoverInfo.record.durationMs)}
                  </span>
                  {hoverInfo.record.kind === 'model' &&
                    hoverInfo.record.ttftMs !== undefined &&
                    hoverInfo.record.decodingMs !== undefined && (
                      <span className="hh-code-font tabular-nums" style={{ color: '#8b5cf6' }}>
                        TTFT {formatMs(hoverInfo.record.ttftMs)} / 生成 {formatMs(hoverInfo.record.decodingMs)}
                      </span>
                    )}
                </>
              ) : (
                <div className="flex items-center gap-3">
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-xs" style={{ backgroundColor: '#5b8def' }} />
                    输入
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span
                      className="h-2 w-3.5 rounded-xs"
                      style={{ background: 'linear-gradient(to right, #c4b5fd 50%, #7c3aed 50%)' }}
                    />
                    模型 (TTFT / 生成)
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-xs" style={{ backgroundColor: '#e58e26' }} />
                    工具
                  </span>
                </div>
              )}
            </div>
            <span className="hidden shrink-0 md:inline">
              滚轮缩放 · 左键框选区间 · 右键拖拽 · 点击块查看详情
            </span>
          </div>
        </div>
      )}

      {/* 3. Main Split Body: Left High-Density Event Ledger + Right Resizable Record Inspector */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Ledger */}
        <div className="min-w-0 flex-1 overflow-y-auto px-4 py-3">
          {visibleTurns.length === 0 ? (
            <div
              className="mx-auto mt-8 max-w-md rounded-2xl p-8 text-center text-[12.5px]"
              style={{
                backgroundColor: 'var(--hh-well)',
                border: '1px dashed var(--hh-border-strong)',
                color: 'var(--hh-fg-muted)'
              }}
            >
              {turns.length === 0
                ? '当前会话还没有执行轨迹。发送消息后，这里将按真实步骤呈现三泳道时间轴与详细检查器。'
                : '当前搜索或时间区间内没有匹配的轨迹记录。'}
            </div>
          ) : (
            <div className="space-y-2.5">
              {visibleTurns.map((turn) => {
                const isTurnCollapsed = collapsedTurns.has(turn.turnNum);
                // Group subtools if collapseSubCalls is enabled
                const subtoolCountByStep = new Map<string, number>();
                if (collapseSubCalls) {
                  for (const r of turn.records) {
                    if (r.kind === 'subtool' && r.parentStepKey) {
                      subtoolCountByStep.set(
                        r.parentStepKey,
                        (subtoolCountByStep.get(r.parentStepKey) ?? 0) + 1
                      );
                    }
                  }
                }
                const emittedSubSummary = new Set<string>();

                return (
                  <div
                    key={turn.turnNum}
                    className="overflow-hidden rounded-xl"
                    style={{
                      backgroundColor: 'var(--hh-card)',
                      border: '1px solid var(--hh-border)'
                    }}
                  >
                    {/* Turn Group Header */}
                    <div
                      className="flex items-center justify-between gap-2 px-3 py-1.5 text-[11.5px]"
                      style={{
                        backgroundColor: 'var(--hh-well)',
                        borderBottom: isTurnCollapsed ? undefined : '1px solid var(--hh-divider)'
                      }}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setCollapsedTurns((prev) => {
                            const next = new Set(prev);
                            if (next.has(turn.turnNum)) next.delete(turn.turnNum);
                            else next.add(turn.turnNum);
                            return next;
                          })
                        }
                        className="flex items-center gap-1.5 font-semibold"
                        style={{ color: 'var(--hh-fg)' }}
                      >
                        {isTurnCollapsed ? (
                          <ChevronRight className="h-3.5 w-3.5 opacity-60" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5 opacity-60" />
                        )}
                        <span>第 {turn.turnNum} 轮</span>
                        {panes.length > 1 && (
                          <span
                            className="hh-code-font rounded px-1.5 py-0.5 text-[10px] font-medium"
                            style={{ backgroundColor: 'var(--hh-accent-soft)', color: 'var(--hh-accent)' }}
                          >
                            {turn.paneHandle}
                          </span>
                        )}
                        <span className="font-normal" style={{ color: 'var(--hh-fg-subtle)' }}>
                          · {turn.records.length} 项
                        </span>
                      </button>

                      <div className="flex items-center gap-3">
                        {turn.totalTokens > 0 && (
                          <span className="hh-code-font tabular-nums text-[11px]" style={{ color: 'var(--hh-fg-subtle)' }}>
                            {turn.totalTokens.toLocaleString()} tok
                          </span>
                        )}
                        <span className="hh-code-font tabular-nums text-[11px]" style={{ color: 'var(--hh-fg-muted)' }}>
                          {formatMs(turn.durationMs)}
                        </span>
                        {onJumpToMessage && (
                          <button
                            type="button"
                            onClick={() => onJumpToMessage(turn.paneId, turn.messageId)}
                            className="inline-flex items-center gap-0.5 text-[11px] hover:underline"
                            style={{ color: 'var(--hh-accent)' }}
                          >
                            定位
                            <ExternalLink className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Event Ledger Rows */}
                    {!isTurnCollapsed && (
                      <div className="divide-y" style={{ borderColor: 'var(--hh-divider)' }}>
                        {turn.records.map((rec) => {
                          if (rec.parentStepKey && collapsedCalls.has(rec.parentStepKey)) {
                            return null;
                          }
                          if (collapseSubCalls && rec.kind === 'subtool' && rec.parentStepKey) {
                            if (emittedSubSummary.has(rec.parentStepKey)) return null;
                            emittedSubSummary.add(rec.parentStepKey);
                            const cnt = subtoolCountByStep.get(rec.parentStepKey) ?? 1;
                            return (
                              <button
                                key={`sub-sum-${rec.parentStepKey}`}
                                type="button"
                                onClick={() => setCollapseSubCalls(false)}
                                className="flex w-full items-center gap-2 px-3 py-1.5 pl-9 text-left text-[11.5px] transition hover:bg-black/5 dark:hover:bg-white/5"
                                style={{ color: 'var(--hh-fg-muted)' }}
                              >
                                <GitBranch className="h-3 w-3" style={{ color: '#f59e0b' }} />
                                <span>已折叠 {cnt} 个子调用（点击展开）</span>
                              </button>
                            );
                          }

                          const isSel = selectedId === rec.id;
                          const hasChildTools =
                            rec.kind === 'model' && stepKeysWithTools.includes(rec.id);
                          const isCallsFolded = collapsedCalls.has(rec.id);

                          const badgeStyle =
                            rec.kind === 'user'
                              ? { bg: 'rgba(91,141,239,0.14)', fg: '#3b82f6', label: '输入' }
                              : rec.kind === 'compacted'
                                ? { bg: 'rgba(20,184,166,0.15)', fg: '#0d9488', label: '压缩' }
                                : rec.kind === 'model'
                                  ? { bg: 'rgba(124,58,237,0.13)', fg: '#7c3aed', label: '模型' }
                                  : rec.kind === 'subtool'
                                    ? { bg: 'rgba(245,158,11,0.16)', fg: '#d97706', label: '子调用' }
                                    : { bg: 'rgba(229,142,38,0.15)', fg: '#d97706', label: '工具' };

                          return (
                            <div
                              key={rec.id}
                              id={`traj-rec-${rec.index}`}
                              onClick={() => selectRecord(rec, true)}
                              className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-[12px] transition"
                              style={{
                                paddingLeft: rec.lane === 2 ? 28 : 12,
                                backgroundColor: isSel ? 'var(--hh-accent-soft)' : 'transparent',
                                borderLeft: isSel ? '2.5px solid var(--hh-accent)' : '2.5px solid transparent'
                              }}
                            >
                              <span
                                className="hh-code-font tabular-nums w-6 shrink-0 text-[10.5px]"
                                style={{ color: 'var(--hh-fg-subtle)' }}
                              >
                                #{rec.index + 1}
                              </span>

                              {hasChildTools ? (
                                <button
                                  type="button"
                                  title={isCallsFolded ? '展开本步工具调用' : '折叠本步工具调用'}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setCollapsedCalls((prev) => {
                                      const next = new Set(prev);
                                      if (next.has(rec.id)) next.delete(rec.id);
                                      else next.add(rec.id);
                                      return next;
                                    });
                                  }}
                                  className="shrink-0 rounded p-0.5 hover:bg-black/10 dark:hover:bg-white/10"
                                >
                                  {isCallsFolded ? (
                                    <ChevronRight className="h-3 w-3 opacity-65" />
                                  ) : (
                                    <ChevronDown className="h-3 w-3 opacity-65" />
                                  )}
                                </button>
                              ) : (
                                <span className="w-4 shrink-0" />
                              )}

                              <span
                                className="shrink-0 rounded px-1.5 py-[1px] text-[10.5px] font-medium"
                                style={{ backgroundColor: badgeStyle.bg, color: badgeStyle.fg }}
                              >
                                {badgeStyle.label}
                              </span>

                              {/* Status indicator */}
                              {rec.isRunning ? (
                                <Loader2 className="h-3 w-3 shrink-0 animate-spin" style={{ color: 'var(--hh-accent)' }} />
                              ) : rec.isError ? (
                                <XCircle className="h-3 w-3 shrink-0" style={{ color: 'var(--hh-red)' }} />
                              ) : rec.lane === 2 ? (
                                <CheckCircle2 className="h-3 w-3 shrink-0" style={{ color: 'var(--hh-green)' }} />
                              ) : null}

                              <span
                                className={`shrink-0 font-medium ${rec.lane === 2 ? 'hh-code-font' : ''}`}
                                style={{ color: 'var(--hh-fg)' }}
                              >
                                {rec.title}
                              </span>

                              <span
                                className={`min-w-0 flex-1 truncate text-[11.5px] ${rec.lane === 2 ? 'hh-code-font' : ''}`}
                                style={{ color: 'var(--hh-fg-muted)' }}
                              >
                                {rec.summary}
                              </span>

                              {rec.reasoning && (
                                <span
                                  title="包含思考过程"
                                  className="hidden shrink-0 items-center gap-0.5 rounded px-1 py-0.5 text-[10px] sm:inline-flex"
                                  style={{ backgroundColor: 'rgba(139,92,246,0.12)', color: '#8b5cf6' }}
                                >
                                  <Brain className="h-2.5 w-2.5" />
                                  思考
                                </span>
                              )}

                              {rec.kind === 'model' &&
                                (rec.inputTokens !== undefined || rec.outputTokens !== undefined) && (
                                  <span
                                    className="hh-code-font tabular-nums hidden shrink-0 text-[10.5px] lg:inline"
                                    style={{ color: 'var(--hh-fg-subtle)' }}
                                  >
                                    {((rec.inputTokens ?? 0) + (rec.outputTokens ?? 0)).toLocaleString()} tok
                                  </span>
                                )}

                              <span
                                className="hh-code-font tabular-nums shrink-0 text-[11px]"
                                style={{ color: 'var(--hh-fg-subtle)' }}
                              >
                                {formatMs(rec.durationMs)}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Local Record Inspector (DSH style resizable panel) */}
        {inspectorOpen && selectedRecord && (
          <div
            className="relative flex h-full shrink-0 flex-col overflow-hidden"
            style={{
              width: inspectorWidth,
              borderLeft: '1px solid var(--hh-divider)',
              backgroundColor: 'var(--hh-card)'
            }}
          >
            {/* Left Drag Handle */}
            <div
              onMouseDown={startInspectorResize}
              title="拖拽调整检查器宽度"
              className="group absolute -left-1.5 inset-y-0 z-20 flex w-3 cursor-col-resize items-center justify-center"
            >
              <div
                className="h-12 w-[3px] rounded-full opacity-0 transition group-hover:opacity-100"
                style={{ backgroundColor: 'var(--hh-accent)' }}
              />
            </div>

            {/* Inspector Header */}
            <div
              className="flex items-center justify-between gap-2 px-3.5 py-2.5"
              style={{ borderBottom: '1px solid var(--hh-divider)' }}
            >
              <div className="flex min-w-0 items-center gap-2">
                {selectedRecord.kind === 'user' ? (
                  <User className="h-4 w-4 shrink-0" style={{ color: '#3b82f6' }} />
                ) : selectedRecord.kind === 'model' ? (
                  <Sparkles className="h-4 w-4 shrink-0" style={{ color: '#7c3aed' }} />
                ) : selectedRecord.kind === 'compacted' ? (
                  <Scissors className="h-4 w-4 shrink-0" style={{ color: '#0d9488' }} />
                ) : (
                  <Wrench className="h-4 w-4 shrink-0" style={{ color: '#d97706' }} />
                )}
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                    #{selectedRecord.index + 1} · {selectedRecord.title}
                  </div>
                  <div className="hh-code-font tabular-nums text-[10.5px]" style={{ color: 'var(--hh-fg-subtle)' }}>
                    第 {selectedRecord.turnNum} 轮 · {formatClock(selectedRecord.startedAt)} · {formatMs(selectedRecord.durationMs)}
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                {onJumpToMessage && (
                  <button
                    type="button"
                    title="定位回对话消息"
                    onClick={() => onJumpToMessage(selectedRecord.paneId, selectedRecord.messageId)}
                    className="hh-btn-icon"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  title="关闭检查器"
                  onClick={() => setInspectorOpen(false)}
                  className="hh-btn-icon"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Inspector Sub-Tabs */}
            <div
              className="flex items-center gap-1 px-3 py-1.5 text-[11.5px]"
              style={{ borderBottom: '1px solid var(--hh-divider)' }}
            >
              {(
                [
                  ['overview', '概览与计时'],
                  ...(selectedRecord.toolCall ? ([['io', '参数与输出']] as const) : []),
                  ...(selectedRecord.reasoning ? ([['thinking', '思考过程']] as const) : []),
                  ['raw', '原始数据']
                ] as const
              ).map(([tabId, label]) => (
                <button
                  key={tabId}
                  type="button"
                  onClick={() => setInspectorTab(tabId)}
                  className="rounded-lg px-2.5 py-1 font-medium transition"
                  style={{
                    backgroundColor: inspectorTab === tabId ? 'var(--hh-accent-soft)' : 'transparent',
                    color: inspectorTab === tabId ? 'var(--hh-accent)' : 'var(--hh-fg-muted)'
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Inspector Body */}
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3.5 text-[12.5px]">
              {inspectorTab === 'overview' && (
                <>
                  {/* Timing & Token Breakdown Card */}
                  <div
                    className="space-y-2 rounded-xl p-3"
                    style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
                  >
                    <div className="flex items-center justify-between text-[11.5px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                      <span className="flex items-center gap-1.5">
                        <Layers className="h-3.5 w-3.5" style={{ color: 'var(--hh-accent)' }} />
                        执行耗时与指标
                      </span>
                      <span className="hh-code-font tabular-nums">{formatMs(selectedRecord.durationMs)}</span>
                    </div>

                    {selectedRecord.kind === 'model' &&
                      selectedRecord.ttftMs !== undefined &&
                      selectedRecord.decodingMs !== undefined && (
                        <div className="space-y-1">
                          <div className="flex h-2 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
                            <div
                              style={{
                                width: `${(selectedRecord.ttftMs / Math.max(1, selectedRecord.ttftMs + selectedRecord.decodingMs)) * 100}%`,
                                backgroundColor: '#c4b5fd'
                              }}
                              title={`TTFT: ${formatMs(selectedRecord.ttftMs)}`}
                            />
                            <div
                              style={{
                                width: `${(selectedRecord.decodingMs / Math.max(1, selectedRecord.ttftMs + selectedRecord.decodingMs)) * 100}%`,
                                backgroundColor: '#7c3aed'
                              }}
                              title={`生成: ${formatMs(selectedRecord.decodingMs)}`}
                            />
                          </div>
                          <div className="hh-code-font tabular-nums flex justify-between text-[10.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                            <span>TTFT 首字延迟：{formatMs(selectedRecord.ttftMs)}</span>
                            <span>流式生成：{formatMs(selectedRecord.decodingMs)}</span>
                          </div>
                        </div>
                      )}

                    <div className="grid grid-cols-2 gap-2 pt-1 text-[11px]">
                      <div className="rounded-lg px-2 py-1.5" style={{ backgroundColor: 'var(--hh-card)' }}>
                        <div style={{ color: 'var(--hh-fg-subtle)' }}>开始时间</div>
                        <div className="hh-code-font tabular-nums mt-0.5 font-medium" style={{ color: 'var(--hh-fg)' }}>
                          {formatClock(selectedRecord.startedAt)}
                        </div>
                      </div>
                      <div className="rounded-lg px-2 py-1.5" style={{ backgroundColor: 'var(--hh-card)' }}>
                        <div style={{ color: 'var(--hh-fg-subtle)' }}>结束时间</div>
                        <div className="hh-code-font tabular-nums mt-0.5 font-medium" style={{ color: 'var(--hh-fg)' }}>
                          {selectedRecord.isRunning
                            ? '运行中…'
                            : formatClock(selectedRecord.startedAt + selectedRecord.durationMs)}
                        </div>
                      </div>
                      {(selectedRecord.inputTokens !== undefined || selectedRecord.outputTokens !== undefined) && (
                        <>
                          <div className="rounded-lg px-2 py-1.5" style={{ backgroundColor: 'var(--hh-card)' }}>
                            <div style={{ color: 'var(--hh-fg-subtle)' }}>输入 Token</div>
                            <div className="hh-code-font tabular-nums mt-0.5 font-medium" style={{ color: 'var(--hh-fg)' }}>
                              {(selectedRecord.inputTokens ?? 0).toLocaleString()}
                              {selectedRecord.cachedInputTokens ? (
                                <span className="ml-1 text-[10px]" style={{ color: 'var(--hh-green)' }}>
                                  (缓存 {selectedRecord.cachedInputTokens.toLocaleString()})
                                </span>
                              ) : null}
                            </div>
                          </div>
                          <div className="rounded-lg px-2 py-1.5" style={{ backgroundColor: 'var(--hh-card)' }}>
                            <div style={{ color: 'var(--hh-fg-subtle)' }}>输出 Token</div>
                            <div className="hh-code-font tabular-nums mt-0.5 font-medium" style={{ color: 'var(--hh-fg)' }}>
                              {(selectedRecord.outputTokens ?? 0).toLocaleString()}
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Content Preview */}
                  {selectedRecord.content && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11.5px] font-medium" style={{ color: 'var(--hh-fg-muted)' }}>
                        <span>正文内容</span>
                        <button
                          type="button"
                          onClick={() => copyText('content', selectedRecord.content ?? '')}
                          className="inline-flex items-center gap-1 text-[11px] hover:underline"
                          style={{ color: 'var(--hh-accent)' }}
                        >
                          {copiedKey === 'content' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                          {copiedKey === 'content' ? '已复制' : '复制'}
                        </button>
                      </div>
                      <div
                        className="rounded-xl p-3 text-[12.5px]"
                        style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
                      >
                        <MarkdownRenderer content={selectedRecord.content} />
                      </div>
                    </div>
                  )}

                  {selectedRecord.toolCall && (
                    <div className="space-y-2">
                      <div className="text-[11.5px] font-medium" style={{ color: 'var(--hh-fg-muted)' }}>
                        工具摘要
                      </div>
                      <div
                        className="rounded-xl p-2.5"
                        style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
                      >
                        <JsonTreeNode value={selectedRecord.toolCall.args} />
                      </div>
                      {selectedRecord.toolCall.diff && (
                        <DiffView diff={selectedRecord.toolCall.diff} maxHeightClass="max-h-72" />
                      )}
                    </div>
                  )}
                </>
              )}

              {inspectorTab === 'io' && selectedRecord.toolCall && (
                <>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11.5px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                        输入参数 (args)
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setRawJsonMode((v) => !v)}
                          className="rounded px-1.5 py-0.5 text-[10.5px] font-medium"
                          style={{
                            backgroundColor: rawJsonMode ? 'var(--hh-accent-soft)' : 'var(--hh-well)',
                            color: rawJsonMode ? 'var(--hh-accent)' : 'var(--hh-fg-muted)'
                          }}
                        >
                          {rawJsonMode ? '树形视图' : '{} 原始 JSON'}
                        </button>
                        <button
                          type="button"
                          onClick={() => copyText('args', JSON.stringify(selectedRecord.toolCall!.args, null, 2))}
                          className="hh-btn-icon"
                          title="复制参数"
                        >
                          {copiedKey === 'args' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                        </button>
                      </div>
                    </div>
                    <div
                      className="max-h-60 overflow-auto rounded-xl p-2.5"
                      style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
                    >
                      {rawJsonMode ? (
                        <pre className="hh-code-font whitespace-pre-wrap break-words text-[11.5px]" style={{ color: 'var(--hh-fg-secondary)' }}>
                          {JSON.stringify(selectedRecord.toolCall.args, null, 2)}
                        </pre>
                      ) : (
                        <JsonTreeNode value={selectedRecord.toolCall.args} />
                      )}
                    </div>
                  </div>

                  {selectedRecord.toolCall.diff && (
                    <div className="space-y-1.5">
                      <div className="text-[11.5px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                        文件 Diff 变更
                      </div>
                      <DiffView diff={selectedRecord.toolCall.diff} maxHeightClass="max-h-64" />
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11.5px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                        返回输出 ({(selectedRecord.toolCall.result ?? '').length.toLocaleString()} 字符)
                      </span>
                      {selectedRecord.toolCall.result && (
                        <button
                          type="button"
                          onClick={() => copyText('res', selectedRecord.toolCall!.result ?? '')}
                          className="hh-btn-icon"
                          title="复制输出"
                        >
                          {copiedKey === 'res' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                        </button>
                      )}
                    </div>
                    {(() => {
                      const parsed = !rawJsonMode ? tryParseJson(selectedRecord.toolCall.result) : { ok: false as const };
                      return (
                        <div
                          className="max-h-96 overflow-auto rounded-xl p-2.5"
                          style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
                        >
                          {parsed.ok ? (
                            <JsonTreeNode value={parsed.value} />
                          ) : (
                            <pre
                              className="hh-code-font whitespace-pre-wrap break-words text-[11.5px] leading-5"
                              style={{ color: 'var(--hh-fg-secondary)' }}
                            >
                              {selectedRecord.toolCall.result || '(无输出内容)'}
                            </pre>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                </>
              )}

              {inspectorTab === 'thinking' && selectedRecord.reasoning && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11.5px] font-semibold" style={{ color: '#8b5cf6' }}>
                      模型思考链路 ({selectedRecord.reasoning.length.toLocaleString()} 字符)
                    </span>
                    <button
                      type="button"
                      onClick={() => copyText('thinking', selectedRecord.reasoning ?? '')}
                      className="hh-btn-icon"
                    >
                      {copiedKey === 'thinking' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    </button>
                  </div>
                  <div
                    className="rounded-xl p-3 text-[12.5px] leading-5"
                    style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)', color: 'var(--hh-fg-secondary)' }}
                  >
                    <MarkdownRenderer content={selectedRecord.reasoning} />
                  </div>
                </div>
              )}

              {inspectorTab === 'raw' && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11.5px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                      原始轨迹事件 JSON
                    </span>
                    <button
                      type="button"
                      onClick={() => copyText('raw', JSON.stringify(selectedRecord, null, 2))}
                      className="hh-btn-icon"
                    >
                      {copiedKey === 'raw' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    </button>
                  </div>
                  <pre
                    className="hh-code-font max-h-[520px] overflow-auto whitespace-pre-wrap break-words rounded-xl p-3 text-[11px] leading-5"
                    style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)', color: 'var(--hh-fg-secondary)' }}
                  >
                    {JSON.stringify(
                      {
                        index: selectedRecord.index,
                        turnNum: selectedRecord.turnNum,
                        kind: selectedRecord.kind,
                        title: selectedRecord.title,
                        startedAt: selectedRecord.startedAt,
                        durationMs: selectedRecord.durationMs,
                        ttftMs: selectedRecord.ttftMs,
                        decodingMs: selectedRecord.decodingMs,
                        inputTokens: selectedRecord.inputTokens,
                        outputTokens: selectedRecord.outputTokens,
                        cachedInputTokens: selectedRecord.cachedInputTokens,
                        toolCall: selectedRecord.toolCall
                      },
                      null,
                      2
                    )}
                  </pre>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
