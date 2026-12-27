export interface DiffHunk {
  index: number;
  headerLineIndex: number;
  header: string;
  lines: string[];
  patch: string;
  oldStart: number;
  newStart: number;
}

/**
 * Splits a unified diff string into individual @@ ... @@ hunks with line offsets.
 */
export function parseDiffHunks(diff: string): DiffHunk[] {
  const allLines = diff.split('\n');
  const hunks: DiffHunk[] = [];
  let current: DiffHunk | null = null;

  for (let i = 0; i < allLines.length; i++) {
    const line = allLines[i];
    if (line.startsWith('@@')) {
      if (current) {
        current.patch = current.lines.join('\n');
        hunks.push(current);
      }
      const m = /@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
      current = {
        index: hunks.length,
        headerLineIndex: i,
        header: line,
        lines: [line],
        patch: '',
        oldStart: m ? Number(m[1]) : 1,
        newStart: m ? Number(m[2]) : 1
      };
    } else if (current) {
      if (line.startsWith('diff ') || line.startsWith('--- ') || line.startsWith('+++ ')) {
        current.patch = current.lines.join('\n');
        hunks.push(current);
        current = null;
      } else {
        current.lines.push(line);
      }
    }
  }

  if (current) {
    current.patch = current.lines.join('\n');
    hunks.push(current);
  }
  return hunks;
}
