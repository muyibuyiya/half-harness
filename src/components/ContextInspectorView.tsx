import { ProjectNotes } from './ProjectNotes';
import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  Flame,
  Layers,
  RefreshCw,
  Scissors,
  Search,
  Wrench
} from 'lucide-react';
import type { ContextInspectionResult, LlmMessage, PaneDescriptor, PaneState } from '../types';

export const ContextInspectorView: React.FC<{
  projectId: string | null;
  conversationId: string | null;
  projectName: string;
  rulesEnabled: boolean;
  panes: PaneState[];
  onInspectPane: (id: string) => void;
  pane: PaneState;
  descriptor: PaneDescriptor;
  onCompactNow: () => void;
  onTrimToolOutputs?: () => void;
  onJumpToMessageIndex?: (paneId: string, msgIndex: number) => void;
}> = ({
  projectId,
  projectName,
  conversationId,
  rulesEnabled,
  panes,
  onInspectPane,
  pane,
  descriptor,
  onCompactNow,
  onTrimToolOutputs,
  onJumpToMessageIndex
}) => {
  const [data, setData] = useState<ContextInspectionResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [showPrompt, setShowPrompt] = useState(false);
  const [promptQuery, setPromptQuery] = useState('');
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [expandedToolGroup, setExpandedToolGroup] = useState<string | null>(null);

  const request = React.useRef(0);
  const [error, warn] = useState('');
  const inspect = async () => {
    const current = ++request.current;
    setLoading(true);
    warn('');
    try {
      const history: LlmMessage[] = pane.messages
        .filter(
          (m) =>
            m.content.trim().length > 0 ||
            (m.images && m.images.length > 0) ||
            (m.toolCalls && m.toolCalls.length > 0)
        )
        .map((m) => ({
          role: m.isCompactionSummary ? 'user' : m.role,
          content: m.content,
          images: m.images,
          reasoningContent: m.reasoning,
          toolCalls: m.toolCalls?.map((tc) => ({
            id: tc.id,
            name: tc.name,
            args: tc.args
          }))
        }));
      const res = await window.halfHarness.inspectContext(descriptor, history, {
        projectId,
        conversationId
      });
      if (request.current === current) setData(res);
    } catch (e) {
      if (request.current === current) {
        setData(null);
        warn(String(e));
      }
    } finally {
      if (request.current === current) setLoading(false);
    }
  };

  useEffect(() => {
    setData(null);
    void inspect();
  }, [
    pane.workspaceId,
    rulesEnabled,
    pane.id,
    pane.messages.length,
    pane.model,
    pane.promptProfileId,
    pane.executionMode
  ]);

  const pct = data
    ? Math.min(100, Math.round((data.totalTokens / Math.max(1, data.contextWindow)) * 1000) / 10)
    : 0;

  const topConsumers = useMemo(() => {
    if (!data?.messageBreakdown) return [];
    return [...data.messageBreakdown]
      .filter((m) => m.tokens > 0)
      .sort((a, b) => b.tokens - a.tokens)
      .slice(0, 8);
  }, [data]);

  const largeToolOutputCount = useMemo(() => {
    let count = 0;
    for (const m of pane.messages) {
      for (const tc of m.toolCalls ?? []) {
        if ((tc.result?.length ?? 0) > 2500) count++;
      }
    }
    return count;
  }, [pane.messages]);

  const filteredPrompt = useMemo(() => {
    const raw = data?.assembledSystemPrompt ?? '';
    const q = promptQuery.trim().toLowerCase();
    if (!q) return raw;
    return raw
      .split('\n')
      .filter((line) => line.toLowerCase().includes(q))
      .join('\n');
  }, [data?.assembledSystemPrompt, promptQuery]);

  const maxTurnCum = useMemo(() => {
    if (!data?.turnGrowth?.length) return 1;
    return Math.max(1, ...data.turnGrowth.map((t) => t.cumulativeTokens));
  }, [data?.turnGrowth]);

  const statusColor = pct >= 88 ? 'var(--hh-red)' : pct >= 70 ? 'var(--hh-amber)' : 'var(--hh-accent)';

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5 px-6 py-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[16px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
            上下文洞察 · 白盒透视
          </h2>
          <p className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
            按当前分屏的默认工作区估算提示词、工具与消息用量。任务覆盖目录和外部 CLI
            的实际上下文可能不同。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {panes.length > 1 && (
            <select
              className="rounded-lg bg-[var(--hh-well)] px-2 py-1 text-xs"
              value={pane.id}
              onChange={(e) => onInspectPane(e.target.value)}
              aria-label="Pane"
            >
              {panes.map((p) => (
                <option key={p.id} value={p.id}>
                  @{p.handle} · {p.model}
                </option>
              ))}
            </select>
          )}
          <button type="button" onClick={() => void inspect()} className="hh-btn-icon" title="重新计算">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          {onTrimToolOutputs && largeToolOutputCount > 0 && (
            <button
              type="button"
              disabled={pane.running}
              onClick={() => {
                onTrimToolOutputs();
                setTimeout(() => void inspect(), 120);
              }}
              className="hh-btn-secondary px-3 py-1.5 text-[12px]"
              title="将历史中超过 2500 字符的工具输出裁剪保留首尾摘要，快速瘦身"
            >
              <Wrench className="h-3.5 w-3.5" />
              瘦身超长工具输出 ({largeToolOutputCount})
            </button>
          )}
          <button
            type="button"
            disabled={pane.messages.length < 3 || pane.running}
            onClick={onCompactNow}
            className="hh-btn-secondary px-3 py-1.5 text-[12px]"
          >
            <Scissors className="h-3.5 w-3.5" />
            压缩上下文 (/compact)
          </button>
        </div>
      </div>

      <ProjectNotes
        project={projectId ?? ''}
        name={projectName}
        enabled={rulesEnabled}
        onChange={() => void inspect()}
      />
      {error && (
        <p role="alert" className="text-red-500 text-xs">
          {error}
        </p>
      )}
      {data && (
        <>
          {/* 1. Stacked Composition Bar Card */}
          <div
            className="space-y-3 rounded-2xl p-4"
            style={{
              backgroundColor: 'var(--hh-card)',
              border: '1px solid var(--hh-border)',
              boxShadow: 'var(--hh-bevel)'
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
              <span className="flex items-center gap-2 font-medium" style={{ color: 'var(--hh-fg)' }}>
                <Layers className="h-4 w-4" style={{ color: statusColor }} />
                当前模型：<span className="hh-code-font">{data.model}</span>
              </span>
              <span
                className="tabular-nums hh-code-font text-[12px] font-medium"
                style={{ color: statusColor }}
              >
                ~{data.totalTokens.toLocaleString()} / {data.contextWindow.toLocaleString()} tok ({pct}%)
              </span>
            </div>

            <div
              className="flex h-3 w-full overflow-hidden rounded-full"
              style={{ backgroundColor: 'var(--hh-well)' }}
            >
              {data.sections.map((sec) => {
                if (sec.tokens <= 0) return null;
                const w = Math.max(1, (sec.tokens / Math.max(1, data.contextWindow)) * 100);
                return (
                  <div
                    key={sec.id}
                    title={`${sec.label}: ~${sec.tokens.toLocaleString()} tok`}
                    style={{ width: `${w}%`, backgroundColor: sec.color }}
                  />
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1 sm:grid-cols-3">
              {data.sections.map((sec) => {
                const share =
                  data.totalTokens > 0 ? Math.round((sec.tokens / data.totalTokens) * 100) : 0;
                return (
                  <div
                    key={sec.id}
                    className="rounded-xl p-2.5"
                    style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
                  >
                    <div
                      className="flex items-center gap-1.5 text-[11.5px] font-medium"
                      style={{ color: 'var(--hh-fg)' }}
                    >
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: sec.color }}
                      />
                      <span className="truncate">{sec.label}</span>
                    </div>
                    <div
                      className="tabular-nums hh-code-font mt-1 text-[12px]"
                      style={{ color: 'var(--hh-fg-muted)' }}
                    >
                      ~{sec.tokens.toLocaleString()} tok · {share}%
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 2. Two-Column Deep Breakdown: Tool Schema Groups + Per-Turn Growth */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Tool Schema Groups */}
            {data.toolGroups && data.toolGroups.length > 0 && (
              <div
                className="space-y-2.5 rounded-2xl p-4"
                style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
              >
                <div
                  className="flex items-center justify-between text-[12.5px] font-semibold"
                  style={{ color: 'var(--hh-fg)' }}
                >
                  <span className="flex items-center gap-1.5">
                    <Wrench className="h-3.5 w-3.5" style={{ color: '#f59e0b' }} />
                    工具 Schema 占用明细
                  </span>
                  <span
                    className="hh-code-font text-[11px] font-normal"
                    style={{ color: 'var(--hh-fg-subtle)' }}
                  >
                    {data.toolGroups.reduce((s, g) => s + g.count, 0)} 个工具
                  </span>
                </div>

                <div className="space-y-1.5">
                  {data.toolGroups.map((g) => {
                    const open = expandedToolGroup === g.group;
                    return (
                      <div
                        key={g.group}
                        className="overflow-hidden rounded-xl"
                        style={{
                          backgroundColor: 'var(--hh-well)',
                          border: '1px solid var(--hh-border)'
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => setExpandedToolGroup(open ? null : g.group)}
                          className="flex w-full items-center justify-between px-3 py-2 text-left text-[12px]"
                        >
                          <span
                            className="flex items-center gap-1.5 font-medium"
                            style={{ color: 'var(--hh-fg)' }}
                          >
                            {open ? (
                              <ChevronDown className="h-3.5 w-3.5 opacity-60" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5 opacity-60" />
                            )}
                            {g.label}
                            <span
                              className="text-[11px] font-normal"
                              style={{ color: 'var(--hh-fg-subtle)' }}
                            >
                              ({g.count})
                            </span>
                          </span>
                          <span
                            className="hh-code-font tabular-nums text-[11.5px]"
                            style={{ color: 'var(--hh-fg-muted)' }}
                          >
                            ~{g.tokens.toLocaleString()} tok
                          </span>
                        </button>
                        {open && g.topTools.length > 0 && (
                          <div
                            className="space-y-1 px-3 pb-2.5 pt-1.5 text-[11px]"
                            style={{ borderTop: '1px solid var(--hh-divider)' }}
                          >
                            {g.topTools.map((tl) => (
                              <div key={tl.name} className="flex items-center justify-between">
                                <span
                                  className="hh-code-font truncate"
                                  style={{ color: 'var(--hh-fg-secondary)' }}
                                >
                                  {tl.name}
                                </span>
                                <span
                                  className="hh-code-font tabular-nums shrink-0"
                                  style={{ color: 'var(--hh-fg-subtle)' }}
                                >
                                  ~{tl.tokens} tok
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Turn-by-Turn Context Growth */}
            <div
              className="space-y-2.5 rounded-2xl p-4"
              style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
            >
              <div
                className="flex items-center justify-between text-[12.5px] font-semibold"
                style={{ color: 'var(--hh-fg)' }}
              >
                <span className="flex items-center gap-1.5">
                  <BarChart3 className="h-3.5 w-3.5" style={{ color: '#10b981' }} />
                  按轮次上下文增长曲线
                </span>
                <span
                  className="hh-code-font text-[11px] font-normal"
                  style={{ color: 'var(--hh-fg-subtle)' }}
                >
                  窗口上限 {Math.round(data.contextWindow / 1000)}K
                </span>
              </div>

              {!data.turnGrowth || data.turnGrowth.length === 0 ? (
                <div className="py-6 text-center text-[12px]" style={{ color: 'var(--hh-fg-subtle)' }}>
                  开始对话后将自动绘制每轮上下文 Token 增长趋势
                </div>
              ) : (
                <div className="max-h-52 space-y-2 overflow-y-auto pr-1">
                  {data.turnGrowth.map((pt) => {
                    const barPct = Math.min(100, Math.max(4, (pt.cumulativeTokens / maxTurnCum) * 100));
                    const windowPct = Math.round(
                      (pt.cumulativeTokens / Math.max(1, data.contextWindow)) * 100
                    );
                    return (
                      <div key={pt.turn} className="space-y-0.5 text-[11.5px]">
                        <div className="flex items-center justify-between">
                          <span className="font-medium" style={{ color: 'var(--hh-fg-secondary)' }}>
                            {pt.label}
                          </span>
                          <span
                            className="hh-code-font tabular-nums text-[11px]"
                            style={{ color: 'var(--hh-fg-muted)' }}
                          >
                            +{pt.addedTokens.toLocaleString()} → {pt.cumulativeTokens.toLocaleString()}{' '}
                            tok ({windowPct}%)
                          </span>
                        </div>
                        <div
                          className="h-2 w-full overflow-hidden rounded-full"
                          style={{ backgroundColor: 'var(--hh-well)' }}
                        >
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${barPct}%`,
                              backgroundColor:
                                windowPct >= 85
                                  ? 'var(--hh-red)'
                                  : windowPct >= 65
                                  ? 'var(--hh-amber)'
                                  : '#10b981'
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* 3. Top Token Consumers Leaderboard */}
          {topConsumers.length > 0 && (
            <div
              className="space-y-2.5 rounded-2xl p-4"
              style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
            >
              <div
                className="flex items-center justify-between text-[12.5px] font-semibold"
                style={{ color: 'var(--hh-fg)' }}
              >
                <span className="flex items-center gap-1.5">
                  <Flame className="h-3.5 w-3.5" style={{ color: '#ef4444' }} />
                  上下文占用排行榜（Top {topConsumers.length} 消耗大户）
                </span>
                <span className="text-[11px] font-normal" style={{ color: 'var(--hh-fg-subtle)' }}>
                  快速定位拉高上下文的长输出或图片
                </span>
              </div>

              <div className="divide-y" style={{ borderColor: 'var(--hh-divider)' }}>
                {topConsumers.map((item) => {
                  const share =
                    data.totalTokens > 0 ? Math.round((item.tokens / data.totalTokens) * 1000) / 10 : 0;
                  return (
                    <div key={item.index} className="flex items-center gap-2.5 py-2 text-[12px]">
                      <span
                        className="shrink-0 rounded px-1.5 py-0.5 text-[10.5px] font-medium"
                        style={{
                          backgroundColor:
                            item.role === 'user' ? 'rgba(91,141,239,0.14)' : 'rgba(124,58,237,0.14)',
                          color: item.role === 'user' ? '#3b82f6' : '#7c3aed'
                        }}
                      >
                        #{item.index + 1} {item.role === 'user' ? '用户' : '助手'}
                      </span>
                      <span
                        className="min-w-0 flex-1 truncate"
                        style={{ color: 'var(--hh-fg-secondary)' }}
                      >
                        {item.preview || '(无文本)'}
                        {item.imageCount > 0 ? ` [${item.imageCount} 图]` : ''}
                      </span>
                      <span
                        className="hh-code-font tabular-nums shrink-0 text-[11.5px] font-medium"
                        style={{ color: 'var(--hh-fg)' }}
                      >
                        ~{item.tokens.toLocaleString()} tok
                      </span>
                      <span
                        className="hh-code-font tabular-nums w-12 shrink-0 text-right text-[11px]"
                        style={{ color: 'var(--hh-fg-subtle)' }}
                      >
                        {share}%
                      </span>
                      {onJumpToMessageIndex && (
                        <button
                          type="button"
                          onClick={() => onJumpToMessageIndex(pane.id, item.index)}
                          title="跳回对话对应消息"
                          className="hh-btn-icon !h-6 !w-6"
                        >
                          <ExternalLink className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 4. Full Assembled System Prompt Preview with Search & Copy */}
          <div
            className="overflow-hidden rounded-2xl"
            style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <button
                type="button"
                onClick={() => setShowPrompt((v) => !v)}
                className="flex items-center gap-2 text-left text-[12.5px] font-medium"
                style={{ color: 'var(--hh-fg)' }}
              >
                {showPrompt ? (
                  <ChevronDown className="h-4 w-4 opacity-60" />
                ) : (
                  <ChevronRight className="h-4 w-4 opacity-60" />
                )}
                <span>
                  完整组装后的 System Prompt 预览（{data.assembledSystemPrompt.length.toLocaleString()}{' '}
                  字符）
                </span>
              </button>

              <div className="flex items-center gap-2">
                {showPrompt && (
                  <div
                    className="flex items-center gap-1.5 rounded-full px-2.5 py-1"
                    style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
                  >
                    <Search className="h-3 w-3" style={{ color: 'var(--hh-fg-subtle)' }} />
                    <input
                      value={promptQuery}
                      onChange={(e) => setPromptQuery(e.target.value)}
                      placeholder="过滤行…"
                      className="w-32 bg-transparent text-[11.5px] outline-none"
                      style={{ color: 'var(--hh-fg)' }}
                    />
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(data.assembledSystemPrompt);
                    setCopiedPrompt(true);
                    setTimeout(() => setCopiedPrompt(false), 1500);
                  }}
                  className="hh-btn-secondary px-2.5 py-1 text-[11px]"
                >
                  {copiedPrompt ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  {copiedPrompt ? '已复制' : '复制全文'}
                </button>
              </div>
            </div>

            {showPrompt && (
              <pre
                className="hh-code-font max-h-[420px] overflow-auto whitespace-pre-wrap break-words p-4 text-[11.5px] leading-5"
                style={{
                  borderTop: '1px solid var(--hh-divider)',
                  backgroundColor: 'var(--hh-well)',
                  color: 'var(--hh-fg-secondary)'
                }}
              >
                {filteredPrompt || '(无匹配行或当前为纯净空系统提示词)'}
              </pre>
            )}
          </div>
        </>
      )}
    </div>
  );
};
