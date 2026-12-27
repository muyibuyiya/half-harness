import type { runProviderTurn } from './providers';
import type { RetryNotice } from './providers/retry';
import type { LlmMessage, LlmTurnResult } from './types';

export const MAX_STEPS = 200;
export type TurnOptions = Parameters<typeof runProviderTurn>[0];
type Input = Pick<
  TurnOptions,
  'model' | 'endpoint' | 'reasoningEffort' | 'systemPrompt' | 'promptCacheKey' | 'messages' | 'tools'
>;
export type Request = { runtimeId: string; runId: string; step: number } & (
  | { kind: 'start'; input: Input; maxSteps?: number }
  | { kind: 'results'; messages: LlmMessage[]; systemPrompt?: string; replaceMessages?: boolean }
  | { kind: 'cancel' }
);
export type Payload =
  | { kind: 'text' | 'reasoning'; delta: string }
  | { kind: 'retry'; notice: RetryNotice }
  | { kind: 'turn'; turn: LlmTurnResult }
  | { kind: 'failure'; error: string };
export type Reply = Payload & { runtimeId: string; runId: string; step: number; sequence: number };
