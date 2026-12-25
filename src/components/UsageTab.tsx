import React, { useEffect, useMemo, useState } from 'react';
import { BarChart3, Download, RefreshCw, Trash2 } from 'lucide-react';
import type { UsageRecord } from '../types';
import { ModelBrandIcon } from './ModelBrandIcon';

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function formatUsd(cost: number): string {
  if (cost <= 0) return '—';
  if (cost < 0.01) return `$${cost.toFixed(4)}`;
  return `$${cost.toFixed(2)}`;
}

function dayKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export const UsageTab: React.FC<{ onNotice: (msg: string) => void }> = ({ onNotice }) => {
  const [records, setRecords] = useState<UsageRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const reload = async () => {
    setLoading(true);
    try {
      const list = await window.halfHarness.listUsage();
      setRecords(list);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void reload();
  }, []);

  const stats = useMemo(() => {
    const now = Date.now();
    const todayStr = dayKey(now);
    const sevenDaysAgo = now - 7 * 86_400_000;

    let todayTokens = 0;
    let todayTurns = 0;
    let weekTokens = 0;
    let weekTurns = 0;
    let allTokens = 0;
    let allCost = 0;

    const byModel = new Map<string, { tokens: number; turns: number; cost: number }>();
    const byDay = new Map<string, number>();

    for (const r of records) {
      const tot = r.inputTokens + r.outputTokens;
      allTokens += tot;
      if (typeof r.estimatedCostUsd === 'number') allCost += r.estimatedCostUsd;
      const d = dayKey(r.timestamp);
      byDay.set(d, (byDay.get(d) ?? 0) + tot);

      if (d === todayStr) {
        todayTokens += tot;
        todayTurns++;
      }
      if (r.timestamp >= sevenDaysAgo) {
        weekTokens += tot;
        weekTurns++;
      }

      const prev = byModel.get(r.model) ?? { tokens: 0, turns: 0, cost: 0 };
      prev.tokens += tot;
      prev.turns += 1;
      prev.cost += r.estimatedCostUsd ?? 0;
      byModel.set(r.model, prev);
    }

    // Build last 14 days bars
    const days: Array<{ key: string; label: string; tokens: number }> = [];
    for (let i = 13; i >= 0; i--) {
      const ts = now - i * 86_400_000;
      const k = dayKey(ts);
      const d = new Date(ts);
      days.push({
        key: k,
        label: `${d.getMonth() + 1}/${d.getDate()}`,
        tokens: byDay.get(k) ?? 0
      });
    }
    const maxDayTokens = Math.max(1, ...days.map((d) => d.tokens));

    const modelList = Array.from(byModel.entries())
      .map(([model, info]) => ({ model, ...info }))
      .sort((a, b) => b.tokens - a.tokens)
      .slice(0, 8);

    return {
      todayTokens,
      todayTurns,
      weekTokens,
      weekTurns,
      allTokens,
      allTurns: records.length,
      allCost,
      days,
      maxDayTokens,
      modelList
    };
  }, [records]);

  const handleExport = async () => {
    const res = await window.halfHarness.exportUsageCsv();
    if (res.ok && res.filePath) {
      onNotice(`已导出用量历史至：${res.filePath}`);
    }
  };

  const handleClear = async () => {
    const next = await window.halfHarness.clearUsage();
    setRecords(next);
    onNotice('已清空本地历史用量记录。');
  };

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-3 pr-10">
        <div>
          <h2 className="text-[18px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
            用量与历史
          </h2>
          <p className="mt-1 text-[12.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
            自动记录每轮模型 Token 消耗、吞吐速度与估算费用（同步开源模型目录后自动补全单价）。
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => void reload()}
            title="刷新"
            className="hh-btn-icon"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            disabled={records.length === 0}
            onClick={() => void handleExport()}
            className="hh-btn-secondary px-3 py-1.5 text-[11.5px]"
          >
            <Download className="h-3.5 w-3.5" />
            导出 CSV
          </button>
          <button
            type="button"
            disabled={records.length === 0}
            onClick={() => void handleClear()}
            className="hh-btn-secondary px-3 py-1.5 text-[11.5px]"
            style={{ color: 'var(--hh-red)' }}
          >
            <Trash2 className="h-3.5 w-3.5" />
            清空
          </button>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-3 gap-3">
        {[
          {
            title: '今日用量',
            value: `${formatTokens(stats.todayTokens)} tok`,
            sub: `${stats.todayTurns} 轮调用`
          },
          {
            title: '近 7 天',
            value: `${formatTokens(stats.weekTokens)} tok`,
            sub: `${stats.weekTurns} 轮调用`
          },
          {
            title: '累计总计',
            value: `${formatTokens(stats.allTokens)} tok`,
            sub: `${stats.allTurns} 轮 · 估算 ${formatUsd(stats.allCost)}`
          }
        ].map((card) => (
          <div
            key={card.title}
            className="rounded-2xl p-3.5"
            style={{
              backgroundColor: 'var(--hh-card)',
              border: '1px solid var(--hh-border)',
              boxShadow: 'var(--hh-bevel)'
            }}
          >
            <div className="text-[11.5px] font-medium" style={{ color: 'var(--hh-fg-muted)' }}>
              {card.title}
            </div>
            <div className="tabular-nums mt-1 text-[18px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
              {card.value}
            </div>
            <div className="tabular-nums mt-0.5 text-[11px]" style={{ color: 'var(--hh-fg-subtle)' }}>
              {card.sub}
            </div>
          </div>
        ))}
      </div>

      {/* 14-Day Trend Bar Chart */}
      <div
        className="rounded-2xl p-4"
        style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
      >
        <div className="mb-3 flex items-center justify-between text-[12.5px] font-medium" style={{ color: 'var(--hh-fg)' }}>
          <span className="inline-flex items-center gap-1.5">
            <BarChart3 className="h-3.5 w-3.5" style={{ color: 'var(--hh-accent)' }} />
            近 14 天 Token 趋势
          </span>
          <span className="tabular-nums text-[11px]" style={{ color: 'var(--hh-fg-subtle)' }}>
            峰值 {formatTokens(stats.maxDayTokens)} tok
          </span>
        </div>

        <div className="flex h-24 items-end gap-1.5">
          {stats.days.map((d) => {
            const pct = d.tokens > 0 ? Math.max(8, Math.round((d.tokens / stats.maxDayTokens) * 100)) : 3;
            return (
              <div
                key={d.key}
                title={`${d.key}: ${d.tokens.toLocaleString()} tok`}
                className="flex flex-1 flex-col items-center gap-1"
              >
                <div className="flex h-[74px] w-full items-end">
                  <div
                    className="w-full rounded-t-md transition-all"
                    style={{
                      height: `${pct}%`,
                      backgroundColor: d.tokens > 0 ? 'var(--hh-accent)' : 'var(--hh-muted)',
                      opacity: d.tokens > 0 ? 0.85 : 0.6
                    }}
                  />
                </div>
                <span className="tabular-nums text-[9.5px]" style={{ color: 'var(--hh-fg-subtle)' }}>
                  {d.label}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Model Breakdown */}
      {stats.modelList.length > 0 && (
        <div
          className="rounded-2xl p-4"
          style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
        >
          <div className="mb-3 text-[12.5px] font-medium" style={{ color: 'var(--hh-fg)' }}>
            按模型分布
          </div>
          <div className="space-y-2.5">
            {stats.modelList.map((m) => {
              const ratio = stats.allTokens > 0 ? Math.round((m.tokens / stats.allTokens) * 100) : 0;
              return (
                <div key={m.model} className="space-y-1">
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="hh-code-font flex min-w-0 items-center gap-1.5 truncate font-medium" style={{ color: 'var(--hh-fg)' }}>
                      <ModelBrandIcon modelId={m.model} size={13} />
                      <span className="truncate">{m.model}</span>
                    </span>
                    <span className="tabular-nums shrink-0 text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                      {formatTokens(m.tokens)} tok · {m.turns} 轮
                      {m.cost > 0 ? ` · ${formatUsd(m.cost)}` : ''}
                    </span>
                  </div>
                  <div
                    className="h-1.5 w-full overflow-hidden rounded-full"
                    style={{ backgroundColor: 'var(--hh-well)' }}
                  >
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${Math.max(2, ratio)}%`, backgroundColor: 'var(--hh-accent)' }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Recent History Table */}
      <div
        className="overflow-hidden rounded-2xl"
        style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
      >
        <div
          className="px-4 py-2.5 text-[12.5px] font-medium"
          style={{ borderBottom: '1px solid var(--hh-divider)', color: 'var(--hh-fg)' }}
        >
          最近调用明细（最多展示 30 条）
        </div>
        {records.length === 0 ? (
          <div className="px-4 py-8 text-center text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
            暂无调用记录。发送一次对话后将自动开始统计。
          </div>
        ) : (
          <div className="max-h-56 overflow-y-auto">
            {records.slice(0, 30).map((r, idx) => (
              <div
                key={r.id}
                className="flex items-center justify-between gap-2 px-4 py-2 text-[11.5px]"
                style={{ borderTop: idx > 0 ? '1px solid var(--hh-divider)' : undefined }}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <ModelBrandIcon modelId={r.model} providerName={r.endpointName} size={13} />
                    <span className="hh-code-font truncate font-medium" style={{ color: 'var(--hh-fg)' }}>
                      {r.model}
                    </span>
                    <span
                      className="shrink-0 rounded-full px-1.5 py-0.5 text-[10px]"
                      style={{ backgroundColor: 'var(--hh-well)', color: 'var(--hh-fg-muted)' }}
                    >
                      {r.projectName}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[10.5px]" style={{ color: 'var(--hh-fg-subtle)' }}>
                    {new Date(r.timestamp).toLocaleString()} · {r.endpointName}
                  </div>
                </div>
                <div className="tabular-nums shrink-0 text-right">
                  <div style={{ color: 'var(--hh-fg)' }}>
                    {(r.inputTokens + r.outputTokens).toLocaleString()} tok
                  </div>
                  <div className="text-[10.5px]" style={{ color: 'var(--hh-fg-subtle)' }}>
                    {r.tokPerSec > 0 ? `${r.tokPerSec} tok/s` : `${Math.round(r.durationMs / 1000)}s`}
                    {r.estimatedCostUsd ? ` · ${formatUsd(r.estimatedCostUsd)}` : ''}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
