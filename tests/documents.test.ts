import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { extractDocumentText, isSupportedDocumentPath } from '../electron/core/documents';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

/**
 * Minimal standard ZIP builder for unit tests (Deflate method 8 + Central Directory).
 */
function buildZip(files: Record<string, string | Buffer>): Buffer {
  const localParts: Buffer[] = [];
  const cdParts: Buffer[] = [];
  let offset = 0;

  for (const [name, content] of Object.entries(files)) {
    const nameBuf = Buffer.from(name, 'utf8');
    const raw = typeof content === 'string' ? Buffer.from(content, 'utf8') : content;
    const compressed = deflateRawSync(raw);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(8, 10);
    cd.writeUInt32LE(compressed.length, 20);
    cd.writeUInt32LE(raw.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);

    localParts.push(local, nameBuf, compressed);
    cdParts.push(cd, nameBuf);
    offset += local.length + nameBuf.length + compressed.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(Object.keys(files).length, 8);
  eocd.writeUInt16LE(Object.keys(files).length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

function buildMinimalXlsx(sheetName: string): Buffer {
  return buildZip({
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8"?>
      <workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
        <sheets><sheet name="${sheetName}" sheetId="1" r:id="rId1"/></sheets>
      </workbook>`,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8"?>
      <Relationships>
        <Relationship Id="rId1" Target="worksheets/sheet1.xml"/>
      </Relationships>`,
    'xl/sharedStrings.xml': `<?xml version="1.0" encoding="UTF-8"?>
      <sst count="5" uniqueCount="5">
        <si><t>Model</t></si>
        <si><t>TPS</t></si>
        <si><t>CacheHit</t></si>
        <si><r><t>claude-</t></r><r><t>opus-5</t></r></si>
        <si><t>deepseek-v4.1 &amp; fast</t></si>
      </sst>`,
    'xl/worksheets/sheet1.xml': `<?xml version="1.0" encoding="UTF-8"?>
      <worksheet><sheetData>
        <row r="1">
          <c r="A1" t="s"><v>0</v></c>
          <c r="B1" t="s"><v>1</v></c>
          <c r="C1" t="s"><v>2</v></c>
        </row>
        <row r="2">
          <c r="A2" t="s"><v>3</v></c>
          <c r="B2"><v>92</v></c>
          <c r="C2" t="inlineStr"><is><t>85%</t></is></c>
        </row>
        <row r="3">
          <c r="A3" t="s"><v>4</v></c>
          <c r="B3"><v>120</v></c>
          <c r="C3" t="b"><v>1</v></c>
        </row>
      </sheetData></worksheet>`
  });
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

describe('Document Parser — Zero-Dependency XLSX, ODS & CSV Extraction', () => {
  it('recognizes supported document extensions cleanly', () => {
    expect(isSupportedDocumentPath('report.pdf')).toBe(true);
    expect(isSupportedDocumentPath('spec.DOCX')).toBe(true);
    expect(isSupportedDocumentPath('budget.xlsx')).toBe(true);
    expect(isSupportedDocumentPath('ledger.ods')).toBe(true);
    expect(isSupportedDocumentPath('data.csv')).toBe(true);
    expect(isSupportedDocumentPath('main.ts')).toBe(false);
  });

  it('extracts XLSX workbook with shared strings, rich text, inlineStr, and booleans', async () => {
    const dir = makeTempDir('hh-doc-xlsx-');
    const xlsxPath = path.join(dir, 'metrics.xlsx');
    writeFileSync(xlsxPath, buildMinimalXlsx('Benchmarks'));

    const res = await extractDocumentText(xlsxPath);
    expect(res.ok).toBe(true);
    expect(res.format).toBe('xlsx');
    expect(res.sheets).toEqual(['Benchmarks']);
    expect(res.content).toContain('## Sheet: Benchmarks');
    expect(res.content).toContain('| Model | TPS | CacheHit |');
    expect(res.content).toContain('| claude-opus-5 | 92 | 85% |');
    expect(res.content).toContain('| deepseek-v4.1 & fast | 120 | TRUE |');
  });

  it('prevents prototype pollution from hostile sheet names', async () => {
    const dir = makeTempDir('hh-doc-proto-');
    const xlsxPath = path.join(dir, 'hostile.xlsx');
    writeFileSync(xlsxPath, buildMinimalXlsx('__proto__'));

    const res = await extractDocumentText(xlsxPath);
    expect(res.ok).toBe(true);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(res.sheets).toEqual(['__proto__']);
  });

  it('extracts ODS workbook into Markdown table', async () => {
    const dir = makeTempDir('hh-doc-ods-');
    const odsPath = path.join(dir, 'plan.ods');
    writeFileSync(
      odsPath,
      buildZip({
        'content.xml': `<?xml version="1.0" encoding="UTF-8"?>
          <office:document-content>
            <office:body><office:spreadsheet>
              <table:table table:name="Summary">
                <table:table-row>
                  <table:table-cell><text:p>Item</text:p></table:table-cell>
                  <table:table-cell><text:p>Status</text:p></table:table-cell>
                </table:table-row>
                <table:table-row>
                  <table:table-cell><text:p>Audit</text:p></table:table-cell>
                  <table:table-cell><text:p>Clean</text:p></table:table-cell>
                </table:table-row>
              </table:table>
            </office:spreadsheet></office:body>
          </office:document-content>`
      })
    );

    const res = await extractDocumentText(odsPath);
    expect(res.ok).toBe(true);
    expect(res.format).toBe('xlsx');
    expect(res.sheets).toEqual(['Summary']);
    expect(res.content).toContain('| Item | Status |');
    expect(res.content).toContain('| Audit | Clean |');
  });

  it('extracts RFC-4180 CSV with quoted commas and escapes', async () => {
    const dir = makeTempDir('hh-doc-csv-');
    const csvPath = path.join(dir, 'items.csv');
    writeFileSync(csvPath, '\uFEFFName,Note,Score\r\n"Alpha, Inc.","Say ""Hi""",99\r\nBeta,Plain,87\r\n', 'utf8');

    const res = await extractDocumentText(csvPath);
    expect(res.ok).toBe(true);
    expect(res.format).toBe('csv');
    expect(res.content).toContain('| Name | Note | Score |');
    expect(res.content).toContain('| Alpha, Inc. | Say "Hi" | 99 |');
    expect(res.content).toContain('| Beta | Plain | 87 |');
  });

  it('rejects legacy binary .xls with a clear security notice', async () => {
    const dir = makeTempDir('hh-doc-xls-');
    const xlsPath = path.join(dir, 'old.xls');
    writeFileSync(xlsPath, Buffer.from([0xd0, 0xcf, 0x11, 0xe0]));

    const res = await extractDocumentText(xlsPath);
    expect(res.ok).toBe(false);
    expect(res.error).toContain('.xlsx');
  });
});
