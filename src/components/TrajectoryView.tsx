import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  ExternalLink,
  Loader2,
  Search,
  XCircle
} from 'lucide-react';
import type { ChatMessage, PaneState, ToolCallRecord } from '../types';

interface TurnBlock {
  turnNum: number;
  paneId: string;
  paneHandle: string;
  userMsg?: ChatMessage;
  assistantMsg?: ChatMessage;
  durationMs: number;
  toolDurationMs: number;
  modelDurationMs: number;
}

/**
 * DeepSeek Harness inspired 3-Swimlane Trajectory View:
 * - Top 3-lane color-coded Gantt timeline: Input (Blue) / Model (Purple) / Tools (Amber)
 * - Switch proportional scale between "按轮次" & "按时长" + live keyword search
 * - Structured per-turn timeline with color badges & expandable tool JSON/output
 */
export const TrajectoryView: React.FC<{
  panes: PaneState[];
  onJumpToMessage?: (paneId: string, messageId: string) => void;
}> = ({ panes, onJumpToMessage }) => {
  const [scaleMode, setScaleMode] = useState<'turn' | 'duration'>('turn');
  const [query, setQuery] = useState('');
  const [selectedTurn, setSelectedTurn] = useState<number | null>(null);
  const [expandedToolIds, setExpandedToolIds] = useState<Set<string>>(new Set());

  const turns: TurnBlock[] = useMemo(() => {
    const out: TurnBlock[] = [];
    let counter = 1;
    for (const pane of panes) {
      let pendingUser: ChatMessage | undefined;
      for (const msg of pane.messages) {
        if (msg.isCompactionSummary) continue;
        if (msg.role === 'user') {
          if (pendingUser) {
            out.push({
              turnNum: counter++,
              paneId: pane.id,
              paneHandle: pane.handle,
              userMsg: pendingUser,
              durationMs: 400,
              toolDurationMs: 0,
              modelDurationMs: 400
            });
          }
          pendingUser = msg;
        } else {
          const toolMs = (msg.toolCalls ?? []).reduce(
            (s, t) => s + Math.max(50, (t.finishedAt ?? t.startedAt + 200) - t.startedAt),
            0
          );
          const totalMs = Math.max(toolMs + 200, msg.usage?.durationMs ?? 1200);
          out.push({
            turnNum: counter++,
            paneId: pane.id,
            paneHandle: pane.handle,
            userMsg: pendingUser,
            assistantMsg: msg,
            durationMs: totalMs,
            toolDurationMs: toolMs,
            modelDurationMs: Math.max(200, totalMs - toolMs)
          });
          pendingUser = undefined;
        }
      }
      if (pendingUser) {
        out.push({
          turnNum: counter++,
          paneId: pane.id,
          paneHandle: pane.handle,
          userMsg: pendingUser,
          durationMs: 400,
          toolDurationMs: 0,
          modelDurationMs: 400
        });
      }
    }
    return out;
  }, [panes]);

  const filteredTurns = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return turns;
    return turns.filter((t) => {
      if (t.userMsg?.content.toLowerCase().includes(q)) return true;
      if (t.assistantMsg?.content.toLowerCase().includes(q)) return true;
      if (t.assistantMsg?.reasoning?.toLowerCase().includes(q)) return true;
      return (t.assistantMsg?.toolCalls ?? []).some(
        (tc) =>
          tc.name.toLowerCase().includes(q) ||
          JSON.stringify(tc.args).toLowerCase().includes(q) ||
          (tc.result ?? '').toLowerCase().includes(q)
      );
    });
  }, [turns, query]);

  const totalSteps = turns.reduce(
    (s, t) => s + (t.assistantMsg?.toolCalls?.length ?? 0) + (t.assistantMsg ? 1 : 0),
    0
  );
  const totalDurationSec =
    Math.round((turns.reduce((s, t) => s + t.durationMs, 0) / 1000) * 10) / 10;

  const toggleTool = (id: string) => {
    setExpandedToolIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const jumpToTurnRow = (turnNum: number) => {
    setSelectedTurn(turnNum);
    const el = document.getElementById(`traj-turn-${turnNum}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-3 px-6 py-4">
      {/* Top Controls Bar (DSH style: Scale toggles + Stats + Search) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="hh-segmented text-[11.5px]">
            <button
              type="button"
              data-active={scaleMode === 'turn'}
              onClick={() => setScaleMode('turn')}
              className="hh-segmented-item px-2.5 py-0.5"
            >
              轮次
            </button>
            <button
              type="button"
              data-active={scaleMode === 'duration'}
              onClick={() => setScaleMode('duration')}
              className="hh-segmented-item px-2.5 py-0.5"
            >
              时长
            </button>
          </div>
          <span className="tabular-nums text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
            {turns.length} 轮 · {totalSteps} 步 · 共 {totalDurationSec}s
          </span>
        </div>

        <div
          className="flex items-center gap-1.5 rounded-full px-3 py-1"
          style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
        >
          <Search className="h-3.5 w-3.5" style={{ color: 'var(--hh-fg-subtle)' }} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索轮次、工具名或输出…"
            className="w-44 bg-transparent text-[12px] outline-none"
            style={{ color: 'var(--hh-fg)' }}
          />
        </div>
      </div>

      {/* 3-Swimlane Color-Coded Gantt Timeline */}
      {turns.length > 0 && (
        <div
          className="overflow-hidden rounded-2xl px-3 py-2.5"
          style={{
            backgroundColor: 'var(--hh-card)',
            border: '1px solid var(--hh-border)',
            boxShadow: 'var(--hh-bevel)'
          }}
        >
          <div className="flex items-stretch gap-2">
            {/* Left Lane Labels */}
            <div
              className="flex w-10 shrink-0 flex-col justify-between py-0.5 text-[10.5px] font-medium"
              style={{ color: 'var(--hh-fg-subtle)' }}
            >
              <span>输入</span>
              <span>模型</span>
              <span>工具</span>
            </div>

            {/* Swimlane Columns */}
            <div className="flex min-w-0 flex-1 items-stretch gap-1 overflow-x-auto pb-0.5">
              {turns.map((t) => {
                const weight = scaleMode === 'duration' ? Math.max(400, t.durationMs) : 1;
                const isSelected = selectedTurn === t.turnNum;
                const toolCount = t.assistantMsg?.toolCalls?.length ?? 0;
                return (
                  <button
                    key={t.turnNum}
                    type="button"
                    onClick={() => jumpToTurnRow(t.turnNum)}
                    title={`第 ${t.turnNum} 轮 · ${(t.durationMs / 1000).toFixed(1)}s · ${toolCount} 次工具调用`}
                    className="flex min-w-[26px] flex-col justify-between gap-1 rounded-md px-0.5 py-0.5 transition"
                    style={{
                      flex: `${weight} 1 0%`,
                      backgroundColor: isSelected ? 'var(--hh-accent-soft)' : 'transparent',
                      borderLeft: isSelected ? '2px solid var(--hh-accent)' : '1px solid var(--hh-divider)'
                    }}
                  >
                    {/* Lane 1: User Input (Blue) */}
                    <div className="h-2 w-full">
                      {t.userMsg && (
                        <div
                          className="h-full w-2/3 rounded-xs"
                          style={{ backgroundColor: '#5b8def' }}
                        />
                      )}
                    </div>
                    {/* Lane 2: Model Reasoning/Response (Purple) */}
                    <div className="h-2 w-full">
                      {t.assistantMsg && (
                        <div
                          className="ml-auto h-full w-4/5 rounded-xs"
                          style={{ backgroundColor: '#8b6ce8' }}
                        />
                      )}
                    </div>
                    {/* Lane 3: Tool Executions (Amber) */}
                    <div className="flex h-2 w-full gap-0.5">
                      {toolCount > 0 &&
                        (t.assistantMsg?.toolCalls ?? []).slice(0, 6).map((tc) => (
                          <div
                            key={tc.id}
                            className="h-full flex-1 rounded-xs"
                            style={{
                              backgroundColor: tc.status === 'error' ? '#ef4444' : '#e58e26'
                            }}
                          />
                        ))}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Structured Per-Turn Stream */}
      {filteredTurns.length === 0 ? (
        <div
          className="rounded-2xl p-10 text-center text-xs"
          style={{
            backgroundColor: 'var(--hh-well)',
            border: '1px dashed var(--hh-border-strong)',
            color: 'var(--hh-fg-muted)'
          }}
        >
          {turns.length === 0
            ? '当前会话还没有执行轨迹。发送第一条指令后，这里会呈现三泳道时间轴与逐轮轨迹。'
            : '没有匹配搜索条件的轨迹记录。'}
        </div>
      ) : (
        <div className="space-y-3">
          {filteredTurns.map((t) => {
            const isSel = selectedTurn === t.turnNum;
            return (
              <div
                key={t.turnNum}
                id={`traj-turn-${t.turnNum}`}
                className="flex gap-3 rounded-2xl p-3 text-[12px] transition"
                style={{
                  backgroundColor: 'var(--hh-card)',
                  border: isSel ? '1px solid var(--hh-accent)' : '1px solid var(--hh-border)'
                }}
              >
                {/* Left Turn Rail */}
                <div className="flex w-16 shrink-0 flex-col items-end pr-2 pt-0.5 text-right">
                  <span
                    className="tabular-nums text-[11px] font-semibold"
                    style={{ color: isSel ? 'var(--hh-accent)' : 'var(--hh-fg-muted)' }}
                  >
                    第 {t.turnNum} 轮
                  </span>
                  <span className="tabular-nums mt-0.5 text-[10px]" style={{ color: 'var(--hh-fg-subtle)' }}>
                    {(t.durationMs / 1000).toFixed(1)}s
                  </span>
                  {onJumpToMessage && (t.assistantMsg || t.userMsg) && (
                    <button
                      type="button"
                      title="跳回对话对应位置"
                      onClick={() =>
                        onJumpToMessage(t.paneId, (t.assistantMsg ?? t.userMsg)!.id)
                      }
                      className="mt-1 inline-flex items-center gap-0.5 text-[10px] hover:underline"
                      style={{ color: 'var(--hh-accent)' }}
                    >
                      定位
                      <ExternalLink className="h-2.5 w-2.5" />
                    </button>
                  )}
                </div>

                {/* Right Step Rows */}
                <div
                  className="min-w-0 flex-1 space-y-1.5 pl-3"
                  style={{ borderLeft: '1.5px solid var(--hh-divider)' }}
                >
                  {t.userMsg && (
                    <div className="flex items-start gap-2">
                      <span
                        className="shrink-0 rounded px-1.5 py-0.5 text-[10.5px] font-medium"
                        style={{ backgroundColor: 'rgba(91,141,239,0.14)', color: '#3b82f6' }}
                      >
                        用户
                      </span>
                      <span className="line-clamp-2 break-words" style={{ color: 'var(--hh-fg)' }}>
                        {t.userMsg.content || `[${t.userMsg.images?.length ?? 0} 张图片]`}
                      </span>
                    </div>
                  )}

                  {t.assistantMsg?.reasoning && (
                    <div className="flex items-start gap-2">
                      <span
                        className="shrink-0 rounded px-1.5 py-0.5 text-[10.5px] font-medium"
                        style={{ backgroundColor: 'rgba(139,108,232,0.14)', color: '#7c3aed' }}
                      >
                        思考
                      </span>
                      <span className="line-clamp-2 italic" style={{ color: 'var(--hh-fg-muted)' }}>
                        {t.assistantMsg.reasoning}
                      </span>
                    </div>
                  )}

                  {(t.assistantMsg?.toolCalls ?? []).map((tc: ToolCallRecord) => {
                    const open = expandedToolIds.has(tc.id);
                    const dur = tc.finishedAt ? tc.finishedAt - tc.startedAt : 0;
                    const argStr = JSON.stringify(tc.args);
                    const resSnippet = (tc.result ?? '').replace(/\s+/g, ' ').slice(0, 120);
                    return (
                      <div key={tc.id} className="rounded-xl" style={{ backgroundColor: open ? 'var(--hh-well)' : 'transparent' }}>
                        <button
                          type="button"
                          onClick={() => toggleTool(tc.id)}
                          className="flex w-full items-center gap-2 rounded-lg px-1 py-0.5 text-left transition"
                          onMouseEnter={(e) => {
                            if (!open) e.currentTarget.style.backgroundColor = 'var(--hh-muted)';
                          }}
                          onMouseLeave={(e) => {
                            if (!open) e.currentTarget.style.backgroundColor = 'transparent';
                          }}
                        >
                          <span
                            className="shrink-0 rounded px-1.5 py-0.5 text-[10.5px] font-medium"
                            style={{ backgroundColor: 'rgba(229,142,38,0.15)', color: '#d97706' }}
                          >
                            工具
                          </span>
                          {tc.status === 'done' ? (
                            <CheckCircle2 className="h-3 w-3 shrink-0" style={{ color: 'var(--hh-green)' }} />
                          ) : tc.status === 'running' ? (
                            <Loader2 className="h-3 w-3 shrink-0 animate-spin" style={{ color: 'var(--hh-accent)' }} />
                          ) : tc.status === 'pending_approval' ? (
                            <Clock className="h-3 w-3 shrink-0" style={{ color: 'var(--hh-amber)' }} />
                          ) : (
                            <XCircle className="h-3 w-3 shrink-0" style={{ color: 'var(--hh-red)' }} />
                          )}
                          <span className="hh-code-font shrink-0 font-semibold" style={{ color: 'var(--hh-fg)' }}>
                            {tc.name}
                          </span>
                          <span className="hh-code-font truncate text-[11px]" style={{ color: 'var(--hh-fg-muted)' }}>
                            {argStr.slice(0, 90)}
                            {resSnippet ? ` → ${resSnippet}` : ''}
                          </span>
                          <span className="tabular-nums hh-code-font ml-auto shrink-0 text-[10.5px]" style={{ color: 'var(--hh-fg-subtle)' }}>
                            {dur}ms
                          </span>
                          {open ? (
                            <ChevronDown className="h-3 w-3 shrink-0 opacity-60" />
                          ) : (
                            <ChevronRight className="h-3 w-3 shrink-0 opacity-60" />
                          )}
                        </button>

                        {open && (
                          <div className="space-y-1.5 px-2 pb-2 pt-1">
                            <pre
                              className="hh-code-font max-h-32 overflow-auto rounded-lg p-2 text-[11px]"
                              style={{ backgroundColor: 'var(--hh-card)', color: 'var(--hh-fg-secondary)' }}
                            >
                              {JSON.stringify(tc.args, null, 2)}
                            </pre>
                            {tc.result && (
                              <pre
                                className="hh-code-font max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg p-2 text-[11px]"
                                style={{ backgroundColor: 'var(--hh-card)', color: 'var(--hh-fg-secondary)' }}
                              >
                                {tc.result}
                              </pre>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {t.assistantMsg && (
                    <div className="flex items-start gap-2">
                      <span
                        className="shrink-0 rounded px-1.5 py-0.5 text-[10.5px] font-medium"
                        style={{ backgroundColor: 'rgba(139,108,232,0.14)', color: '#7c3aed' }}
                      >
                        助手
                      </span>
                      <span className="line-clamp-2 break-words" style={{ color: 'var(--hh-fg-secondary)' }}>
                        {t.assistantMsg.content || '(仅工具调用)'}
                      </span>
                      {t.assistantMsg.usage && (
                        <span
                          className="tabular-nums hh-code-font ml-auto shrink-0 text-[10.5px]"
                          style={{ color: 'var(--hh-fg-subtle)' }}
                        >
                          {(
                            t.assistantMsg.usage.inputTokens + t.assistantMsg.usage.outputTokens
                          ).toLocaleString()}{' '}
                          tok
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
