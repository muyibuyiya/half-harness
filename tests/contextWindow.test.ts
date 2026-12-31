import { describe, expect, it } from 'vitest';
import {
  CONTEXT_WINDOW_PRESETS,
  formatContextWindow,
  inferDefaultContextWindow,
  parseContextWindowInput,
  resolveContextWindow
} from '../shared/contextWindow';

describe('shared/contextWindow', () => {
  it('exposes the expected 5 modern presets', () => {
    expect([...CONTEXT_WINDOW_PRESETS]).toEqual([
      200_000,
      256_000,
      400_000,
      800_000,
      1_000_000
    ]);
  });

  it('formats token counts cleanly without .0M noise', () => {
    expect(formatContextWindow(258_000)).toBe('258K');
    expect(formatContextWindow(1_000_000)).toBe('1M');
    expect(formatContextWindow(1_048_576)).toBe('1M');
    expect(formatContextWindow(1_047_576)).toBe('1M');
    expect(formatContextWindow(1_500_000)).toBe('1.5M');
    expect(formatContextWindow(2_000_000)).toBe('2M');
    expect(formatContextWindow(0)).toBeNull();
    expect(formatContextWindow(undefined)).toBeNull();
  });

  it('parses human-friendly context window inputs', () => {
    expect(parseContextWindowInput('258k')).toBe(258_000);
    expect(parseContextWindowInput(' 272K ')).toBe(272_000);
    expect(parseContextWindowInput('1.5M')).toBe(1_500_000);
    expect(parseContextWindowInput('2m')).toBe(2_000_000);
    expect(parseContextWindowInput('258,000')).toBe(258_000);
    expect(parseContextWindowInput('100')).toBeNull(); // below MIN_CONTEXT_WINDOW
    expect(parseContextWindowInput('999M')).toBeNull(); // above MAX_CONTEXT_WINDOW
    expect(parseContextWindowInput('abc')).toBeNull();
    expect(parseContextWindowInput('')).toBeNull();
  });

  it('infers mainstream model-family context windows as Layer-3 fallback', () => {
    expect(inferDefaultContextWindow('gpt-6.3-astra')).toBe(258_000);
    expect(inferDefaultContextWindow('openai/gpt-6.3-astra')).toBe(258_000);
    expect(inferDefaultContextWindow('gpt-5.4')).toBe(400_000);
    expect(inferDefaultContextWindow('gpt-5.3-codex')).toBe(400_000);
    expect(inferDefaultContextWindow('gpt-4.1')).toBe(1_000_000);
    expect(inferDefaultContextWindow('gpt-4o')).toBe(128_000);
    expect(inferDefaultContextWindow('gemini-2.5-pro')).toBe(1_000_000);
    expect(inferDefaultContextWindow('google/gemini-3-flash')).toBe(1_000_000);
    expect(inferDefaultContextWindow('claude-opus-4-6')).toBe(1_000_000);
    expect(inferDefaultContextWindow('claude-sonnet-4.6')).toBe(1_000_000);
    expect(inferDefaultContextWindow('claude-sonnet-4-5')).toBe(200_000);
    expect(inferDefaultContextWindow('deepseek-v4')).toBe(1_000_000);
    expect(inferDefaultContextWindow('deepseek-r1')).toBe(128_000);
    expect(inferDefaultContextWindow('qwen3-max')).toBe(1_000_000);
    expect(inferDefaultContextWindow('kimi-k3')).toBe(1_000_000);
    expect(inferDefaultContextWindow('kimi-k2.5')).toBe(256_000);
    expect(inferDefaultContextWindow('kimi-k2-thinking')).toBe(256_000);
    expect(inferDefaultContextWindow('glm-4.5')).toBe(128_000);
    expect(inferDefaultContextWindow('minimax-m4')).toBe(1_000_000);
    expect(inferDefaultContextWindow('unknown-custom-model')).toBe(200_000);
  });

  it('respects strict resolution priority: sessionOverride > modelMeta > catalogMeta > heuristic', () => {
    expect(
      resolveContextWindow({
        sessionOverride: 800_000,
        modelContextWindow: 400_000,
        catalogContextWindow: 256_000,
        modelId: 'gpt-6.3-astra'
      })
    ).toBe(800_000);

    expect(
      resolveContextWindow({
        modelContextWindow: 272_000,
        catalogContextWindow: 1_000_000,
        modelId: 'gpt-6.3-astra'
      })
    ).toBe(272_000);

    expect(
      resolveContextWindow({
        catalogContextWindow: 1_048_576,
        modelId: 'gpt-6.3-astra'
      })
    ).toBe(1_048_576);

    expect(
      resolveContextWindow({
        modelId: 'gpt-6.3-astra'
      })
    ).toBe(258_000);
  });
});
