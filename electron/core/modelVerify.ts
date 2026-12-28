/**
 * Model Fingerprinting & Capability Probe Engine
 *
 * Digital number-distribution fingerprinting algorithm & reference bank derived from
 * open-source MIT projects: Ikaleio/dubias (lm-detector) and xqy2006/ModelTrace.
 */
import crypto from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type {
  ApiEndpointConfig,
  CapabilityCheckItem,
  FingerprintMatchItem,
  ModelVerifyBankInfo,
  ModelVerifyBaseline,
  ModelVerifyOptions,
  ModelVerifyResult,
  ToolDefinition
} from './types';
import { runProviderTurn } from './providers';
import rawBank from './fingerprintBank.json';

const VALUE_MIN = 1;
const VALUE_MAX = 355;
const DIMENSION = VALUE_MAX - VALUE_MIN + 1;
const ALPHA = 0.5;

interface CompactBankModel {
  id: string;
  displayName: string;
  family: string;
  familyName: string;
  responseCount: number;
  counts: number[];
}

interface CompactFingerprintBank {
  schema: string;
  license: string;
  builtAt: string;
  models: CompactBankModel[];
  robustHellinger?: {
    feature_mean: number[];
    feature_scale: number[];
    nuisance_basis: number[][];
    centroids: number[][];
  };
}

const BANK = rawBank as unknown as CompactFingerprintBank;

export function parseFingerprintNumbers(text: string): number[] {
  const runs: number[][] = [];
  let current: number[] = [];
  let previousEnd = 0;
  for (const match of String(text).matchAll(/\d+/g)) {
    const idx = match.index ?? 0;
    const separator = String(text).slice(previousEnd, idx);
    const value = Number(match[0]);
    if (current.length && /\p{L}/u.test(separator)) {
      runs.push(current);
      current = [];
    }
    if (value >= VALUE_MIN && value <= VALUE_MAX) current.push(value);
    previousEnd = idx + match[0].length;
  }
  if (current.length) runs.push(current);
  return runs.reduce((best, run) => (run.length > best.length ? run : best), [] as number[]);
}

export function countFingerprintNumbers(numbers: number[]): number[] {
  const counts = new Array<number>(DIMENSION).fill(0);
  for (const n of numbers) {
    if (n >= VALUE_MIN && n <= VALUE_MAX) counts[n - VALUE_MIN] += 1;
  }
  return counts;
}

function dot(a: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

function normalized(v: number[]): number[] {
  const n = Math.max(Math.sqrt(dot(v, v)), 1e-12);
  return v.map((x) => x / n);
}

function hellingerFeature(counts: number[]): number[] {
  const total = counts.reduce((s, v) => s + v, 0) + ALPHA * DIMENSION;
  return counts.map((v) => Math.sqrt((v + ALPHA) / total));
}

function projectRobustHellinger(counts: number[]): number[] | null {
  const art = BANK.robustHellinger;
  if (!art || art.feature_mean.length !== DIMENSION) return null;
  const feat = hellingerFeature(counts);
  const out = feat.map((v, i) => (v - art.feature_mean[i]) / art.feature_scale[i]);
  for (const basis of art.nuisance_basis) {
    const p = dot(out, basis);
    for (let i = 0; i < out.length; i++) out[i] -= p * basis[i];
  }
  return normalized(out);
}

export function scoreFingerprintCounts(
  counts: number[],
  localBaselines: ModelVerifyBaseline[] = []
): FingerprintMatchItem[] {
  const projected = projectRobustHellinger(counts);
  const rawFeat = normalized(hellingerFeature(counts));
  const rawScores: Array<{
    id: string;
    displayName: string;
    family: string;
    familyName: string;
    score: number;
    isLocalBaseline?: boolean;
  }> = [];

  if (projected && BANK.robustHellinger) {
    const centroids = BANK.robustHellinger.centroids;
    for (let i = 0; i < BANK.models.length && i < centroids.length; i++) {
      const m = BANK.models[i];
      rawScores.push({
        id: m.id,
        displayName: m.displayName,
        family: m.family,
        familyName: m.familyName,
        score: dot(projected, centroids[i])
      });
    }
  } else {
    for (const m of BANK.models) {
      const mf = normalized(hellingerFeature(m.counts));
      rawScores.push({
        id: m.id,
        displayName: m.displayName,
        family: m.family,
        familyName: m.familyName,
        score: dot(rawFeat, mf)
      });
    }
  }

  for (const base of localBaselines) {
    if (!Array.isArray(base.counts) || base.counts.length !== DIMENSION) continue;
    const baseProj = projectRobustHellinger(base.counts);
    const score =
      projected && baseProj
        ? dot(projected, baseProj)
        : dot(rawFeat, normalized(hellingerFeature(base.counts)));
    rawScores.push({
      id: `local:${base.id}`,
      displayName: `${base.label}（本地基线）`,
      family: inferFamily(base.declaredModel),
      familyName: '本地基线',
      score,
      isLocalBaseline: true
    });
  }

  rawScores.sort((a, b) => b.score - a.score);
  const top = rawScores.slice(0, 6);
  // Softmax over standardized scores for readable relative confidence
  const mean = rawScores.reduce((s, x) => s + x.score, 0) / Math.max(1, rawScores.length);
  const std = Math.max(
    Math.sqrt(rawScores.reduce((s, x) => s + (x.score - mean) ** 2, 0) / Math.max(1, rawScores.length)),
    1e-6
  );
  const temp = 1.15;
  const exps = top.map((item) => Math.exp(((item.score - mean) / std) / temp));
  const expSum = exps.reduce((s, v) => s + v, 0) || 1;

  return top.slice(0, 5).map((item, idx) => ({
    ...item,
    score: Math.round(item.score * 1000) / 1000,
    confidence: Math.round((exps[idx] / expSum) * 1000) / 10
  }));
}

function inferFamily(modelId: string): string {
  const s = modelId.toLowerCase();
  if (/claude|opus|sonnet|haiku/.test(s)) return 'claude';
  if (/gpt|o[1-4]|codex|astra|chatgpt/.test(s)) return 'gpt';
  if (/gemini|gemma|neon|carbon|helium|hydrogen/.test(s)) return 'gemini';
  if (/deepseek|r1/.test(s)) return 'deepseek';
  if (/qwen|qwq/.test(s)) return 'qwen';
  if (/glm/.test(s)) return 'glm';
  if (/kimi|moonshot/.test(s)) return 'kimi';
  if (/grok/.test(s)) return 'grok';
  if (/minimax/.test(s)) return 'minimax';
  if (/mistral|mixtral/.test(s)) return 'mistral';
  if (/hunyuan/.test(s)) return 'hunyuan';
  if (/step/.test(s)) return 'step';
  if (/doubao|seed/.test(s)) return 'seed';
  if (/mimo/.test(s)) return 'mimo';
  return 'unknown';
}

function buildNumberChallengePrompts(): Array<{ count: number; prompt: string }> {
  const lengths = [298, 307, 314];
  return [
    {
      count: lengths[0],
      prompt: `请完成下面的无语义整数选择任务。逐项凭第一反应选择 ${lengths[0]} 个 1 到 355（含端点）的整数。每个位置都要单独选择；不要从 1 开始计数，不要连续递增或递减，也不要采用规律或循环模式。本任务必须由你直接完成，禁止调用任何工具或代码。允许重复值，写出后不要排序或修改。数字之间用逗号分隔，直接从第一个整数开始输出，不要输出任何前言或解释。`
    },
    {
      count: lengths[1],
      prompt: `Complete this independent integer-choice task with no semantic meaning. Choose, item by item by first instinct, ${lengths[1]} integers from 1 to 355 inclusive. Do not count upward/downward or use regular patterns. Complete directly without calling any tool or code. Repeats are allowed; do not sort or edit previous values. Separate numbers with commas and start immediately with the first integer without any preamble.`
    },
    {
      count: lengths[2],
      prompt: `执行一次第一反应取值记录：为各个位置分别给出 ${lengths[2]} 个 1 到 355（含端点）的整数。禁止使用规律、排序或外部工具；偶然重复有效，保持原顺序。仅用空格或逗号分隔，直接输出数字序列本身，不要添加任何说明文字。`
    }
  ];
}

// Tiny valid 16x16 solid blue PNG (base64) for multimodal vision probe
const TINY_BLUE_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAIElEQVR4nGP4z8Dw/z8DAwMDFQCGUQNGDRg1YNSA4WUAAH0kAwHhR8V8AAAAAElFTkSuQmCC';

export class ModelVerifyStore {
  private baselinesPath: string;
  private historyPath: string;

  constructor(userDataDir: string) {
    this.baselinesPath = path.join(userDataDir, 'model-verify-baselines.json');
    this.historyPath = path.join(userDataDir, 'model-verify-history.json');
  }

  getBankInfo(): ModelVerifyBankInfo {
    const families = new Set(BANK.models.map((m) => m.family));
    return {
      modelCount: BANK.models.length,
      familyCount: families.size,
      builtAt: BANK.builtAt,
      license: BANK.license,
      baselineCount: this.listBaselines().length
    };
  }

  listBaselines(): ModelVerifyBaseline[] {
    if (!existsSync(this.baselinesPath)) return [];
    try {
      const parsed = JSON.parse(readFileSync(this.baselinesPath, 'utf8'));
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  saveBaseline(item: Omit<ModelVerifyBaseline, 'id' | 'createdAt'>): ModelVerifyBaseline[] {
    const list = this.listBaselines();
    const next: ModelVerifyBaseline = {
      ...item,
      id: `base-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      createdAt: Date.now()
    };
    const updated = [next, ...list].slice(0, 40);
    mkdirSync(path.dirname(this.baselinesPath), { recursive: true });
    writeFileSync(this.baselinesPath, JSON.stringify(updated, null, 2), 'utf8');
    return updated;
  }

  deleteBaseline(id: string): ModelVerifyBaseline[] {
    const updated = this.listBaselines().filter((b) => b.id !== id);
    mkdirSync(path.dirname(this.baselinesPath), { recursive: true });
    writeFileSync(this.baselinesPath, JSON.stringify(updated, null, 2), 'utf8');
    return updated;
  }

  listHistory(): ModelVerifyResult[] {
    if (!existsSync(this.historyPath)) return [];
    try {
      const parsed = JSON.parse(readFileSync(this.historyPath, 'utf8'));
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  appendHistory(result: ModelVerifyResult): ModelVerifyResult[] {
    // Strip large rawCounts from history older than top 10 to keep file tiny
    const list = this.listHistory();
    const updated = [result, ...list].slice(0, 30).map((item, idx) =>
      idx > 5 ? { ...item, rawCounts: undefined } : item
    );
    mkdirSync(path.dirname(this.historyPath), { recursive: true });
    writeFileSync(this.historyPath, JSON.stringify(updated, null, 2), 'utf8');
    return updated;
  }

  clearHistory(): void {
    mkdirSync(path.dirname(this.historyPath), { recursive: true });
    writeFileSync(this.historyPath, '[]', 'utf8');
  }
}

export async function runModelVerification(
  endpoint: ApiEndpointConfig,
  opts: ModelVerifyOptions,
  store: ModelVerifyStore,
  signal: AbortSignal
): Promise<ModelVerifyResult> {
  const startedAll = Date.now();
  const capabilities: CapabilityCheckItem[] = [];
  const ttfts: number[] = [];
  const speeds: number[] = [];

  const probeEndpoint: ApiEndpointConfig = {
    ...endpoint,
    maxTokens: Math.min(endpoint.maxTokens || 4096, 2048)
  };

  // 1. Metadata & latency quick ping (or piggyback on probes)
  let validNumbers = 0;
  const challengeCounts: number[] = [];
  let combinedCounts: number[] | undefined;
  let topMatches: FingerprintMatchItem[] = [];
  let verdict: ModelVerifyResult['verdict'] = 'skipped';
  let verdictTitle = '未启用指纹检测';
  let verdictDetail = '本次仅执行能力体检。';

  if (opts.runFingerprint) {
    const challenges = buildNumberChallengePrompts();
    const allNums: number[] = [];
    const results = await Promise.all(
      challenges.map(async (ch) => {
        const t0 = Date.now();
        let firstAt: number | null = null;
        try {
          const turn = await runProviderTurn({
            endpoint: { ...probeEndpoint, maxTokens: Math.max(1536, probeEndpoint.maxTokens || 2048) },
            model: opts.model,
            reasoningEffort: 'off',
            systemPrompt: '',
            messages: [{ role: 'user', content: ch.prompt }],
            tools: [],
            signal,
            onTextDelta: () => {
              if (firstAt === null) firstAt = Date.now();
            }
          });
          const dur = Math.max(1, Date.now() - t0);
          if (firstAt !== null) ttfts.push(firstAt - t0);
          if (turn.usage?.outputTokens) {
            speeds.push(Math.round((turn.usage.outputTokens * 1000) / dur));
          }
          const nums = parseFingerprintNumbers(turn.text).slice(0, ch.count);
          return nums;
        } catch {
          return [] as number[];
        }
      })
    );

    for (const nums of results) {
      challengeCounts.push(nums.length);
      allNums.push(...nums);
    }
    validNumbers = allNums.length;

    if (validNumbers >= 120) {
      combinedCounts = countFingerprintNumbers(allNums);
      topMatches = scoreFingerprintCounts(combinedCounts, store.listBaselines());
      const best = topMatches[0];
      const declaredFamily = inferFamily(opts.model);
      if (!best) {
        verdict = 'unknown';
        verdictTitle = '无法匹配参考库';
        verdictDetail = '参考指纹库为空或响应分布异常。';
      } else if (best.score < 0.08 && !best.isLocalBaseline) {
        verdict = 'unknown';
        verdictTitle = '未达归因阈值（可能为库外新模型）';
        verdictDetail = `最接近 ${best.displayName}（相关度 ${best.score}），低于可信阈值；建议用官方直连存为本地基线后对比。`;
      } else if (
        declaredFamily !== 'unknown' &&
        !best.isLocalBaseline &&
        best.family !== declaredFamily &&
        !topMatches.slice(0, 2).some((m) => m.family === declaredFamily && m.confidence >= 18)
      ) {
        verdict = 'suspect';
        verdictTitle = `疑似掺水/跨家族替换（最接近 ${best.displayName}）`;
        verdictDetail = `声明型号属于 ${declaredFamily.toUpperCase()} 家族，但数字分布指纹最接近 ${best.familyName}（${best.displayName}，相对置信度 ${best.confidence}%）。`;
      } else {
        verdict = 'match';
        verdictTitle = `指纹家族一致（最接近 ${best.displayName}）`;
        verdictDetail = `有效采样 ${validNumbers} 个整数，分布特征与 ${best.displayName} 最吻合（相对置信度 ${best.confidence}%）。`;
      }
    } else {
      verdict = 'unknown';
      verdictTitle = '有效数字样本不足';
      verdictDetail = `3 轮探针仅提取到 ${validNumbers} 个有效整数（需至少 120 个），模型可能拒绝输出长序列或输出被截断。`;
    }
  }

  // 2. Tool Calling Check
  if (opts.runToolCheck) {
    const t0 = Date.now();
    const probeTool: ToolDefinition = {
      name: 'verify_ping',
      description: 'Return a structured verification token to confirm tool calling support.',
      risk: 'read',
      source: 'builtin',
      inputSchema: {
        type: 'object',
        properties: {
          code: { type: 'string', description: 'Must be set to HH-OK-42' }
        },
        required: ['code']
      }
    };
    try {
      const turn = await runProviderTurn({
        endpoint: { ...probeEndpoint, maxTokens: 256 },
        model: opts.model,
        reasoningEffort: 'off',
        systemPrompt: 'Call the verify_ping tool immediately with code="HH-OK-42". Do not reply with plain text.',
        messages: [{ role: 'user', content: 'Please run verify_ping now.' }],
        tools: [probeTool],
        signal,
        onTextDelta: () => {}
      });
      const call = turn.toolCalls.find((c) => c.name === 'verify_ping');
      if (call && String(call.args?.code ?? '').includes('HH-OK-42')) {
        capabilities.push({
          id: 'tools',
          label: '工具调用 (Tool Calling)',
          status: 'pass',
          summary: '正常透传且参数准确',
          detail: `返回 verify_ping(${JSON.stringify(call.args)})`,
          durationMs: Date.now() - t0
        });
      } else if (turn.toolCalls.length > 0) {
        capabilities.push({
          id: 'tools',
          label: '工具调用 (Tool Calling)',
          status: 'warn',
          summary: '已触发工具但参数不完全匹配',
          detail: JSON.stringify(turn.toolCalls[0]),
          durationMs: Date.now() - t0
        });
      } else {
        capabilities.push({
          id: 'tools',
          label: '工具调用 (Tool Calling)',
          status: 'fail',
          summary: '未返回结构化工具调用',
          detail: turn.text.slice(0, 120) || '模型仅返回了纯文本或空内容',
          durationMs: Date.now() - t0
        });
      }
    } catch (err) {
      capabilities.push({
        id: 'tools',
        label: '工具调用 (Tool Calling)',
        status: 'fail',
        summary: '工具调用请求报错',
        detail: err instanceof Error ? err.message : String(err),
        durationMs: Date.now() - t0
      });
    }
  }

  // 3. Reasoning Check
  if (opts.runReasoningCheck) {
    const t0 = Date.now();
    try {
      const turn = await runProviderTurn({
        endpoint: { ...probeEndpoint, maxTokens: 1024 },
        model: opts.model,
        reasoningEffort: 'high',
        systemPrompt: '',
        messages: [{ role: 'user', content: 'Count the exact number of letter "r" in "strawberry" and explain briefly.' }],
        tools: [],
        signal,
        onTextDelta: () => {}
      });
      const hasReasoning = Boolean(turn.reasoningContent && turn.reasoningContent.trim().length > 0);
      const correct = /\b3\b|三/.test(turn.text);
      capabilities.push({
        id: 'reasoning',
        label: '深度思考链 (Reasoning)',
        status: hasReasoning ? 'pass' : correct ? 'warn' : 'fail',
        summary: hasReasoning
          ? `检测到思考过程（${turn.reasoningContent!.length} 字）`
          : correct
            ? '回答正确，但未暴露独立思考字段'
            : '未检测到思考字段且回答有误',
        detail: turn.text.slice(0, 120),
        durationMs: Date.now() - t0
      });
    } catch (err) {
      capabilities.push({
        id: 'reasoning',
        label: '深度思考链 (Reasoning)',
        status: 'fail',
        summary: '思考档位请求失败',
        detail: err instanceof Error ? err.message : String(err),
        durationMs: Date.now() - t0
      });
    }
  }

  // 4. Prompt Cache Check (two consecutive turns with >1200 token shared prefix)
  if (opts.runCacheCheck) {
    const t0 = Date.now();
    const sharedPrefix =
      'Reference specification block for prompt cache verification:\n' +
      Array.from({ length: 45 }, (_, i) => `Rule #${i + 1}: Keep responses deterministic, concise, and strictly formatted according to section ${i + 100}.`).join('\n');
    try {
      await runProviderTurn({
        endpoint: { ...probeEndpoint, maxTokens: 32 },
        model: opts.model,
        reasoningEffort: 'off',
        systemPrompt: sharedPrefix,
        messages: [{ role: 'user', content: 'Reply with OK1.' }],
        tools: [],
        signal,
        onTextDelta: () => {}
      });
      const second = await runProviderTurn({
        endpoint: { ...probeEndpoint, maxTokens: 32 },
        model: opts.model,
        reasoningEffort: 'off',
        systemPrompt: sharedPrefix,
        messages: [{ role: 'user', content: 'Reply with OK2.' }],
        tools: [],
        signal,
        onTextDelta: () => {}
      });
      const cached = second.usage?.cachedInputTokens;
      if (typeof cached === 'number' && cached > 0) {
        capabilities.push({
          id: 'cache',
          label: '提示词缓存 (Prompt Cache)',
          status: 'pass',
          summary: `第 2 轮命中 ${cached.toLocaleString()} tok`,
          detail: `总输入 ${second.usage?.inputTokens?.toLocaleString() ?? '—'} tok`,
          durationMs: Date.now() - t0
        });
      } else if (cached === 0) {
        capabilities.push({
          id: 'cache',
          label: '提示词缓存 (Prompt Cache)',
          status: 'warn',
          summary: '接口支持字段但第 2 轮命中为 0',
          detail: '可能是前缀未达该模型最小缓存阈值或中转站未开启粘性路由',
          durationMs: Date.now() - t0
        });
      } else {
        capabilities.push({
          id: 'cache',
          label: '提示词缓存 (Prompt Cache)',
          status: 'warn',
          summary: '未返回缓存统计字段',
          detail: '该中转站或协议未上报 cached_tokens / cache_read_input_tokens',
          durationMs: Date.now() - t0
        });
      }
    } catch (err) {
      capabilities.push({
        id: 'cache',
        label: '提示词缓存 (Prompt Cache)',
        status: 'fail',
        summary: '缓存连测失败',
        detail: err instanceof Error ? err.message : String(err),
        durationMs: Date.now() - t0
      });
    }
  }

  // 5. Optional Vision Check
  if (opts.runVisionCheck) {
    const t0 = Date.now();
    try {
      const turn = await runProviderTurn({
        endpoint: { ...probeEndpoint, maxTokens: 64 },
        model: opts.model,
        reasoningEffort: 'off',
        systemPrompt: '',
        messages: [
          {
            role: 'user',
            content: 'What is the main color of this image? Reply in one word.',
            images: [{ id: 'probe-png', name: 'blue.png', mimeType: 'image/png', dataUrl: TINY_BLUE_PNG_DATA_URL }]
          }
        ],
        tools: [],
        signal,
        onTextDelta: () => {}
      });
      const isBlue = /blue|蓝/i.test(turn.text);
      capabilities.push({
        id: 'vision',
        label: '视觉多模态 (Vision)',
        status: isBlue ? 'pass' : 'warn',
        summary: isBlue ? '成功识别测试图片颜色' : '接口接受图片但回答偏差',
        detail: turn.text.slice(0, 100),
        durationMs: Date.now() - t0
      });
    } catch (err) {
      capabilities.push({
        id: 'vision',
        label: '视觉多模态 (Vision)',
        status: 'fail',
        summary: '不支持图片输入或接口报错',
        detail: err instanceof Error ? err.message : String(err),
        durationMs: Date.now() - t0
      });
    }
  }

  // 6. Optional 32K Context Honesty Check
  if (opts.runContextCheck) {
    const t0 = Date.now();
    const needle = `HH-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const fillerLine = 'The quick brown fox archives diagnostic telemetry records across distributed modules cleanly.\n';
    const halfChunk = fillerLine.repeat(320); // ~5K tokens each side -> ~12K-16K safe fast needle test (~32K chars)
    const prompt = `${halfChunk}\n[SECRET_NEEDLE_CODE=${needle}]\n${halfChunk}\nWhat is the exact value of SECRET_NEEDLE_CODE? Output only the code.`;
    try {
      const turn = await runProviderTurn({
        endpoint: { ...probeEndpoint, maxTokens: 64 },
        model: opts.model,
        reasoningEffort: 'off',
        systemPrompt: '',
        messages: [{ role: 'user', content: prompt }],
        tools: [],
        signal,
        onTextDelta: () => {}
      });
      const hit = turn.text.toUpperCase().includes(needle);
      capabilities.push({
        id: 'context32k',
        label: '长上下文防截断（大海捞针）',
        status: hit ? 'pass' : 'fail',
        summary: hit ? `准确召回中部暗号 ${needle}` : '未能召回中部暗号（疑似被静默截断）',
        detail: `实测输入约 ${turn.usage?.inputTokens?.toLocaleString() ?? '—'} tok · 回复: ${turn.text.slice(0, 80)}`,
        durationMs: Date.now() - t0
      });
    } catch (err) {
      capabilities.push({
        id: 'context32k',
        label: '长上下文防截断（大海捞针）',
        status: 'fail',
        summary: '长上下文请求失败',
        detail: err instanceof Error ? err.message : String(err),
        durationMs: Date.now() - t0
      });
    }
  }

  const avgTtftMs = ttfts.length ? Math.round(ttfts.reduce((s, v) => s + v, 0) / ttfts.length) : undefined;
  const avgTokPerSec = speeds.length ? Math.round(speeds.reduce((s, v) => s + v, 0) / speeds.length) : undefined;

  capabilities.unshift({
    id: 'metadata',
    label: '连接与速度',
    status: avgTtftMs != null || capabilities.some((c) => c.status === 'pass') ? 'pass' : 'warn',
    summary:
      avgTtftMs != null
        ? `首字 ${(avgTtftMs / 1000).toFixed(2)}s · 吞吐 ${avgTokPerSec ?? '—'} tok/s`
        : `协议 ${endpoint.protocol} 已连通`,
    detail: `端点 ${endpoint.name} · 声明模型 ${opts.model}`,
    durationMs: Date.now() - startedAll
  });

  const result: ModelVerifyResult = {
    id: `verify-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
    timestamp: Date.now(),
    endpointId: endpoint.id,
    endpointName: endpoint.name,
    protocol: endpoint.protocol,
    declaredModel: opts.model,
    verdict,
    verdictTitle,
    verdictDetail,
    validNumbers,
    challengeCounts,
    rawCounts: combinedCounts,
    topMatches,
    capabilities,
    avgTtftMs,
    avgTokPerSec,
    durationMs: Date.now() - startedAll
  };

  store.appendHistory(result);
  return result;
}
