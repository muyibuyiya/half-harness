import { describe, expect, it } from 'vitest';
import {
  buildCompactionTranscript,
  findSafeTailStartIndex,
  offloadOldImages,
  pruneOversizedToolResults
} from '../electron/core/compaction';
import type { LlmMessage } from '../electron/core/types';

describe('Compaction 2.0 (DSH-inspired two-stage compaction)', () => {
  it('prunes oversized earlier tool results while keeping recent working tail intact', () => {
    const bigToolOutput = 'A'.repeat(2000) + 'MIDDLE' + 'Z'.repeat(2000);
    const msgs: LlmMessage[] = [
      { role: 'user', content: 'start' },
      { role: 'tool', toolName: 'read_file', toolCallId: 't1', content: bigToolOutput },
      { role: 'assistant', content: 'mid' },
      { role: 'user', content: 'next' },
      { role: 'tool', toolName: 'read_file', toolCallId: 't2', content: bigToolOutput },
      { role: 'assistant', content: 'done' }
    ];
    const res = pruneOversizedToolResults(msgs, { keepRecentMessages: 2, maxToolChars: 1000 });
    expect(res.prunedCount).toBe(1);
    expect(res.savedChars).toBeGreaterThan(2500);
    expect(res.messages[1].content).toContain('[Pruned');
    // Recent tail tool output stays untouched
    expect(res.messages[4].content).toBe(bigToolOutput);
  });

  it('offloads old images into lightweight placeholders while preserving recent images', () => {
    const img = { id: 'i1', name: 'a.png', mimeType: 'image/png', dataUrl: 'data:image/png;base64,AAA', size: 10 };
    const msgs: LlmMessage[] = [
      { role: 'user', content: 'old pic', images: [img] },
      { role: 'assistant', content: 'seen' },
      { role: 'user', content: 'new pic', images: [img] },
      { role: 'assistant', content: 'ok' }
    ];
    const res = offloadOldImages(msgs, 2);
    expect(res.offloadedCount).toBe(1);
    expect(res.messages[0].images).toBeUndefined();
    expect(res.messages[0].content).toContain('[Offloaded 1 earlier image attachment');
    expect(res.messages[2].images).toHaveLength(1);
  });

  it('never splits between assistant(toolCalls) and its corresponding tool result', () => {
    const msgs: LlmMessage[] = [
      { role: 'user', content: 'q1' },
      { role: 'assistant', content: 'a1' },
      { role: 'user', content: 'q2' },
      {
        role: 'assistant',
        content: 'calling tool',
        toolCalls: [{ id: 'tc1', name: 'read_file', args: {} }]
      },
      { role: 'tool', toolCallId: 'tc1', toolName: 'read_file', content: 'file body' },
      { role: 'assistant', content: 'a2' },
      { role: 'user', content: 'q3' },
      { role: 'assistant', content: 'a3' }
    ];
    // Target tail of 4 messages would land on index 4 (role='tool') -> must shift back to index 3 (assistant with toolCalls)
    const idx = findSafeTailStartIndex(msgs, 1, (m) => m.length * 10, 4);
    expect(idx).toBe(3);
    expect(msgs[idx].role).toBe('assistant');
    expect(msgs[idx - 1].role).toBe('user');
  });

  it('preserves both head (original goal) and tail (latest findings) when transcript exceeds budget', () => {
    const msgs: LlmMessage[] = [
      { role: 'user', content: 'ORIGINAL_GOAL_MARKER ' + 'x'.repeat(800) },
      { role: 'assistant', content: 'MIDDLE_NOISE ' + 'y'.repeat(2000) },
      { role: 'assistant', content: 'MIDDLE_NOISE_2 ' + 'z'.repeat(2000) },
      { role: 'assistant', content: 'LATEST_CRITICAL_DISCOVERY' }
    ];
    const transcript = buildCompactionTranscript(msgs, 1200);
    expect(transcript).toContain('ORIGINAL_GOAL_MARKER');
    expect(transcript).toContain('LATEST_CRITICAL_DISCOVERY');
    expect(transcript).toContain('middle history omitted');
  });
});
