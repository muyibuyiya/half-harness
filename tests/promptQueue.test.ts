import { expect, it } from 'vitest';
import {
  applyInstructions,
  dispatchPrompt,
  recallDraft,
  paneHistory,
  returnQueuedPrompt,
  takeQueuedPrompt
} from '../src/utils/promptQueue';
import type { PaneState } from '../src/types';

const end = {
  type: 'run_end' as const,
  conversationId: 'background',
  paneId: 'lead',
  messageId: 'answer',
  runId: 'r'
};
const pane = {
  id: 'lead',
  running: false,
  messages: [{ id: 'answer', role: 'assistant', content: 'background answer' }],
  queuedPrompts: [
    { id: 'a', text: 'first', images: [{ name: 'attachment' }] },
    { id: 'b', text: 'second' }
  ]
} as unknown as PaneState;

it('continues the originating queue in FIFO order with its own history and attachments', () => {
  const next = takeQueuedPrompt(pane, end);
  expect(next.running).toBe(true);
  expect(next.queuedPrompts).toEqual([{ id: 'b', text: 'second' }]);
  expect(paneHistory(next)).toEqual([
    { role: 'assistant', content: 'background answer' },
    { role: 'user', content: 'first', images: pane.queuedPrompts[0].images }
  ]);
  expect(takeQueuedPrompt(next, end)).toBe(next);
  const retry = returnQueuedPrompt(next, next.messages.at(-1)!, pane.queuedPrompts[0]);
  expect(retry.queuedPrompts).toEqual(pane.queuedPrompts);
  expect(retry.messages).toEqual(pane.messages);
});

it('leaves queued prompts untouched on abort, failure and unrelated completions', () => {
  for (const patch of [
    { aborted: true },
    { error: 'failed' },
    { paneId: 'other' },
    { messageId: 'old' }
  ]) {
    expect(takeQueuedPrompt(pane, { ...end, ...patch })).toBe(pane);
  }
});

it('sends a selected item once and restores its position on rejected dispatch', () => {
  const [first, second] = pane.queuedPrompts;
  const current = { ...pane, activeRunId: 'r', running: true };
  const next = dispatchPrompt(current, second);
  expect(next.messages.at(-1)?.content).toBe('second');
  expect(next.queuedPrompts).toEqual([first]);
  expect(dispatchPrompt(next, first)).toBe(next);
  expect(dispatchPrompt(next, second)).toBe(next);
  const restored = returnQueuedPrompt(next, next.messages.at(-1)!, second, 1);
  expect(restored).toEqual(current);
  const racing = { ...next, dispatching: undefined, activeRunId: 'new' };
  expect(returnQueuedPrompt(racing, next.messages.at(-1)!, second, 1)).toEqual({
    ...current,
    activeRunId: 'new'
  });
  expect(dispatchPrompt({ ...next, dispatching: undefined }, second).queuedPrompts).toEqual([first]);
});
it('splits assistant output once and removes only consumed instructions', () => {
  const ev = {type:'instructions_applied' as const, paneId:'lead', messageId:'next', previousId:'answer',
    items:[{id:'b',role:'user' as const,content:'second',createdAt:1}]};
  const changed = applyInstructions(pane,ev);
  expect(changed.queuedPrompts).toEqual([pane.queuedPrompts[0]]);
  expect(changed.messages.map(m=>m.id)).toEqual(['answer','b','next']);
  expect(applyInstructions(changed,ev)).toBe(changed);
  expect(applyInstructions(pane,{...ev,paneId:'other'})).toBe(pane);
  expect(takeQueuedPrompt(changed,{...end,messageId:'next'}).messages.at(-1)?.content).toBe('first');
});

it('recalls raw text and attachments alongside the existing draft', () => {
  const file = { id: 'f', name: 'file.md', content: 'hello' };
  const image = { id: 'i', name: 'photo', mimeType: 'image/png', dataUrl: 'data:' };
  const draft = { text: 'keep', images: [], attachedFiles: [] };
  expect(
    recallDraft(draft, {
      id: 'a',
      text: 'expanded file contents',
      images: [image],
      draft: { text: 'edit', attachedFiles: [file] }
    })
  ).toEqual({ text: 'keep\nedit', images: [image], attachedFiles: [file] });
});
