import React from 'react';
import { FileCode2, FileImage, FileSpreadsheet, FileText } from 'lucide-react';

export function splitDisplayPath(rawPath: string): {
  baseName: string;
  dirPath: string;
  ext: string;
} {
  const cleaned = rawPath.trim().replace(/[\\/]+$/, '');
  const idx = Math.max(cleaned.lastIndexOf('/'), cleaned.lastIndexOf('\\'));
  const baseName = idx >= 0 ? cleaned.slice(idx + 1) : cleaned;
  const dirPath = idx >= 0 ? cleaned.slice(0, idx) : '';
  const dot = baseName.lastIndexOf('.');
  const ext = dot >= 0 ? baseName.slice(dot + 1).toLowerCase() : '';
  return { baseName: baseName || cleaned, dirPath, ext };
}

export const FileTypeIcon: React.FC<{
  filePath: string;
  className?: string;
}> = ({ filePath, className = '' }) => {
  const { ext } = splitDisplayPath(filePath);

  if (ext === 'md' || ext === 'markdown' || ext === 'mdx') {
    return (
      <svg
        width="14"
        height="14"
        viewBox="0 0 16 16"
        fill="none"
        aria-hidden="true"
        className={`inline-block shrink-0 ${className}`}
        style={{ color: 'var(--hh-accent)' }}
      >
        <path
          d="M1.8 11.2V4.8h1.5l1.95 2.55L7.2 4.8h1.5v6.4H7.2V7.45l-1.95 2.45L3.3 7.45v3.75H1.8Z"
          fill="currentColor"
        />
        <path
          d="M12.35 4.8v4.2h1.55l-2.3 2.55-2.3-2.55h1.55V4.8h1.5Z"
          fill="currentColor"
        />
      </svg>
    );
  }

  if (ext === 'png' || ext === 'jpg' || ext === 'jpeg' || ext === 'webp' || ext === 'gif' || ext === 'svg') {
    return <FileImage className={`h-3.5 w-3.5 shrink-0 ${className}`} style={{ color: '#8b5cf6' }} />;
  }

  if (ext === 'csv' || ext === 'tsv' || ext === 'xlsx' || ext === 'xls' || ext === 'ods') {
    return <FileSpreadsheet className={`h-3.5 w-3.5 shrink-0 ${className}`} style={{ color: 'var(--hh-green)' }} />;
  }

  if (ext === 'txt' || ext === 'log' || ext === 'pdf' || ext === 'docx' || ext === 'doc') {
    return <FileText className={`h-3.5 w-3.5 shrink-0 ${className}`} style={{ color: 'var(--hh-fg-muted)' }} />;
  }

  const badgeColor =
    ext === 'ts' || ext === 'tsx'
      ? 'var(--hh-accent)'
      : ext === 'js' || ext === 'jsx' || ext === 'mjs' || ext === 'cjs' || ext === 'json' || ext === 'jsonc'
        ? '#d97706'
        : ext === 'py' || ext === 'cs' || ext === 'rs' || ext === 'go'
          ? '#0ea5e9'
          : 'var(--hh-accent)';

  return <FileCode2 className={`h-3.5 w-3.5 shrink-0 ${className}`} style={{ color: badgeColor }} />;
};

export const FileExtBadge: React.FC<{
  filePath: string;
  className?: string;
}> = ({ filePath, className = '' }) => {
  const { ext } = splitDisplayPath(filePath);
  const label = (ext || 'file').slice(0, 4).toUpperCase();
  const bg =
    ext === 'md' || ext === 'markdown' || ext === 'mdx' || ext === 'ts' || ext === 'tsx'
      ? '#2563eb'
      : ext === 'js' || ext === 'jsx' || ext === 'mjs' || ext === 'cjs' || ext === 'json'
        ? '#d97706'
        : ext === 'pdf'
          ? '#dc2626'
          : ext === 'csv' || ext === 'tsv' || ext === 'xlsx' || ext === 'xls'
            ? '#16a34a'
            : ext === 'py' || ext === 'cs' || ext === 'rs' || ext === 'go'
              ? '#0284c7'
              : '#64748b';

  return (
    <span
      className={`inline-flex h-[18px] min-w-[26px] shrink-0 items-center justify-center rounded-[5px] px-1 text-[9.5px] font-bold leading-none tracking-wide text-white select-none ${className}`}
      style={{ backgroundColor: bg }}
    >
      {label}
    </span>
  );
};

export function parseAttachedFilesBlock(content: string): {
  attachedPaths: string[];
  body: string;
} {
  const m = /^\[附带文件\]\r?\n((?:- [^\r\n]+\r?\n?)+)(?:\r?\n)?([\s\S]*)$/.exec(content);
  if (!m) return { attachedPaths: [], body: content };
  const attachedPaths = m[1]
    .split(/\r?\n/)
    .map((line) => line.replace(/^- /, '').trim())
    .filter(Boolean);
  return { attachedPaths, body: (m[2] ?? '').trimStart() };
}
