/**
 * Lightweight unified diff generator for file write/edit previews.
 * Produces readable +/- hunks without external dependencies.
 */
export function buildUnifiedDiff(
  filePath: string,
  beforeText: string,
  afterText: string,
  contextLines = 3
): string {
  const a = beforeText === '' ? [] : beforeText.replace(/\r\n/g, '\n').split('\n');
  const b = afterText === '' ? [] : afterText.replace(/\r\n/g, '\n').split('\n');

  // Guard huge files from O(N*M) LCS blowup
  if (a.length * b.length > 400_000) {
    return [
      `--- a/${filePath}`,
      `+++ b/${filePath}`,
      `@@ -1,${a.length} +1,${b.length} @@`,
      `[File too large for full inline diff: ${a.length} lines -> ${b.length} lines]`
    ].join('\n');
  }

  const m = a.length;
  const n = b.length;
  const dp: Int32Array[] = Array.from({ length: m + 1 }, () => new Int32Array(n + 1));

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  type Op = { kind: ' ' | '-' | '+'; line: string; aLine: number; bLine: number };
  const ops: Op[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      ops.push({ kind: ' ', line: a[i], aLine: i + 1, bLine: j + 1 });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      ops.push({ kind: '-', line: a[i], aLine: i + 1, bLine: j + 1 });
      i++;
    } else {
      ops.push({ kind: '+', line: b[j], aLine: i + 1, bLine: j + 1 });
      j++;
    }
  }
  while (i < m) {
    ops.push({ kind: '-', line: a[i], aLine: i + 1, bLine: j + 1 });
    i++;
  }
  while (j < n) {
    ops.push({ kind: '+', line: b[j], aLine: i + 1, bLine: j + 1 });
    j++;
  }

  const changedIndices: number[] = [];
  ops.forEach((op, idx) => {
    if (op.kind !== ' ') changedIndices.push(idx);
  });

  if (changedIndices.length === 0) {
    return `--- a/${filePath}\n+++ b/${filePath}\n(No changes)`;
  }

  const lines: string[] = [`--- a/${filePath}`, `+++ b/${filePath}`];
  let idxPtr = 0;
  while (idxPtr < changedIndices.length) {
    const start = Math.max(0, changedIndices[idxPtr] - contextLines);
    let end = Math.min(ops.length - 1, changedIndices[idxPtr] + contextLines);
    while (
      idxPtr + 1 < changedIndices.length &&
      changedIndices[idxPtr + 1] - contextLines <= end + 1
    ) {
      idxPtr++;
      end = Math.min(ops.length - 1, changedIndices[idxPtr] + contextLines);
    }

    const slice = ops.slice(start, end + 1);
    const aStart = slice[0]?.aLine ?? 1;
    const bStart = slice[0]?.bLine ?? 1;
    const aCount = slice.filter((o) => o.kind !== '+').length;
    const bCount = slice.filter((o) => o.kind !== '-').length;
    lines.push(`@@ -${aStart},${aCount} +${bStart},${bCount} @@`);
    for (const op of slice) {
      lines.push(`${op.kind}${op.line}`);
    }
    idxPtr++;
  }

  return lines.join('\n');
}
