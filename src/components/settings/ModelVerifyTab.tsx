import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  CheckCircle2,
  Fingerprint,
  History,
  Loader2,
  Play,
  ShieldAlert,
  ShieldCheck,
  Square,
  Trash2,
  XCircle
} from 'lucide-react';
import type {
  HarnessConfig,
  ModelVerifyBankInfo,
  ModelVerifyBaseline,
  ModelVerifyResult
} from '../../types';
import { protocolShortLabel } from '../../utils/reasoning';
import { PopoverMenu, type PopoverOption } from '../PopoverMenu';

export const ModelVerifyTab: React.FC<{
  config: HarnessConfig;
  onNotice: (msg: string) => void;
}> = ({ config, onNotice }) => {
  const apiEndpoints = useMemo(
    () => config.endpoints.filter((e) => e.enabled && e.protocol !== 'local-cli'),
    [config.endpoints]
  );

  const [endpointId, setEndpointId] = useState<string>(
    () =>
      apiEndpoints.find((e) => e.id === config.defaultEndpointId)?.id ??
      apiEndpoints[0]?.id ??
      ''
  );
  const activeEndpoint = apiEndpoints.find((e) => e.id === endpointId) ?? apiEndpoints[0] ?? null;
  const enabledModels = useMemo(
    () => (activeEndpoint ? activeEndpoint.models.filter((m) => m.enabled) : []),
    [activeEndpoint]
  );
  const [modelId, setModelId] = useState<string>(
    () =>
      enabledModels.find((m) => m.id === config.defaultModel)?.id ??
      enabledModels[0]?.id ??
      ''
  );

  useEffect(() => {
    if (!activeEndpoint) return;
    if (!enabledModels.some((m) => m.id === modelId)) {
      setModelId(enabledModels[0]?.id ?? '');
    }
  }, [activeEndpoint?.id, enabledModels, modelId]);

  const [runFingerprint, setRunFingerprint] = useState(true);
  const [runToolCheck, setRunToolCheck] = useState(true);
  const [runReasoningCheck, setRunReasoningCheck] = useState(false);
  const [runCacheCheck, setRunCacheCheck] = useState(false);
  const [runVisionCheck, setRunVisionCheck] = useState(false);
  const [runContextCheck, setRunContextCheck] = useState(false);

  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<ModelVerifyResult | null>(null);
  const [bankInfo, setBankInfo] = useState<ModelVerifyBankInfo | null>(null);
  const [baselines, setBaselines] = useState<ModelVerifyBaseline[]>([]);
  const [history, setHistory] = useState<ModelVerifyResult[]>([]);

  const loadMeta = async () => {
    const [info, bases, hist] = await Promise.all([
      window.halfHarness.getVerifyBankInfo().catch(() => null),
      window.halfHarness.listVerifyBaselines().catch(() => []),
      window.halfHarness.listVerifyHistory().catch(() => [])
    ]);
    if (info) setBankInfo(info);
    setBaselines(bases);
    setHistory(hist);
  };

  useEffect(() => {
    void loadMeta();
  }, []);

  const endpointOptions: PopoverOption[] = apiEndpoints.map((e) => ({
    value: e.id,
    label: e.name,
    description: protocolShortLabel(e.protocol)
  }));

  const modelOptions: PopoverOption[] = enabledModels.map((m) => ({
    value: m.id,
    label: m.id
  }));

  const handleRun = async () => {
    if (!activeEndpoint || !modelId) {
      onNotice('请先选择一个已启用的 API 提供商与模型');
      return;
    }
    if (
      !runFingerprint &&
      !runToolCheck &&
      !runReasoningCheck &&
      !runCacheCheck &&
      !runVisionCheck &&
      !runContextCheck
    ) {
      onNotice('请至少勾选一项检测内容');
      return;
    }
    setRunning(true);
    try {
      const res = await window.halfHarness.runModelVerify({
        endpointId: activeEndpoint.id,
        model: modelId,
        runFingerprint,
        runToolCheck,
        runReasoningCheck,
        runCacheCheck,
        runVisionCheck,
        runContextCheck
      });
      setResult(res);
      await loadMeta();
      onNotice(`检测完成：${res.verdictTitle}`);
    } catch (err) {
      onNotice(err instanceof Error ? err.message : '检测失败');
    } finally {
      setRunning(false);
    }
  };

  const handleCancel = async () => {
    await window.halfHarness.cancelModelVerify();
    setRunning(false);
    onNotice('已中止本次检测');
  };

  const handleSaveBaseline = async () => {
    if (!result?.rawCounts || result.validNumbers < 120) return;
    const label = `${result.declaredModel} @ ${result.endpointName}`;
    const updated = await window.halfHarness.saveVerifyBaseline({
      label,
      endpointName: result.endpointName,
      declaredModel: result.declaredModel,
      counts: result.rawCounts,
      validNumbers: result.validNumbers
    });
    setBaselines(updated);
    onNotice(`已保存本地基线「${label}」`);
  };

  const toggleChips: Array<{
    key: string;
    label: string;
    checked: boolean;
    onToggle: () => void;
    hint?: string;
  }> = [
    { key: 'fp', label: '数字指纹防掺水', checked: runFingerprint, onToggle: () => setRunFingerprint((v) => !v), hint: '3 轮整数分布探针' },
    { key: 'tool', label: '工具调用', checked: runToolCheck, onToggle: () => setRunToolCheck((v) => !v) },
    { key: 'reason', label: '深度思考', checked: runReasoningCheck, onToggle: () => setRunReasoningCheck((v) => !v) },
    { key: 'cache', label: 'Prompt Cache', checked: runCacheCheck, onToggle: () => setRunCacheCheck((v) => !v) },
    { key: 'vision', label: '视觉多模态', checked: runVisionCheck, onToggle: () => setRunVisionCheck((v) => !v) },
    { key: 'ctx', label: '长上下文防截断', checked: runContextCheck, onToggle: () => setRunContextCheck((v) => !v), hint: '消耗 ~12K 输入 tok' }
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-[18px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
              模型验真与能力体检
            </h2>
            <span
              className="rounded-full px-2 py-0.5 text-[10.5px] font-semibold"
              style={{ backgroundColor: 'var(--hh-accent-soft)', color: 'var(--hh-accent)' }}
            >
              实验室
            </span>
          </div>
          <p className="mt-1 text-[12.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
            通过数字分布指纹识别疑似中转站掺水/替换，并实测工具调用、思考链、缓存与长上下文真伪（全程本地比对）。
          </p>
        </div>
        {bankInfo && (
          <div
            className="rounded-xl px-3 py-1.5 text-[11px]"
            style={{ backgroundColor: 'var(--hh-well)', color: 'var(--hh-fg-muted)' }}
          >
            内置参考库：{bankInfo.modelCount} 款模型 · {bankInfo.familyCount} 个家族
            {baselines.length > 0 ? ` · ${baselines.length} 条本地基线` : ''}
          </div>
        )}
      </div>

      {/* Control Panel */}
      <div
        className="space-y-3.5 rounded-2xl p-4"
        style={{
          backgroundColor: 'var(--hh-card)',
          border: '1px solid var(--hh-border)',
          boxShadow: 'var(--hh-bevel)'
        }}
      >
        {apiEndpoints.length === 0 ? (
          <div className="py-4 text-center text-[12.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
            请先在「模型与 API」中添加并启用至少一个 API 提供商（本地 CLI 暂不支持）。
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5 rounded-xl px-2 py-1" style={{ backgroundColor: 'var(--hh-well)' }}>
                <span className="pl-1 text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>提供商</span>
                <PopoverMenu
                  value={activeEndpoint?.id ?? ''}
                  options={endpointOptions}
                  direction="down"
                  widthClass="w-56"
                  onChange={setEndpointId}
                />
              </div>

              <div className="flex items-center gap-1.5 rounded-xl px-2 py-1" style={{ backgroundColor: 'var(--hh-well)' }}>
                <span className="pl-1 text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>模型</span>
                <PopoverMenu
                  value={modelId}
                  options={modelOptions}
                  searchable
                  direction="down"
                  widthClass="w-64"
                  onChange={setModelId}
                />
              </div>

              <div className="ml-auto flex items-center gap-2">
                {running ? (
                  <button
                    type="button"
                    onClick={() => void handleCancel()}
                    className="hh-btn-secondary px-4 py-1.5 text-[12.5px]"
                    style={{ color: 'var(--hh-red)' }}
                  >
                    <Square className="h-3.5 w-3.5" />
                    停止检测
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleRun()}
                    className="hh-btn-primary px-4 py-1.5 text-[12.5px]"
                  >
                    <Play className="h-3.5 w-3.5" />
                    开始检测
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {toggleChips.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  disabled={running}
                  title={chip.hint}
                  onClick={chip.onToggle}
                  className="rounded-full px-2.5 py-1 text-[11.5px] font-medium transition"
                  style={{
                    backgroundColor: chip.checked ? 'var(--hh-accent-soft)' : 'var(--hh-well)',
                    color: chip.checked ? 'var(--hh-accent)' : 'var(--hh-fg-secondary)',
                    border: chip.checked
                      ? '1px solid var(--hh-accent)'
                      : '1px solid var(--hh-border)'
                  }}
                >
                  {chip.label}
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Running Progress */}
      {running && (
        <div
          className="flex items-center gap-3 rounded-2xl px-4 py-3.5 text-[12.5px]"
          style={{
            backgroundColor: 'var(--hh-well)',
            border: '1px solid var(--hh-border)',
            color: 'var(--hh-fg-secondary)'
          }}
        >
          <Loader2 className="h-4 w-4 shrink-0 animate-spin" style={{ color: 'var(--hh-accent)' }} />
          <span>
            正在向 <strong>{activeEndpoint?.name}</strong>（{modelId}）发送探测样本并在本地计算指纹分布，通常需要 5–20 秒…
          </span>
        </div>
      )}

      {/* Detection Result */}
      {result && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Left: Fingerprint Verdict & Top Matches */}
          <div
            className="space-y-3.5 rounded-2xl p-4 lg:col-span-7"
            style={{
              backgroundColor: 'var(--hh-card)',
              border: '1px solid var(--hh-border)'
            }}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                {result.verdict === 'match' ? (
                  <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0" style={{ color: 'var(--hh-green)' }} />
                ) : result.verdict === 'suspect' ? (
                  <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" style={{ color: 'var(--hh-red)' }} />
                ) : (
                  <Fingerprint className="mt-0.5 h-5 w-5 shrink-0" style={{ color: 'var(--hh-amber)' }} />
                )}
                <div>
                  <div className="text-[14px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                    {result.verdictTitle}
                  </div>
                  <p className="mt-0.5 text-[12px] leading-5" style={{ color: 'var(--hh-fg-muted)' }}>
                    {result.verdictDetail}
                  </p>
                </div>
              </div>
              {result.rawCounts && result.validNumbers >= 120 && (
                <button
                  type="button"
                  onClick={() => void handleSaveBaseline()}
                  className="hh-btn-secondary shrink-0 px-2.5 py-1 text-[11px]"
                  title="将本次采样存为本地官方参考基线"
                >
                  <BookmarkPlus className="h-3.5 w-3.5" />
                  存为基线
                </button>
              )}
            </div>

            {result.topMatches.length > 0 && (
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--hh-fg-subtle)' }}>
                  <span>库内最接近候选模型（相对置信度）</span>
                  <span className="tabular-nums">
                    采样 {result.validNumbers} 个整数（{result.challengeCounts.join(' / ')}）
                  </span>
                </div>
                {result.topMatches.map((m, idx) => (
                  <div key={m.id} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[12px]">
                      <span className="flex min-w-0 items-center gap-1.5 truncate">
                        <span className="hh-code-font text-[10.5px]" style={{ color: 'var(--hh-fg-subtle)' }}>
                          #{idx + 1}
                        </span>
                        <span className="hh-code-font truncate font-medium" style={{ color: 'var(--hh-fg)' }}>
                          {m.displayName}
                        </span>
                        <span
                          className="shrink-0 rounded-full px-1.5 py-0.5 text-[10px]"
                          style={{ backgroundColor: 'var(--hh-well)', color: 'var(--hh-fg-muted)' }}
                        >
                          {m.familyName}
                        </span>
                      </span>
                      <span className="tabular-nums shrink-0 font-semibold" style={{ color: idx === 0 ? 'var(--hh-accent)' : 'var(--hh-fg-secondary)' }}>
                        {m.confidence}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--hh-well)' }}>
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${Math.max(4, Math.min(100, m.confidence))}%`,
                          backgroundColor: idx === 0 ? 'var(--hh-accent)' : 'var(--hh-border-strong)'
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="pt-1 text-[10.5px] leading-4" style={{ color: 'var(--hh-fg-subtle)' }}>
              注：排名与置信度仅在当前参考库内比较，属统计学交叉参考，不能作为唯一身份证明；库外新模型或被篡改采样温度的接口可能出现偏移。算法与参考库源自 MIT 开源项目 dubias / ModelTrace。
            </div>
          </div>

          {/* Right: Capability Checks */}
          <div
            className="space-y-2.5 rounded-2xl p-4 lg:col-span-5"
            style={{
              backgroundColor: 'var(--hh-card)',
              border: '1px solid var(--hh-border)'
            }}
          >
            <div className="text-[13px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
              能力体检结果
            </div>
            <div className="space-y-2">
              {result.capabilities.map((cap) => (
                <div
                  key={cap.id}
                  className="rounded-xl p-2.5"
                  style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-divider)' }}
                >
                  <div className="flex items-center justify-between gap-2 text-[12px]">
                    <span className="flex items-center gap-1.5 font-medium" style={{ color: 'var(--hh-fg)' }}>
                      {cap.status === 'pass' ? (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--hh-green)' }} />
                      ) : cap.status === 'warn' ? (
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--hh-amber)' }} />
                      ) : (
                        <XCircle className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--hh-red)' }} />
                      )}
                      {cap.label}
                    </span>
                    {cap.durationMs != null && (
                      <span className="tabular-nums text-[10.5px]" style={{ color: 'var(--hh-fg-subtle)' }}>
                        {(cap.durationMs / 1000).toFixed(1)}s
                      </span>
                    )}
                  </div>
                  <div className="mt-1 text-[11.5px]" style={{ color: 'var(--hh-fg-secondary)' }}>
                    {cap.summary}
                  </div>
                  {cap.detail && (
                    <div className="mt-0.5 truncate text-[10.5px]" style={{ color: 'var(--hh-fg-muted)' }} title={cap.detail}>
                      {cap.detail}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Local Baselines */}
      {baselines.length > 0 && (
        <div
          className="rounded-2xl p-4"
          style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
        >
          <div className="mb-2.5 text-[13px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
            本地参考基线 ({baselines.length})
          </div>
          <div className="space-y-1.5">
            {baselines.map((b) => (
              <div
                key={b.id}
                className="flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-[12px]"
                style={{ backgroundColor: 'var(--hh-well)' }}
              >
                <div className="min-w-0">
                  <span className="font-medium" style={{ color: 'var(--hh-fg)' }}>{b.label}</span>
                  <span className="ml-2 text-[11px]" style={{ color: 'var(--hh-fg-muted)' }}>
                    {b.validNumbers} 个采样 · {new Date(b.createdAt).toLocaleDateString()}
                  </span>
                </div>
                <button
                  type="button"
                  title="删除基线"
                  onClick={async () => {
                    const next = await window.halfHarness.deleteVerifyBaseline(b.id);
                    setBaselines(next);
                  }}
                  className="rounded-md p-1 opacity-60 transition hover:opacity-100"
                  style={{ color: 'var(--hh-red)' }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Detection History */}
      {history.length > 0 && (
        <div
          className="rounded-2xl p-4"
          style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
        >
          <div className="mb-2.5 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[13px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
              <History className="h-3.5 w-3.5 opacity-70" />
              历史检测记录 ({history.length})
            </span>
            <button
              type="button"
              onClick={async () => {
                await window.halfHarness.clearVerifyHistory();
                setHistory([]);
                onNotice('已清空历史检测记录');
              }}
              className="text-[11.5px] opacity-70 transition hover:opacity-100"
              style={{ color: 'var(--hh-fg-muted)' }}
            >
              清空记录
            </button>
          </div>
          <div className="space-y-1.5">
            {history.slice(0, 8).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setResult(item)}
                className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-[12px] transition"
                style={{
                  backgroundColor: result?.id === item.id ? 'var(--hh-selected)' : 'var(--hh-well)'
                }}
              >
                <div className="min-w-0 truncate">
                  <span className="hh-code-font font-medium" style={{ color: 'var(--hh-fg)' }}>
                    {item.declaredModel}
                  </span>
                  <span className="ml-1.5 text-[11px]" style={{ color: 'var(--hh-fg-muted)' }}>
                    @ {item.endpointName}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-2 text-[11px]">
                  <span
                    style={{
                      color:
                        item.verdict === 'match'
                          ? 'var(--hh-green)'
                          : item.verdict === 'suspect'
                            ? 'var(--hh-red)'
                            : 'var(--hh-fg-muted)'
                    }}
                  >
                    {item.topMatches[0] ? `${item.topMatches[0].displayName} (${item.topMatches[0].confidence}%)` : item.verdictTitle}
                  </span>
                  <span style={{ color: 'var(--hh-fg-subtle)' }}>
                    {new Date(item.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
