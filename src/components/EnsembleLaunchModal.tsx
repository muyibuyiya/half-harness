import React, { useEffect } from 'react';
import { Columns2, Layers, Plus, Radio, Sparkles, X } from 'lucide-react';

export const EnsembleLaunchModal: React.FC<{
  onExpandCurrent: () => void;
  onStartFresh: () => void;
  onStartSpace: () => void;
  onOpenPresets: () => void;
  onClose: () => void;
}> = ({ onExpandCurrent, onStartFresh, onStartSpace, onOpenPresets, onClose }) => {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/28 p-4 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="hh-popover-surface w-full max-w-[660px] rounded-[24px] p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl"
              style={{ backgroundColor: 'var(--hh-accent-soft)', color: 'var(--hh-accent)' }}
            >
              <Columns2 className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-[16px] font-semibold tracking-tight" style={{ color: 'var(--hh-fg)' }}>
                开启协奏工作区（Ensemble）
              </h3>
              <p className="mt-0.5 text-[12px] leading-5" style={{ color: 'var(--hh-fg-muted)' }}>
                2–4 个独立模型席位同屏协作、共享白板与交叉审查，请选择启动方式
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="hh-btn-icon !h-7 !w-7 shrink-0"
            aria-label="关闭"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <button
            type="button"
            onClick={onStartSpace}
            className="group flex flex-col items-start rounded-2xl p-4 text-left transition hover:-translate-y-0.5"
            style={{
              backgroundColor: 'var(--hh-well)',
              border: '1px solid var(--hh-accent)'
            }}
          >
            <div
              className="mb-3 inline-flex h-9 w-9 items-center justify-center rounded-xl"
              style={{ backgroundColor: 'rgba(139, 92, 246, 0.14)', color: '#8b5cf6' }}
            >
              <Radio className="h-4 w-4" />
            </div>
            <div className="flex items-center gap-1.5 text-[13.5px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
              <span>进入协奏空间</span>
              <span
                className="rounded-full px-1.5 py-0.2 text-[10px] font-semibold"
                style={{ backgroundColor: 'rgba(139, 92, 246, 0.14)', color: '#8b5cf6' }}
              >
                群聊 · 跨应用
              </span>
            </div>
            <p className="mt-1 text-[12px] leading-5" style={{ color: 'var(--hh-fg-muted)' }}>
              在统一群聊中 @ 唤醒内置 API、本机订阅 CLI（Claude/Codex/Gemini）及外部 MCP Agent 协作交付。
            </p>
          </button>

          <button
            type="button"
            onClick={onExpandCurrent}
            className="group flex flex-col items-start rounded-2xl p-4 text-left transition hover:-translate-y-0.5"
            style={{
              backgroundColor: 'var(--hh-well)',
              border: '1px solid var(--hh-border)'
            }}
          >
            <div
              className="mb-3 inline-flex h-9 w-9 items-center justify-center rounded-xl"
              style={{ backgroundColor: 'var(--hh-accent-soft)', color: 'var(--hh-accent)' }}
            >
              <Plus className="h-4 w-4" />
            </div>
            <div className="text-[13.5px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
              扩展当前对话
            </div>
            <p className="mt-1 text-[12px] leading-5" style={{ color: 'var(--hh-fg-muted)' }}>
              保留当前聊天记录，立即在右侧添加一个只读审查席位进入分屏协作。
            </p>
          </button>

          <button
            type="button"
            onClick={onStartFresh}
            className="group flex flex-col items-start rounded-2xl p-4 text-left transition hover:-translate-y-0.5"
            style={{
              backgroundColor: 'var(--hh-well)',
              border: '1px solid var(--hh-border)'
            }}
          >
            <div
              className="mb-3 inline-flex h-9 w-9 items-center justify-center rounded-xl"
              style={{ backgroundColor: 'var(--hh-green-bg)', color: 'var(--hh-green)' }}
            >
              <Sparkles className="h-4 w-4" />
            </div>
            <div className="text-[13.5px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
              新建空白协奏
            </div>
            <p className="mt-1 text-[12px] leading-5" style={{ color: 'var(--hh-fg-muted)' }}>
              不影响现有单窗对话，直接开启一个干净的 2 席协奏会话。
            </p>
          </button>

          <button
            type="button"
            onClick={onOpenPresets}
            className="group flex flex-col items-start rounded-2xl p-4 text-left transition hover:-translate-y-0.5"
            style={{
              backgroundColor: 'var(--hh-well)',
              border: '1px solid var(--hh-border)'
            }}
          >
            <div
              className="mb-3 inline-flex h-9 w-9 items-center justify-center rounded-xl"
              style={{ backgroundColor: 'var(--hh-amber-bg)', color: 'var(--hh-amber)' }}
            >
              <Layers className="h-4 w-4" />
            </div>
            <div className="text-[13.5px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
              从组合与模板启动
            </div>
            <p className="mt-1 text-[12px] leading-5" style={{ color: 'var(--hh-fg-muted)' }}>
              一键选用双模型对比、开发与审查、总控小队模板或导入 JSON 组合。
            </p>
          </button>
        </div>
      </div>
    </div>
  );
};
