import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { extractDocumentText, isSupportedDocumentPath } from '../electron/core/documents';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
});

describe('Document Parser — XLSX & CSV Extraction', () => {
  it('recognizes supported document extensions cleanly', () => {
    expect(isSupportedDocumentPath('report.pdf')).toBe(true);
    expect(isSupportedDocumentPath('spec.DOCX')).toBe(true);
    expect(isSupportedDocumentPath('budget.xlsx')).toBe(true);
    expect(isSupportedDocumentPath('data.csv')).toBe(true);
    expect(isSupportedDocumentPath('main.ts')).toBe(false);
  });

  it('extracts multi-sheet XLSX workbook into clean Markdown tables', async () => {
    const dir = makeTempDir('hh-doc-xlsx-');
    const xlsxPath = path.join(dir, 'metrics.xlsx');

    const wb = XLSX.utils.book_new();
    const ws1 = XLSX.utils.aoa_to_sheet([
      ['Model', 'TPS', 'CacheHit'],
      ['claude-opus-5', 92, '85%'],
      ['deepseek-v4.1', 120, '78%']
    ]);
    XLSX.utils.book_append_sheet(wb, ws1, 'Benchmarks');
    XLSX.writeFile(wb, xlsxPath);

    const res = await extractDocumentText(xlsxPath);
    expect(res.ok).toBe(true);
    expect(res.format).toBe('xlsx');
    expect(res.sheets).toEqual(['Benchmarks']);
    expect(res.content).toContain('## Sheet: Benchmarks');
    expect(res.content).toContain('| Model | TPS | CacheHit |');
    expect(res.content).toContain('| deepseek-v4.1 | 120 | 78% |');
  });

  it('extracts CSV file into Markdown table', async () => {
    const dir = makeTempDir('hh-doc-csv-');
    const csvPath = path.join(dir, 'items.csv');
    writeFileSync(csvPath, 'Name,Score\nAlpha,99\nBeta,87\n', 'utf8');

    const res = await extractDocumentText(csvPath);
    expect(res.ok).toBe(true);
    expect(res.format).toBe('csv');
    expect(res.content).toContain('| Name | Score |');
    expect(res.content).toContain('| Alpha | 99 |');
  });
});
