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

interface OpenAiToolCallAcc {
  id: string;
  name: string;
  argsJson: string;
}

/**
 * OpenAI-compatible Chat Completions client with 2026 reasoning support:
 * - Passes `reasoning_effort` (`none`/`minimal`/`low`/`medium`/`high`/`xhigh`/`max`)
 * - For DeepSeek V4/V4.1 models, also passes `thinking: { type: "enabled"|"disabled" }`
 *   and preserves `reasoning_content` across multi-turn tool calling loops
 * - Gracefully degrades on HTTP 400 if a relay rejects optional reasoning params
 */
export async function runOpenAiChatTurn(opts: {
  endpoint: ApiEndpointConfig;
  model: string;
  reasoningEffort: ReasoningEffort;
  systemPrompt: string;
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

  const url = resolveApiUrl(endpoint.baseUrl, 'https://api.openai.com/v1', 'chat/completions');
  const isDeepSeek = /deepseek/i.test(model) || /deepseek\.com/i.test(endpoint.baseUrl);
  const supportsNativeVideo =
    /gemini|qwen.*(vl|omni)|qvq|internvl|glm-4v|kimi.*vl/i.test(model) ||
    /generativelanguage\.googleapis\.com|openrouter\.ai/i.test(endpoint.baseUrl);

  const apiMessages: Array<Record<string, unknown>> = [];
  if (systemPrompt.trim()) {
    apiMessages.push({ role: 'system', content: systemPrompt });
  }

  const normalizedMessages = withToolObservations(messages);
  let lastVideoMsgIndex = -1;
  for (let i = normalizedMessages.length - 1; i >= 0; i--) {
    const msg = normalizedMessages[i];
    if (msg.role === 'user' && msg.images?.some((img) => img.mimeType.startsWith('video/'))) {
      lastVideoMsgIndex = i;
      break;
    }
  }

  for (let msgIdx = 0; msgIdx < normalizedMessages.length; msgIdx++) {
    const m = normalizedMessages[msgIdx];
    if (m.role === 'user') {
      if (m.images && m.images.length > 0) {
        const hasVideo = m.images.some((img) => img.mimeType.startsWith('video/'));
        const parts: Array<Record<string, unknown>> = [
          { type: 'text', text: m.content || (hasVideo ? '请分析以上媒体内容。' : '请分析以上图片。') }
        ];
        for (const img of m.images) {
          if (img.mimeType.startsWith('video/')) {
            if (supportsNativeVideo && msgIdx === lastVideoMsgIndex) {
              parts.push({ type: 'image_url', image_url: { url: img.dataUrl } });
              if (img.filePath) {
                parts.push({ type: 'text', text: `[附带视频本地路径: ${img.filePath}]` });
              }
            } else if (supportsNativeVideo) {
              parts.push({
                type: 'text',
                text: `[历史附带视频: ${img.name}${img.filePath ? ` (${img.filePath})` : ''} — 为避免请求体过大已折叠为路径引用]`
              });
            } else {
              parts.push({
                type: 'text',
                text: `[附带视频文件: ${img.name}${img.filePath ? ` (${img.filePath})` : ''} — 当前模型不支持原生视频直传，请结合路径或本地工具处理]`
              });
            }
          } else {
            parts.push({
              type: 'image_url',
              image_url: { url: img.dataUrl }
            });
          }
        }
        apiMessages.push({ role: 'user', content: parts });
      } else {
        apiMessages.push({ role: 'user', content: m.content });
      }
    } else if (m.role === 'assistant') {
      const msg: Record<string, unknown> = {
        role: 'assistant',
        content: m.content || null
      };
      if (isDeepSeek && m.reasoningContent) {
        msg.reasoning_content = m.reasoningContent;
      }
      if (m.toolCalls && m.toolCalls.length > 0) {
        msg.tool_calls = m.toolCalls.map((tc) => ({
          id: tc.id,
          type: 'function',
          function: {
            name: tc.name,
            arguments: JSON.stringify(tc.args ?? {})
          }
        }));
      }
      apiMessages.push(msg);
    } else if (m.role === 'tool') {
      apiMessages.push({
        role: 'tool',
        tool_call_id: m.toolCallId,
        content: m.content
      });
    }
  }

  const baseMax = endpoint.maxTokens || 8192;
  const resolvedMaxTokens =
    reasoningEffort === 'xhigh' || reasoningEffort === 'max'
      ? Math.max(baseMax, 32768)
      : reasoningEffort === 'high'
        ? Math.max(baseMax, 16384)
        : reasoningEffort === 'medium' || reasoningEffort === 'low'
          ? Math.max(baseMax, 12288)
          : baseMax;

  const makeBody = (
    includeReasoning: boolean,
    includeDeepSeekThinking: boolean,
    includeStreamUsage: boolean
  ): Record<string, unknown> => {
    const body: Record<string, unknown> = {
      model,
      messages: apiMessages,
      stream: true,
      max_tokens: resolvedMaxTokens
    };
    if (includeStreamUsage) {
      body.stream_options = { include_usage: true };
    }
    if (includeReasoning && reasoningEffort !== 'off') {
      body.reasoning_effort = reasoningEffort;
    }
    if (includeDeepSeekThinking && isDeepSeek) {
      body.thinking = { type: reasoningEffort === 'off' ? 'disabled' : 'enabled' };
    }
    if (tools.length > 0) {
      body.tools = tools.map((t) => ({
        type: 'function',
        function: {
          name: t.name,
          description: t.description,
          parameters: t.inputSchema
        }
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

  const attempts: Array<[boolean, boolean, boolean]> =
    reasoningEffort === 'off' && !isDeepSeek
      ? [
          [false, false, true],
          [false, false, false]
        ]
      : isDeepSeek
        ? [
            [true, true, true],
            [false, true, true],
            [true, false, true],
            [false, false, true],
            [false, true, false],
            [false, false, false]
          ]
        : [
            [true, false, true],
            [false, false, true],
            [true, false, false],
            [false, false, false]
          ];

  let res: Response | null = null;
  let lastErr = '';
  for (let i = 0; i < attempts.length; i++) {
    const [incReason, incDs, incUsage] = attempts[i];
    res = await fetchWithRetry(
      url,
      {
        method: 'POST',
        headers,
        body: JSON.stringify(makeBody(incReason, incDs, incUsage)),
        signal
      },
      { signal, onRetry }
    );
    if (res.ok) {
      if (i > 0 && !incReason && reasoningEffort !== 'off') {
        onRetry?.({
          attempt: 1,
          maxRetries: 1,
          delayMs: 0,
          reason: incDs
            ? '服务端不支持思考强度档位，已降级为 DeepSeek 开关思考模式'
            : '服务端不支持思考参数，已降级为普通推理模式'
        });
      }
      break;
    }
    lastErr = await res.text().catch(() => '');
    const canFallback =
      res.status === 400 &&
      i < attempts.length - 1 &&
      /reasoning_effort|thinking|stream_options|include_usage|unsupported|unknown|invalid/i.test(lastErr);
    if (!canFallback) {
      throw new Error(`OpenAI Chat API HTTP ${res.status}: ${lastErr.slice(0, 420)}`);
    }
  }

  if (!res || !res.ok) {
    throw new Error(`OpenAI Chat API HTTP ${res?.status ?? 0}: ${lastErr.slice(0, 420)}`);
  }

  if (!res.body) {
    throw new Error('OpenAI Chat API returned an empty stream.');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';
  let fullReasoning = '';
  let inputTokens = 0;
  let outputTokens = 0;
  let cachedInputTokens: number | undefined = undefined;
  let finishReason: string | null = null;
  const toolAcc = new Map<number, OpenAiToolCallAcc>();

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
        usage?: {
          prompt_tokens?: number;
          completion_tokens?: number;
          prompt_cache_hit_tokens?: number;
          prompt_tokens_details?: { cached_tokens?: number };
        };
        choices?: Array<{
          finish_reason?: string | null;
          delta?: {
            content?: string | null;
            reasoning_content?: string | null;
            reasoning?: string | null;
            tool_calls?: Array<{
              index?: number;
              id?: string;
              function?: { name?: string; arguments?: string };
            }>;
          };
        }>;
      };
      try {
        parsed = JSON.parse(data);
      } catch {
        continue;
      }

      if (parsed.usage) {
        if (typeof parsed.usage.prompt_tokens === 'number') inputTokens = parsed.usage.prompt_tokens;
        if (typeof parsed.usage.completion_tokens === 'number') {
          outputTokens = parsed.usage.completion_tokens;
        }
        const cached =
          parsed.usage.prompt_tokens_details?.cached_tokens ??
          parsed.usage.prompt_cache_hit_tokens;
        if (typeof cached === 'number' && cached >= 0) cachedInputTokens = cached;
      }

      const choice0 = parsed.choices?.[0];
      if (choice0?.finish_reason) finishReason = choice0.finish_reason;
      const delta = choice0?.delta;
      if (!delta) continue;

      const rChunk =
        typeof delta.reasoning_content === 'string' && delta.reasoning_content.length > 0
          ? delta.reasoning_content
          : typeof delta.reasoning === 'string' && delta.reasoning.length > 0
            ? delta.reasoning
            : '';
      if (rChunk) {
        fullReasoning += rChunk;
        onReasoningDelta?.(rChunk);
      }

      if (typeof delta.content === 'string' && delta.content.length > 0) {
        fullText += delta.content;
        onTextDelta(delta.content);
      }

      if (Array.isArray(delta.tool_calls)) {
        for (const tc of delta.tool_calls) {
          const idx = tc.index ?? 0;
          const existing = toolAcc.get(idx) ?? {
            id: tc.id ?? `call_${idx}_${Date.now()}`,
            name: '',
            argsJson: ''
          };
          if (tc.id) existing.id = tc.id;
          if (tc.function?.name) existing.name += tc.function.name;
          if (tc.function?.arguments) existing.argsJson += tc.function.arguments;
          toolAcc.set(idx, existing);
        }
      }
    }
  }

  const toolCalls = Array.from(toolAcc.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([, acc]) => {
      let args: Record<string, unknown> = {};
      try {
        args = acc.argsJson.trim() ? JSON.parse(acc.argsJson) : {};
      } catch {
        args = { _raw: acc.argsJson };
      }
      return { id: acc.id, name: acc.name, args };
    });

  if (finishReason === 'length' && toolCalls.length === 0) {
    const notice = `\n\n> ⚠️ 本步输出已达到单次长度上限（max_tokens=${resolvedMaxTokens}）而被截断；你可以回复「继续」接续生成，或在「设置 → 模型与 API」调大该端点的最大输出 Token。`;
    fullText += notice;
    onTextDelta(notice);
  }

  if (inputTokens === 0) {
    const promptChars = systemPrompt.length + messages.reduce((s, m) => s + m.content.length, 0);
    inputTokens = Math.max(1, Math.round(promptChars / 3.5));
  }
  if (outputTokens === 0) {
    const outChars =
      fullText.length +
      fullReasoning.length +
      toolCalls.reduce((s, t) => s + JSON.stringify(t.args).length, 0);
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
