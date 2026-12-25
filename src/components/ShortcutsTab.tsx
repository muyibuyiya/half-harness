import React, { useEffect, useMemo, useState } from 'react';
import { RotateCcw, Search, Trash2 } from 'lucide-react';
import type { ShortcutActionId } from '../types';
import {
  DEFAULT_SHORTCUTS,
  formatKeyEventToCombo,
  prettyShortcutLabel,
  SHORTCUT_META
} from '../utils/shortcuts';

export const ShortcutsTab: React.FC<{
  shortcuts: Record<ShortcutActionId, string>;
  sendShortcut: 'enter' | 'ctrl+enter';
  onUpdate: (next: Record<ShortcutActionId, string>) => void;
}> = ({ shortcuts, sendShortcut, onUpdate }) => {
  const [query, setQuery] = useState('');
  const [recordingId, setRecordingId] = useState<ShortcutActionId | null>(null);

  useEffect(() => {
    if (!recordingId) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setRecordingId(null);
        return;
      }
      const combo = formatKeyEventToCombo(e);
      if (combo) {
        onUpdate({ ...shortcuts, [recordingId]: combo });
        setRecordingId(null);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [recordingId, shortcuts, onUpdate]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return SHORTCUT_META;
    return SHORTCUT_META.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        (shortcuts[item.id] ?? '').toLowerCase().includes(q)
    );
  }, [query, shortcuts]);

  const groups = ['导航', '工作区'] as const;

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-3 pr-10">
        <div>
          <h2 className="text-[18px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
            快捷键
          </h2>
          <p className="mt-1 text-[12.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
            点击任意按键胶囊即可按下新组合键完成自定义录制（按 Esc 取消）。
          </p>
        </div>
        <button
          type="button"
          onClick={() => onUpdate({ ...DEFAULT_SHORTCUTS })}
          className="hh-btn-secondary px-3 py-1.5 text-[11.5px]"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          恢复默认
        </button>
      </div>

      <div
        className="flex items-center gap-2 rounded-xl px-3 py-2"
        style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border-strong)' }}
      >
        <Search className="h-3.5 w-3.5" style={{ color: 'var(--hh-fg-subtle)' }} />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索快捷键…"
          className="w-full bg-transparent text-[12.5px] outline-none"
          style={{ color: 'var(--hh-fg)' }}
        />
      </div>

      {groups.map((grp) => {
        const items = filtered.filter((x) => x.group === grp);
        if (items.length === 0) return null;
        return (
          <div key={grp} className="space-y-2">
            <div className="text-[12px] font-medium" style={{ color: 'var(--hh-fg-muted)' }}>
              {grp}
            </div>
            <div
              className="rounded-2xl text-[13px]"
              style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
            >
              {items.map((item, idx) => {
                const isRec = recordingId === item.id;
                const combo = shortcuts[item.id] ?? '';
                return (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 px-4 py-2.5"
                    style={{ borderTop: idx > 0 ? '1px solid var(--hh-divider)' : undefined }}
                  >
                    <span style={{ color: 'var(--hh-fg)' }}>{item.label}</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setRecordingId(isRec ? null : item.id)}
                        className="hh-code-font rounded-full px-3 py-1 text-[11.5px] transition"
                        style={{
                          backgroundColor: isRec ? 'var(--hh-accent-soft)' : 'var(--hh-well)',
                          border: isRec
                            ? '1px solid var(--hh-accent)'
                            : '1px solid var(--hh-border-strong)',
                          color: isRec ? 'var(--hh-accent)' : 'var(--hh-fg-secondary)'
                        }}
                      >
                        {isRec
                          ? '请按键… (Esc 取消)'
                          : combo
                            ? prettyShortcutLabel(combo)
                            : '未绑定'}
                      </button>
                      {combo && (
                        <button
                          type="button"
                          title="清除此快捷键"
                          onClick={() => onUpdate({ ...shortcuts, [item.id]: '' })}
                          className="hh-btn-icon"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}

      {/* Built-in Composer Shortcuts Reference */}
      <div className="space-y-2">
        <div className="text-[12px] font-medium" style={{ color: 'var(--hh-fg-muted)' }}>
          编辑器内置
        </div>
        <div
          className="rounded-2xl text-[12.5px]"
          style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
        >
          {[
            ['发送消息（可在常规设置切换）', sendShortcut === 'enter' ? 'Enter' : 'Ctrl + Enter'],
            ['引用工作区文件或 @同屏席位', '@'],
            ['呼出斜杠指令与自定义命令', '/']
          ].map(([label, keys], idx) => (
            <div
              key={label}
              className="flex items-center justify-between px-4 py-2.5"
              style={{ borderTop: idx > 0 ? '1px solid var(--hh-divider)' : undefined }}
            >
              <span style={{ color: 'var(--hh-fg-secondary)' }}>{label}</span>
              <kbd
                className="hh-code-font rounded-full px-2.5 py-0.5 text-[11px]"
                style={{
                  backgroundColor: 'var(--hh-well)',
                  border: '1px solid var(--hh-border)',
                  color: 'var(--hh-fg-muted)'
                }}
              >
                {keys}
              </kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
