/**
 * Zero-API-key built-in web tools (`web_search` & `fetch_url`) so Half Harness agents
 * can look up up-to-date docs and read webpages out of the box without requiring external MCPs.
 */

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)));
}

function htmlToReadableMarkdown(html: string): string {
  let text = html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, '')
    .replace(/<svg[\s\S]*?<\/svg>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');

  text = text
    .replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, '\n# $1\n')
    .replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, '\n## $1\n')
    .replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, '\n### $1\n')
    .replace(/<h[4-6][^>]*>([\s\S]*?)<\/h[4-6]>/gi, '\n#### $1\n')
    .replace(/<pre[^>]*><code[^>]*>([\s\S]*?)<\/code><\/pre>/gi, '\n```\n$1\n```\n')
    .replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, '`$1`')
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, '\n- $1')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|section|article|tr|blockquote)>/gi, '\n\n')
    .replace(/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, '[$2]($1)')
    .replace(/<[^>]+>/g, '');

  text = decodeHtmlEntities(text)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return text;
}

export async function runWebSearch(
  query: string,
  maxResults = 6,
  signal?: AbortSignal
): Promise<string> {
  const cleanQuery = query.trim();
  if (!cleanQuery) throw new Error('Search query cannot be empty.');
  const limit = Math.min(10, Math.max(1, maxResults));

  const controller = new AbortController();
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  const timeout = setTimeout(() => controller.abort(), 15_000);

  try {
    // DuckDuckGo Lite/HTML endpoint (no API key required)
    const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(cleanQuery)}`;
    const res = await fetch(url, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml'
      },
      signal: controller.signal
    });

    if (!res.ok) {
      throw new Error(`Web search HTTP ${res.status}`);
    }

    const html = await res.text();
    const results: Array<{ title: string; url: string; snippet: string }> = [];

    const resultBlocks = html.split(/class="result__body"|class="result results_links/i).slice(1);
    for (const block of resultBlocks) {
      if (results.length >= limit) break;
      const linkMatch = block.match(/class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
      if (!linkMatch) continue;
      let href = decodeHtmlEntities(linkMatch[1]);
      // Unwrap DuckDuckGo uddg redirect URL
      const uddg = href.match(/[?&]uddg=([^&]+)/);
      if (uddg) {
        try {
          href = decodeURIComponent(uddg[1]);
        } catch {
          // keep href
        }
      }
      const title = decodeHtmlEntities(linkMatch[2].replace(/<[^>]+>/g, '')).trim();
      const snippetMatch = block.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/(?:a|div|span)>/i);
      const snippet = snippetMatch
        ? decodeHtmlEntities(snippetMatch[1].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim()
        : '';

      if (title && href.startsWith('http')) {
        results.push({ title, url: href, snippet });
      }
    }

    if (results.length === 0) {
      return `No web results extracted for "${cleanQuery}". You may try a different query or fetch a specific URL directly with fetch_url.`;
    }

    return results
      .map(
        (r, i) =>
          `${i + 1}. **${r.title}**\n   URL: ${r.url}${r.snippet ? `\n   ${r.snippet}` : ''}`
      )
      .join('\n\n');
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', onAbort);
  }
}

export async function runFetchUrl(
  rawUrl: string,
  maxChars = 14_000,
  signal?: AbortSignal
): Promise<string> {
  const url = rawUrl.trim();
  if (!/^https?:\/\//i.test(url)) {
    throw new Error('fetch_url only supports http:// or https:// URLs.');
  }

  const controller = new AbortController();
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  const timeout = setTimeout(() => controller.abort(), 18_000);

  try {
    const res = await fetch(url, {
      redirect: 'follow',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: 'text/html,application/json,text/plain;q=0.9,*/*;q=0.8'
      },
      signal: controller.signal
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status} fetching ${url}`);
    }

    const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
    const rawText = await res.text();
    const limit = Math.min(24_000, Math.max(1_000, maxChars));

    const body = contentType.includes('text/html') ? htmlToReadableMarkdown(rawText) : rawText.trim();
    const clipped =
      body.length > limit
        ? `${body.slice(0, limit)}\n\n... [truncated ${body.length - limit} chars]`
        : body;

    return `URL: ${res.url || url}\nContent-Type: ${contentType || 'unknown'}\n\n${clipped}`;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', onAbort);
  }
}
