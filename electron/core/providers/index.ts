import type {
  ApiEndpointConfig,
  LlmMessage,
  LlmTurnResult,
  ReasoningEffort,
  ToolDefinition
} from '../types';
import { runAnthropicTurn } from './anthropic';
import { runLocalCliTurn } from './localCli';
import { runOpenAiChatTurn } from './openai';
import { runOpenAiResponsesTurn } from './openaiResponses';
import type { RetryNotice } from './retry';

export async function runProviderTurn(opts: {
  endpoint: ApiEndpointConfig;
  model: string;
  reasoningEffort: ReasoningEffort;
  systemPrompt: string;
  promptCacheKey?: string;
  projectNotes?: string;
  messages: LlmMessage[];
  tools: ToolDefinition[];
  workspaceDir?: string;
  resumeSessionId?: string;
  onSessionId?: (sessionId: string) => void;
  onTextDelta: (delta: string) => void;
  onReasoningDelta?: (delta: string) => void;
  onRetry?: (info: RetryNotice) => void;
  signal: AbortSignal;
}): Promise<LlmTurnResult> {
  if (opts.endpoint.protocol === 'local-cli') {
    return runLocalCliTurn(opts);
  }
  if (opts.endpoint.protocol === 'anthropic') {
    return runAnthropicTurn(opts);
  }
  if (opts.endpoint.protocol === 'openai-responses') {
    return runOpenAiResponsesTurn(opts);
  }
  return runOpenAiChatTurn(opts);
}
