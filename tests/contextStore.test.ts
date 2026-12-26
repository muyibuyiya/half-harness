import { afterEach, expect, it } from 'vitest';
import { mkdtempSync, rmSync, readdirSync, writeFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { cliRequest } from '../electron/core/providers/localCli';
import { ContextStore } from '../electron/core/contextStore';
import { TaskBoard, readSavedTasks } from '../electron/core/taskBoard';
import type { ConversationRecord, ProjectNote } from '../shared/types';

it('adds selected notes to fresh and resumed CLI requests without replaying old turns', () => {
  const messages = [
    { role: 'user' as const, content: 'old text' },
    { role: 'user' as const, content: 'current' }
  ];
  expect(cliRequest(messages, true, 'user notes')).toBe('user notes\n\nCurrent request:\ncurrent');
  expect(cliRequest(messages, false, 'user notes')).toContain('user notes');
  expect(cliRequest(messages, true)).toBe('current');
  expect(cliRequest([], true, 'user notes')).toBe('');
});

const dirs: string[] = [];
function folder() {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'hh-notes-'));
  dirs.push(tmp);
  return tmp;
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { force: true, recursive: true });
});
const note = { kind: 'constraint' as const, pinned: true, content: 'Do not publish' };
it('persists edits, rejects stale saves and isolates project IDs', () => {
  const dir = folder(),
    store = new ContextStore(dir);
  const {
    notes: [entry]
  } = store.update('../a', { type: 'save', revision: 0, note });
  expect(new ContextStore(dir).prompt('../a')).toContain(note.content);
  expect(store.prompt('b')).toBe('');
  expect(() => store.update('../a', { type: 'remove', id: entry.id, revision: 0 })).toThrow();
  store.update('../a', { type: 'save', revision: 1, note: { ...entry, pinned: false } });
  expect(store.prompt('../a')).toBe('');
  store.update('../a', { type: 'remove', id: entry.id, revision: 2 });
  expect(store.read('../a').notes).toEqual([]);
  store.removeProject('../a');
  expect(readdirSync(dir)).toHaveLength(0);
});
it('enforces the injection budget without truncating or committing partial edits', () => {
  const store = new ContextStore(folder());
  const large = { ...note, content: 'x'.repeat(3500) };
  store.update('a', { type: 'save', revision: 0, note: large });
  expect(() => store.update('a', { type: 'save', revision: 1, note: large })).toThrow('6000');
  expect(store.read('a').revision).toBe(1);
  store.update('a', { type: 'save', revision: 1, note: { ...large, pinned: false } });
  expect(() =>
    store.update('a', {
      type: 'save',
      revision: 2,
      note: { ...note, kind: 'bogus' as ProjectNote['kind'] }
    })
  ).toThrow();
});
it('does not overwrite or inject damaged data', () => {
  const dir = folder(),
    store = new ContextStore(dir);
  store.update('a', { type: 'save', revision: 0, note });
  const file = path.join(dir, readdirSync(dir)[0]);
  writeFileSync(file, 'invalid');
  expect(store.prompt('a')).toBe('');
  expect(() => store.update('a', { type: 'save', revision: 0, note })).toThrow();
  expect(readFileSync(file, 'utf8')).toBe('invalid');
});
it('shows project tasks and file paths without starting boards, sending content or retaining deleted conversations', () => {
  const dir = folder(),
    store = new ContextStore(folder());
  const board = new TaskBoard(dir, 'c', () => {});
  const target = { id: 'pane', handle: 'dev', model: 'local' };
  const id = board.create({ title: 'Implement', assignee: 'dev' }, target, 'a', 'ask', 0);
  board.start(id, 'local');
  board.finish(id, { files: ['one.ts'], output: 'Private draft', messageId: 'msg' });
  board.create({ title: 'Pending', assignee: 'dev' }, target, 'a', 'ask', 0);
  board.create({ title: 'Old binding', assignee: 'dev' }, target, 'b', 'ask', 0);
  const convo = {
    id: 'c',
    projectId: 'a',
    title: 'One',
    panes: [
      {
        handle: 'dev',
        messages: [
          { id: 'msg', createdAt: 1, changedFiles: [{ relPath: 'one.ts' }] },
          { id: 'moved', createdAt: 3, changedFiles: [{ projectId: 'b', relPath: 'old-project.ts' }] },
          {
            id: 'other',
            createdAt: 2,
            changedFiles: [{ workspaceId: 'isolated', relPath: 'two.ts', diff: 'PRIVATE DIFF' }]
          }
        ]
      }
    ]
  } as ConversationRecord;
  const data = store.overview(
    'a',
    { type: 'list' },
    [convo, { ...convo, projectId: 'b', id: 'other' }],
    (key) => readSavedTasks(dir, key)
  );
  expect(data.activity).toHaveLength(3);
  expect(data.activity.find((x) => x.files.includes('two.ts'))?.isolated).toBe(true);
  expect(JSON.stringify(data)).not.toContain('old-project.ts');
  expect(data.activity.some((x) => x.output === 'Private draft')).toBe(true);
  expect(JSON.stringify(data)).not.toContain('PRIVATE DIFF');
  expect(readSavedTasks(dir, 'c')[1].status).toBe('pending');
  expect(store.prompt('a')).toBe('');
  expect(store.overview('a', { type: 'list' }, [], () => []).activity).toEqual([]);
});

it('searches only shared notes without automatically injecting on-demand notes', () => {
  const store = new ContextStore(folder());
  for (let i = 0; i < 6; i++)
    store.update('p', {
      type: 'save',
      revision: i,
      note: { ...note, content: 'Constraint ' + i, pinned: i === 0, searchable: i > 1 }
    });
  expect(store.prompt('p')).toContain('Constraint 0');
  expect(store.prompt('p')).not.toContain('Constraint 2');
  const page = store.search('p', { kind: 'constraint', query: 'CONSTRAINT' });
  expect(page.total).toBe(5);
  expect(page.notes).toHaveLength(3);
  expect(store.search('p', { offset: page.nextOffset }).notes).toHaveLength(2);
  expect(store.search('p', { query: 'Constraint 1' }).total).toBe(0);
  expect(store.search('other', {}).total).toBe(0);
});

it('keeps proposals private across restart until a user edits and approves them', () => {
  const dir = folder();
  const store = new ContextStore(dir);
  expect(store.propose('p', note, 'lead', 'model')).toBe(true);
  expect(store.propose('p', note, 'other', 'model')).toBe(false);
  const next = new ContextStore(dir);
  const proposal = next.read('p').proposals![0];
  expect(next.prompt('p')).toBe('');
  expect(next.search('p', {}).total).toBe(0);
  next.update('p', {
    type: 'save',
    note: { ...note, content: 'Human edit' },
    proposalId: proposal.id,
    revision: 0
  });
  expect(next.prompt('p')).toContain('Human edit');
  expect(next.read('p').proposals).toEqual([]);
  expect(() => next.update('p', { type: 'save', note, proposalId: proposal.id, revision: 1 })).toThrow();
});

it('protects revised and unshared targets, keeps pending edits atomic and supports dismissal', () => {
  const store = new ContextStore(folder());
  const original = store.update('p', { type: 'save', note, revision: 0 }).notes[0];
  const args = {
    ...note,
    content: 'revision',
    targetId: original.id,
    targetUpdatedAt: original.updatedAt
  };
  store.propose('p', args, 'build', 'm');
  const proposalId = store.read('p').proposals![0].id;
  store.update('p', { type: 'save', note: { ...original, pinned: false }, revision: 1 });
  expect(() => store.propose('p', args, 'build', 'm')).toThrow();
  expect(() => store.update('p', { type: 'save', note: original, revision: 2, proposalId })).toThrow();
  expect(store.read('p').proposals).toHaveLength(1);
  expect(store.update('p', { type: 'dismiss', id: proposalId, revision: 2 }).proposals).toEqual([]);
  expect(store.prompt('p')).toBe('');
});

it('validates and bounds the draft inbox without blocking edits to notes', () => {
  const store = new ContextStore(folder());
  expect(() => store.propose('p', { ...note, content: 'x'.repeat(4001) }, 'lead', 'model')).toThrow();
  for (let i = 0; i < 20; i++) store.propose('p', { ...note, content: String(i) }, 'lead', 'model');
  expect(() => store.propose('p', note, 'lead', 'model')).toThrow();
  expect(store.update('p', { type: 'save', revision: 0, note }).proposals).toHaveLength(20);
});

it('reads legacy notes without expanding their sharing settings, then honors revocation', () => {
  const dir = folder(),
    store = new ContextStore(dir);
  store.update('legacy', { type: 'save', revision: 0, note });
  const file = path.join(dir, readdirSync(dir)[0]);
  const visible = { ...note, id: 'v', updatedAt: 1 };
  const hidden = { ...note, id: 'h', updatedAt: 2, pinned: false, content: 'local' };
  writeFileSync(file, JSON.stringify({ revision: 2, notes: [hidden, visible] }));
  expect(store.search('legacy', {}).notes.map((n) => n.id)).toEqual(['v']);
  store.update('legacy', { type: 'save', revision: 2, note: { ...visible, pinned: false } });
  expect(store.search('legacy', {}).total).toBe(0);
  expect(store.prompt('legacy')).toBe('');
});
