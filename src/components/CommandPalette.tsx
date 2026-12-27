import React, { useEffect, useMemo, useState } from 'react';
import { Folder, MessageSquare, Plus, Search, Settings } from 'lucide-react';
import type { ConversationRecord, ProjectRecord } from '../types';
import type { SettingsTab } from './SettingsModal';

interface ConvSearchHit {
  conv: ConversationRecord;
  snippet?: string;
  matchedInBody: boolean;
}

function extractSnippet(text: string, queryLower: string): string {
  const idx = text.toLowerCase().indexOf(queryLower);
  if (idx < 0) return '';
  const start = Math.max(0, idx - 28);
  const end = Math.min(text.length, idx + queryLower.length + 64);
  const raw = text.slice(start, end).replace(/\s+/g, ' ').trim();
  return `${start > 0 ? '…' : ''}${raw}${end < text.length ? '…' : ''}`;
}

export const CommandPalette: React.FC<{
  projects: ProjectRecord[];
  conversations: ConversationRecord[];
  onSelectConversation: (conv: ConversationRecord) => void;
  onNewConversation: (projectId?: string | null) => void;
  onOpenSettings: (tab?: SettingsTab) => void;
  onClose: () => void;
}> = ({
  projects,
  conversations,
  onSelectConversation,
  onNewConversation,
  onOpenSettings,
  onClose
}) => {
  const [query, setQuery] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const q = query.trim().toLowerCase();

  const matchedConvs = useMemo<ConvSearchHit[]>(() => {
    const sorted = [...conversations].sort((a, b) => b.updatedAt - a.updatedAt);
    if (!q) {
      return sorted.slice(0, 8).map((conv) => ({ conv, matchedInBody: false }));
    }
    const hits: ConvSearchHit[] = [];
    for (const conv of sorted) {
      const titleHit = conv.title.toLowerCase().includes(q);
      let bodySnippet = '';
      if (!titleHit) {
        outer: for (const pane of conv.panes ?? []) {
          for (const msg of pane.messages ?? []) {
            if (typeof msg.content === 'string' && msg.content.toLowerCase().includes(q)) {
              bodySnippet = extractSnippet(msg.content, q);
              break outer;
            }
          }
        }
      }
      if (titleHit || bodySnippet) {
        hits.push({
          conv,
          snippet: bodySnippet || undefined,
          matchedInBody: Boolean(bodySnippet)
        });
      }
      if (hits.length >= 16) break;
    }
    return hits;
  }, [conversations, q]);

  const matchedProjects = useMemo(
    () => projects.filter((p) => !q || p.name.toLowerCase().includes(q) || p.path.toLowerCase().includes(q)),
    [projects, q]
  );

  return (
    <div
      className="hh-modal-backdrop fixed inset-0 z-50 flex items-start justify-center bg-black/25 px-4 pt-[14vh] backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="hh-popover-surface hh-modal-panel w-full max-w-xl overflow-hidden rounded-[20px]">
        <div
          className="flex items-center gap-2.5 px-4 py-3"
          style={{ borderBottom: '1px solid var(--hh-border)' }}
        >
          <Search className="h-4 w-4 shrink-0" style={{ color: 'var(--hh-fg-subtle)' }} />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="全文搜索历史对话内容、项目文件夹或快速跳转设置…"
            className="w-full bg-transparent text-[14px] outline-none"
            style={{ color: 'var(--hh-fg)' }}
          />
          <kbd
            className="hh-code-font rounded-md px-1.5 py-0.5 text-[10px]"
            style={{ backgroundColor: 'var(--hh-muted)', color: 'var(--hh-fg-subtle)' }}
          >
            ESC
          </kbd>
        </div>

        <div className="max-h-[440px] overflow-y-auto p-2 text-[13px]">
          <div className="mb-2">
            <div className="px-2.5 py-1 text-[10.5px] font-medium" style={{ color: 'var(--hh-fg-subtle)' }}>
              快捷操作
            </div>
            <button
              type="button"
              onClick={() => {
                onNewConversation(null);
                onClose();
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition"
              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
            >
              <Plus className="h-4 w-4" style={{ color: 'var(--hh-accent)' }} />
              <span>新建自由对话（不绑定项目）</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onOpenSettings('models');
                onClose();
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition"
              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
            >
              <Settings className="h-4 w-4" style={{ color: 'var(--hh-fg-muted)' }} />
              <span>打开模型与 API 设置</span>
            </button>
          </div>

          {matchedConvs.length > 0 && (
            <div className="mb-2">
              <div className="px-2.5 py-1 text-[10.5px] font-medium" style={{ color: 'var(--hh-fg-subtle)' }}>
                {q ? `历史对话（标题与正文匹配 ${matchedConvs.length}）` : '最近对话'}
              </div>
              {matchedConvs.map(({ conv: c, snippet, matchedInBody }) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    onSelectConversation(c);
                    onClose();
                  }}
                  className="flex w-full flex-col gap-0.5 rounded-xl px-2.5 py-2 text-left transition"
                  onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
                  onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                >
                  <div className="flex w-full items-center gap-2.5">
                    <MessageSquare className="h-3.5 w-3.5 shrink-0" style={{ color: matchedInBody ? 'var(--hh-accent)' : 'var(--hh-fg-muted)' }} />
                    <span className="truncate font-medium">{c.title}</span>
                  </div>
                  {snippet && (
                    <div
                      className="truncate pl-6 text-[11.5px]"
                      style={{ color: 'var(--hh-fg-muted)' }}
                    >
                      {snippet}
                    </div>
                  )}
                </button>
              ))}
            </div>
          )}

          {matchedProjects.length > 0 && (
            <div>
              <div className="px-2.5 py-1 text-[10.5px] font-medium" style={{ color: 'var(--hh-fg-subtle)' }}>
                项目
              </div>
              {matchedProjects.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    onNewConversation(p.id);
                    onClose();
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition"
                  onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
                  onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <Folder className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--hh-fg-muted)' }} />
                    <span className="truncate font-medium">{p.name}</span>
                  </span>
                  <span className="hh-code-font max-w-[220px] truncate text-[11px]" style={{ color: 'var(--hh-fg-subtle)' }}>
                    {p.path}
                  </span>
                </button>
              ))}
            </div>
          )}

          {matchedConvs.length === 0 && matchedProjects.length === 0 && (
            <div className="px-3 py-6 text-center text-[12px]" style={{ color: 'var(--hh-fg-subtle)' }}>
              没有找到匹配的对话、正文内容或项目
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
