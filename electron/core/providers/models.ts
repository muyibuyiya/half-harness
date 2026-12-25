import type { ModelCatalog } from '../catalog';
import { inferReasoningProfile, profileFromEffortList } from '../reasoning';
import type { ApiProtocol, DiscoveredModelInfo, ModelDiscoveryResult } from '../types';
import { resolveApiUrl } from './url';

interface RawModelObject {
  id?: string;
  name?: string;
  context_length?: number;
  context_window?: number;
  max_context_tokens?: number;
  input_token_limit?: number;
  supported_parameters?: string[];
  reasoning_options?: string[];
  capabilities?: {
    reasoning?: boolean | string[];
    thinking?: boolean | string[];
  };
}

function resolveModelInfo(
  raw: RawModelObject,
  protocol: ApiProtocol,
  catalog?: ModelCatalog
): DiscoveredModelInfo | null {
  const id = (raw.id ?? raw.name ?? '').trim();
  if (!id) return null;

  const apiContextWindow =
    raw.context_length ?? raw.context_window ?? raw.max_context_tokens ?? raw.input_token_limit;

  // Layer 1: Explicit API metadata from /v1/models
  if (Array.isArray(raw.reasoning_options) && raw.reasoning_options.length > 0) {
    return {
      id,
      reasoningProfile: profileFromEffortList(raw.reasoning_options),
      contextWindow: typeof apiContextWindow === 'number' ? apiContextWindow : undefined,
      source: 'api'
    };
  }

  if (Array.isArray(raw.capabilities?.reasoning) && raw.capabilities.reasoning.length > 0) {
    return {
      id,
      reasoningProfile: profileFromEffortList(raw.capabilities.reasoning),
      contextWindow: typeof apiContextWindow === 'number' ? apiContextWindow : undefined,
      source: 'api'
    };
  }

  if (Array.isArray(raw.capabilities?.thinking) && raw.capabilities.thinking.length > 0) {
    return {
      id,
      reasoningProfile: profileFromEffortList(raw.capabilities.thinking),
      contextWindow: typeof apiContextWindow === 'number' ? apiContextWindow : undefined,
      source: 'api'
    };
  }

  const params = raw.supported_parameters ?? [];
  const apiDeclaresReasoning =
    raw.capabilities?.reasoning === true ||
    raw.capabilities?.thinking === true ||
    params.includes('reasoning') ||
    params.includes('reasoning_effort') ||
    params.includes('include_reasoning') ||
    params.includes('thinking');

  if (apiDeclaresReasoning) {
    const inferred = inferReasoningProfile(id, protocol);
    return {
      id,
      reasoningProfile: inferred === 'none' ? 'off_lmh' : inferred,
      contextWindow: typeof apiContextWindow === 'number' ? apiContextWindow : undefined,
      source: 'api'
    };
  }

  // Layer 2: Cached Open-Source Model Catalog (models.dev / OpenRouter)
  const catHit = catalog?.lookup(id, protocol);
  if (catHit) {
    return {
      id,
      reasoningProfile:
        catHit.reasoningProfile ?? (catHit.reasoning ? inferReasoningProfile(id, protocol) : 'none'),
      contextWindow:
        typeof apiContextWindow === 'number' ? apiContextWindow : catHit.contextWindow,
      source: 'catalog'
    };
  }

  // Layer 3: Forward-compatible major-version heuristics
  return {
    id,
    reasoningProfile: inferReasoningProfile(id, protocol),
    contextWindow: typeof apiContextWindow === 'number' ? apiContextWindow : undefined,
    source: 'heuristic'
  };
}

export async function discoverProviderModels(opts: {
  protocol: ApiProtocol;
  baseUrl: string;
  apiKey: string;
  catalog?: ModelCatalog;
}): Promise<ModelDiscoveryResult> {
  const { protocol, baseUrl, apiKey, catalog } = opts;
  if (!apiKey.trim()) {
    return { ok: false, models: [], error: '请先填写 API Key 再自动识别模型。' };
  }

  try {
    const isAnthropic = protocol === 'anthropic';
    const endpoint = resolveApiUrl(
      baseUrl,
      isAnthropic ? 'https://api.anthropic.com/v1' : 'https://api.openai.com/v1',
      'models'
    );

    const headers: Record<string, string> = isAnthropic
      ? { 'x-api-key': apiKey.trim(), 'anthropic-version': '2023-06-01' }
      : { Authorization: `Bearer ${apiKey.trim()}` };

    const res = await fetch(endpoint, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(12_000)
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return { ok: false, models: [], error: `探测失败 (HTTP ${res.status}): ${text.slice(0, 220)}` };
    }

    const json = (await res.json()) as {
      data?: RawModelObject[];
      models?: RawModelObject[];
    };

    const rawItems = Array.isArray(json.data)
      ? json.data
      : Array.isArray(json.models)
        ? json.models
        : [];

    const byId = new Map<string, DiscoveredModelInfo>();
    for (const item of rawItems) {
      const resolved = resolveModelInfo(item, protocol, catalog);
      if (resolved && !byId.has(resolved.id)) {
        byId.set(resolved.id, resolved);
      }
    }

    const discovered = Array.from(byId.values()).sort((a, b) => a.id.localeCompare(b.id));
    return {
      ok: true,
      models: discovered.map((d) => d.id),
      discovered
    };
  } catch (err) {
    return {
      ok: false,
      models: [],
      error: err instanceof Error ? err.message : String(err)
    };
  }
}
