import React, { useState } from 'react';
import {
  ArrowRight,
  ArrowRightLeft,
  ClipboardList,
  Columns2,
  Crown,
  Loader2,
  Maximize2,
  MessageSquareMore,
  PauseCircle,
  PlayCircle,
  Plus,
  Radio,
  Send
} from 'lucide-react';
import type { CollabBusMessage, EnsembleConfig, HarnessConfig, PaneState } from '../types';
import {presetLabels} from './presetLabels';
import {useI18n} from '../i18n';
import {EnsembleGuide} from './EnsembleGuide';
import { ModelBrandIcon } from './ModelBrandIcon';

/**
 * DSH Fleet-inspired Ensemble Overview Header + Collapsible Shared Board & Relay Stream.
 * Includes a toggle for "Unified Footer Composer" mode that hides per-pane bottom boxes
 * to reclaim ~20% vertical reading space and lets users broadcast or target any @handle.
 */
export const EnsembleHeaderBar: React.FC<{
  panes: PaneState[];
  config: HarnessConfig;
  hasConversation:boolean;
  onPresets:()=>void;
  onToggleLead:(id:string)=>void;
  sharedBoard: string;
  busMessages: CollabBusMessage[];
  ensembleConfig: EnsembleConfig;
  unifiedInputMode: boolean;
  focusMode: boolean;
  spaceMode: boolean;
  spaceExternalCount?: number;
  focusedPaneId: string | null;
  onSetViewMode: (mode: 'split' | 'focus' | 'space') => void;
  onSelectFocusPane: (paneId: string) => void;
  onToggleUnifiedInput: () => void;
  onAddPane: () => void;
  onUpdateBoard: (content: string) => void;
  onUpdateEnsemble: (patch: Partial<EnsembleConfig>) => void;
}> = ({
  panes,
  config,
  sharedBoard,
  hasConversation,
  onPresets,
  onToggleLead,
  busMessages,
  ensembleConfig,
  unifiedInputMode,
  focusMode,
  spaceMode,
  spaceExternalCount = 0,
  focusedPaneId,
  onSetViewMode,
  onSelectFocusPane,
  onToggleUnifiedInput,
  onAddPane,
  onUpdateBoard,
  onUpdateEnsemble
}) => {
  const labels=presetLabels[useI18n().locale];
  const [boardOpen, setBoardOpen] = useState(false);

  return (
    <div className="mb-2 shrink-0 space-y-2">
      {/* Main Fleet Roster Bar */}
      <div className="hh-sheet-surface relative flex flex-wrap items-center justify-between gap-2 rounded-[14px] px-3 py-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
          {panes.map((p) => {
            const ep = config.endpoints.find((e) => e.id === p.endpointId);
            const isOrch = p.role === 'orchestrator';
            const isFocused = focusMode && focusedPaneId === p.id;
            const needsApproval = Boolean(p.pendingApproval || p.questions?.length);
            const attention = p.pendingApproval ? '待审批' : '待回答';
            return (
              <button
                type="button"
                key={p.id}
                onClick={() => onSelectFocusPane(p.id)}
                className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] transition hover:opacity-95"
                style={{
                  backgroundColor: isFocused
                    ? 'var(--hh-accent)'
                    : isOrch
                      ? 'var(--hh-accent-soft)'
                      : 'var(--hh-well)',
                  border: isFocused
                    ? '1px solid var(--hh-accent)'
                    : needsApproval
                      ? '1px solid var(--hh-amber)'
                      : isOrch
                        ? '1px solid var(--hh-accent)'
                        : '1px solid var(--hh-border)',
                  color: isFocused ? 'var(--hh-accent-fg)' : 'var(--hh-fg)'
                }}
                title={`${p.handle} · ${p.model || '未选模型'} · ${needsApproval ? attention : p.running ? p.focus || '运行中' : '就绪'}${focusMode ? '（点击切换聚焦席位）' : ''}`}
              >
                {p.running ? (
                  <Loader2
                    className="h-3 w-3 animate-spin"
                    style={{ color: isFocused ? 'var(--hh-accent-fg)' : 'var(--hh-accent)' }}
                  />
                ) : (
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{
                      backgroundColor: needsApproval
                        ? 'var(--hh-amber)'
                        : isFocused
                          ? 'var(--hh-accent-fg)'
                          : isOrch
                            ? 'var(--hh-accent)'
                            : 'var(--hh-green)'
                    }}
                  />
                )}
                {isOrch && (
                  <Crown
                    className="h-3 w-3"
                    style={{ color: isFocused ? 'var(--hh-accent-fg)' : 'var(--hh-accent)' }}
                  />
                )}
                <span className="hh-code-font font-semibold">@{p.handle}</span>
                {needsApproval && !isFocused && (
                  <span
                    className="rounded-full px-1.5 text-[10px] font-semibold"
                    style={{ backgroundColor: 'var(--hh-amber-bg)', color: 'var(--hh-amber)' }}
                  >
                    {attention}
                  </span>
                )}
                {!needsApproval && p.running && p.focus && !isFocused && (
                  <span className="max-w-[110px] truncate text-[11px] text-[var(--hh-accent)]">{p.focus}</span>
                )}
                {p.model && (!p.running || isFocused) && (
                  <>
                    <ModelBrandIcon modelId={p.model} providerName={ep?.name} size={13} />
                    <span
                      className="max-w-[110px] truncate text-[11px]"
                      style={{
                        color: isFocused ? 'var(--hh-accent-fg)' : 'var(--hh-fg-muted)',
                        opacity: isFocused ? 0.9 : 1
                      }}
                    >
                      {p.model}
                    </span>
                  </>
                )}
              </button>
            );
          })}

          {panes.length < 4 && (
            <button
              type="button"
              onClick={onAddPane}
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-medium transition hover:opacity-90"
              style={{
                backgroundColor: 'var(--hh-well)',
                border: '1px dashed var(--hh-border-strong)',
                color: 'var(--hh-fg-muted)'
              }}
            >
              <Plus className="h-3 w-3" />
              新增席位
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="hh-segmented text-[11.5px]" title="切换协奏视图：并排分屏 / 聚焦单窗 / 协奏空间">
            <button
              type="button"
              data-active={!focusMode && !spaceMode}
              onClick={() => onSetViewMode('split')}
              className="hh-segmented-item inline-flex items-center gap-1 px-2.5 py-1"
            >
              <Columns2 className="h-3.5 w-3.5" />
              并排分屏
            </button>
            <button
              type="button"
              data-active={focusMode && !spaceMode}
              onClick={() => onSetViewMode('focus')}
              className="hh-segmented-item inline-flex items-center gap-1 px-2.5 py-1"
            >
              <Maximize2 className="h-3.5 w-3.5" />
              聚焦单窗
            </button>
            <button
              type="button"
              data-active={spaceMode}
              onClick={() => onSetViewMode('space')}
              className="hh-segmented-item inline-flex items-center gap-1 px-2.5 py-1"
            >
              <Radio className="h-3.5 w-3.5" />
              协奏空间
              {spaceExternalCount > 0 && (
                <span
                  className="hh-code-font rounded-full px-1 text-[9.5px] font-semibold"
                  style={{ backgroundColor: 'rgba(139, 92, 246, 0.18)', color: '#8b5cf6' }}
                >
                  +{spaceExternalCount}
                </span>
              )}
            </button>
          </div>
          <button className="hh-btn-secondary px-2 py-1 text-xs" onClick={onPresets}><ClipboardList size={14}/>{labels.title}</button>
          <EnsembleGuide panes={panes} initial={!hasConversation} unified={unifiedInputMode} toggle={onToggleUnifiedInput} leadChange={onToggleLead} enabled={config.orchestrator.enabled} bus={ensembleConfig.busEnabled}/>
          {!spaceMode && (
            <button
              type="button"
              onClick={onToggleUnifiedInput}
              title={
                unifiedInputMode
                  ? '当前：底部统一群发栏（收起各席位独立输入框）。点击切回各席位独立输入'
                  : '开启底部统一群发栏，收起各分屏底部输入框以腾出更多阅读空间'
              }
              className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-medium transition"
              style={{
                backgroundColor: unifiedInputMode ? 'var(--hh-accent)' : 'var(--hh-accent-soft)',
                color: unifiedInputMode ? 'var(--hh-accent-fg)' : 'var(--hh-accent)'
              }}
            >
              {unifiedInputMode ? (
                <Radio className="h-3.5 w-3.5" />
              ) : (
                <MessageSquareMore className="h-3.5 w-3.5" />
              )}
              {unifiedInputMode ? '统一输入中' : '统一群发栏'}
            </button>
          )}

          <button
            type="button"
            onClick={() => setBoardOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-medium transition"
            style={{
              backgroundColor: boardOpen ? 'var(--hh-selected)' : 'var(--hh-well)',
              color: boardOpen ? 'var(--hh-accent)' : 'var(--hh-fg-secondary)',
              border: '1px solid var(--hh-border)'
            }}
          >
            <ClipboardList className="h-3.5 w-3.5" />
            共享白板与接力
            {busMessages.length > 0 && (
              <span
                className="hh-code-font rounded-full px-1.5 text-[10px]"
                style={{ backgroundColor: 'var(--hh-accent-soft)', color: 'var(--hh-accent)' }}
              >
                {busMessages.length}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Collapsible Shared Board + Relay Bus Timeline */}
      {boardOpen && (
        <div className="hh-sheet-surface grid grid-cols-1 gap-3 rounded-[14px] p-3 md:grid-cols-2">
          <div className="flex flex-col space-y-1.5">
            <div className="flex items-center justify-between text-[11.5px]">
              <span className="font-semibold" style={{ color: 'var(--hh-fg)' }}>
                Shared Board · 编队共享任务白板
              </span>
              <span style={{ color: 'var(--hh-fg-subtle)' }}>所有席位自动注入可见</span>
            </div>
            <textarea
              rows={5}
              value={sharedBoard}
              onChange={(e) => onUpdateBoard(e.target.value)}
              placeholder="记录目标拆解、接口约定、分工清单（所有同屏席位共享读取与更新）…"
              className="hh-code-font w-full resize-none rounded-xl p-2.5 text-[11.5px] leading-5 outline-none"
              style={{
                backgroundColor: 'var(--hh-well)',
                border: '1px solid var(--hh-border)',
                color: 'var(--hh-fg)'
              }}
            />
          </div>

          <div className="flex flex-col space-y-1.5">
            <div className="flex items-center justify-between text-[11.5px]">
              <span className="flex items-center gap-1.5 font-semibold" style={{ color: 'var(--hh-fg)' }}>
                <ArrowRightLeft className="h-3.5 w-3.5" style={{ color: 'var(--hh-accent)' }} />
                跨栏接力消息流 ({busMessages.length})
              </span>
              <button
                type="button"
                onClick={() => onUpdateEnsemble({ busEnabled: !ensembleConfig.busEnabled })}
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold"
                style={{
                  backgroundColor: ensembleConfig.busEnabled ? 'var(--hh-green-bg)' : 'var(--hh-amber-bg)',
                  color: ensembleConfig.busEnabled ? 'var(--hh-green)' : 'var(--hh-amber)'
                }}
              >
                {ensembleConfig.busEnabled ? (
                  <>
                    <PlayCircle className="h-3 w-3" /> 总线运行中
                  </>
                ) : (
                  <>
                    <PauseCircle className="h-3 w-3" /> 总线已暂停
                  </>
                )}
              </button>
            </div>

            <div
              className="max-h-[126px] flex-1 space-y-1.5 overflow-y-auto rounded-xl p-2 text-[11.5px]"
              style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
            >
              {busMessages.length === 0 ? (
                <div className="py-6 text-center text-[11.5px]" style={{ color: 'var(--hh-fg-subtle)' }}>
                  暂无跨席位接力消息。模型调用 send_to_pane 或点击消息下方的「转发」将实时呈现在此。
                </div>
              ) : (
                busMessages.slice(-20).reverse().map((m) => (
                  <div
                    key={m.id}
                    className="rounded-lg px-2.5 py-1.5"
                    style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
                  >
                    <div className="hh-code-font flex items-center gap-1 text-[10.5px] font-semibold" style={{ color: 'var(--hh-accent)' }}>
                      <span>@{m.fromHandle}</span>
                      <ArrowRight className="h-2.5 w-2.5" />
                      <span>@{m.toHandle}</span>
                      <span className="ml-auto font-normal" style={{ color: 'var(--hh-fg-subtle)' }}>
                        hop {m.relayDepth}
                      </span>
                    </div>
                    <div className="mt-0.5 line-clamp-2" style={{ color: 'var(--hh-fg-secondary)' }}>
                      {m.content}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/**
 * Full-width Unified Broadcast / Targeted Composer Bar docked at the bottom of Ensemble view.
 * Reclaims ~20% vertical reading space by collapsing individual per-pane composers.
 */
export const EnsembleUnifiedFooter: React.FC<{
  panes: PaneState[];
  sendShortcut:HarnessConfig['sendShortcut'];
  visible: boolean;
  drafts: Map<string,{text:string;excludedIds:Set<string>}>;
  onBroadcast: (paneIds: string[], prompt: string) => void;
  onExitUnifiedMode: () => void;
}> = ({ panes, visible, drafts, sendShortcut, onBroadcast, onExitUnifiedMode }) => {
  const key=panes[0]?.id;
  const [text, setText] = useState(()=>drafts.get(key)?.text??'');
  const [excludedIds, setExcludedIds] = useState<Set<string>>(()=>drafts.get(key)?.excludedIds??new Set());
  React.useEffect(()=>{
    if(text||excludedIds.size)drafts.set(key,{text,excludedIds});
    else drafts.delete(key);
  },[drafts,key,text,excludedIds]);

  // Preserve unsent broadcast text while a recalled message is edited in a pane.
  if (!visible) return null;
  const targetIds = panes.filter((p) => !excludedIds.has(p.id)).map((p) => p.id);

  const toggleTarget = (id: string) => {
    setExcludedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectOnly = (id: string) => {
    setExcludedIds(new Set(panes.filter((p) => p.id !== id).map((p) => p.id)));
  };

  const handleSend = () => {
    const trimmed = text.trim();
    if (!trimmed || targetIds.length === 0) return;
    onBroadcast(targetIds, trimmed);
    setText('');
  };

  return (
    <div
      className="hh-sheet-surface mt-2 shrink-0 space-y-2 rounded-[16px] p-3"
      style={{ border: '1px solid var(--hh-border-strong)' }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-medium" style={{ color: 'var(--hh-fg-muted)' }}>
            发送到：
          </span>
          <button
            type="button"
            onClick={() => setExcludedIds(new Set())}
            className="rounded-full px-2 py-0.5 text-[11px] font-medium transition"
            style={{
              backgroundColor: excludedIds.size === 0 ? 'var(--hh-accent)' : 'var(--hh-well)',
              color: excludedIds.size === 0 ? 'var(--hh-accent-fg)' : 'var(--hh-fg-secondary)'
            }}
          >
            全部席位 ({panes.length})
          </button>
          {panes.map((p) => {
            const active = !excludedIds.has(p.id);
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => toggleTarget(p.id)}
                onDoubleClick={() => selectOnly(p.id)}
                title="单击勾选/取消，双击仅发给该席位"
                className="hh-code-font rounded-full px-2 py-0.5 text-[11px] font-medium transition"
                style={{
                  backgroundColor: active ? 'var(--hh-accent-soft)' : 'var(--hh-well)',
                  color: active ? 'var(--hh-accent)' : 'var(--hh-fg-subtle)',
                  border: active ? '1px solid var(--hh-accent)' : '1px solid var(--hh-border)'
                }}
              >
                @{p.handle}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onExitUnifiedMode}
          className="text-[11px] hover:underline"
          style={{ color: 'var(--hh-fg-muted)' }}
        >
          切回各席位独立输入框
        </button>
      </div>

      <div className="flex items-end gap-2">
        <textarea
          rows={2}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if(e.nativeEvent.isComposing || e.keyCode===229)return;
            if (e.key === 'Enter' && !e.shiftKey && (sendShortcut==='ctrl+enter'?e.ctrlKey||e.metaKey:!e.ctrlKey&&!e.metaKey)) {
              e.preventDefault();
              handleSend();
            }
          }}
          placeholder={`输入指令，同步发给已选中的 ${targetIds.length} 个席位（${sendShortcut==='ctrl+enter'?'Ctrl+Enter':'Enter'} 发送，Shift+Enter 换行）…`}
          className="min-w-0 flex-1 resize-none rounded-xl px-3 py-2 text-[13px] leading-5 outline-none"
          style={{
            backgroundColor: 'var(--hh-well)',
            border: '1px solid var(--hh-border)',
            color: 'var(--hh-fg)'
          }}
        />
        <button
          type="button"
          disabled={!text.trim() || targetIds.length === 0}
          onClick={handleSend}
          className="hh-btn-primary h-9 shrink-0 px-4 text-[12px]"
        >
          <Send className="h-3.5 w-3.5" />
          发送 ({targetIds.length})
        </button>
      </div>
    </div>
  );
};
