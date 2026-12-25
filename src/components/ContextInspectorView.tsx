import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Layers, RefreshCw, Scissors } from 'lucide-react';
import type { ContextInspectionResult, LlmMessage, PaneDescriptor, PaneState } from '../types';

export const ContextInspectorView: React.FC<{
  pane: PaneState;
  descriptor: PaneDescriptor;
  onCompactNow: () => void;
}> = ({ pane, descriptor, onCompactNow }) => {
  const [data, setData] = useState<ContextInspectionResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [showPrompt, setShowPrompt] = useState(false);

  const inspect = async () => {
    setLoading(true);
    try {
      const history: LlmMessage[] = pane.messages
        .filter((m) => m.content.trim().length > 0 || (m.images && m.images.length > 0))
        .map((m) => ({
          role: m.isCompactionSummary ? 'user' : m.role,
          content: m.content,
          images: m.images
        }));
      const res = await window.halfHarness.inspectContext(descriptor, history);
      setData(res);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void inspect();
  }, [pane.id, pane.messages.length, pane.model, pane.promptProfileId, pane.executionMode]);

  const pct = data
    ? Math.min(100, Math.round((data.totalTokens / Math.max(1, data.contextWindow)) * 1000) / 10)
    : 0;

  return (
    <div className="mx-auto w-full max-w-4xl space-y-5 px-6 py-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[16px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
            上下文洞察 · 白盒透视
          </h2>
          <p className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
            实时查看发往模型的真实上下文构成、各模块 Token 占比与完整组装后的 System Prompt
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button type="button" onClick={() => void inspect()} className="hh-btn-icon" title="重新计算">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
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

      {data && (
        <>
          {/* Stacked Composition Bar Card */}
          <div
            className="space-y-3 rounded-2xl p-4"
            style={{
              backgroundColor: 'var(--hh-card)',
              border: '1px solid var(--hh-border)',
              boxShadow: 'var(--hh-bevel)'
            }}
          >
            <div className="flex items-center justify-between text-[12.5px]">
              <span className="flex items-center gap-2 font-medium" style={{ color: 'var(--hh-fg)' }}>
                <Layers className="h-4 w-4" style={{ color: 'var(--hh-accent)' }} />
                当前模型：<span className="hh-code-font">{data.model}</span>
              </span>
              <span className="tabular-nums hh-code-font text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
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
                    <div className="flex items-center gap-1.5 text-[11.5px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: sec.color }} />
                      <span className="truncate">{sec.label}</span>
                    </div>
                    <div className="tabular-nums hh-code-font mt-1 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                      ~{sec.tokens.toLocaleString()} tok · {share}%
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Full Assembled System Prompt Preview */}
          <div
            className="overflow-hidden rounded-2xl"
            style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
          >
            <button
              type="button"
              onClick={() => setShowPrompt((v) => !v)}
              className="flex w-full items-center justify-between px-4 py-3 text-left text-[12.5px] font-medium"
              style={{ color: 'var(--hh-fg)' }}
            >
              <span>完整组装后的 System Prompt 预览（{data.assembledSystemPrompt.length.toLocaleString()} 字符）</span>
              {showPrompt ? <ChevronDown className="h-4 w-4 opacity-60" /> : <ChevronRight className="h-4 w-4 opacity-60" />}
            </button>
            {showPrompt && (
              <pre
                className="hh-code-font max-h-[380px] overflow-auto whitespace-pre-wrap break-words p-4 text-[11.5px] leading-5"
                style={{
                  borderTop: '1px solid var(--hh-divider)',
                  backgroundColor: 'var(--hh-well)',
                  color: 'var(--hh-fg-secondary)'
                }}
              >
                {data.assembledSystemPrompt || '(当前为纯净空系统提示词)'}
              </pre>
            )}
          </div>
        </>
      )}
    </div>
  );
};
