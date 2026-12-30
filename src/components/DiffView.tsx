import React, { useMemo, useState } from 'react';
import { Columns2, MessageSquarePlus, Rows2, Send } from 'lucide-react';
import { parseDiffHunks } from '../utils/diffHunks';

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

interface UnifiedRow {
  lineIndex: number;
  kind: 'hunk' | 'add' | 'del' | 'ctx';
  lineNum?: number;
  text: string;
}

function buildUnifiedRows(diff: string): UnifiedRow[] {
  const raw = diff.split('\n');
  const rows: UnifiedRow[] = [];
  let oldLine = 0;
  let newLine = 0;

  for (let i = 0; i < raw.length; i++) {
    const line = raw[i];
    if (
      line.startsWith('+++') ||
      line.startsWith('---') ||
      line.startsWith('diff ') ||
      line.startsWith('index ') ||
      line === '\\ No newline at end of file'
    ) {
      continue;
    }
    if (line.startsWith('@@')) {
      const m = /@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
      if (m) {
        oldLine = Number(m[1]);
        newLine = Number(m[2]);
      }
      rows.push({ lineIndex: i, kind: 'hunk', text: line });
      continue;
    }
    if (line.startsWith('+')) {
      rows.push({
        lineIndex: i,
        kind: 'add',
        lineNum: newLine > 0 ? newLine++ : undefined,
        text: line.slice(1)
      });
      continue;
    }
    if (line.startsWith('-')) {
      rows.push({
        lineIndex: i,
        kind: 'del',
        lineNum: oldLine > 0 ? oldLine++ : undefined,
        text: line.slice(1)
      });
      continue;
    }
    const content = line.startsWith(' ') ? line.slice(1) : line;
    if (oldLine > 0) oldLine++;
    const num = newLine > 0 ? newLine++ : undefined;
    rows.push({ lineIndex: i, kind: 'ctx', lineNum: num, text: content });
  }
  return rows;
}

export const DiffView: React.FC<{
  diff: string;
  filePath?: string;
  maxHeightClass?: string;
  defaultMode?: 'unified' | 'split';
  compact?: boolean;
  onCommentHunk?: (payload: {
    filePath?: string;
    header: string;
    patch: string;
    comment: string;
  }) => void;
}> = ({
  diff,
  filePath,
  maxHeightClass = 'max-h-72',
  defaultMode = 'unified',
  compact = false,
  onCommentHunk
}) => {
  const [mode, setMode] = useState<'unified' | 'split'>(defaultMode);
  const [commentingLine, setCommentingLine] = useState<number | null>(null);
  const [commentDraft, setCommentDraft] = useState('');
  const unifiedRows = useMemo(() => buildUnifiedRows(diff), [diff]);
  const hunkCount = useMemo(
    () => unifiedRows.filter((r) => r.kind === 'hunk').length,
    [unifiedRows]
  );
  const hunksByHeaderLine = useMemo(() => {
    const map = new Map<number, ReturnType<typeof parseDiffHunks>[number]>();
    for (const h of parseDiffHunks(diff)) map.set(h.headerLineIndex, h);
    return map;
  }, [diff]);
  const splitRows = useMemo(() => (mode === 'split' ? buildSplitRows(diff) : []), [diff, mode]);

  return (
    <div
      className={compact ? 'overflow-hidden' : 'overflow-hidden rounded-xl'}
      style={
        compact
          ? { backgroundColor: 'var(--hh-card)' }
          : {
              backgroundColor: 'var(--hh-well)',
              border: '1px solid var(--hh-border)'
            }
      }
    >
      {/* Compact Unified / Split Mode Switch (hidden in compact AGY-style card mode) */}
      {!compact && (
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
      )}

      {mode === 'unified' ? (
        <div className={`hh-code-font overflow-y-auto overflow-x-hidden py-1 text-[12px] leading-[1.6] ${maxHeightClass}`}>
          {unifiedRows.map((row, idx) => {
            const hunk = hunksByHeaderLine.get(row.lineIndex);
            if (row.kind === 'hunk') {
              // In compact mode, hide the initial @@ header if there's only one hunk and no comment is open
              const hideBanner = compact && hunkCount <= 1 && commentingLine !== row.lineIndex;
              if (hideBanner && !onCommentHunk) return null;
              return (
                <React.Fragment key={row.lineIndex}>
                  {!hideBanner ? (
                    <div
                      className="flex items-center justify-between gap-2 px-2.5 py-0.5 text-[11px]"
                      style={{
                        backgroundColor: 'var(--hh-well)',
                        color: 'var(--hh-fg-muted)',
                        borderTop: idx > 0 ? '1px solid var(--hh-divider)' : undefined,
                        borderBottom: '1px solid var(--hh-divider)'
                      }}
                    >
                      <span className="truncate">{row.text}</span>
                      {hunk && onCommentHunk && (
                        <button
                          type="button"
                          onClick={() => {
                            setCommentingLine(commentingLine === row.lineIndex ? null : row.lineIndex);
                            setCommentDraft('');
                          }}
                          className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 font-sans text-[10.5px] font-medium transition hover:opacity-90"
                          style={{
                            backgroundColor: 'var(--hh-card)',
                            color: 'var(--hh-accent)',
                            border: '1px solid var(--hh-border)'
                          }}
                        >
                          <MessageSquarePlus className="h-3 w-3" />
                          批注
                        </button>
                      )}
                    </div>
                  ) : null}
                  {hunk && onCommentHunk && commentingLine === row.lineIndex && (
                    <form
                      className="flex items-center gap-1.5 px-3 py-1.5"
                      style={{
                        backgroundColor: 'var(--hh-card)',
                        borderTop: '1px solid var(--hh-divider)',
                        borderBottom: '1px solid var(--hh-divider)'
                      }}
                      onSubmit={(e) => {
                        e.preventDefault();
                        const text = commentDraft.trim();
                        if (!text) return;
                        onCommentHunk({
                          filePath,
                          header: hunk.header,
                          patch: hunk.patch,
                          comment: text
                        });
                        setCommentingLine(null);
                        setCommentDraft('');
                      }}
                    >
                      <input
                        autoFocus
                        value={commentDraft}
                        onChange={(e) => setCommentDraft(e.target.value)}
                        placeholder="输入针对此代码块的修改意见，回车发送到对话输入框…"
                        className="flex-1 rounded-lg px-2.5 py-1 font-sans text-[12px] outline-none"
                        style={{
                          backgroundColor: 'var(--hh-well)',
                          border: '1px solid var(--hh-border)',
                          color: 'var(--hh-fg)'
                        }}
                      />
                      <button
                        type="submit"
                        className="hh-btn-primary inline-flex items-center gap-1 px-2.5 py-1 font-sans text-[11.5px]"
                      >
                        <Send className="h-3 w-3" />
                        发送
                      </button>
                    </form>
                  )}
                </React.Fragment>
              );
            }

            const bg =
              row.kind === 'add'
                ? 'var(--hh-green-bg)'
                : row.kind === 'del'
                  ? 'var(--hh-red-bg)'
                  : 'transparent';
            const gutterColor =
              row.kind === 'add'
                ? 'var(--hh-green)'
                : row.kind === 'del'
                  ? 'var(--hh-red)'
                  : 'var(--hh-fg-subtle)';

            return (
              <div
                key={row.lineIndex}
                className="flex items-start px-2"
                style={{ backgroundColor: bg }}
              >
                <span
                  className="tabular-nums w-8 shrink-0 select-none pr-2 text-right text-[11px] opacity-75"
                  style={{ color: gutterColor }}
                >
                  {row.lineNum ?? ''}
                </span>
                <span
                  className="min-w-0 flex-1 whitespace-pre-wrap break-words"
                  style={{ color: 'var(--hh-fg)' }}
                >
                  {row.text || ' '}
                </span>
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
