import React, { useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronRight, Copy } from 'lucide-react';
import { FileTypeIcon, splitDisplayPath } from './FileTypeIcon';

const ReactMarkdown = React.lazy(async () => {
  const [{ default: Markdown }, { default: gfm }] = await Promise.all([
    import('react-markdown'), import('remark-gfm')
  ]);
  return { default: (props: React.ComponentProps<typeof Markdown>) =>
    <Markdown {...props} remarkPlugins={[gfm]} /> };
});

const CodeBlock: React.FC<{ language?: string; code: string }> = ({ language, code }) => {
  const [collapsed, setCollapsed] = useState(false);
  const [full, expand] = useState(false);
  const lineCount = useMemo(() => (code ? code.split('\n').length : 0), [code]);
  const long = code.length > 3200 || lineCount >= 25;
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    void navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div
      className="my-3 overflow-hidden rounded-xl"
      style={{
        backgroundColor: 'var(--hh-well)',
        border: '1px solid var(--hh-border)'
      }}
    >
      <div
        className="flex items-center justify-between gap-2 px-3 py-1.5 text-[11px]"
        style={{
          color: 'var(--hh-fg-muted)',
          borderBottom: collapsed ? 'none' : '1px solid var(--hh-border)'
        }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            aria-expanded={!collapsed}
            onClick={() => setCollapsed((v) => !v)}
            className="inline-flex items-center gap-1 rounded-md px-1 py-0.5 transition hover:opacity-80"
            style={{ color: 'var(--hh-fg-muted)' }}
            title={collapsed ? '展开代码块' : '折叠代码块'}
          >
            {collapsed ? <ChevronRight className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
            <span className="hh-code-font">{language || '代码块'}</span>
          </button>
          {lineCount > 1 && (
            <span className="opacity-65">{lineCount} 行</span>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {!collapsed && long && (
            <button
              type="button"
              aria-expanded={full}
              onClick={() => expand(!full)}
              className="hover:underline"
            >
              {full ? '收起高度' : '展开全部'}
            </button>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            className="rounded-md px-1.5 py-0.5 transition hover:opacity-80"
            style={{ color: 'var(--hh-fg-muted)' }}
          >
            {collapsed ? '展开' : '折叠'}
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 transition hover:opacity-80"
            style={{ color: 'var(--hh-fg-muted)' }}
          >
            {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
            <span>{copied ? '已复制' : '复制'}</span>
          </button>
        </div>
      </div>
      {!collapsed && (
        <pre className={'hh-code-font m-0 overflow-auto p-3 text-[12.5px] leading-[1.6] ' + (long && !full ? 'max-h-80' : '')}>
          <code>{code}</code>
        </pre>
      )}
    </div>
  );
};

function FencedCode({ children }: { children?: React.ReactNode }) {
  if (!React.isValidElement<{className?: string; children?: React.ReactNode}>(children)) return <pre>{children}</pre>;
  const { className, children: raw } = children.props;
  return <CodeBlock language={/language-([^\s]+)/.exec(className || '')?.[1]} code={String(raw ?? '').replace(/\n$/, '')}/>;
}

const OPEN_PUNCT_RE = /^[（(《「【“‘『[{]/;
const CLOSE_PUNCT_RE = /[：:，,。！？；、）》」】”’』?!.;,)\]}]$/;

/**
 * 1. Disable CommonMark 4-space indented code blocks outside fenced ``` blocks so natural
 *    prose paragraphs indented by model streams are NEVER accidentally swallowed into a CodeBlock.
 * 2. Fix CommonMark CJK punctuation emphasis edge-case where `**时间：**2026` or `前**「词」**后`
 *    fails to parse bold and leaks raw `**` markers, without corrupting closing `**` followed
 *    by opening punctuation like `**改法**（说明）`.
 */
export function preprocessMarkdown(markdown: string): string {
  const lines = markdown.split(/\r?\n/);
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  const processed = lines.map((line) => {
    const fenceMatch = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!inFence) {
        inFence = true;
        fenceChar = marker[0];
        fenceLen = marker.length;
      } else if (marker[0] === fenceChar && marker.length >= fenceLen && /^\s*$/.test(line.slice(fenceMatch[0].length))) {
        inFence = false;
      }
      return line;
    }
    if (inFence) return line;

    // Strip accidental 4+ leading spaces / leading tabs on non-list prose lines so
    // CommonMark never mistakes normal text for an indented code block.
    let out = line;
    if (/^(?:\t| {4,})(?!\s*(?:[-*+]|\d+[.)])\s)/.test(out)) {
      out = out.replace(/^(?:\t+| {4,})/, '');
    }

    // Fix paired **bold** spans outside inline code spans
    const inlineParts = out.split(/(`[^`\n]+`)/g);
    out = inlineParts
      .map((part, idx) => {
        if (idx % 2 === 1) return part;
        return part.replace(/\*\*([^*\n]+?)\*\*/g, (match, inner: string, offset: number, full: string) => {
          const trimmed = inner.trim();
          if (!trimmed) return match;
          const prevChar = offset > 0 ? full[offset - 1] : '';
          const nextChar = full[offset + match.length] ?? '';
          const needLeadSpace =
            prevChar &&
            !/[\s*]/.test(prevChar) &&
            (OPEN_PUNCT_RE.test(trimmed) || (/^\s/.test(inner) && /[A-Za-z0-9]/.test(prevChar)));
          const needTrailSpace =
            nextChar &&
            !/[\s*]/.test(nextChar) &&
            (CLOSE_PUNCT_RE.test(trimmed) || (/\s$/.test(inner) && /[A-Za-z0-9]/.test(nextChar)));
          return `${needLeadSpace ? ' ' : ''}**${trimmed}**${needTrailSpace ? ' ' : ''}`;
        });
      })
      .join('');
    return out;
  });

  return processed.join('\n');
}

export const FILE_EXT_RE =
  /^(?:[A-Za-z]:[\\/]|[\\/.])?(?:[^<>:"|?*\r\n]+[\\/])*[^<>:"|?*\r\n/\\]+\.(ts|tsx|js|jsx|mjs|cjs|json|jsonc|css|scss|less|html|htm|md|markdown|mdx|txt|log|py|cs|cpp|c|h|hpp|java|kt|go|rs|rb|php|sh|bash|zsh|ps1|cmd|bat|yml|yaml|toml|ini|cfg|conf|xml|sql|vue|svelte|astro|gd|tscn|tres|csv|tsv|pdf|docx|xlsx|png|jpg|jpeg|webp|gif|svg)$/i;

export function isLikelyFilePath(raw: string, allowBareFilename = true): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 260) return false;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) return false;
  if (/\s{2,}/.test(trimmed)) return false;
  if (!allowBareFilename && !/[\\/]/.test(trimmed)) return false;
  return FILE_EXT_RE.test(trimmed);
}

export const MarkdownRenderer: React.FC<{
  content: string;
  onOpenLink?: (url: string) => void;
  onOpenFile?: (relPath: string) => void;
  allowBareFilenames?: boolean;
}> = React.memo(({ content, onOpenLink, onOpenFile, allowBareFilenames = true }) => {
  const normalized = useMemo(() => preprocessMarkdown(content), [content]);

  return (
    <div className="hh-prose leading-[1.78] [&>p]:my-2.5 [&>ul]:my-2.5 [&>ol]:my-2.5">
      <React.Suspense fallback={<div className="whitespace-pre-wrap">{content}</div>}>
        <ReactMarkdown
          components={{
            pre: FencedCode,
            a({ href, children, ...props }) {
              const isFileHref = Boolean(href && /^file:\/\//i.test(href));
              let decodedFilePath: string | undefined;
              if (isFileHref && href) {
                try {
                  decodedFilePath = decodeURIComponent(href.replace(/^file:\/\/\/?/i, '')).replace(/#.*$/, '');
                } catch {
                  decodedFilePath = href.replace(/^file:\/\/\/?/i, '').replace(/#.*$/, '');
                }
              }
              if (decodedFilePath) {
                return (
                  <a
                    {...props}
                    href={href}
                    title={decodedFilePath}
                    data-hh-file-path={decodedFilePath}
                    onClick={(e) => {
                      if (onOpenFile) {
                        e.preventDefault();
                        onOpenFile(decodedFilePath);
                      }
                    }}
                    className="inline-flex cursor-pointer items-center gap-1 align-baseline font-normal no-underline hover:underline"
                    style={{ color: 'var(--hh-accent)' }}
                  >
                    <FileTypeIcon filePath={decodedFilePath} />
                    <span>{children}</span>
                  </a>
                );
              }
              return (
                <a
                  {...props}
                  href={href}
                  data-hh-link-url={href && /^https?:\/\//i.test(href) ? href : undefined}
                  onClick={(e) => {
                    if (href && /^https?:\/\//i.test(href) && onOpenLink) {
                      e.preventDefault();
                      onOpenLink(href);
                    }
                  }}
                >
                  {children}
                </a>
              );
            },
            code({ className, children, ...props }) {
              const raw = String(children ?? '');
              const trimmed = raw.trim();
              if (isLikelyFilePath(trimmed, allowBareFilenames)) {
                const { baseName } = splitDisplayPath(trimmed);
                if (onOpenFile) {
                  return (
                    <button
                      type="button"
                      data-hh-file-path={trimmed}
                      onClick={() => onOpenFile(trimmed)}
                      title={trimmed}
                      className="inline-flex cursor-pointer items-center gap-1 align-baseline text-[inherit] font-normal hover:underline"
                      style={{ color: 'var(--hh-accent)' }}
                    >
                      <FileTypeIcon filePath={trimmed} />
                      <span>{baseName}</span>
                    </button>
                  );
                }
                return (
                  <span
                    data-hh-file-path={trimmed}
                    title={trimmed}
                    className="inline-flex items-center gap-1 align-baseline text-[inherit] font-normal"
                    style={{ color: 'var(--hh-accent)' }}
                  >
                    <FileTypeIcon filePath={trimmed} />
                    <span>{baseName}</span>
                  </span>
                );
              }
              return (
                <code
                  {...props}
                  className="hh-code-font rounded-md px-1.5 py-0.5 text-[12.5px]"
                  style={{
                    backgroundColor: 'var(--hh-muted)',
                    color: 'var(--hh-fg)'
                  }}
                >
                  {children}
                </code>
              );
            },
            table({ children }) {
              return (
                <div className="my-3 overflow-x-auto">
                  <table className="w-full">{children}</table>
                </div>
              );
            },
            th({ children, ...props }) {
              return (
                <th {...props} className="whitespace-nowrap">
                  {children}
                </th>
              );
            },
            td({ children, ...props }) {
              const plain = typeof children === 'string' ? children.trim() : '';
              const isShortToken = plain.length > 0 && plain.length <= 10 && !/\s/.test(plain);
              return (
                <td {...props} className={isShortToken ? 'whitespace-nowrap' : undefined}>
                  {children}
                </td>
              );
            }
          }}
        >
          {normalized}
        </ReactMarkdown>
      </React.Suspense>
    </div>
  );
}, (prev, next) =>
  prev.content === next.content && prev.allowBareFilenames === next.allowBareFilenames
);
