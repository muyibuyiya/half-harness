import { inflateRawSync } from 'node:zlib';

export interface ParsedSheet {
  name: string;
  rows: string[][];
  totalRows: number;
}

export interface ParsedWorkbook {
  sheets: ParsedSheet[];
}

const MAX_ZIP_ENTRIES = 1000;
const MAX_ENTRY_UNCOMPRESSED_BYTES = 20 * 1024 * 1024; // 20 MiB per XML entry
const MAX_TOTAL_UNCOMPRESSED_BYTES = 50 * 1024 * 1024; // 50 MiB total
const MAX_PARSE_ROWS = 2000;
const MAX_PARSE_COLS = 64;

const EOCD_SIG = 0x06054b50;
const CD_SIG = 0x02014b50;
const LOCAL_SIG = 0x04034b50;

function normalizeZipPath(raw: string): string | null {
  const cleaned = raw.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('\0')) return null;
  const parts = cleaned.split('/');
  if (parts.some((p) => p === '..')) return null;
  return cleaned;
}

/**
 * Minimal, dependency-free ZIP reader backed by Node's built-in `zlib.inflateRawSync`.
 * Uses the Central Directory for exact compressed sizes and enforces strict ZIP-bomb caps.
 */
export function readZipEntries(buf: Buffer): Map<string, Buffer> {
  if (buf.length < 22) {
    throw new Error('Invalid ZIP archive (file too small).');
  }

  // Locate End of Central Directory (EOCD)
  const minPos = Math.max(0, buf.length - 65557);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= minPos; i--) {
    if (buf.readUInt32LE(i) === EOCD_SIG) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Invalid ZIP archive (missing central directory).');
  }

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdSize = buf.readUInt32LE(eocdOffset + 12);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);

  if (totalEntries > MAX_ZIP_ENTRIES) {
    throw new Error(`Archive contains too many entries (${totalEntries} > ${MAX_ZIP_ENTRIES}).`);
  }
  if (cdOffset + cdSize > buf.length) {
    throw new Error('Corrupt ZIP archive (central directory out of bounds).');
  }

  const entries = new Map<string, Buffer>();
  let offset = cdOffset;
  let totalUncompressed = 0;

  for (let i = 0; i < totalEntries; i++) {
    if (offset + 46 > buf.length || buf.readUInt32LE(offset) !== CD_SIG) {
      throw new Error('Corrupt ZIP central directory entry.');
    }

    const method = buf.readUInt16LE(offset + 10);
    const compressedSize = buf.readUInt32LE(offset + 20);
    const uncompressedSize = buf.readUInt32LE(offset + 24);
    const nameLen = buf.readUInt16LE(offset + 28);
    const extraLen = buf.readUInt16LE(offset + 30);
    const commentLen = buf.readUInt16LE(offset + 32);
    const localHeaderOffset = buf.readUInt32LE(offset + 42);

    const nameEnd = offset + 46 + nameLen;
    if (nameEnd > buf.length) {
      throw new Error('Corrupt ZIP entry filename.');
    }
    const rawName = buf.subarray(offset + 46, nameEnd).toString('utf8');
    offset = nameEnd + extraLen + commentLen;

    if (rawName.endsWith('/')) continue;
    const safePath = normalizeZipPath(rawName);
    if (!safePath) continue;

    // Only decompress relevant XML / relationship files to save time & memory
    const lower = safePath.toLowerCase();
    if (!lower.endsWith('.xml') && !lower.endsWith('.rels')) continue;

    if (uncompressedSize > MAX_ENTRY_UNCOMPRESSED_BYTES) {
      throw new Error(`Spreadsheet entry exceeds size limit (${safePath}).`);
    }
    if (localHeaderOffset + 30 > buf.length || buf.readUInt32LE(localHeaderOffset) !== LOCAL_SIG) {
      throw new Error(`Corrupt ZIP local file header (${safePath}).`);
    }

    const localNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buf.length) {
      throw new Error(`Corrupt ZIP data range (${safePath}).`);
    }

    const compressed = buf.subarray(dataStart, dataEnd);
    let output: Buffer;
    if (method === 0) {
      output = Buffer.from(compressed);
    } else if (method === 8) {
      output = inflateRawSync(compressed, { maxOutputLength: MAX_ENTRY_UNCOMPRESSED_BYTES });
    } else {
      throw new Error(`Unsupported ZIP compression method (${method}) in ${safePath}.`);
    }

    totalUncompressed += output.length;
    if (totalUncompressed > MAX_TOTAL_UNCOMPRESSED_BYTES) {
      throw new Error('Spreadsheet decompressed content exceeds 50 MiB safety limit.');
    }
    entries.set(safePath, output);
  }

  return entries;
}

function decodeXmlEntities(text: string): string {
  if (!text.includes('&')) return text;
  return text.replace(/&(?:#x([0-9a-fA-F]{1,6})|#([0-9]{1,7})|(amp|lt|gt|quot|apos));/g, (m, hex, dec, named) => {
    if (hex) {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    if (dec) {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    switch (named) {
      case 'amp':
        return '&';
      case 'lt':
        return '<';
      case 'gt':
        return '>';
      case 'quot':
        return '"';
      case 'apos':
        return "'";
      default:
        return m;
    }
  });
}

function parseXmlAttrs(attrSource: string): Map<string, string> {
  const attrs = new Map<string, string>();
  let i = 0;
  const len = attrSource.length;

  while (i < len) {
    while (i < len && attrSource.charCodeAt(i) <= 32) i++;
    const nameStart = i;
    while (i < len) {
      const c = attrSource.charCodeAt(i);
      if (c <= 32 || c === 61 /* = */ || c === 47 /* / */ || c === 62 /* > */) break;
      i++;
    }
    if (i === nameStart) {
      i++;
      continue;
    }
    const name = attrSource.slice(nameStart, i);
    while (i < len && attrSource.charCodeAt(i) <= 32) i++;
    if (i >= len || attrSource.charCodeAt(i) !== 61 /* = */) continue;
    i++; // skip '='
    while (i < len && attrSource.charCodeAt(i) <= 32) i++;
    if (i >= len) break;

    const quote = attrSource.charCodeAt(i);
    if (quote !== 34 /* " */ && quote !== 39 /* ' */) continue;
    i++;
    const valStart = i;
    const valEnd = attrSource.indexOf(String.fromCharCode(quote), valStart);
    if (valEnd === -1) break;
    attrs.set(name, decodeXmlEntities(attrSource.slice(valStart, valEnd)));
    i = valEnd + 1;
  }

  return attrs;
}

interface XmlBlock {
  attrsRaw: string;
  inner: string;
}

/**
 * Linear-time XML element scanner (no nested quantifiers, immune to ReDoS).
 * Matches `<tagName ...>...</tagName>` and self-closing `<tagName .../>`.
 */
function scanElements(xml: string, tagName: string): XmlBlock[] {
  const results: XmlBlock[] = [];
  const openToken = `<${tagName}`;
  const closeToken = `</${tagName}>`;
  const openLen = openToken.length;
  const closeLen = closeToken.length;
  let pos = 0;

  while (pos < xml.length) {
    const start = xml.indexOf(openToken, pos);
    if (start === -1) break;

    const nextCh = xml.charCodeAt(start + openLen);
    // Ensure tag name boundary (whitespace, '>', or '/')
    if (nextCh !== 62 && nextCh !== 47 && nextCh > 32) {
      pos = start + openLen;
      continue;
    }

    // Find end of opening tag, skipping quoted attribute values
    let i = start + openLen;
    let inQuote = 0;
    while (i < xml.length) {
      const c = xml.charCodeAt(i);
      if (inQuote) {
        if (c === inQuote) inQuote = 0;
      } else if (c === 34 || c === 39) {
        inQuote = c;
      } else if (c === 62 /* > */) {
        break;
      }
      i++;
    }
    if (i >= xml.length) break;

    const isSelfClosing = xml.charCodeAt(i - 1) === 47; // '/'
    const attrsRaw = xml.slice(start + openLen, isSelfClosing ? i - 1 : i);
    if (isSelfClosing) {
      results.push({ attrsRaw, inner: '' });
      pos = i + 1;
      continue;
    }

    const closePos = xml.indexOf(closeToken, i + 1);
    if (closePos === -1) break;
    results.push({ attrsRaw, inner: xml.slice(i + 1, closePos) });
    pos = closePos + closeLen;
  }

  return results;
}

function extractConcatenatedText(xmlFragment: string, textTag: string): string {
  const blocks = scanElements(xmlFragment, textTag);
  if (blocks.length === 0) return '';
  return blocks.map((b) => decodeXmlEntities(b.inner)).join('');
}

function columnLettersToIndex(cellRef: string): number {
  let idx = 0;
  let hasLetters = false;
  for (let i = 0; i < cellRef.length; i++) {
    const c = cellRef.charCodeAt(i);
    if (c >= 65 && c <= 90) {
      idx = idx * 26 + (c - 64);
      hasLetters = true;
    } else if (c >= 97 && c <= 122) {
      idx = idx * 26 + (c - 96);
      hasLetters = true;
    } else {
      break;
    }
  }
  return hasLetters ? idx - 1 : -1;
}

function getEntryCaseInsensitive(entries: Map<string, Buffer>, target: string): Buffer | undefined {
  const exact = entries.get(target);
  if (exact) return exact;
  const lower = target.toLowerCase();
  for (const [k, v] of entries.entries()) {
    if (k.toLowerCase() === lower) return v;
  }
  return undefined;
}

function resolveWorkbookTarget(target: string): string {
  const clean = target.replace(/\\/g, '/');
  if (clean.startsWith('/')) return clean.slice(1);
  if (clean.toLowerCase().startsWith('xl/')) return clean;
  return `xl/${clean.replace(/^\.\//, '')}`;
}

export function parseXlsxBuffer(buf: Buffer): ParsedWorkbook {
  const entries = readZipEntries(buf);

  // 1. Shared strings table (optional)
  const sharedStrings: string[] = [];
  const ssBuf = getEntryCaseInsensitive(entries, 'xl/sharedStrings.xml');
  if (ssBuf) {
    const ssXml = ssBuf.toString('utf8');
    for (const si of scanElements(ssXml, 'si')) {
      sharedStrings.push(extractConcatenatedText(si.inner, 't'));
    }
  }

  // 2. Workbook relationships (r:id -> worksheet path)
  const relMap = new Map<string, string>();
  const relsBuf = getEntryCaseInsensitive(entries, 'xl/_rels/workbook.xml.rels');
  if (relsBuf) {
    const relsXml = relsBuf.toString('utf8');
    for (const rel of scanElements(relsXml, 'Relationship')) {
      const attrs = parseXmlAttrs(rel.attrsRaw);
      const id = attrs.get('Id');
      const target = attrs.get('Target');
      if (id && target) {
        relMap.set(id, resolveWorkbookTarget(target));
      }
    }
  }

  // 3. Sheet list in workbook order
  const sheetTargets: Array<{ name: string; path: string }> = [];
  const wbBuf = getEntryCaseInsensitive(entries, 'xl/workbook.xml');
  if (wbBuf) {
    const wbXml = wbBuf.toString('utf8');
    for (const sh of scanElements(wbXml, 'sheet')) {
      const attrs = parseXmlAttrs(sh.attrsRaw);
      const name = attrs.get('name') || `Sheet${sheetTargets.length + 1}`;
      const rId = attrs.get('r:id') || attrs.get('id');
      const mapped = rId ? relMap.get(rId) : undefined;
      if (mapped) {
        sheetTargets.push({ name, path: mapped });
      }
    }
  }

  // Fallback: discover worksheet XMLs directly if workbook.xml didn't map them
  if (sheetTargets.length === 0) {
    const wsPaths = Array.from(entries.keys())
      .filter((k) => /^xl\/worksheets\/[^/]+\.xml$/i.test(k))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    wsPaths.forEach((p, idx) => sheetTargets.push({ name: `Sheet${idx + 1}`, path: p }));
  }

  // 4. Parse each worksheet
  const sheets: ParsedSheet[] = [];
  for (const target of sheetTargets) {
    const wsBuf = getEntryCaseInsensitive(entries, target.path);
    if (!wsBuf) continue;
    const wsXml = wsBuf.toString('utf8');
    const rowBlocks = scanElements(wsXml, 'row');
    const rows: string[][] = [];
    let totalRows = 0;

    for (const rowBlock of rowBlocks) {
      totalRows++;
      if (rows.length >= MAX_PARSE_ROWS) continue;

      const cells = scanElements(rowBlock.inner, 'c');
      const rowValues: string[] = [];
      let fallbackCol = 0;

      for (const cell of cells) {
        const attrs = parseXmlAttrs(cell.attrsRaw);
        const ref = attrs.get('r') || '';
        const type = attrs.get('t') || '';
        let colIdx = ref ? columnLettersToIndex(ref) : -1;
        if (colIdx < 0) colIdx = fallbackCol;
        fallbackCol = colIdx + 1;
        if (colIdx >= MAX_PARSE_COLS) continue;

        let value = '';
        if (type === 'inlineStr') {
          value = extractConcatenatedText(cell.inner, 't');
        } else {
          const vBlocks = scanElements(cell.inner, 'v');
          const rawVal = vBlocks.length > 0 ? decodeXmlEntities(vBlocks[0].inner) : '';
          if (type === 's') {
            const idx = Number.parseInt(rawVal, 10);
            value = Number.isFinite(idx) && idx >= 0 && idx < sharedStrings.length ? sharedStrings[idx] : '';
          } else if (type === 'b') {
            value = rawVal === '1' || rawVal.toLowerCase() === 'true' ? 'TRUE' : rawVal ? 'FALSE' : '';
          } else {
            value = rawVal;
          }
        }

        while (rowValues.length <= colIdx) rowValues.push('');
        rowValues[colIdx] = value;
      }

      if (rowValues.some((c) => c.trim() !== '')) {
        rows.push(rowValues);
      }
    }

    sheets.push({ name: target.name, rows, totalRows });
  }

  return { sheets };
}

export function parseOdsBuffer(buf: Buffer): ParsedWorkbook {
  const entries = readZipEntries(buf);
  const contentBuf = getEntryCaseInsensitive(entries, 'content.xml');
  if (!contentBuf) {
    throw new Error('Invalid ODS spreadsheet (missing content.xml).');
  }
  const xml = contentBuf.toString('utf8');
  const tables = scanElements(xml, 'table:table');
  const sheets: ParsedSheet[] = [];

  for (let tIdx = 0; tIdx < tables.length; tIdx++) {
    const table = tables[tIdx];
    const attrs = parseXmlAttrs(table.attrsRaw);
    const name = attrs.get('table:name') || `Sheet${tIdx + 1}`;
    const rowBlocks = scanElements(table.inner, 'table:table-row');
    const rows: string[][] = [];
    let totalRows = 0;

    for (const rowBlock of rowBlocks) {
      totalRows++;
      if (rows.length >= MAX_PARSE_ROWS) continue;

      const cellBlocks = scanElements(rowBlock.inner, 'table:table-cell');
      const rowValues: string[] = [];

      for (const cell of cellBlocks) {
        if (rowValues.length >= MAX_PARSE_COLS) break;
        const cAttrs = parseXmlAttrs(cell.attrsRaw);
        const repeatedRaw = Number.parseInt(cAttrs.get('table:number-columns-repeated') || '1', 10);
        const repeated = Number.isFinite(repeatedRaw) && repeatedRaw > 0 ? Math.min(repeatedRaw, MAX_PARSE_COLS - rowValues.length) : 1;

        const paragraphs = scanElements(cell.inner, 'text:p');
        const text =
          paragraphs.length > 0
            ? paragraphs
                .map((p) => decodeXmlEntities(p.inner.replace(/<[^>]+>/g, '')))
                .join(' ')
            : cAttrs.get('office:value') || '';

        // Avoid trailing blank padding caused by ODS default column repeats (e.g. 1024 empty cells)
        if (!text && repeated > 16) break;

        for (let r = 0; r < repeated && rowValues.length < MAX_PARSE_COLS; r++) {
          rowValues.push(text);
        }
      }

      while (rowValues.length > 0 && rowValues[rowValues.length - 1] === '') {
        rowValues.pop();
      }
      if (rowValues.some((c) => c.trim() !== '')) {
        rows.push(rowValues);
      }
    }

    sheets.push({ name, rows, totalRows });
  }

  return { sheets };
}

/**
 * RFC-4180 compliant CSV / TSV parser (pure JS, linear-time, handles quoted newlines & escaped quotes).
 */
export function parseDelimitedText(raw: string, delimiter: ',' | '\t'): ParsedWorkbook {
  const input = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let totalRows = 0;

  const pushRow = () => {
    row.push(field);
    field = '';
    if (row.some((c) => c.trim() !== '')) {
      totalRows++;
      if (rows.length < MAX_PARSE_ROWS) {
        rows.push(row.slice(0, MAX_PARSE_COLS));
      }
    }
    row = [];
  };

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"' && field.length === 0) {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (input[i + 1] === '\n') i++;
      pushRow();
    } else if (ch === '\n') {
      pushRow();
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    pushRow();
  }

  return {
    sheets: [{ name: delimiter === '\t' ? 'TSV' : 'CSV', rows, totalRows }]
  };
}
