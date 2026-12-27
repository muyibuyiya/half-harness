import { runProviderTurn } from './core/providers';
import { MAX_STEPS, type Payload, type Request, type Reply } from './core/runtimeProtocol';
import type { LlmMessage } from './core/types';

// Only model inference runs here. Tool calls are proposals until the host
// evaluates its current policy and returns one result per call.
type Loop = {
  controller: AbortController;
  step: number;
  resume?: (results: LlmMessage[], systemPrompt?: string, replaceMessages?: boolean) => void;
};
const loops = new Map<string, Loop>();
process.on('disconnect', () => process.exit(0));
process.on('message', (req: Request) => {
  const active = loops.get(req.runId);
  if (req.kind === 'cancel') {
    active?.controller.abort();
    active?.resume?.([]);
    return;
  }
  if (req.kind === 'results') {
    if (active?.resume && active.step + 1 === req.step)
      active.resume(req.messages, req.systemPrompt, req.replaceMessages);
    return;
  }
  if (active || req.step !== 0) return;
  void run(req);
});
async function run(req: Extract<Request, { kind: 'start' }>) {
  const { runtimeId, runId, input } = req;
  const loop: Loop = { controller: new AbortController(), step: 0 };
  loops.set(runId, loop);
  const { signal } = loop.controller;
  let sequence = 0;
  function send(payload: Payload) {
    if (!signal.aborted && process.connected)
      process.send?.({
        ...payload,
        runtimeId,
        runId,
        step: loop.step,
        sequence: ++sequence
      } satisfies Reply);
  }
  try {
    if (input.endpoint.protocol === 'local-cli') throw Error('Native CLI requires the host');
    const maxSteps = Math.max(1, req.maxSteps ?? MAX_STEPS);
    for (; loop.step < maxSteps && !signal.aborted; loop.step++) {
      const turn = await runProviderTurn({
        ...input,
        signal,
        onTextDelta: (delta) => send({ kind: 'text', delta }),
        onReasoningDelta: (delta) => send({ kind: 'reasoning', delta }),
        onRetry: (notice) => send({ kind: 'retry', notice })
      });
      if (signal.aborted) return;
      // Only the host knows whether an instruction arrived while text was streaming.
      // It either resumes this loop with the next batch or closes it with cancel.
      if (loop.step === maxSteps - 1) {
        send({ kind: 'turn', turn });
        return;
      }
      for (const m of input.messages) if (m.role === 'tool') delete m.images;
      input.messages.push({
        role: 'assistant',
        content: turn.text,
        reasoningContent: turn.reasoningContent,
        toolCalls: turn.toolCalls.length ? turn.toolCalls : undefined
      });
      const resumed = await new Promise<{ messages: LlmMessage[]; replace?: boolean }>((resolve) => {
        loop.resume = (value, prompt, replaceMessages) => {
          if (prompt !== undefined) input.systemPrompt = prompt;
          loop.resume = undefined;
          resolve({ messages: value, replace: replaceMessages });
        };
        send({ kind: 'turn', turn });
      });
      if (signal.aborted) return;
      if (resumed.replace) {
        if (!resumed.messages.length) {
          loop.step++;
          throw Error('Tool result mismatch');
        }
        input.messages = resumed.messages;
      } else {
        const results = resumed.messages;
        if (
          !results.length || results.length < turn.toolCalls.length ||
          results.some((m, i) => i < turn.toolCalls.length
            ? m.role !== 'tool' || m.toolCallId !== turn.toolCalls[i].id
            : m.role !== 'user' || !!m.toolCalls || !!m.toolCallId)
        ) {
          loop.step++;
          throw Error('Tool result mismatch');
        }
        input.messages.push(...results);
      }
    }
  } catch (e) {
    send({ kind: 'failure', error: e instanceof Error ? e.message : String(e) });
  } finally {
    loops.delete(runId);
  }
}
