import type { EnsembleSuggestion, ConversationRecord, HarnessConfig, ToolDefinition } from './types';
import { problems, type Preset } from './ensemblePresets';

export const scenarios = ['compare', 'development_review', 'team', 'cross_review'] as const;
export const proposalTool: ToolDefinition = {
  name: 'propose_ensemble',
  source: 'collab',
  risk: 'collab',
  description:
    'Suggest optional collaboration for a substantial task with independent workstreams or a real need for independent review. Only propose once, never for simple work. Explain in the user’s language. This does not grant permission, create panes, or send data. Continue the current task independently.',
  inputSchema: {
    type: 'object',
    properties: {
      template: { type: 'string', enum: [...scenarios] },
      reason: { type: 'string', maxLength: 360 },
      workers: {
        type: 'array',
        minItems: 2,
        maxItems: 4,
        items: { type: 'string', maxLength: 160 },
        description:
          'One short responsibility per proposed seat, including the current perspective. Match the template: two for compare/development_review, three for team/cross_review.'
      }
    },
    required: ['template', 'reason', 'workers']
  }
};

export function parseSuggestion(args: Record<string, unknown>): EnsembleSuggestion {
  const template = args.template as EnsembleSuggestion['template'];
  const workers = args.workers;
  if (
    !scenarios.includes(template) ||
    typeof args.reason !== 'string' ||
    !args.reason.trim() ||
    args.reason.length > 360 ||
    !Array.isArray(workers) ||
    workers.length !== (scenarios.indexOf(template) < 2 ? 2 : 3) ||
    workers.some((w) => typeof w !== 'string' || !w.trim() || w.length > 160)
  )
    throw Error('Invalid ensemble proposal. Supply a reason and one responsibility per template seat.');
  return { template, reason: args.reason.trim(), workers: workers.map((w) => w.trim()) };
}
const explicit =
  /协奏|協奏|多模型|多个模型|多個模型|交叉(审查|審查|验证|驗證)|组队|組隊|multi[- ]?(?:agent|model)|cross[- ]?review|ensemble|複数のモデル|チーム編成/i;
export function eligible(
  conv: ConversationRecord | undefined,
  cfg: HarnessConfig,
  request: string,
  userId?: string
) {
  const f = cfg.ensemble.suggestions ?? 'balanced';
  if (
    !conv ||
    conv.muteEnsembleSuggestions ||
    conv.panes.length !== 1 ||
    !userId ||
    !request.trim() ||
    f === 'off'
  )
    return false;
  const asked = explicit.test(request);
  if (!asked && f === 'conservative') return false;
  const msgs = conv.panes[0].messages;
  let since = 0;
  for (let i = msgs.length - 1; i >= 0; i--) {
    const msg = msgs[i];
    if (msg.role === 'user' && msg.id !== userId) since++;
    if (!msg.toolCalls?.some((t) => t.ensembleSuggestion)) continue;
    const origin = msgs
      .slice(0, i)
      .reverse()
      .find((m) => m.role === 'user');
    if (origin?.id === userId || origin?.content.trim().toLowerCase() === request.trim().toLowerCase())
      return false;
    if (!asked && f === 'balanced' && since < 2) return false;
  }
  return true;
}
function terms(raw: string) {
  const set = new Set<string>();
  for (const word of raw
    .normalize('NFKC')
    .toLowerCase()
    .match(/[a-z0-9_+#.-]{3,}|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]{2,}/gu) ?? []) {
    if (/^[a-z0-9_+#.-]/.test(word)) {
      if (!['the', 'and', 'for', 'with', 'this', 'that', 'please', 'project'].includes(word))
        set.add(word);
    } else for (let i = 1; i < word.length; i++) set.add(word.slice(i - 1, i + 1));
  }
  return set;
}
// Match locally. Never forward private preset names, descriptions or model selections to the provider.
export function matchPreset(
  items: Preset[],
  projectId: string | null,
  request: string,
  s: EnsembleSuggestion,
  cfg: HarnessConfig
) {
  if (cfg.ensemble.preferPresets === false) return;
  const text = request.slice(0, 3000).toLowerCase();
  const tokens = terms([text, s.reason, ...s.workers].join(' '));
  return items
    .flatMap((p) => {
      if (!p.recommendable || (p.projectId && p.projectId !== projectId) || problems(p, cfg).length)
        return [];
      const named = p.name.length >= 2 && text.includes(p.name.toLowerCase());
      if (!named && p.seats.length !== s.workers.length) return [];
      const words = terms(p.name + ' ' + p.description);
      const hits = [...words].filter((w) => tokens.has(w)).length;
      if (!named && (hits < 2 || hits / words.size < 0.22)) return [];
      return [
        { id: p.id, score: (named ? 10 : 0) + (p.projectId ? 2 : 0) + hits / Math.max(1, words.size) }
      ];
    })
    .sort((a, b) => b.score - a.score)[0]?.id;
}
