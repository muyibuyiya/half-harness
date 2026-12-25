import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchWithRetry } from '../electron/core/providers/retry';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('fetchWithRetry — Exponential Backoff & Error Classification', () => {
  it('retries HTTP 429 and 503 and returns when upstream recovers', async () => {
    let calls = 0;
    globalThis.fetch = vi.fn(async () => {
      calls++;
      if (calls === 1) return new Response('rate limited', { status: 429, headers: { 'retry-after': '0' } });
      if (calls === 2) return new Response('unavailable', { status: 503 });
      return new Response('ok', { status: 200 });
    }) as typeof fetch;

    const retries: number[] = [];
    const res = await fetchWithRetry(
      'https://example.invalid/v1/responses',
      { method: 'POST' },
      {
        maxRetries: 3,
        baseDelayMs: 5,
        onRetry: (info) => retries.push(info.attempt)
      }
    );

    expect(res.status).toBe(200);
    expect(calls).toBe(3);
    expect(retries).toEqual([1, 2]);
  });

  it('does NOT retry non-transient 400 or 403 responses', async () => {
    let calls = 0;
    globalThis.fetch = vi.fn(async () => {
      calls++;
      return new Response('forbidden', { status: 403 });
    }) as typeof fetch;

    const res = await fetchWithRetry(
      'https://example.invalid/v1/responses',
      { method: 'POST' },
      { maxRetries: 3, baseDelayMs: 5 }
    );

    expect(res.status).toBe(403);
    expect(calls).toBe(1);
  });
});
