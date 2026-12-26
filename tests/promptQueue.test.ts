import { expect, it } from 'vitest';
import { paneHistory, returnQueuedPrompt, takeQueuedPrompt } from '../src/utils/promptQueue';
import type { PaneState } from '../src/types';

const end = { type: 'run_end' as const, conversationId: 'background', paneId: 'lead', messageId: 'answer', runId: 'r' };
const pane = {
  id: 'lead', running: false,
  messages: [{ id: 'answer', role: 'assistant', content: 'background answer' }],
  queuedPrompts: [{ text: 'first', images: [{ name: 'attachment' }] }, { text: 'second' }]
} as unknown as PaneState;

it('continues the originating queue in FIFO order with its own history and attachments', () => {
  const next = takeQueuedPrompt(pane, end);
  expect(next.running).toBe(true);
  expect(next.queuedPrompts).toEqual([{ text: 'second' }]);
  expect(paneHistory(next)).toEqual([
    { role: 'assistant', content: 'background answer' },
    { role: 'user', content: 'first', images: pane.queuedPrompts[0].images }
  ]);
  expect(takeQueuedPrompt(next, end)).toBe(next);
  const retry = returnQueuedPrompt(next, next.messages.at(-1)!);
  expect(retry.queuedPrompts).toEqual(pane.queuedPrompts);
  expect(retry.messages).toEqual(pane.messages);
});

it('leaves queued prompts untouched on abort, failure and unrelated completions', () => {
  for (const patch of [{ aborted: true }, { error: 'failed' }, { paneId: 'other' }, { messageId: 'old' }]) {
    expect(takeQueuedPrompt(pane, { ...end, ...patch })).toBe(pane);
  }
});
