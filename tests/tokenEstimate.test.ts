import { describe, expect, it } from 'vitest';
import {
  computeCompactionThreshold,
  estimateMessagesTokens,
  estimateTextTokens,
  estimateToolsTokens,
  projectContextOccupancy
} from '../shared/tokenEstimate';

describe('shared/tokenEstimate (DSH-aligned anchor+delta & bilingual density)', () => {
  it('prices CJK denser than ASCII/JSON', () => {
    const ascii = 'a'.repeat(400);
    const cjk = '测'.repeat(400);
    expect(estimateTextTokens(ascii)).toBe(100);
    expect(estimateTextTokens(cjk)).toBe(250);
    expect(estimateTextTokens(cjk)).toBeGreaterThan(estimateTextTokens(ascii) * 2);
  });

  it('includes role, tool call, and image framing overhead in message estimates', () => {
    const plain = estimateMessagesTokens([{ content: 'hello world' }]);
    const withTool = estimateMessagesTokens([
      {
        content: 'hello world',
        toolCalls: [{ id: '1', name: 'read_file', args: { path: 'src/App.tsx' } }]
      }
    ]);
    const withImg = estimateMessagesTokens([
      {
        content: '',
        images: [{ id: 'img1', name: 'a.png', mimeType: 'image/png', dataUrl: 'data:...', size: 100 }]
      }
    ]);
    expect(plain).toBeGreaterThan(3);
    expect(withTool).toBeGreaterThan(plain);
    expect(withImg).toBeGreaterThanOrEqual(1204);
  });

  it('prices tool definitions consistently', () => {
    const tools = [
      {
        name: 'read_file',
        description: 'Read a file from the workspace',
        inputSchema: { type: 'object', properties: { path: { type: 'string' } } }
      }
    ];
    expect(estimateToolsTokens(tools)).toBeGreaterThan(20);
    expect(estimateToolsTokens([])).toBe(0);
  });

  it('projects context occupancy using provider anchor + surface delta (both rises and drops)', () => {
    // Provider reported 140k when surface estimate was 120k -> baseline 140k
    expect(
      projectContextOccupancy({
        currentSurfaceTokens: 120_000,
        anchorInputTokens: 140_000,
        anchorSurfaceTokens: 120_000
      })
    ).toBe(140_000);

    // User adds +10k tokens before next server reply -> rises to 150k
    expect(
      projectContextOccupancy({
        currentSurfaceTokens: 130_000,
        anchorInputTokens: 140_000,
        anchorSurfaceTokens: 120_000
      })
    ).toBe(150_000);

    // Stage 1 prune or disabling MCP removes -45k tokens -> immediately drops to 95k!
    expect(
      projectContextOccupancy({
        currentSurfaceTokens: 75_000,
        anchorInputTokens: 140_000,
        anchorSurfaceTokens: 120_000
      })
    ).toBe(95_000);

    // Never goes negative
    expect(
      projectContextOccupancy({
        currentSurfaceTokens: 1_000,
        anchorInputTokens: 10_000,
        anchorSurfaceTokens: 50_000
      })
    ).toBe(0);

    // Falls back to heuristic surface estimate when no server anchor exists
    expect(
      projectContextOccupancy({
        currentSurfaceTokens: 32_000,
        anchorInputTokens: null,
        anchorSurfaceTokens: null
      })
    ).toBe(32_000);
  });

  it('reserves output headroom in auto-compaction thresholds for both small and large windows', () => {
    expect(computeCompactionThreshold(64_000)).toBe(48_000); // 25% cap = 16k headroom
    expect(computeCompactionThreshold(128_000)).toBe(104_000); // 24k headroom < 15% (19.2k) -> 104k
    expect(computeCompactionThreshold(200_000)).toBe(170_000); // 85% = 170k (30k headroom)
    expect(computeCompactionThreshold(1_000_000)).toBe(850_000); // 85% = 850k
  });
});
