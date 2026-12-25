import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { inferReasoningProfile, profileFromEffortList } from './reasoning';
import type { ApiProtocol, CatalogSyncResult, ReasoningProfileKind } from './types';

export interface CatalogModelMeta {
  reasoning: boolean;
  reasoningProfile?: ReasoningProfileKind;
  contextWindow?: number;
  costInputPerM?: number;
  costOutputPerM?: number;
}

interface StoredCatalog {
  updatedAt: number;
  source: string;
  models: Record<string, CatalogModelMeta>;
}

/**
 * Layer-2 Open-Source Model Capability Catalog (cached locally in userData).
 * Syncs from public read-only models.dev or OpenRouter catalog (no API key needed)
 * so newly released frontier models get accurate reasoning profiles and context windows automatically.
 */
export class ModelCatalog {
  private cache: StoredCatalog | null = null;

  constructor(private filePath: string) {
    this.loadFromDisk();
  }

  private loadFromDisk(): void {
    if (!existsSync(this.filePath)) return;
    try {
      const parsed = JSON.parse(readFileSync(this.filePath, 'utf8')) as StoredCatalog;
      if (parsed && parsed.models && typeof parsed.models === 'object') {
        this.cache = parsed;
      }
    } catch {
      this.cache = null;
    }
  }

  private saveToDisk(data: StoredCatalog): void {
    mkdirSync(path.dirname(this.filePath), { recursive: true });
    writeFileSync(this.filePath, JSON.stringify(data), 'utf8');
    this.cache = data;
  }

  getInfo(): { count: number; updatedAt: number | null; source: string | null } {
    return {
      count: this.cache ? Object.keys(this.cache.models).length : 0,
      updatedAt: this.cache?.updatedAt ?? null,
      source: this.cache?.source ?? null
    };
  }

  lookup(modelId: string, protocol: ApiProtocol): CatalogModelMeta | null {
    if (!this.cache) return null;
    const raw = modelId.trim().toLowerCase();
    const bare = raw.includes('/') ? raw.slice(raw.lastIndexOf('/') + 1) : raw;
    const hit = this.cache.models[raw] ?? this.cache.models[bare];
    if (!hit) return null;
    return {
      ...hit,
      reasoningProfile:
        hit.reasoningProfile ??
        (hit.reasoning ? inferReasoningProfile(modelId, protocol) : 'none')
    };
  }

  estimateCost(
    modelId: string,
    protocol: ApiProtocol,
    inputTokens: number,
    outputTokens: number
  ): number | undefined {
    const hit = this.lookup(modelId, protocol);
    if (!hit) return undefined;
    if (typeof hit.costInputPerM !== 'number' && typeof hit.costOutputPerM !== 'number') {
      return undefined;
    }
    const inCost = ((hit.costInputPerM ?? 0) * inputTokens) / 1_000_000;
    const outCost = ((hit.costOutputPerM ?? 0) * outputTokens) / 1_000_000;
    return Math.round((inCost + outCost) * 1000000) / 1000000;
  }

  async syncFromPublicSources(): Promise<CatalogSyncResult> {
    // Source A: models.dev/api.json (OpenCode's open-source model registry)
    try {
      const res = await fetch('https://models.dev/api.json', {
        signal: AbortSignal.timeout(12_000)
      });
      if (res.ok) {
        const json = (await res.json()) as Record<
          string,
          {
            models?: Record<
              string,
              {
                id?: string;
                reasoning?: boolean;
                limit?: { context?: number };
                cost?: { input?: number; output?: number };
              }
            >;
          }
        >;
        const map: Record<string, CatalogModelMeta> = {};
        for (const [providerKey, prov] of Object.entries(json)) {
          for (const [modelKey, meta] of Object.entries(prov?.models ?? {})) {
            const id = (meta.id || modelKey).toLowerCase();
            const entry: CatalogModelMeta = {
              reasoning: Boolean(meta.reasoning),
              contextWindow: typeof meta.limit?.context === 'number' ? meta.limit.context : undefined,
              costInputPerM: typeof meta.cost?.input === 'number' ? meta.cost.input : undefined,
              costOutputPerM: typeof meta.cost?.output === 'number' ? meta.cost.output : undefined
            };
            map[id] = entry;
            map[`${providerKey.toLowerCase()}/${id}`] = entry;
          }
        }
        const count = Object.keys(map).length;
        if (count > 0) {
          const stored: StoredCatalog = { updatedAt: Date.now(), source: 'models.dev', models: map };
          this.saveToDisk(stored);
          return { ok: true, count, source: stored.source, updatedAt: stored.updatedAt };
        }
      }
    } catch {
      // fall through to Source B
    }

    // Source B: OpenRouter public models directory (no auth required)
    try {
      const res = await fetch('https://openrouter.ai/api/v1/models', {
        signal: AbortSignal.timeout(12_000)
      });
      if (res.ok) {
        const json = (await res.json()) as {
          data?: Array<{
            id?: string;
            context_length?: number;
            supported_parameters?: string[];
            reasoning_options?: string[];
            pricing?: { prompt?: string; completion?: string };
          }>;
        };
        const map: Record<string, CatalogModelMeta> = {};
        for (const item of json.data ?? []) {
          if (!item.id) continue;
          const id = item.id.toLowerCase();
          const bare = id.includes('/') ? id.slice(id.lastIndexOf('/') + 1) : id;
          const params = item.supported_parameters ?? [];
          const hasReasoning =
            params.includes('reasoning') ||
            params.includes('reasoning_effort') ||
            params.includes('include_reasoning') ||
            (Array.isArray(item.reasoning_options) && item.reasoning_options.length > 0);
          const profile = Array.isArray(item.reasoning_options) && item.reasoning_options.length > 0
            ? profileFromEffortList(item.reasoning_options)
            : undefined;
          const promptNum = item.pricing?.prompt ? Number(item.pricing.prompt) * 1_000_000 : NaN;
          const compNum = item.pricing?.completion ? Number(item.pricing.completion) * 1_000_000 : NaN;
          const entry: CatalogModelMeta = {
            reasoning: hasReasoning,
            reasoningProfile: profile,
            contextWindow: typeof item.context_length === 'number' ? item.context_length : undefined,
            costInputPerM: Number.isFinite(promptNum) && promptNum >= 0 ? promptNum : undefined,
            costOutputPerM: Number.isFinite(compNum) && compNum >= 0 ? compNum : undefined
          };
          map[id] = entry;
          if (!map[bare]) map[bare] = entry;
        }
        const count = Object.keys(map).length;
        if (count > 0) {
          const stored: StoredCatalog = {
            updatedAt: Date.now(),
            source: 'openrouter.ai',
            models: map
          };
          this.saveToDisk(stored);
          return { ok: true, count, source: stored.source, updatedAt: stored.updatedAt };
        }
      }
    } catch (err) {
      return {
        ok: false,
        count: 0,
        error: err instanceof Error ? err.message : String(err)
      };
    }

    return { ok: false, count: 0, error: '无法连接公开模型目录，当前将自动使用本地版本号前向推断。' };
  }
}
