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

interface AnthropicToolAcc {
  id: string;
  name: string;
  argsJson: string;
}

const LEGACY_THINKING_BUDGET: Record<Exclude<ReasoningEffort, 'off'>, number> = {
  minimal: 1024,
  low: 2048,
  medium: 6000,
  high: 12000,
  xhigh: 24000,
  max: 32000
};

/**
 * Anthropic Messages API client supporting both 2026 Adaptive Thinking
 * (`thinking: { type: "adaptive" }` + `output_config: { effort }`) and automatic
 * fallback to legacy `budget_tokens` or non-thinking on older models/relays.
 */
function splitDataUrl(dataUrl: string, fallbackMime: string): { mimeType: string; base64: string } {
  const m = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (m) return { mimeType: m[1], base64: m[2] };
  return { mimeType: fallbackMime || 'image/png', base64: dataUrl };
}

export async function runAnthropicTurn(opts: {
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

  const url = resolveApiUrl(endpoint.baseUrl, 'https://api.anthropic.com/v1', 'messages');

  const apiMessages: Array<{ role: 'user' | 'assistant'; content: unknown }> = [];
  let lastGroup = messages.length;
  // New user instructions can follow the latest tool results.
  while (lastGroup && messages[lastGroup - 1].role === 'user') lastGroup--;
  while (lastGroup && messages[lastGroup - 1].role === 'tool') lastGroup--;
  for (const [index, m] of messages.entries()) {
    if (m.role === 'user') {
      if (m.images && m.images.length > 0) {
        const blocks: Array<Record<string, unknown>> = m.images.map((img) => {
          if (img.mimeType.startsWith('video/')) {
            return {
              type: 'text',
              text: `[附带视频文件: ${img.name}${img.filePath ? ` (${img.filePath})` : ''} — 当前 Anthropic 协议不支持原生视频直传，请结合路径或本地工具处理]`
            };
          }
          const { mimeType, base64 } = splitDataUrl(img.dataUrl, img.mimeType);
          return {
            type: 'image',
            source: { type: 'base64', media_type: mimeType, data: base64 }
          };
        });
        blocks.push({ type: 'text', text: m.content || '请分析以上图片。' });
        apiMessages.push({ role: 'user', content: blocks });
      } else {
        apiMessages.push({ role: 'user', content: m.content });
      }
    } else if (m.role === 'assistant') {
      const blocks: Array<Record<string, unknown>> = [];
      if (m.content) blocks.push({ type: 'text', text: m.content });
      for (const tc of m.toolCalls ?? []) {
        blocks.push({ type: 'tool_use', id: tc.id, name: tc.name, input: tc.args ?? {} });
      }
      apiMessages.push({
        role: 'assistant',
        content: blocks.length ? blocks : [{ type: 'text', text: '' }]
      });
    } else if (m.role === 'tool') {
      const toolResultBlock = {
        type: 'tool_result',
        tool_use_id: m.toolCallId,
        content: index >= lastGroup && m.images?.length
          ? [{ type: 'text', text: m.content }, ...m.images.map(img => ({
              type: 'image', source: { type: 'base64', media_type: img.mimeType,
                data: splitDataUrl(img.dataUrl, img.mimeType).base64 }
            }))]
          : m.content
      };
      const prev = apiMessages[apiMessages.length - 1];
      if (prev && prev.role === 'user' && Array.isArray(prev.content)) {
        (prev.content as Array<unknown>).push(toolResultBlock);
      } else {
        apiMessages.push({ role: 'user', content: [toolResultBlock] });
      }
    }
  }

  type ThinkingMode = 'adaptive' | 'legacy_budget' | 'none';

  const makeBody = (mode: ThinkingMode, useCacheControl: boolean): Record<string, unknown> => {
    const baseMax = endpoint.maxTokens || 8192;

    // Clone messages so we can safely attach an ephemeral cache breakpoint near the tail
    const preparedMessages = apiMessages.map((m) => ({
      role: m.role,
      content: Array.isArray(m.content)
        ? m.content.map((b) => (b && typeof b === 'object' ? { ...(b as Record<string, unknown>) } : b))
        : m.content
    }));

    if (useCacheControl && preparedMessages.length >= 2) {
      // Cache the prefix up to the second-to-last message so multi-turn & tool loops get 70%+ cache hits
      const targetIdx = preparedMessages.length - 2;
      const target = preparedMessages[targetIdx];
      if (typeof target.content === 'string' && target.content.trim()) {
        target.content = [
          { type: 'text', text: target.content, cache_control: { type: 'ephemeral' } }
        ];
      } else if (Array.isArray(target.content) && target.content.length > 0) {
        const lastBlock = target.content[target.content.length - 1];
        if (lastBlock && typeof lastBlock === 'object') {
          (lastBlock as Record<string, unknown>).cache_control = { type: 'ephemeral' };
        }
      }
    }

    const body: Record<string, unknown> = {
      model,
      max_tokens: baseMax,
      messages: preparedMessages,
      stream: true
    };

    if (mode === 'adaptive' && reasoningEffort !== 'off') {
      const mappedEffort = reasoningEffort === 'minimal' ? 'low' : reasoningEffort;
      body.thinking = { type: 'adaptive' };
      body.output_config = { effort: mappedEffort };
      if (mappedEffort === 'xhigh' || mappedEffort === 'max') {
        body.max_tokens = Math.max(baseMax, 32768);
      } else if (mappedEffort === 'high') {
        body.max_tokens = Math.max(baseMax, 16384);
      } else if (mappedEffort === 'medium' || mappedEffort === 'low') {
        body.max_tokens = Math.max(baseMax, 12288);
      }
    } else if (mode === 'legacy_budget' && reasoningEffort !== 'off') {
      const budget = LEGACY_THINKING_BUDGET[reasoningEffort];
      body.thinking = { type: 'enabled', budget_tokens: budget };
      body.max_tokens = Math.max(baseMax, budget + 4096);
    }

    if (systemPrompt.trim()) {
      body.system = useCacheControl
        ? [{ type: 'text', text: systemPrompt, cache_control: { type: 'ephemeral' } }]
        : systemPrompt;
    }
    if (tools.length > 0) {
      body.tools = tools.map((t, idx) => ({
        name: t.name,
        description: t.description,
        input_schema: t.inputSchema,
        ...(useCacheControl && idx === tools.length - 1
          ? { cache_control: { type: 'ephemeral' } }
          : {})
      }));
    }
    return body;
  };

  const headers = {
    'Content-Type': 'application/json',
    Accept: 'text/event-stream',
    'User-Agent': `Half-Harness/${APP_VERSION}`,
    'x-api-key': endpoint.apiKey.trim(),
    'anthropic-version': '2023-06-01'
  };

  const tryChain: Array<[ThinkingMode, boolean]> =
    reasoningEffort === 'off'
      ? [
          ['none', true],
          ['none', false]
        ]
      : [
          ['adaptive', true],
          ['legacy_budget', true],
          ['none', true],
          ['none', false]
        ];

  let res: Response | null = null;
  let lastErrText = '';
  for (let i = 0; i < tryChain.length; i++) {
    const [mode, useCache] = tryChain[i];
    res = await fetchWithRetry(
      url,
      {
        method: 'POST',
        headers,
        body: JSON.stringify(makeBody(mode, useCache)),
        signal
      },
      { signal, onRetry }
    );
    if (res.ok) break;
    lastErrText = await res.text().catch(() => '');
    const canFallback =
      res.status === 400 &&
      i < tryChain.length - 1 &&
      /thinking|output_config|adaptive|effort|budget_tokens|cache_control|ephemeral|unsupported|invalid/i.test(
        lastErrText
      );
    if (!canFallback) {
      throw new Error(`Anthropic API HTTP ${res.status}: ${lastErrText.slice(0, 420)}`);
    }
  }

  if (!res || !res.ok) {
    throw new Error(`Anthropic API HTTP ${res?.status ?? 0}: ${lastErrText.slice(0, 420)}`);
  }

  if (!res.body) {
    throw new Error('Anthropic API returned an empty stream.');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';
  let fullReasoning = '';
  let inputTokens = 0;
  let outputTokens = 0;
  let cachedInputTokens: number | undefined = undefined;
  let cacheWriteTokens: number | undefined = undefined;
  let stopReason: string | null = null;
  const toolAcc = new Map<number, AnthropicToolAcc>();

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
      if (!data) continue;

      let parsed: {
        type?: string;
        index?: number;
        message?: {
          usage?: {
            input_tokens?: number;
            output_tokens?: number;
            cache_read_input_tokens?: number;
            cache_creation_input_tokens?: number;
          };
        };
        usage?: {
          output_tokens?: number;
          cache_read_input_tokens?: number;
          cache_creation_input_tokens?: number;
        };
        content_block?: { type?: string; id?: string; name?: string };
        delta?: { type?: string; text?: string; thinking?: string; partial_json?: string; stop_reason?: string | null };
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

      if (parsed.type === 'message_start' && parsed.message?.usage) {
        if (typeof parsed.message.usage.input_tokens === 'number') {
          inputTokens = parsed.message.usage.input_tokens;
        }
        if (typeof parsed.message.usage.output_tokens === 'number') {
          outputTokens = parsed.message.usage.output_tokens;
        }
        if (typeof parsed.message.usage.cache_read_input_tokens === 'number') {
          cachedInputTokens = parsed.message.usage.cache_read_input_tokens;
        }
        if (typeof parsed.message.usage.cache_creation_input_tokens === 'number') {
          cacheWriteTokens = parsed.message.usage.cache_creation_input_tokens;
        }
      } else if (parsed.type === 'message_delta') {
        if (parsed.delta?.stop_reason) {
          stopReason = parsed.delta.stop_reason;
        }
        if (parsed.usage) {
          if (typeof parsed.usage.output_tokens === 'number') {
            outputTokens = parsed.usage.output_tokens;
          }
          if (typeof parsed.usage.cache_read_input_tokens === 'number') {
            cachedInputTokens = parsed.usage.cache_read_input_tokens;
          }
          if (typeof parsed.usage.cache_creation_input_tokens === 'number') {
            cacheWriteTokens = parsed.usage.cache_creation_input_tokens;
          }
        }
      } else if (parsed.type === 'content_block_start' && parsed.content_block?.type === 'tool_use') {
        const idx = parsed.index ?? toolAcc.size;
        toolAcc.set(idx, {
          id: parsed.content_block.id ?? `toolu_${idx}_${Date.now()}`,
          name: parsed.content_block.name ?? '',
          argsJson: ''
        });
      } else if (parsed.type === 'content_block_delta' && parsed.delta) {
        if (parsed.delta.type === 'thinking_delta' && parsed.delta.thinking) {
          fullReasoning += parsed.delta.thinking;
          onReasoningDelta?.(parsed.delta.thinking);
        } else if (parsed.delta.type === 'text_delta' && parsed.delta.text) {
          fullText += parsed.delta.text;
          onTextDelta(parsed.delta.text);
        } else if (parsed.delta.type === 'input_json_delta' && parsed.delta.partial_json) {
          const idx = parsed.index ?? 0;
          const acc = toolAcc.get(idx);
          if (acc) acc.argsJson += parsed.delta.partial_json;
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

  if (stopReason === 'max_tokens' && toolCalls.length === 0) {
    const notice = '\n\n> ⚠️ 本步输出已达到单次长度上限（max_tokens）而被截断；你可以回复「继续」接续生成，或在「设置 → 模型与 API」调大该端点的最大输出 Token。';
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
      inputTokens: inputTokens + (cachedInputTokens ?? 0) + (cacheWriteTokens ?? 0),
      outputTokens,
      cachedInputTokens,
      cacheWriteTokens
    }
  };
}
