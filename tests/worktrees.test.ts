import { TaskBoard } from '../electron/core/taskBoard';
import { checkWorktreePath } from '../electron/core/tools';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { afterEach, expect, it, vi } from 'vitest';
import { Worktrees } from '../electron/core/worktrees';
import { removeGitWorktree } from '../electron/core/git';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true, maxRetries: 3 });
});
function setup() {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'hh test '));
  dirs.push(temp);
  const root = path.join(temp, 'main repo');
  fs.mkdirSync(root);
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  git('init', '-q');
  git('config', 'core.autocrlf', 'false');
  fs.writeFileSync(path.join(root, 'file'), 'base\n');
  fs.writeFileSync(path.join(root, '.gitignore'), 'ignored\n');
  git('add', '.');
  git('-c', 'user.name=test', '-c', 'user.email=a@b.c', 'commit', '-qm', 'init');
  const file = path.join(temp, 'registry.json');
  const service = new Worktrees(file);
  return { root, file, service, git };
}
it('copies local state on request, keeps staged files and applies once without committing', async () => {
  const { root, file, service, git } = setup();
  fs.writeFileSync(path.join(root, 'file'), 'staged\n');
  git('add', 'file');
  const index = git('write-tree'),
    head = git('rev-parse', 'HEAD');
  fs.writeFileSync(path.join(root, 'file'), 'local\n');
  fs.writeFileSync(path.join(root, 'extra'), 'old');
  fs.writeFileSync(path.join(root, 'ignored'), 'secret');
  const { id, directory } = await service.create(root, 'c', 'feature', true);
  expect(fs.existsSync(path.join(directory, 'ignored'))).toBe(false);
  expect(fs.readFileSync(path.join(directory, 'file'), 'utf8')).toBe('local\n');
  expect(new Worktrees(file).resolve(root, 'c', id).directory).toBe(directory);
  expect(() => service.resolve(root, 'other', id)).toThrow();
  fs.writeFileSync(path.join(directory, 'file'), 'changed\n');
  fs.unlinkSync(path.join(directory, 'extra'));
  fs.writeFileSync(path.join(directory, 'new file'), Buffer.from([0, 1, 2]));
  const review = await service.review(root, 'c', id);
  expect(review.token, review.conflict).toBeTruthy();
  const checkpoint = vi.fn();
  await service.review(root, 'c', id, { token: review.token!, checkpoint, guard: () => {} });
  expect(checkpoint).toHaveBeenCalledOnce();
  expect(git('rev-parse', 'HEAD')).toBe(head);
  expect(git('write-tree')).toBe(index);
  expect(fs.readFileSync(path.join(root, 'file'), 'utf8')).toBe('changed\n');
  expect(fs.readFileSync(path.join(root, 'new file'))).toEqual(Buffer.from([0, 1, 2]));
  expect(fs.existsSync(path.join(root, 'extra'))).toBe(false);
  expect((await service.review(root, 'c', id)).diff).toBe('');
  expect((await removeGitWorktree(root, directory)).ok).toBe(false);
}, 30000);
it('rejects stale reviews, collisions and branch drift', async () => {
  const { root, service, git } = setup();
  const { id, directory } = await service.create(root, 'c', 'safe', false);
  fs.writeFileSync(path.join(directory, 'file'), 'feature');
  const { token } = await service.review(root, 'c', id);
  fs.writeFileSync(path.join(root, 'file'), 'local');
  await expect(
    service.review(root, 'c', id, { token: token!, checkpoint: vi.fn(), guard: vi.fn() })
  ).rejects.toThrow();
  expect((await service.review(root, 'c', id)).conflict).toContain('file');
  expect(fs.readFileSync(path.join(root, 'file'), 'utf8')).toBe('local');
  git('-C', directory, 'checkout', '-qb', 'moved');
  expect(() => service.resolve(root, 'c', id)).toThrow();
}, 30000);
it('invalidates review when only the index changes', async () => {
  const { root, service, git } = setup();
  const { id, directory } = await service.create(root, 'c', 'stage', false);
  fs.writeFileSync(path.join(directory, 'added'), 'ok');
  fs.writeFileSync(path.join(root, 'other'), 'staged later');
  const { token } = await service.review(root, 'c', id);
  git('add', 'other');
  await expect(
    service.review(root, 'c', id, { token: token!, checkpoint: vi.fn(), guard: vi.fn() })
  ).rejects.toThrow();
  expect(fs.existsSync(path.join(root, 'added'))).toBe(false);
}, 20000);
it('rejects file redirects and paths outside the worktree', () => {
  const { root } = setup();
  const link = path.join(root, 'link');
  fs.symlinkSync(path.dirname(root), link, 'junction');
  expect(() => checkWorktreePath(root, 'link/outside')).toThrow();
  expect(() => checkWorktreePath(root, '../outside')).toThrow();
  expect(() => checkWorktreePath(root, '.git')).toThrow();
  expect(() => checkWorktreePath(root, 'inside/new-file')).not.toThrow();
});
it.each(['report', 'code'] as const)('gates cross-workspace dependencies for %s', (deliverable) => {
  const board = new TaskBoard(undefined, 'c', () => {});
  const pane = { id: 'p', handle: 'test', model: 'model' };
  const add = (workspaceId?: string, dependencies: string[] = []) =>
    board.create(
      { workspaceId, title: 'test', assignee: 'test', dependencies, deliverable },
      pane,
      'p',
      'ask',
      0
    );
  const task = add('isolated');
  add('isolated', [task]);
  add(undefined, [task]);
  board.start(task, 'model');
  board.finish(task, { output: 'ok' });
  board.action({ type: 'accept', id: task }, undefined, undefined, 'tree');
  expect(board.list().map((t) => t.status)).toEqual([
    'completed',
    'pending',
    deliverable === 'report' ? 'pending' : 'blocked'
  ]);
  board.integrate('isolated', 1);
  expect(board.list()[2].status).toBe('pending');
});
it('does not copy sensitive local configuration', async () => {
  const { root, service } = setup();
  fs.writeFileSync(path.join(root, '.env'), 'secret');
  await expect(service.create(root, 'c', 'safe', true)).rejects.toThrow();
  expect(service.list(root, 'c')).toEqual([]);
}, 15000);
