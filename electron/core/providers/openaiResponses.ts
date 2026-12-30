import { withToolObservations } from '../mcpImages';
import type {
  ApiEndpointConfig,
  LlmMessage,
  LlmTurnResult,
  ReasoningEffort,
  ToolDefinition
} from '../types';
import { APP_VERSION } from '../../../shared/version';
import { resolveApiUrl } from './url';
import { fetchWithRetry, type RetryNotice } from './retry';

interface ResponsesToolAcc {
  callId: string;
  name: string;
  argsJson: string;
}

/**
 * Native OpenAI Responses API (`/v1/responses`) streaming client.
 * Supports Codex-compatible relays, GPT-5/6 reasoning models, and function tool calling.
 */
export async function runOpenAiResponsesTurn(opts: {
  endpoint: ApiEndpointConfig;
  model: string;
  reasoningEffort: ReasoningEffort;
  systemPrompt: string;
  promptCacheKey?: string;
  messages: LlmMessage[];
  tools: ToolDefinition[];
  onTextDelta: (delta: string) => void;
  onReasoningDelta?: (delta: string) => void;
  onRetry?: (info: RetryNotice) => void;
  signal: AbortSignal;
}): Promise<LlmTurnResult> {
  const {
    endpoint,
    model,
    reasoningEffort,
    systemPrompt,
    promptCacheKey,
    messages,
    tools,
    onTextDelta,
    onReasoningDelta,
    onRetry,
    signal
  } = opts;
  if (!endpoint.apiKey.trim()) {
    throw new Error(`提供商「${endpoint.name}」尚未填写 API Key，请在设置中配置。`);
  }

  const url = resolveApiUrl(endpoint.baseUrl, 'https://api.openai.com/v1', 'responses');
  const supportsNativeVideo =
    /gemini|qwen.*(vl|omni)|qvq|internvl|glm-4v|kimi.*vl/i.test(model) ||
    /generativelanguage\.googleapis\.com|openrouter\.ai/i.test(endpoint.baseUrl);

  // Convert unified conversation history into canonical OpenAI Responses API `input` items
  const normalizedMessages = withToolObservations(messages);
  let lastVideoMsgIndex = -1;
  for (let i = normalizedMessages.length - 1; i >= 0; i--) {
    const msg = normalizedMessages[i];
    if (msg.role === 'user' && msg.images?.some((img) => img.mimeType.startsWith('video/'))) {
      lastVideoMsgIndex = i;
      break;
    }
  }
  const inputItems: Array<Record<string, unknown>> = [];
  for (let msgIdx = 0; msgIdx < normalizedMessages.length; msgIdx++) {
    const m = normalizedMessages[msgIdx];
    if (m.role === 'user') {
      const hasVideo = m.images?.some((img) => img.mimeType.startsWith('video/'));
      const parts: Array<Record<string, unknown>> = [
        { type: 'input_text', text: m.content || (m.images?.length ? (hasVideo ? '请分析以上媒体内容。' : '请分析以上图片。') : '') }
      ];
      if (m.images && m.images.length > 0) {
        for (const img of m.images) {
          if (img.mimeType.startsWith('video/')) {
            if (supportsNativeVideo && msgIdx === lastVideoMsgIndex) {
              parts.push({ type: 'input_file', filename: img.name, file_data: img.dataUrl });
              if (img.filePath) {
                parts.push({ type: 'input_text', text: `[附带视频本地路径: ${img.filePath}]` });
              }
            } else if (supportsNativeVideo) {
              parts.push({
                type: 'input_text',
                text: `[历史附带视频: ${img.name}${img.filePath ? ` (${img.filePath})` : ''} — 为避免请求体过大已折叠为路径引用]`
              });
            } else {
              parts.push({
                type: 'input_text',
                text: `[附带视频文件: ${img.name}${img.filePath ? ` (${img.filePath})` : ''} — 当前模型不支持原生视频直传，请结合路径或本地工具处理]`
              });
            }
          } else {
            parts.push({ type: 'input_image', image_url: img.dataUrl });
          }
        }
      }
      inputItems.push({ type: 'message', role: 'user', content: parts });
    } else if (m.role === 'assistant') {
      if (m.content) {
        inputItems.push({
          type: 'message',
          role: 'assistant',
          content: [{ type: 'output_text', text: m.content }]
        });
      }
      for (const tc of m.toolCalls ?? []) {
        inputItems.push({
          type: 'function_call',
          call_id: tc.id,
          name: tc.name,
          arguments: JSON.stringify(tc.args ?? {})
        });
      }
    } else if (m.role === 'tool') {
      inputItems.push({
        type: 'function_call_output',
        call_id: m.toolCallId,
        output: m.content
      });
    }
  }

  const baseMax = endpoint.maxTokens || 8192;
  const resolvedMaxOutputTokens =
    reasoningEffort === 'xhigh' || reasoningEffort === 'max'
      ? Math.max(baseMax, 32768)
      : reasoningEffort === 'high'
        ? Math.max(baseMax, 16384)
        : reasoningEffort === 'medium' || reasoningEffort === 'low'
          ? Math.max(baseMax, 12288)
          : baseMax;

  const makeBody = (
    reasoningMode: 'with_summary' | 'effort_only' | 'none',
    includeStore: boolean,
    includeCacheKey: boolean
  ): Record<string, unknown> => {
    const body: Record<string, unknown> = {
      model,
      input: inputItems,
      stream: true,
      max_output_tokens: resolvedMaxOutputTokens
    };
    if (includeStore) {
      body.store = false;
    }
    if (includeCacheKey && promptCacheKey) {
      body.prompt_cache_key = promptCacheKey;
    }
    if (systemPrompt.trim()) {
      body.instructions = systemPrompt;
    }
    if (reasoningMode === 'with_summary' && reasoningEffort !== 'off') {
      body.reasoning = { effort: reasoningEffort, summary: 'auto' };
    } else if (reasoningMode === 'effort_only' && reasoningEffort !== 'off') {
      body.reasoning = { effort: reasoningEffort };
    }
    if (tools.length > 0) {
      body.parallel_tool_calls = true;
      body.tools = tools.map((t) => ({
        type: 'function',
        name: t.name,
        description: t.description,
        parameters: t.inputSchema
      }));
    }
    return body;
  };

  const headers = {
    'Content-Type': 'application/json',
    Accept: 'text/event-stream',
    'User-Agent': `Half-Harness/${APP_VERSION}`,
    Authorization: `Bearer ${endpoint.apiKey.trim()}`
  };

  const modes: Array<['with_summary' | 'effort_only' | 'none', boolean, boolean]> =
    reasoningEffort === 'off'
      ? [
          ['none', true, true],
          ['none', true, false],
          ['none', false, false]
        ]
      : [
          ['with_summary', true, true],
          ['effort_only', true, true],
          ['effort_only', true, false],
          ['none', false, false]
        ];

  let res: Response | null = null;
  let lastErr = '';
  for (let i = 0; i < modes.length; i++) {
    const [rMode, incStore, incCacheKey] = modes[i];
    res = await fetchWithRetry(
      url,
      {
        method: 'POST',
        headers,
        body: JSON.stringify(makeBody(rMode, incStore, incCacheKey)),
        signal
      },
      { signal, onRetry }
    );
    if (res.ok) break;
    lastErr = await res.text().catch(() => '');
    const canFallback =
      res.status === 400 &&
      i < modes.length - 1 &&
      /reasoning|summary|effort|store|prompt_cache_key|parallel_tool_calls|unsupported|xhigh|max|minimal|invalid/i.test(
        lastErr
      );
    if (!canFallback) {
      throw new Error(`Responses API HTTP ${res.status}: ${lastErr.slice(0, 420)}`);
    }
  }

  if (!res || !res.ok) {
    throw new Error(`Responses API HTTP ${res?.status ?? 0}: ${lastErr.slice(0, 420)}`);
  }

  if (!res.body) {
    throw new Error('Responses API returned an empty stream.');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';
  let fullReasoning = '';
  let inputTokens = 0;
  let outputTokens = 0;
  let cachedInputTokens: number | undefined = undefined;
  let incompleteReason: string | null = null;
  const toolsByKey = new Map<string, ResponsesToolAcc>();
  const orderedKeys: string[] = [];

  const ensureAcc = (key: string): ResponsesToolAcc => {
    let acc = toolsByKey.get(key);
    if (!acc) {
      acc = { callId: key, name: '', argsJson: '' };
      toolsByKey.set(key, acc);
      orderedKeys.push(key);
    }
    return acc;
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (!data || data === '[DONE]') continue;

      let parsed: {
        type?: string;
        delta?: string;
        item_id?: string;
        output_index?: number;
        arguments?: string;
        item?: {
          id?: string;
          type?: string;
          call_id?: string;
          name?: string;
          arguments?: string;
        };
        response?: {
          usage?: {
            input_tokens?: number;
            output_tokens?: number;
            input_tokens_details?: { cached_tokens?: number };
          };
          error?: { message?: string };
        };
        error?: { message?: string };
      };

      try {
        parsed = JSON.parse(data);
      } catch {
        continue;
      }

      if (parsed.type === 'error' && parsed.error?.message) {
        throw new Error(parsed.error.message);
      }
      if (parsed.type === 'response.failed' && parsed.response?.error?.message) {
        throw new Error(parsed.response.error.message);
      }

      if (
        (parsed.type === 'response.reasoning_summary_text.delta' ||
          parsed.type === 'response.reasoning_text.delta') &&
        typeof parsed.delta === 'string'
      ) {
        fullReasoning += parsed.delta;
        onReasoningDelta?.(parsed.delta);
      } else if (parsed.type === 'response.output_text.delta' && typeof parsed.delta === 'string') {
        fullText += parsed.delta;
        onTextDelta(parsed.delta);
      } else if (
        parsed.type === 'response.output_item.added' &&
        parsed.item?.type === 'function_call'
      ) {
        const key = parsed.item.id || parsed.item.call_id || `idx_${parsed.output_index ?? orderedKeys.length}`;
        const acc = ensureAcc(key);
        if (parsed.item.call_id) acc.callId = parsed.item.call_id;
        if (parsed.item.name) acc.name = parsed.item.name;
        if (parsed.item.arguments) acc.argsJson = parsed.item.arguments;
      } else if (
        parsed.type === 'response.function_call_arguments.delta' &&
        typeof parsed.delta === 'string'
      ) {
        const key = parsed.item_id || `idx_${parsed.output_index ?? 0}`;
        const acc = ensureAcc(key);
        acc.argsJson += parsed.delta;
      } else if (
        parsed.type === 'response.function_call_arguments.done' &&
        typeof parsed.arguments === 'string'
      ) {
        const key = parsed.item_id || `idx_${parsed.output_index ?? 0}`;
        const acc = ensureAcc(key);
        acc.argsJson = parsed.arguments;
      } else if (
        parsed.type === 'response.output_item.done' &&
        parsed.item?.type === 'function_call'
      ) {
        const key = parsed.item.id || parsed.item.call_id || `idx_${parsed.output_index ?? 0}`;
        const acc = ensureAcc(key);
        if (parsed.item.call_id) acc.callId = parsed.item.call_id;
        if (parsed.item.name) acc.name = parsed.item.name;
        if (parsed.item.arguments) acc.argsJson = parsed.item.arguments;
      } else if (
        (parsed.type === 'response.completed' || parsed.type === 'response.incomplete') &&
        parsed.response
      ) {
        if (parsed.type === 'response.incomplete') {
          incompleteReason = 'max_output_tokens';
        }
        if (parsed.response.usage) {
          if (typeof parsed.response.usage.input_tokens === 'number') {
            inputTokens = parsed.response.usage.input_tokens;
          }
          if (typeof parsed.response.usage.output_tokens === 'number') {
            outputTokens = parsed.response.usage.output_tokens;
          }
          const cached = parsed.response.usage.input_tokens_details?.cached_tokens;
          if (typeof cached === 'number' && cached >= 0) cachedInputTokens = cached;
        }
      }
    }
  }

  const toolCalls = orderedKeys
    .map((k) => toolsByKey.get(k)!)
    .filter((acc) => acc.name)
    .map((acc) => {
      let args: Record<string, unknown> = {};
      try {
        args = acc.argsJson.trim() ? JSON.parse(acc.argsJson) : {};
      } catch {
        args = { _raw: acc.argsJson };
      }
      return { id: acc.callId, name: acc.name, args };
    });

  if (incompleteReason && toolCalls.length === 0) {
    const notice = `\n\n> ⚠️ 本步输出已达到单次长度上限（max_output_tokens=${resolvedMaxOutputTokens}）而被截断；你可以回复「继续」接续生成，或在「设置 → 模型与 API」调大该端点的最大输出 Token。`;
    fullText += notice;
    onTextDelta(notice);
  }

  if (inputTokens === 0) {
    const promptChars = systemPrompt.length + messages.reduce((s, m) => s + m.content.length, 0);
    inputTokens = Math.max(1, Math.round(promptChars / 3.5));
  }
  if (outputTokens === 0) {
    const outChars = fullText.length + toolCalls.reduce((s, t) => s + JSON.stringify(t.args).length, 0);
    outputTokens = Math.max(1, Math.round(outChars / 3.5));
  }

  return {
    text: fullText,
    reasoningContent: fullReasoning || undefined,
    toolCalls,
    usage: {
      inputTokens,
      outputTokens,
      cachedInputTokens
    }
  };
}
