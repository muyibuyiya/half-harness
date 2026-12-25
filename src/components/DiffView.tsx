import React from 'react';

export const DiffView: React.FC<{ diff: string; maxHeightClass?: string }> = ({
  diff,
  maxHeightClass = 'max-h-72'
}) => {
  const lines = diff.split('\n');
  return (
    <div
      className={`hh-code-font overflow-auto rounded-xl text-[12px] leading-[1.65] ${maxHeightClass}`}
      style={{
        backgroundColor: 'var(--hh-well)',
        border: '1px solid var(--hh-border)'
      }}
    >
      {lines.map((line, i) => {
        let bg = 'transparent';
        let color = 'var(--hh-fg-secondary)';
        let weight = 400;
        if (line.startsWith('+++') || line.startsWith('---')) {
          bg = 'var(--hh-muted)';
          color = 'var(--hh-fg-muted)';
          weight = 500;
        } else if (line.startsWith('@@')) {
          bg = 'var(--hh-accent-soft)';
          color = 'var(--hh-accent)';
        } else if (line.startsWith('+')) {
          bg = 'var(--hh-green-bg)';
          color = 'var(--hh-green)';
        } else if (line.startsWith('-')) {
          bg = 'var(--hh-red-bg)';
          color = 'var(--hh-red)';
        }
        return (
          <div
            key={i}
            className="whitespace-pre px-3"
            style={{ backgroundColor: bg, color, fontWeight: weight }}
          >
            {line || ' '}
          </div>
        );
      })}
    </div>
  );
};
