import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  BarChart3,
  Check,
  Coins,
  Download,
  Folder,
  Gauge,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X
} from 'lucide-react';
import type { CustomModelPrice, HarnessConfig, UsageRecord } from '../types';
import { ModelBrandIcon } from './ModelBrandIcon';

type TimeRange = 'today' | '7d' | '30d' | 'all';
type DistView = 'model' | 'project';

const USD_TO_CNY = 7.25;

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(Math.round(n));
}

function formatMoney(usd: number, currency: 'USD' | 'CNY'): string {
  if (usd <= 0) return '—';
  const val = currency === 'CNY' ? usd * USD_TO_CNY : usd;
  const sym = currency === 'CNY' ? '¥' : '$';
  if (val < 0.01) return `${sym}${val.toFixed(4)}`;
  return `${sym}${val.toFixed(2)}`;
}

function dayKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function computeRecordCostUsd(
  r: UsageRecord,
  customPricing?: Record<string, CustomModelPrice>
): { usd: number; source: 'custom' | 'catalog' | 'none' } {
  const exact = customPricing?.[r.model] ?? customPricing?.[r.model.toLowerCase()];
  if (exact && (exact.inputPerMillion > 0 || exact.outputPerMillion > 0)) {
    const usd =
      (r.inputTokens / 1_000_000) * exact.inputPerMillion +
      (r.outputTokens / 1_000_000) * exact.outputPerMillion;
    return { usd, source: 'custom' };
  }
  if (typeof r.estimatedCostUsd === 'number' && r.estimatedCostUsd > 0) {
    return { usd: r.estimatedCostUsd, source: 'catalog' };
  }
  return { usd: 0, source: 'none' };
}

export const UsageTab: React.FC<{
  config: HarnessConfig;
  onUpdateConfig: (next: Partial<HarnessConfig>) => Promise<void> | void;
  onJumpToConversation?: (conversationId: string) => void;
  onNotice: (msg: string) => void;
}> = ({ config, onUpdateConfig, onJumpToConversation, onNotice }) => {
  const [records, setRecords] = useState<UsageRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [range, setRange] = useState<TimeRange>('all');
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [distView, setDistView] = useState<DistView>('model');
  const [historyQuery, setHistoryQuery] = useState('');
  const [hoveredDayKey, setHoveredDayKey] = useState<string | null>(null);
  const [editingPriceModel, setEditingPriceModel] = useState<string | null>(null);
  const [priceInputDraft, setPriceInputDraft] = useState('');
  const [priceOutputDraft, setPriceOutputDraft] = useState('');

  const currency: 'USD' | 'CNY' = config.usageCurrency === 'CNY' ? 'CNY' : 'USD';
  const customPricing = config.customModelPricing ?? {};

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

  const projectOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of records) {
      const key = r.projectId ?? '__unbound__';
      if (!map.has(key)) map.set(key, r.projectName || '未关联项目');
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [records]);

  const filteredRecords = useMemo(() => {
    const now = Date.now();
    const todayStr = dayKey(now);
    const cutoff =
      range === '7d'
        ? now - 7 * 86_400_000
        : range === '30d'
          ? now - 30 * 86_400_000
          : 0;

    return records.filter((r) => {
      if (range === 'today' && dayKey(r.timestamp) !== todayStr) return false;
      if (cutoff > 0 && r.timestamp < cutoff) return false;
      if (projectFilter !== 'all') {
        const key = r.projectId ?? '__unbound__';
        if (key !== projectFilter) return false;
      }
      return true;
    });
  }, [records, range, projectFilter]);

  const stats = useMemo(() => {
    const now = Date.now();
    let totalInput = 0;
    let totalOutput = 0;
    let totalCostUsd = 0;
    let unpricedModels = new Set<string>();
    let speedSum = 0;
    let speedCount = 0;
    let durationSum = 0;

    const byModel = new Map<
      string,
      { input: number; output: number; turns: number; costUsd: number; speedSum: number; speedCount: number; hasPrice: boolean }
    >();
    const byProject = new Map<
      string,
      { name: string; input: number; output: number; turns: number; costUsd: number }
    >();
    const byDay = new Map<
      string,
      { input: number; output: number; turns: number; costUsd: number }
    >();

    for (const r of filteredRecords) {
      totalInput += r.inputTokens;
      totalOutput += r.outputTokens;
      durationSum += r.durationMs || 0;
      if (r.tokPerSec > 0) {
        speedSum += r.tokPerSec;
        speedCount++;
      }

      const costInfo = computeRecordCostUsd(r, customPricing);
      totalCostUsd += costInfo.usd;
      if (costInfo.source === 'none') unpricedModels.add(r.model);

      const d = dayKey(r.timestamp);
      const prevDay = byDay.get(d) ?? { input: 0, output: 0, turns: 0, costUsd: 0 };
      prevDay.input += r.inputTokens;
      prevDay.output += r.outputTokens;
      prevDay.turns += 1;
      prevDay.costUsd += costInfo.usd;
      byDay.set(d, prevDay);

      const prevM = byModel.get(r.model) ?? {
        input: 0,
        output: 0,
        turns: 0,
        costUsd: 0,
        speedSum: 0,
        speedCount: 0,
        hasPrice: false
      };
      prevM.input += r.inputTokens;
      prevM.output += r.outputTokens;
      prevM.turns += 1;
      prevM.costUsd += costInfo.usd;
      if (costInfo.source !== 'none') prevM.hasPrice = true;
      if (r.tokPerSec > 0) {
        prevM.speedSum += r.tokPerSec;
        prevM.speedCount += 1;
      }
      byModel.set(r.model, prevM);

      const projKey = r.projectId ?? '__unbound__';
      const prevP = byProject.get(projKey) ?? {
        name: r.projectName || '未关联项目',
        input: 0,
        output: 0,
        turns: 0,
        costUsd: 0
      };
      prevP.input += r.inputTokens;
      prevP.output += r.outputTokens;
      prevP.turns += 1;
      prevP.costUsd += costInfo.usd;
      byProject.set(projKey, prevP);
    }

    const dayCount = range === '7d' ? 7 : range === '30d' ? 30 : 14;
    const days: Array<{
      key: string;
      label: string;
      input: number;
      output: number;
      total: number;
      turns: number;
      costUsd: number;
    }> = [];
    for (let i = dayCount - 1; i >= 0; i--) {
      const ts = now - i * 86_400_000;
      const k = dayKey(ts);
      const d = new Date(ts);
      const bucket = byDay.get(k);
      const input = bucket?.input ?? 0;
      const output = bucket?.output ?? 0;
      days.push({
        key: k,
        label: `${d.getMonth() + 1}/${d.getDate()}`,
        input,
        output,
        total: input + output,
        turns: bucket?.turns ?? 0,
        costUsd: bucket?.costUsd ?? 0
      });
    }
    const maxDayTokens = Math.max(1, ...days.map((d) => d.total));

    const modelList = Array.from(byModel.entries())
      .map(([model, info]) => ({
        model,
        tokens: info.input + info.output,
        input: info.input,
        output: info.output,
        turns: info.turns,
        costUsd: info.costUsd,
        avgTokPerSec: info.speedCount > 0 ? Math.round((info.speedSum / info.speedCount) * 10) / 10 : 0,
        hasPrice: info.hasPrice
      }))
      .sort((a, b) => b.tokens - a.tokens)
      .slice(0, 12);

    const projectList = Array.from(byProject.entries())
      .map(([id, info]) => ({
        id,
        name: info.name,
        tokens: info.input + info.output,
        input: info.input,
        output: info.output,
        turns: info.turns,
        costUsd: info.costUsd
      }))
      .sort((a, b) => b.tokens - a.tokens)
      .slice(0, 12);

    const totalTokens = totalInput + totalOutput;
    return {
      totalTokens,
      totalInput,
      totalOutput,
      turns: filteredRecords.length,
      totalCostUsd,
      unpricedCount: unpricedModels.size,
      avgTokPerSec: speedCount > 0 ? Math.round((speedSum / speedCount) * 10) / 10 : 0,
      avgDurationSec:
        filteredRecords.length > 0
          ? Math.round((durationSum / filteredRecords.length / 1000) * 10) / 10
          : 0,
      days,
      maxDayTokens,
      modelList,
      projectList
    };
  }, [filteredRecords, customPricing, range]);

  const visibleHistory = useMemo(() => {
    const q = historyQuery.trim().toLowerCase();
    const list = q
      ? filteredRecords.filter(
          (r) =>
            r.model.toLowerCase().includes(q) ||
            r.projectName.toLowerCase().includes(q) ||
            r.endpointName.toLowerCase().includes(q)
        )
      : filteredRecords;
    return list.slice(0, 40);
  }, [filteredRecords, historyQuery]);

  const hoveredDay = useMemo(
    () => stats.days.find((d) => d.key === hoveredDayKey) ?? null,
    [stats.days, hoveredDayKey]
  );

  const openPriceEditor = (model: string) => {
    const existing = customPricing[model];
    const mult = currency === 'CNY' ? USD_TO_CNY : 1;
    setEditingPriceModel(model);
    setPriceInputDraft(existing ? String(Number((existing.inputPerMillion * mult).toFixed(4))) : '');
    setPriceOutputDraft(existing ? String(Number((existing.outputPerMillion * mult).toFixed(4))) : '');
  };

  const saveCustomPrice = (model: string) => {
    const inVal = Number(priceInputDraft);
    const outVal = Number(priceOutputDraft);
    const div = currency === 'CNY' ? USD_TO_CNY : 1;
    const nextMap = { ...customPricing };
    if ((!Number.isFinite(inVal) || inVal <= 0) && (!Number.isFinite(outVal) || outVal <= 0)) {
      delete nextMap[model];
      void onUpdateConfig({ customModelPricing: nextMap });
      onNotice(`已清除「${model}」的自定义单价。`);
    } else {
      nextMap[model] = {
        inputPerMillion: Math.max(0, Number.isFinite(inVal) ? inVal / div : 0),
        outputPerMillion: Math.max(0, Number.isFinite(outVal) ? outVal / div : 0)
      };
      void onUpdateConfig({ customModelPricing: nextMap });
      onNotice(`已保存「${model}」的自定义单价，费用统计已实时更新。`);
    }
    setEditingPriceModel(null);
  };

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

  const inputRatio =
    stats.totalTokens > 0 ? Math.round((stats.totalInput / stats.totalTokens) * 100) : 0;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-start justify-between gap-3 pr-10">
        <div>
          <h2 className="text-[18px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
            用量与历史
          </h2>
          <p className="mt-1 text-[12.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
            按时间与项目维度分析 Token 构成、吞吐速度与估算费用，支持为任意模型配置自定义单价。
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

      {/* Filter Bar: Time Range + Project + Currency */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="hh-segmented text-[11.5px]">
            {(
              [
                ['today', '今日'],
                ['7d', '近 7 天'],
                ['30d', '近 30 天'],
                ['all', '全部']
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                data-active={range === id}
                onClick={() => setRange(id)}
                className="hh-segmented-item px-2.5 py-1"
              >
                {label}
              </button>
            ))}
          </div>

          {projectOptions.length > 0 && (
            <select
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
              className="rounded-full px-3 py-1 text-[11.5px] outline-none"
              style={{
                backgroundColor: 'var(--hh-card)',
                border: '1px solid var(--hh-border)',
                color: 'var(--hh-fg)'
              }}
            >
              <option value="all">全部项目 ({projectOptions.length})</option>
              {projectOptions.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="hh-segmented text-[11px]" title="切换费用显示币种">
          <button
            type="button"
            data-active={currency === 'USD'}
            onClick={() => void onUpdateConfig({ usageCurrency: 'USD' })}
            className="hh-segmented-item px-2 py-0.5"
          >
            $ USD
          </button>
          <button
            type="button"
            data-active={currency === 'CNY'}
            onClick={() => void onUpdateConfig({ usageCurrency: 'CNY' })}
            className="hh-segmented-item px-2 py-0.5"
          >
            ¥ CNY
          </button>
        </div>
      </div>

      {/* 3 Upgraded KPI Cards */}
      <div className="grid grid-cols-3 gap-3">
        <div
          className="rounded-2xl p-3.5"
          style={{
            backgroundColor: 'var(--hh-card)',
            border: '1px solid var(--hh-border)',
            boxShadow: 'var(--hh-bevel)'
          }}
        >
          <div className="flex items-center justify-between text-[11.5px] font-medium" style={{ color: 'var(--hh-fg-muted)' }}>
            <span>Token 消耗</span>
            <Sparkles className="h-3.5 w-3.5 opacity-60" />
          </div>
          <div className="tabular-nums mt-1 text-[18px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
            {formatTokens(stats.totalTokens)} tok
          </div>
          <div className="tabular-nums mt-1 text-[11px]" style={{ color: 'var(--hh-fg-subtle)' }}>
            输入 {formatTokens(stats.totalInput)} · 输出 {formatTokens(stats.totalOutput)}
          </div>
          <div
            className="mt-2 flex h-1 w-full overflow-hidden rounded-full"
            style={{ backgroundColor: 'var(--hh-well)' }}
          >
            <div style={{ width: `${inputRatio}%`, backgroundColor: 'var(--hh-accent)' }} />
            <div style={{ width: `${100 - inputRatio}%`, backgroundColor: '#0ea5e9' }} />
          </div>
        </div>

        <div
          className="rounded-2xl p-3.5"
          style={{
            backgroundColor: 'var(--hh-card)',
            border: '1px solid var(--hh-border)',
            boxShadow: 'var(--hh-bevel)'
          }}
        >
          <div className="flex items-center justify-between text-[11.5px] font-medium" style={{ color: 'var(--hh-fg-muted)' }}>
            <span>调用与性能</span>
            <Gauge className="h-3.5 w-3.5 opacity-60" />
          </div>
          <div className="tabular-nums mt-1 text-[18px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
            {stats.turns} 轮
          </div>
          <div className="tabular-nums mt-1 text-[11px]" style={{ color: 'var(--hh-fg-subtle)' }}>
            {stats.avgTokPerSec > 0
              ? `均速 ${stats.avgTokPerSec} tok/s · 均 ${stats.avgDurationSec}s`
              : stats.avgDurationSec > 0
                ? `平均耗时 ${stats.avgDurationSec}s`
                : '暂无速度记录'}
          </div>
        </div>

        <div
          className="rounded-2xl p-3.5"
          style={{
            backgroundColor: 'var(--hh-card)',
            border: '1px solid var(--hh-border)',
            boxShadow: 'var(--hh-bevel)'
          }}
        >
          <div className="flex items-center justify-between text-[11.5px] font-medium" style={{ color: 'var(--hh-fg-muted)' }}>
            <span>估算费用</span>
            <Coins className="h-3.5 w-3.5 opacity-60" />
          </div>
          <div className="tabular-nums mt-1 text-[18px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
            {formatMoney(stats.totalCostUsd, currency)}
          </div>
          <div className="mt-1 text-[11px]" style={{ color: 'var(--hh-fg-subtle)' }}>
            {stats.unpricedCount > 0
              ? `${stats.unpricedCount} 个模型未匹配单价，可在下方配置`
              : stats.turns > 0
                ? currency === 'CNY'
                  ? `按汇率 1:${USD_TO_CNY} 折算`
                  : '已按目录/自定义单价核算'
                : '暂无计费记录'}
          </div>
        </div>
      </div>

      {/* Stacked Input/Output Trend Chart with Custom Hover Banner */}
      <div
        className="rounded-2xl p-4"
        style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-[12px]">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5 font-medium" style={{ color: 'var(--hh-fg)' }}>
              <BarChart3 className="h-3.5 w-3.5" style={{ color: 'var(--hh-accent)' }} />
              近 {stats.days.length} 天 Token 趋势
            </span>
            <span className="inline-flex items-center gap-1 text-[10.5px]" style={{ color: 'var(--hh-fg-subtle)' }}>
              <span className="h-2 w-2 rounded-xs" style={{ backgroundColor: 'var(--hh-accent)' }} />
              输入
            </span>
            <span className="inline-flex items-center gap-1 text-[10.5px]" style={{ color: 'var(--hh-fg-subtle)' }}>
              <span className="h-2 w-2 rounded-xs" style={{ backgroundColor: '#0ea5e9' }} />
              输出
            </span>
          </div>

          <div className="tabular-nums text-[11px]" style={{ color: 'var(--hh-fg-muted)' }}>
            {hoveredDay ? (
              <span>
                <strong style={{ color: 'var(--hh-fg)' }}>{hoveredDay.key}</strong> · 输入{' '}
                {formatTokens(hoveredDay.input)} / 输出 {formatTokens(hoveredDay.output)} ·{' '}
                {hoveredDay.turns} 轮
                {hoveredDay.costUsd > 0 ? ` · ${formatMoney(hoveredDay.costUsd, currency)}` : ''}
              </span>
            ) : (
              <span style={{ color: 'var(--hh-fg-subtle)' }}>
                峰值 {formatTokens(stats.maxDayTokens)} tok（悬停查看每日明细）
              </span>
            )}
          </div>
        </div>

        <div className="flex h-24 items-end gap-1">
          {stats.days.map((d, idx) => {
            const totalPct =
              d.total > 0 ? Math.max(8, Math.round((d.total / stats.maxDayTokens) * 100)) : 3;
            const outShare = d.total > 0 ? Math.round((d.output / d.total) * 100) : 0;
            const isHovered = hoveredDayKey === d.key;
            const showLabel = stats.days.length <= 14 || idx % 5 === 0 || idx === stats.days.length - 1;
            return (
              <div
                key={d.key}
                onMouseEnter={() => setHoveredDayKey(d.key)}
                onMouseLeave={() => setHoveredDayKey(null)}
                className="flex flex-1 cursor-pointer flex-col items-center gap-1"
              >
                <div className="flex h-[74px] w-full items-end">
                  <div
                    className="flex w-full flex-col justify-end overflow-hidden rounded-t-md transition-all"
                    style={{
                      height: `${totalPct}%`,
                      opacity: d.total > 0 ? (isHovered ? 1 : 0.85) : 0.5,
                      backgroundColor: d.total > 0 ? 'transparent' : 'var(--hh-muted)'
                    }}
                  >
                    {d.total > 0 && (
                      <>
                        {outShare > 0 && (
                          <div
                            style={{
                              height: `${Math.max(6, outShare)}%`,
                              backgroundColor: '#0ea5e9'
                            }}
                          />
                        )}
                        <div
                          className="flex-1"
                          style={{ backgroundColor: 'var(--hh-accent)' }}
                        />
                      </>
                    )}
                  </div>
                </div>
                <span
                  className="tabular-nums text-[9.5px]"
                  style={{
                    color: isHovered ? 'var(--hh-fg)' : 'var(--hh-fg-subtle)',
                    visibility: showLabel ? 'visible' : 'hidden'
                  }}
                >
                  {d.label}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Distribution: By Model (with inline Custom Pricing) / By Project */}
      {(stats.modelList.length > 0 || stats.projectList.length > 0) && (
        <div
          className="rounded-2xl p-4"
          style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
        >
          <div className="mb-3 flex items-center justify-between">
            <span className="text-[12.5px] font-medium" style={{ color: 'var(--hh-fg)' }}>
              {distView === 'model' ? '按模型分布与单价' : '按项目分布'}
            </span>
            <div className="hh-segmented text-[11px]">
              <button
                type="button"
                data-active={distView === 'model'}
                onClick={() => setDistView('model')}
                className="hh-segmented-item px-2.5 py-0.5"
              >
                按模型
              </button>
              <button
                type="button"
                data-active={distView === 'project'}
                onClick={() => setDistView('project')}
                className="hh-segmented-item px-2.5 py-0.5"
              >
                按项目
              </button>
            </div>
          </div>

          {distView === 'model' ? (
            <div className="space-y-3">
              {stats.modelList.map((m) => {
                const ratio =
                  stats.totalTokens > 0 ? Math.round((m.tokens / stats.totalTokens) * 100) : 0;
                const isEditing = editingPriceModel === m.model;
                const hasCustom = Boolean(customPricing[m.model]);
                return (
                  <div key={m.model} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[12px]">
                      <span
                        className="hh-code-font flex min-w-0 items-center gap-1.5 truncate font-medium"
                        style={{ color: 'var(--hh-fg)' }}
                      >
                        <ModelBrandIcon modelId={m.model} size={13} />
                        <span className="truncate">{m.model}</span>
                        {hasCustom && (
                          <span
                            className="shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] font-normal"
                            style={{
                              backgroundColor: 'var(--hh-accent-soft)',
                              color: 'var(--hh-accent)'
                            }}
                          >
                            自定义价
                          </span>
                        )}
                      </span>
                      <div className="flex shrink-0 items-center gap-2">
                        <span
                          className="tabular-nums text-[11px]"
                          style={{ color: 'var(--hh-fg-muted)' }}
                        >
                          {formatTokens(m.tokens)} tok · {m.turns} 轮
                          {m.avgTokPerSec > 0 ? ` · ${m.avgTokPerSec} t/s` : ''}
                          {m.costUsd > 0 ? ` · ${formatMoney(m.costUsd, currency)}` : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            isEditing ? setEditingPriceModel(null) : openPriceEditor(m.model)
                          }
                          className="rounded-full px-2 py-0.5 text-[10.5px] transition"
                          style={{
                            backgroundColor: isEditing ? 'var(--hh-accent-soft)' : 'var(--hh-well)',
                            color: isEditing ? 'var(--hh-accent)' : 'var(--hh-fg-secondary)'
                          }}
                        >
                          {hasCustom ? '改价' : m.hasPrice ? '自定义价' : '设定价'}
                        </button>
                      </div>
                    </div>

                    <div
                      className="flex h-1.5 w-full overflow-hidden rounded-full"
                      style={{ backgroundColor: 'var(--hh-well)' }}
                    >
                      <div
                        className="h-full"
                        style={{
                          width: `${Math.max(2, ratio)}%`,
                          backgroundColor: 'var(--hh-accent)'
                        }}
                      />
                    </div>

                    {isEditing && (
                      <div
                        className="mt-1.5 flex flex-wrap items-center gap-2 rounded-xl px-3 py-2 text-[11px]"
                        style={{
                          backgroundColor: 'var(--hh-well)',
                          border: '1px solid var(--hh-border)'
                        }}
                      >
                        <span style={{ color: 'var(--hh-fg-muted)' }}>
                          每百万 Token ({currency === 'CNY' ? '¥' : '$'}):
                        </span>
                        <label className="inline-flex items-center gap-1">
                          <span style={{ color: 'var(--hh-fg-subtle)' }}>输入</span>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={priceInputDraft}
                            onChange={(e) => setPriceInputDraft(e.target.value)}
                            placeholder="如 0.50"
                            className="hh-code-font w-20 rounded-lg px-2 py-0.5 text-[11px] outline-none"
                            style={{
                              backgroundColor: 'var(--hh-card)',
                              border: '1px solid var(--hh-border-strong)',
                              color: 'var(--hh-fg)'
                            }}
                          />
                        </label>
                        <label className="inline-flex items-center gap-1">
                          <span style={{ color: 'var(--hh-fg-subtle)' }}>输出</span>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={priceOutputDraft}
                            onChange={(e) => setPriceOutputDraft(e.target.value)}
                            placeholder="如 1.50"
                            className="hh-code-font w-20 rounded-lg px-2 py-0.5 text-[11px] outline-none"
                            style={{
                              backgroundColor: 'var(--hh-card)',
                              border: '1px solid var(--hh-border-strong)',
                              color: 'var(--hh-fg)'
                            }}
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => saveCustomPrice(m.model)}
                          className="hh-btn-primary px-2.5 py-0.5 text-[11px]"
                        >
                          <Check className="h-3 w-3" />
                          保存
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingPriceModel(null)}
                          className="rounded-lg p-1"
                          style={{ color: 'var(--hh-fg-muted)' }}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="space-y-2.5">
              {stats.projectList.map((p) => {
                const ratio =
                  stats.totalTokens > 0 ? Math.round((p.tokens / stats.totalTokens) * 100) : 0;
                return (
                  <div key={p.id} className="space-y-1">
                    <div className="flex items-center justify-between text-[12px]">
                      <span
                        className="flex min-w-0 items-center gap-1.5 truncate font-medium"
                        style={{ color: 'var(--hh-fg)' }}
                      >
                        <Folder className="h-3.5 w-3.5 shrink-0 opacity-70" />
                        <span className="truncate">{p.name}</span>
                      </span>
                      <span
                        className="tabular-nums shrink-0 text-[11.5px]"
                        style={{ color: 'var(--hh-fg-muted)' }}
                      >
                        {formatTokens(p.tokens)} tok · {p.turns} 轮
                        {p.costUsd > 0 ? ` · ${formatMoney(p.costUsd, currency)}` : ''}
                      </span>
                    </div>
                    <div
                      className="h-1.5 w-full overflow-hidden rounded-full"
                      style={{ backgroundColor: 'var(--hh-well)' }}
                    >
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.max(2, ratio)}%`,
                          backgroundColor: 'var(--hh-accent)'
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Recent History Table with Search & Click-to-Jump */}
      <div
        className="overflow-hidden rounded-2xl"
        style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
      >
        <div
          className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5"
          style={{ borderBottom: '1px solid var(--hh-divider)' }}
        >
          <span className="text-[12.5px] font-medium" style={{ color: 'var(--hh-fg)' }}>
            最近调用明细（{visibleHistory.length} / {filteredRecords.length} 条）
          </span>
          <div
            className="flex items-center gap-1.5 rounded-full px-2.5 py-1"
            style={{
              backgroundColor: 'var(--hh-well)',
              border: '1px solid var(--hh-border)'
            }}
          >
            <Search className="h-3 w-3 opacity-60" />
            <input
              value={historyQuery}
              onChange={(e) => setHistoryQuery(e.target.value)}
              placeholder="筛选模型或项目…"
              className="w-32 bg-transparent text-[11px] outline-none"
              style={{ color: 'var(--hh-fg)' }}
            />
          </div>
        </div>
        {visibleHistory.length === 0 ? (
          <div className="px-4 py-8 text-center text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
            {records.length === 0
              ? '暂无调用记录。发送一次对话后将自动开始统计。'
              : '当前筛选条件下没有调用记录。'}
          </div>
        ) : (
          <div className="max-h-60 overflow-y-auto">
            {visibleHistory.map((r, idx) => {
              const costInfo = computeRecordCostUsd(r, customPricing);
              const canJump = Boolean(r.conversationId && onJumpToConversation);
              return (
                <div
                  key={r.id}
                  onClick={() => {
                    if (r.conversationId && onJumpToConversation) {
                      onJumpToConversation(r.conversationId);
                    }
                  }}
                  className={`flex items-center justify-between gap-2 px-4 py-2 text-[11.5px] transition ${
                    canJump ? 'cursor-pointer' : ''
                  }`}
                  style={{ borderTop: idx > 0 ? '1px solid var(--hh-divider)' : undefined }}
                  onMouseEnter={(e) => {
                    if (canJump) e.currentTarget.style.backgroundColor = 'var(--hh-muted)';
                  }}
                  onMouseLeave={(e) => {
                    if (canJump) e.currentTarget.style.backgroundColor = 'transparent';
                  }}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <ModelBrandIcon modelId={r.model} providerName={r.endpointName} size={13} />
                      <span
                        className="hh-code-font truncate font-medium"
                        style={{ color: 'var(--hh-fg)' }}
                      >
                        {r.model}
                      </span>
                      <span
                        className="shrink-0 rounded-full px-1.5 py-0.5 text-[10px]"
                        style={{ backgroundColor: 'var(--hh-well)', color: 'var(--hh-fg-muted)' }}
                      >
                        {r.projectName}
                      </span>
                      {canJump && (
                        <ArrowUpRight
                          className="h-3 w-3 shrink-0 opacity-40"
                          style={{ color: 'var(--hh-fg-muted)' }}
                        />
                      )}
                    </div>
                    <div className="mt-0.5 text-[10.5px]" style={{ color: 'var(--hh-fg-subtle)' }}>
                      {new Date(r.timestamp).toLocaleString()} · {r.endpointName} · 入{' '}
                      {formatTokens(r.inputTokens)} / 出 {formatTokens(r.outputTokens)}
                    </div>
                  </div>
                  <div className="tabular-nums shrink-0 text-right">
                    <div style={{ color: 'var(--hh-fg)' }}>
                      {(r.inputTokens + r.outputTokens).toLocaleString()} tok
                    </div>
                    <div className="text-[10.5px]" style={{ color: 'var(--hh-fg-subtle)' }}>
                      {r.tokPerSec > 0 ? `${r.tokPerSec} tok/s` : `${Math.round(r.durationMs / 1000)}s`}
                      {costInfo.usd > 0 ? ` · ${formatMoney(costInfo.usd, currency)}` : ''}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
