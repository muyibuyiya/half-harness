import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { parseDelimitedText, parseOdsBuffer, parseXlsxBuffer } from './spreadsheet';

export interface DocumentExtractResult {
  ok: boolean;
  format: 'pdf' | 'docx' | 'xlsx' | 'csv' | 'text';
  fileName: string;
  content: string;
  summary: string;
  pageCount?: number;
  sheets?: string[];
  error?: string;
}

const SUPPORTED_DOC_EXTS = new Set(['.pdf', '.docx', '.xlsx', '.xls', '.ods', '.csv', '.tsv']);
const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024; // 25 MB

export function isSupportedDocumentPath(filePath: string): boolean {
  return SUPPORTED_DOC_EXTS.has(path.extname(filePath).toLowerCase());
}

function escapeMdCell(val: unknown): string {
  return String(val ?? '')
    .replace(/\r?\n/g, ' ')
    .replace(/\|/g, '\\|')
    .trim()
    .slice(0, 240);
}

function rowsToMarkdownTable(rows: unknown[][], maxRows = 120): string {
  const nonEmpty = rows.filter((r) => Array.isArray(r) && r.some((c) => String(c ?? '').trim() !== ''));
  if (nonEmpty.length === 0) return '(empty sheet)';

  const capped = nonEmpty.slice(0, maxRows);
  const colCount = Math.min(
    30,
    capped.reduce((m, r) => Math.max(m, r.length), 0)
  );
  if (colCount === 0) return '(empty sheet)';

  const padRow = (r: unknown[]) => {
    const cells: string[] = [];
    for (let i = 0; i < colCount; i++) {
      cells.push(escapeMdCell(r[i]));
    }
    return `| ${cells.join(' | ')} |`;
  };

  const lines: string[] = [
    padRow(capped[0]),
    `| ${Array(colCount).fill('---').join(' | ')} |`
  ];
  for (let i = 1; i < capped.length; i++) {
    lines.push(padRow(capped[i]));
  }
  if (nonEmpty.length > maxRows) {
    lines.push(`\n... [${nonEmpty.length - maxRows} additional rows truncated]`);
  }
  return lines.join('\n');
}

/**
 * Extracts structured, LLM-ready text or Markdown tables from PDF, DOCX, XLSX/XLS/ODS, and CSV/TSV files.
 * Zero native binaries required — pure JS parsing.
 */
export async function extractDocumentText(
  filePath: string,
  opts?: { maxChars?: number; sheet?: string }
): Promise<DocumentExtractResult> {
  const fileName = path.basename(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const maxChars = Math.min(80_000, Math.max(1_000, opts?.maxChars ?? 24_000));

  if (!existsSync(filePath)) {
    return {
      ok: false,
      format: 'text',
      fileName,
      content: '',
      summary: `文件不存在: ${fileName}`,
      error: `File not found: ${filePath}`
    };
  }

  const st = statSync(filePath);
  if (!st.isFile()) {
    return {
      ok: false,
      format: 'text',
      fileName,
      content: '',
      summary: `路径不是文件: ${fileName}`,
      error: `Path is a directory, not a file: ${filePath}`
    };
  }
  if (st.size > MAX_DOCUMENT_BYTES) {
    return {
      ok: false,
      format: 'text',
      fileName,
      content: '',
      summary: `文件过大 (${Math.round(st.size / 1024 / 1024)} MB)`,
      error: `Document exceeds 25 MB limit (${fileName})`
    };
  }

  const truncate = (s: string) =>
    s.length <= maxChars ? s : `${s.slice(0, maxChars)}\n\n... [truncated ${s.length - maxChars} chars]`;

  try {
    // 1. PDF via unpdf
    if (ext === '.pdf') {
      const { extractText, getDocumentProxy } = await import('unpdf');
      const data = new Uint8Array(readFileSync(filePath));
      const pdf = await getDocumentProxy(data);
      const { totalPages, text } = await extractText(pdf, { mergePages: false });
      const pages = Array.isArray(text) ? text : [String(text ?? '')];
      const formatted = pages
        .map((p, idx) => `## Page ${idx + 1}\n${String(p ?? '').trim()}`)
        .join('\n\n');
      return {
        ok: true,
        format: 'pdf',
        fileName,
        pageCount: totalPages,
        summary: `PDF 文档 · ${totalPages} 页`,
        content: truncate(formatted || '(PDF 中未提取到可选中文本，可能是纯扫描图片 PDF)')
      };
    }

    // 2. DOCX via mammoth
    if (ext === '.docx') {
      const mammoth = await import('mammoth');
      const res = await mammoth.extractRawText({ path: filePath });
      const text = (res.value ?? '').trim();
      return {
        ok: true,
        format: 'docx',
        fileName,
        summary: `Word 文档 · ${text.length} 字符`,
        content: truncate(text || '(空文档)')
      };
    }

    // 3. Spreadsheets & CSV/TSV via zero-dependency built-in parser (immune to xlsx prototype pollution & ReDoS)
    if (ext === '.xls') {
      return {
        ok: false,
        format: 'xlsx',
        fileName,
        content: '',
        summary: `暂不支持旧版二进制 .xls 格式: ${fileName}`,
        error:
          'Legacy binary .xls (Excel 97-2003) is disabled for security; please save the file as .xlsx or .csv and retry.'
      };
    }

    if (ext === '.xlsx' || ext === '.ods' || ext === '.csv' || ext === '.tsv') {
      const wb =
        ext === '.xlsx'
          ? parseXlsxBuffer(readFileSync(filePath))
          : ext === '.ods'
            ? parseOdsBuffer(readFileSync(filePath))
            : parseDelimitedText(readFileSync(filePath, 'utf8'), ext === '.tsv' ? '\t' : ',');

      const sheetNames = wb.sheets.map((s) => s.name);
      const selected =
        opts?.sheet && sheetNames.includes(opts.sheet)
          ? wb.sheets.filter((s) => s.name === opts.sheet)
          : wb.sheets.slice(0, 6);

      const blocks: string[] = [];
      for (const sheet of selected) {
        blocks.push(
          `## Sheet: ${sheet.name} (${sheet.totalRows} rows)\n${rowsToMarkdownTable(sheet.rows)}`
        );
      }
      if (sheetNames.length > selected.length && !opts?.sheet) {
        blocks.push(
          `\n_Additional sheets omitted: ${sheetNames.slice(selected.length).join(', ')}. Pass \`sheet\` to inspect them._`
        );
      }

      return {
        ok: true,
        format: ext === '.csv' || ext === '.tsv' ? 'csv' : 'xlsx',
        fileName,
        sheets: sheetNames,
        summary: `表格文档 · ${sheetNames.length} 个工作表 (${sheetNames.join(', ')})`,
        content: truncate(blocks.join('\n\n') || '(空表格)')
      };
    }

    // 4. Plain text fallback
    const raw = readFileSync(filePath, 'utf8');
    return {
      ok: true,
      format: 'text',
      fileName,
      summary: `文本文件 · ${raw.length} 字符`,
      content: truncate(raw)
    };
  } catch (err) {
    return {
      ok: false,
      format: ext === '.pdf' ? 'pdf' : ext === '.docx' ? 'docx' : 'xlsx',
      fileName,
      content: '',
      summary: `解析失败: ${fileName}`,
      error: err instanceof Error ? err.message : String(err)
    };
  }
}
