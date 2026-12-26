import { encodePreset, decodePreset, maxFileBytes } from '../shared/presetFile';
import { eligible, matchPreset, parseSuggestion } from '../shared/ensembleSuggestions';
import { it, expect } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { HarnessConfig } from '../shared/types';
import { capture, problems, cleanPreset } from '../shared/ensemblePresets';
import { execFileSync } from 'node:child_process';
import { Worktrees } from '../electron/core/worktrees';
import { template, newEnsemble, provisionGroups } from '../src/utils/presets';
import { PresetStore } from '../electron/core/presetStore';

const cfg = {
  defaultEndpointId: 'e',
  defaultModel: 'm',
  defaultReasoningEffort: 'medium',
  activePromptProfileId: 'engineering',
  orchestrator: { enabled: true },
  endpoints: [
    {
      id: 'e',
      enabled: true,
      protocol: 'openai-chat',
      apiKey: 'SECRET',
      models: [{ id: 'm', enabled: true, reasoningProfile: 'lmh' }]
    }
  ],
  promptProfiles: [{ id: 'engineering', customPrompt: 'SECRET' }, { id: 'code-review' }]
} as unknown as HarnessConfig;
it('opens the published example even when local models need remapping', () => {
  const text = readFileSync('examples/build-review.ensemble.json', 'utf8');
  const p = decodePreset(text, cfg, null);
  expect(p.seats.map(s => s.handle)).toEqual(['build', 'review']);
  expect(problems(p, cfg)).toEqual(['model']);
});

const build = () => template(cfg, 2, 'Build', 'team');

it('persists global and project presets without persisting credentials, messages or workspace identities', ({
  onTestFinished
}) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'hh-preset-'));
  onTestFinished(() => rmSync(dir, { force: true, recursive: true }));
  const file = path.join(dir, 'presets.json');
  const db = new PresetStore(file);
  const preset = build();
  Object.assign(preset.seats[0], { messages: ['SECRET'], apiKey: 'SECRET', workspaceId: 'SECRET' });
  db.act('a', { type: 'save', preset, revision: 0 }, cfg);
  const local = { ...preset, projectId: 'a', id: 'local' };
  db.act('a', { type: 'save', preset: local, revision: 1 }, cfg);
  expect(readFileSync(file, 'utf8')).not.toContain('SECRET');
  expect(new PresetStore(file).act('b', { type: 'list' }, cfg).items).toHaveLength(1);
  expect(() => db.act('b', { type: 'delete', id: 'local', revision: 2 }, cfg)).toThrow();
  expect(() => db.act('a', { type: 'delete', id: 'local', revision: 1 }, cfg)).toThrow();
  const edited = db.act('a', { type: 'save', preset: { ...local, name: 'v2' }, revision: 2 }, cfg);
  expect(edited.items[0].name).toBe('v2');
  db.removeProject('a');
  expect(db.act('a', { type: 'list' }, cfg).items).toHaveLength(1);
  expect(db.act(null, { type: 'delete', id: preset.id, revision: 4 }, cfg).items).toHaveLength(0);
  writeFileSync(file, 'bad');
  expect(() => db.act(null, { type: 'save', preset, revision: 0 }, cfg)).toThrow();
  expect(readFileSync(file, 'utf8')).toBe('bad');
});

it('allows repair of stale references without silently redirecting prompts or model traffic', () => {
  const p = build();
  p.seats[0].model = 'old';
  p.seats[1].promptProfileId = 'gone';
  expect(cleanPreset(p)).toBeTruthy();
  expect(problems(p, cfg)).toEqual(['model', 'profile']);
  expect(() => newEnsemble(p, cfg, 'p')).toThrow();
  expect(() => newEnsemble({ ...build(), projectId: 'a' }, cfg, 'b')).toThrow();
});

it('enforces seat count, unique handles, and one eligible API lead', () => {
  const p = build();
  p.seats[1].handle = 'LEAD';
  p.seats[1].role = 'orchestrator';
  expect(problems(p, cfg)).toEqual(expect.arrayContaining(['handle', 'lead']));
  expect(() => cleanPreset({ ...p, seats: [...p.seats, ...p.seats] })).toThrow();
  expect(
    problems(build(), { ...cfg, endpoints: [{ ...cfg.endpoints[0], protocol: 'local-cli' }] })
  ).toContain('lead');
});

it('builds four editable starting points and fresh pane identities, preserving only workspace groups', () => {
  for (let i = 0; i < 4; i++) {
    const p = template(cfg, i, 'name', 'description');
    expect(problems(p, cfg)).toEqual([]);
    expect(p.unified).toBe(i === 0 || i === 3);
    const first = newEnsemble(p, cfg, 'a');
    const next = newEnsemble(p, cfg, 'a');
    expect(next.id).not.toBe(first.id);
    expect(next.panes[0].id).not.toBe(first.panes[0].id);
    expect(next.panes.every((x) => !x.messages.length)).toBe(true);
    first.panes[0].workspaceId = first.panes[1].workspaceId = 'private';
    const seats = capture(first.panes);
    expect(seats.map((s) => s.isolation).slice(0, 2)).toEqual([1, 1]);
    expect(JSON.stringify(seats)).not.toContain('private');
  }
});

it('binds same-group reviewers to one real Git checkout and fails closed if creation fails', async ({
  onTestFinished
}) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'hh-preset-git-'));
  onTestFinished(() => rmSync(dir, { force: true, recursive: true, maxRetries: 3 }));
  const root = path.join(dir, 'root');
  execFileSync('git', ['init', '-q', root]);
  execFileSync('git', [
    '-C',
    root,
    '-c',
    'user.name=test',
    '-c',
    'user.email=a@b.c',
    'commit',
    '--allow-empty',
    '-qm',
    'init'
  ]);
  const worktrees = new Worktrees(path.join(dir, 'trees.json'));
  const p = build();
  p.seats[1].isolation = p.seats[2].isolation = 1;
  const c = newEnsemble(p, cfg, 'p');
  await provisionGroups(
    c,
    async () => {},
    async (name) => {
      await worktrees.create(root, c.id, name, false);
      return { items: worktrees.list(root, c.id) };
    }
  );
  expect(worktrees.list(root, c.id)).toHaveLength(1);
  expect(c.panes[0].workspaceId).toBeUndefined();
  expect(c.panes[1].workspaceId).toEqual(c.panes[2].workspaceId);
  expect(worktrees.resolve(root, c.id, c.panes[1].workspaceId!).directory).not.toEqual(root);
  const other = newEnsemble(p, cfg, 'p');
  await expect(
    provisionGroups(
      other,
      async () => {},
      async () => {
        throw Error('failed');
      }
    )
  ).rejects.toThrow();
  expect(other.panes[1].workspaceId).toBeTruthy();
  expect(() => worktrees.resolve(root, other.id, other.panes[1].workspaceId!)).toThrow();
}, 15000);

const recommendation = {
  template: 'team' as const,
  reason: '独立审查与验证',
  workers: ['规划', '开发', '验证']
};
it('matches only opted-in available presets, prioritizing an explicit name then the current project', () => {
  const config = {
    ...cfg,
    ensemble: { busEnabled: true, injectSharedBoard: false, maxAutoRelayHops: 3 }
  };
  const global = { ...build(), name: '日常开发', description: '全量排查', recommendable: true };
  const local = { ...global, id: 'local', projectId: 'a', name: '项目巡检' };
  const other = { ...local, id: 'other', projectId: 'b' };
  const match = (query: string) =>
    matchPreset([other, global, local], 'a', query, recommendation, config);
  expect(match('全量排查当前仓库')).toBe('local');
  expect(match('请使用日常开发')).toBe(global.id);
  expect(match('写一首诗')).toBeUndefined();
  global.recommendable = false;
  expect(match('请使用日常开发')).toBeUndefined();
  local.seats[0].model = 'missing';
  expect(match('项目巡检')).toBeUndefined();
});

it('enforces conversation mute, duplicate suppression, cooldown and explicit-only preference', () => {
  const c = newEnsemble(build(), cfg, 'a');
  c.panes = c.panes.slice(0, 1);
  const user = (id: string) => ({ id, role: 'user' as const, createdAt: 1, content: 'request ' + id });
  const history = c.panes[0].messages;
  history.push(user('a'), {
    id: 'reply',
    role: 'assistant',
    content: '',
    createdAt: 2,
    toolCalls: [
      {
        id: 't',
        name: 'propose_ensemble',
        args: {},
        status: 'done',
        risk: 'collab',
        startedAt: 1,
        ensembleSuggestion: { ...recommendation, dismissed: true }
      }
    ]
  });
  const ok = (
    text: string,
    id: string,
    frequency: 'active' | 'balanced' | 'conservative' | 'off' = 'balanced'
  ) =>
    eligible(
      c,
      {
        ...cfg,
        ensemble: {
          busEnabled: true,
          injectSharedBoard: false,
          maxAutoRelayHops: 3,
          suggestions: frequency
        }
      },
      text,
      id
    );
  history.push(user('b'));
  expect(ok('request b', 'b')).toBe(false);
  expect(ok('request b', 'b', 'active')).toBe(true);
  expect(ok('request a', 'b', 'active')).toBe(false);
  expect(ok('请多个模型协奏', 'b', 'conservative')).toBe(true);
  expect(ok('请多个模型协奏', 'b', 'off')).toBe(false);
  history.push(user('c'), user('d'));
  expect(ok('request d', 'd')).toBe(true);
  expect(ok('request d', 'd', 'conservative')).toBe(false);
  c.muteEnsembleSuggestions = true;
  expect(ok('请使用协奏', 'd')).toBe(false);
});

it('rejects malformed proposals and discards model-selected preset IDs and privilege overrides', () => {
  expect(() => parseSuggestion({ ...recommendation, workers: ['one'] })).toThrow();
  expect(() => parseSuggestion({ ...recommendation, template: 'unknown' })).toThrow();
  expect(
    parseSuggestion({ ...recommendation, presetId: 'not-authorized', approvalMode: 'unrestricted' })
  ).toEqual(recommendation);
});

it('shares only portable fields and opens each import as a fresh read-only copy', () => {
  const p = build();
  p.projectId = 'private-project';
  p.recommendable = true;
  Object.assign(p.seats[0], {
    isolation: 3,
    approvalMode: 'unrestricted',
    messages: ['SECRET'],
    apiKey: 'SECRET'
  });
  const text = encodePreset(p);
  expect(text).not.toMatch(/SECRET|private-project|endpointId|projectId|approvalMode|recommendable/);
  const raw = JSON.parse(text);
  Object.assign(raw, { id: p.id, recommendable: true, projectId: p.projectId });
  Object.assign(raw.seats[0], {
    approvalMode: 'unrestricted',
    endpointId: 'foreign',
    messages: ['SECRET']
  });
  const copy = decodePreset(JSON.stringify(raw), cfg, 'local');
  expect(copy.id).not.toBe(p.id);
  expect(copy.id).not.toBe(decodePreset(text, cfg, null).id);
  expect(copy).toMatchObject({ projectId: 'local', recommendable: false });
  expect(copy.seats[0]).toMatchObject({ endpointId: 'e', approvalMode: 'read-only', isolation: 3 });
  expect(JSON.stringify(copy)).not.toContain('SECRET');
  expect(encodePreset(copy)).toBe(text);
});
it('requires manual mapping for ambiguous, disabled, CLI and missing models or prompts', () => {
  const text = encodePreset(build());
  const ep = cfg.endpoints[0];
  for (const endpoints of [
    [ep, { ...ep, id: 'other' }],
    [{ ...ep, enabled: false }],
    [{ ...ep, protocol: 'local-cli' }],
    []
  ]) {
    const config = { ...cfg, endpoints, promptProfiles: [] } as HarnessConfig;
    const p = decodePreset(text, config, null);
    expect(p.seats[0].endpointId).toBeNull();
    expect(problems(p, config)).toEqual(expect.arrayContaining(['profile', 'model']));
    expect(() => newEnsemble(p, config, null)).toThrow();
  }
});
it('rejects oversized, malformed and incompatible imports before saving', () => {
  const raw = JSON.parse(encodePreset(build()));
  for (const text of [
    '{}',
    '[',
    ' '.repeat(maxFileBytes) + JSON.stringify(raw),
    JSON.stringify({ ...raw, version: 2 }),
    JSON.stringify({ ...raw, format: 'unknown' }),
    JSON.stringify({ ...raw, seats: [] }),
    JSON.stringify({ ...raw, seats: [raw.seats[0], raw.seats[0]] }),
    JSON.stringify({ ...raw, seats: [null, {}] })
  ])
    expect(() => decodePreset(text, cfg, null)).toThrow();
});
