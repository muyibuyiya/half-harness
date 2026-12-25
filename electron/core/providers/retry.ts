export interface RetryNotice {
  attempt: number;
  maxRetries: number;
  delayMs: number;
  reason: string;
}

const TRANSIENT_STATUSES = new Set([408, 429, 500, 502, 503, 504, 529]);

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function parseRetryAfterMs(res: Response): number | null {
  const val = res.headers.get('retry-after');
  if (!val) return null;
  const secs = Number(val);
  if (!Number.isNaN(secs) && secs > 0) return Math.min(30_000, Math.round(secs * 1000));
  const dateMs = Date.parse(val);
  if (!Number.isNaN(dateMs)) {
    const diff = dateMs - Date.now();
    if (diff > 0) return Math.min(30_000, diff);
  }
  return null;
}

/**
 * Fetches an LLM provider endpoint with jittered exponential backoff on transient
 * HTTP statuses (408/429/500/502/503/504/529) and transient network failures.
 * Never retries 400/401/403/404 or user aborts.
 */
export async function fetchWithRetry(
  url: string,
  init: RequestInit,
  opts?: {
    maxRetries?: number;
    signal?: AbortSignal;
    onRetry?: (info: RetryNotice) => void;
  }
): Promise<Response> {
  const maxRetries = opts?.maxRetries ?? 3;
  const signal = opts?.signal ?? (init.signal as AbortSignal | undefined);

  let attempt = 0;
  while (true) {
    try {
      const res = await fetch(url, init);
      if (res.ok || !TRANSIENT_STATUSES.has(res.status) || attempt >= maxRetries) {
        return res;
      }

      attempt++;
      const retryAfter = parseRetryAfterMs(res);
      const baseDelay = Math.round(1200 * Math.pow(2.1, attempt - 1) + Math.random() * 450);
      const delayMs = retryAfter ?? Math.min(12_000, baseDelay);
      const reason =
        res.status === 429
          ? '接口限流 (429)'
          : res.status === 529
            ? '服务端过载 (529)'
            : `服务端临时波动 (${res.status})`;
      // Drain body before retrying to free socket
      await res.text().catch(() => '');
      opts?.onRetry?.({ attempt, maxRetries, delayMs, reason });
      await sleepWithAbort(delayMs, signal);
    } catch (err) {
      if (signal?.aborted) throw err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransientNet =
        /fetch failed|ECONNRESET|ETIMEDOUT|EAI_AGAIN|socket hang up|network|terminated/i.test(msg);
      if (!isTransientNet || attempt >= maxRetries) {
        throw err;
      }
      attempt++;
      const delayMs = Math.min(10_000, Math.round(1200 * Math.pow(2.1, attempt - 1) + Math.random() * 400));
      opts?.onRetry?.({ attempt, maxRetries, delayMs, reason: '网络连接波动' });
      await sleepWithAbort(delayMs, signal);
    }
  }
}
