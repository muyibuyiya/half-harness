import React, { useMemo, useState } from 'react';
import { Columns2, Rows2 } from 'lucide-react';

interface SplitRow {
  leftNum?: number;
  leftText: string;
  leftKind: 'ctx' | 'del' | 'empty' | 'meta';
  rightNum?: number;
  rightText: string;
  rightKind: 'ctx' | 'add' | 'empty' | 'meta';
}

function buildSplitRows(diff: string): SplitRow[] {
  const lines = diff.split('\n');
  const rows: SplitRow[] = [];
  let leftLine = 0;
  let rightLine = 0;
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (line.startsWith('+++') || line.startsWith('---') || line.startsWith('diff ') || line.startsWith('index ')) {
      rows.push({
        leftText: line,
        leftKind: 'meta',
        rightText: '',
        rightKind: 'meta'
      });
      i++;
      continue;
    }
    if (line.startsWith('@@')) {
      const m = /@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
      if (m) {
        leftLine = Number(m[1]);
        rightLine = Number(m[2]);
      }
      rows.push({
        leftText: line,
        leftKind: 'meta',
        rightText: line,
        rightKind: 'meta'
      });
      i++;
      continue;
    }

    if (line.startsWith('-') || line.startsWith('+')) {
      const dels: Array<{ num: number; text: string }> = [];
      const adds: Array<{ num: number; text: string }> = [];
      while (i < lines.length && lines[i].startsWith('-') && !lines[i].startsWith('---')) {
        dels.push({ num: leftLine++, text: lines[i].slice(1) });
        i++;
      }
      while (i < lines.length && lines[i].startsWith('+') && !lines[i].startsWith('+++')) {
        adds.push({ num: rightLine++, text: lines[i].slice(1) });
        i++;
      }
      const maxLen = Math.max(dels.length, adds.length);
      for (let k = 0; k < maxLen; k++) {
        const d = dels[k];
        const a = adds[k];
        rows.push({
          leftNum: d?.num,
          leftText: d ? d.text : '',
          leftKind: d ? 'del' : 'empty',
          rightNum: a?.num,
          rightText: a ? a.text : '',
          rightKind: a ? 'add' : 'empty'
        });
      }
      continue;
    }

    const ctx = line.startsWith(' ') ? line.slice(1) : line;
    rows.push({
      leftNum: leftLine > 0 ? leftLine++ : undefined,
      leftText: ctx,
      leftKind: 'ctx',
      rightNum: rightLine > 0 ? rightLine++ : undefined,
      rightText: ctx,
      rightKind: 'ctx'
    });
    i++;
  }

  return rows;
}

export const DiffView: React.FC<{
  diff: string;
  maxHeightClass?: string;
  defaultMode?: 'unified' | 'split';
}> = ({ diff, maxHeightClass = 'max-h-72', defaultMode = 'unified' }) => {
  const [mode, setMode] = useState<'unified' | 'split'>(defaultMode);
  const lines = useMemo(() => diff.split('\n'), [diff]);
  const splitRows = useMemo(() => (mode === 'split' ? buildSplitRows(diff) : []), [diff, mode]);

  return (
    <div
      className="overflow-hidden rounded-xl"
      style={{
        backgroundColor: 'var(--hh-well)',
        border: '1px solid var(--hh-border)'
      }}
    >
      {/* Compact Unified / Split Mode Switch */}
      <div
        className="flex items-center justify-between px-2.5 py-1 text-[10.5px]"
        style={{
          borderBottom: '1px solid var(--hh-divider)',
          color: 'var(--hh-fg-subtle)'
        }}
      >
        <span>Diff 对比视图</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setMode('unified')}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium transition"
            style={{
              backgroundColor: mode === 'unified' ? 'var(--hh-accent-soft)' : 'transparent',
              color: mode === 'unified' ? 'var(--hh-accent)' : 'var(--hh-fg-muted)'
            }}
          >
            <Rows2 className="h-3 w-3" />
            合并
          </button>
          <button
            type="button"
            onClick={() => setMode('split')}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium transition"
            style={{
              backgroundColor: mode === 'split' ? 'var(--hh-accent-soft)' : 'transparent',
              color: mode === 'split' ? 'var(--hh-accent)' : 'var(--hh-fg-muted)'
            }}
          >
            <Columns2 className="h-3 w-3" />
            并排
          </button>
        </div>
      </div>

      {mode === 'unified' ? (
        <div className={`hh-code-font overflow-auto text-[12px] leading-[1.65] ${maxHeightClass}`}>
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
      ) : (
        <div className={`hh-code-font overflow-auto text-[11.5px] leading-[1.6] ${maxHeightClass}`}>
          <table className="w-full min-w-[540px] border-collapse table-fixed">
            <tbody>
              {splitRows.map((row, idx) => {
                if (row.leftKind === 'meta') {
                  return (
                    <tr
                      key={idx}
                      style={{
                        backgroundColor: row.leftText.startsWith('@@')
                          ? 'var(--hh-accent-soft)'
                          : 'var(--hh-muted)',
                        color: row.leftText.startsWith('@@')
                          ? 'var(--hh-accent)'
                          : 'var(--hh-fg-muted)'
                      }}
                    >
                      <td colSpan={4} className="whitespace-pre px-3 py-0.5 text-[11px] font-medium">
                        {row.leftText}
                      </td>
                    </tr>
                  );
                }
                return (
                  <tr key={idx}>
                    <td
                      className="tabular-nums w-9 select-none px-1.5 text-right text-[10.5px]"
                      style={{
                        backgroundColor:
                          row.leftKind === 'del' ? 'var(--hh-red-bg)' : 'transparent',
                        color: 'var(--hh-fg-subtle)',
                        borderRight: '1px solid var(--hh-divider)'
                      }}
                    >
                      {row.leftNum ?? ''}
                    </td>
                    <td
                      className="w-1/2 overflow-hidden whitespace-pre-wrap break-all px-2"
                      style={{
                        backgroundColor:
                          row.leftKind === 'del'
                            ? 'var(--hh-red-bg)'
                            : row.leftKind === 'empty'
                              ? 'var(--hh-muted)'
                              : 'transparent',
                        color: row.leftKind === 'del' ? 'var(--hh-red)' : 'var(--hh-fg-secondary)',
                        borderRight: '1px solid var(--hh-border)'
                      }}
                    >
                      {row.leftText || ' '}
                    </td>
                    <td
                      className="tabular-nums w-9 select-none px-1.5 text-right text-[10.5px]"
                      style={{
                        backgroundColor:
                          row.rightKind === 'add' ? 'var(--hh-green-bg)' : 'transparent',
                        color: 'var(--hh-fg-subtle)',
                        borderRight: '1px solid var(--hh-divider)'
                      }}
                    >
                      {row.rightNum ?? ''}
                    </td>
                    <td
                      className="w-1/2 overflow-hidden whitespace-pre-wrap break-all px-2"
                      style={{
                        backgroundColor:
                          row.rightKind === 'add'
                            ? 'var(--hh-green-bg)'
                            : row.rightKind === 'empty'
                              ? 'var(--hh-muted)'
                              : 'transparent',
                        color: row.rightKind === 'add' ? 'var(--hh-green)' : 'var(--hh-fg-secondary)'
                      }}
                    >
                      {row.rightText || ' '}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
