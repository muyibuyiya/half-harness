import React, { useState } from 'react';
import { Brain, ChevronDown, ChevronRight } from 'lucide-react';
import { MarkdownRenderer } from './MarkdownRenderer';

export const ThinkingBlock: React.FC<{
  reasoning: string;
  durationMs?: number;
  isStreaming: boolean;
}> = React.memo(({ reasoning, durationMs, isStreaming }) => {
  const [choice, setExpanded] = useState<boolean>();
  const expanded = choice ?? isStreaming;

  if (!reasoning.trim()) return null;

  const secs = durationMs ? Math.max(0.1, Math.round(durationMs / 100) / 10) : null;
  const label = isStreaming
    ? '正在深度思考…'
    : secs
      ? `已思考 ${secs}s`
      : '思考过程';

  return (
    <div className="mb-2.5">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
        className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-medium transition"
        style={{
          backgroundColor: 'var(--hh-well)',
          border: '1px solid var(--hh-border)',
          color: isStreaming ? 'var(--hh-accent)' : 'var(--hh-fg-muted)'
        }}
      >
        <Brain className={`h-3.5 w-3.5 ${isStreaming ? 'animate-pulse' : 'opacity-75'}`} />
        <span>{label}</span>
        <span className="tabular-nums text-[11px] opacity-70">
          {reasoning.length.toLocaleString()} 字
        </span>
        {expanded ? (
          <ChevronDown className="h-3.5 w-3.5 opacity-65" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 opacity-65" />
        )}
      </button>

      {expanded && (
        <div
          className={`mt-2 max-h-64 overflow-y-auto break-words rounded-xl px-3.5 py-2.5 text-[12.5px] leading-6 ${
            isStreaming
              ? 'whitespace-pre-wrap'
              : '[&_.hh-prose]:leading-6 [&_.hh-prose>ol]:my-1 [&_.hh-prose>p]:my-1 [&_.hh-prose>ul]:my-1'
          }`}
          style={{
            backgroundColor: 'var(--hh-well)',
            borderLeft: '2.5px solid var(--hh-accent)',
            color: 'var(--hh-fg-muted)'
          }}
        >
          {isStreaming ? reasoning : <MarkdownRenderer content={reasoning} allowBareFilenames={false} />}
        </div>
      )}
    </div>
  );
});
