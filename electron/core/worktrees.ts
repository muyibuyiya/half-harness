import { execFile, execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import type { WorktreeInfo, WorkspaceResult } from './types';

type Entry = WorktreeInfo & {
  root: string;
  owner: string;
  common: string;
  base: string;
  undo?: { tag: string; revision: string; base: string; at: number };
};
const opts = { windowsHide: true, timeout: 60000, maxBuffer: 16 * 1024 * 1024 };
function git(cwd: string, args: string[], index?: string): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    execFile(
      'git',
      args,
      {
        ...opts,
        cwd,
        encoding: 'buffer',
        env: index ? { ...process.env, GIT_INDEX_FILE: index } : process.env
      },
      (error, out, err) => {
        if (error) reject(Error(err.toString().trim().slice(0, 1200) || error.message));
        else resolve(out);
      }
    )
  );
}
function identity(cwd: string) {
  const read = (...args: string[]) =>
    execFileSync('git', args, {
      ...opts,
      timeout: 5000,
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    }).trim();
  const root = fs.realpathSync.native(cwd);
  if (path.relative(root, fs.realpathSync.native(read('rev-parse', '--show-toplevel'))))
    throw Error('请在 Git 仓库根目录操作');
  const common = fs.realpathSync.native(path.resolve(root, read('rev-parse', '--git-common-dir')));
  return { root, common, read };
}
async function temporary<T>(fn: (dir: string) => Promise<T>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-work-'));
  try {
    return await fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
const sensitive = /(^|\/)(\.env(?:\..*)?|id_rsa|id_ed25519|\.npmrc|.*\.(pem|pfx|key))$/i;
const flags = ['--no-renames', '--no-ext-diff', '--no-textconv'];
// A checkout or staging change can leave file bytes unchanged while invalidating review.
async function checkout(root: string) {
  const head = await git(root, ['rev-parse', 'HEAD']);
  const ref = await git(root, ['rev-parse', '--abbrev-ref', 'HEAD']);
  const index = await git(root, ['ls-files', '--stage', '-z']);
  return createHash('sha256').update(head).update(ref).update(index).digest('hex');
}
async function changes(root: string, base: string, tree: string) {
  return (await git(root, ['diff', ...flags, '--name-only', '-z', base, tree, '--']))
    .toString()
    .split('\0')
    .filter(Boolean);
}
async function patch(root: string, base: string, tree: string, files: string[]) {
  if (files.some((f) => sensitive.test(f) && !f.endsWith('.example')))
    throw Error('包含敏感配置，无法自动传递');
  const raw = (await git(root, ['diff', ...flags, '--raw', base, tree, '--'])).toString();
  if (/^:(?:120000|160000|\d+ (?:120000|160000))/m.test(raw)) throw Error('不支持链接或子模块变更');
  return git(root, [
    'diff',
    ...flags,
    '--binary',
    '--full-index',
    '--src-prefix=a/',
    '--dst-prefix=b/',
    base,
    tree,
    '--'
  ]);
}
async function transfer(root: string, diff: Buffer, apply: boolean) {
  return temporary(async (dir) => {
    const file = path.join(dir, 'changes.patch');
    fs.writeFileSync(file, diff);
    await git(root, ['apply', '--whitespace=nowarn', '--check', file]);
    if (apply) await git(root, ['apply', '--whitespace=nowarn', file]);
  });
}
export class Worktrees {
  private entries: Entry[] = [];
  private unavailable = false;
  constructor(private file: string) {
    if (!fs.existsSync(file)) return;
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (
        !Array.isArray(data) ||
        data.some((item) => !item?.id || !item?.directory || !item?.root || !item?.base)
      )
        throw Error('Invalid worktree registry');
      this.entries = data;
    } catch (error) {
      console.error('Cannot load worktrees', error);
      this.unavailable = true;
    }
  }
  private checkRegistry() {
    if (this.unavailable) throw Error('工作区登记文件损坏，已停止隔离操作。请检查 ' + this.file);
  }
  private save(entry: Entry) {
    const next = this.entries.filter((e) => e.id !== entry.id).concat(entry);
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(next));
    fs.renameSync(tmp, this.file);
    this.entries = next;
  }
  list(root: string, owner: string): WorktreeInfo[] {
    this.checkRegistry();
    if (!root || !fs.existsSync(root)) return [];
    const real = fs.realpathSync.native(root);
    return this.entries
      .filter((e) => e.root === real && e.owner === owner)
      .map(({ id, branch, directory, undo }) => ({ id, branch, directory, undoTag: undo?.tag }));
  }
  resolve(root: string, owner: string, id: string) {
    const item = this.entries.find((e) => e.id === id && e.owner === owner);
    if (!item || !root || fs.realpathSync.native(root) !== item.root)
      throw Error('工作区与当前项目或会话不匹配');
    const source = identity(item.directory);
    if (
      source.root !== item.directory ||
      source.common !== item.common ||
      identity(root).common !== item.common ||
      source.read('symbolic-ref', 'HEAD') !== 'refs/heads/' + item.branch
    )
      throw Error('工作区目录或分支已变化');
    return item;
  }
  async tree(root: string) {
    return temporary(async (dir) => {
      if ((await git(root, ['ls-files', '-u', '-z'])).length) throw Error('请先解决 Git 冲突');
      const idx = path.join(dir, 'index');
      await git(root, ['read-tree', 'HEAD'], idx);
      await git(root, ['add', '-A', '--', '.'], idx);
      return (await git(root, ['write-tree'], idx)).toString().trim();
    });
  }
  private async baseline(item: Entry) {
    await git(item.root, ['update-ref', 'refs/half-harness/' + item.id, item.base]);
    this.save(item);
  }
  async create(rootDir: string, owner: string, name: string, copy: boolean) {
    this.checkRegistry();
    if (!rootDir || !owner || typeof name !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}$/.test(name))
      throw Error('请绑定项目并使用英文、数字、下划线或短横线命名');
    if (!fs.existsSync(path.join(rootDir, '.git'))) throw Error('请选择 Git 仓库根目录');
    const { root, common, read } = identity(rootDir);
    const head = read('rev-parse', '--verify', 'HEAD');
    if (copy) {
      const untracked = (await git(root, ['ls-files', '--others', '--exclude-standard', '-z']))
        .toString()
        .split('\0');
      if (untracked.some((f) => sensitive.test(f) && !f.endsWith('.example')))
        throw Error('包含敏感配置，无法自动传递');
    }
    const id = randomUUID(),
      branch = 'hh/' + name;
    const directory = path.join(path.dirname(root), 'hh-' + name + '-' + id.slice(0, 8));
    const initial = read('rev-parse', head + '^{tree}');
    const base = copy ? await this.tree(root) : initial;
    const diff =
      base === initial
        ? undefined
        : await patch(root, initial, base, await changes(root, initial, base));
    await git(root, [
      'worktree',
      'add',
      '--lock',
      '--reason',
      'Half Harness',
      '-b',
      branch,
      directory,
      head
    ]);
    const item = { id, root, common, owner, branch, directory: fs.realpathSync.native(directory), base };
    try {
      if (diff) await transfer(directory, diff, true);
      if ((await this.tree(directory)) !== base) throw Error('初始化内容不一致');
      await this.baseline(item);
      return item;
    } catch (error) {
      throw Error(String(error) + ' · 已保留 ' + directory);
    }
  }
  rememberUndo(item: Entry, tag: string, revision: string, at: number) {
    const current = this.entries.find((e) => e.id === item.id)!;
    this.save({ ...current, undo: { tag, revision, at, base: item.base } });
  }
  async restored(item: Entry) {
    if (!item.undo) throw Error('检查点不可用');
    await this.baseline({ ...item, base: item.undo.base, undo: undefined });
  }
  async review(
    root: string,
    owner: string,
    id: string,
    apply?: { token: string; checkpoint: () => void; guard: () => void }
  ): Promise<NonNullable<WorkspaceResult['review']> & { tree: string }> {
    const item = this.resolve(root, owner, id);
    const { directory, base } = item;
    const [tree, target, checkoutId, sourceId] = await Promise.all([
      this.tree(directory),
      this.tree(root),
      checkout(root),
      checkout(directory)
    ]);
    const files = await changes(root, base, tree);
    const token = createHash('sha256')
      .update([id, base, tree, target, checkoutId, sourceId].join('|'))
      .digest('hex');
    if (apply && apply.token !== token) throw Error('工作区已变化，请重新预览');
    if (!files.length) {
      if (apply) apply.guard();
      return { id, tree, diff: '', token };
    }
    const diff = await patch(root, base, tree, files);
    const display = diff.toString();
    if (display.length > 500000) throw Error('差异过大，请分批处理或使用 Git 审核');
    const changed = new Set((await changes(root, base, target)).map((x) => x.toLowerCase()));
    const collisions = files.filter((f) => changed.has(f.toLowerCase()));
    let conflict = collisions.length
      ? '双方都修改了同一文件 · ' + collisions.slice(0, 20).join(', ')
      : '';
    if (!conflict)
      try {
        await transfer(root, diff, false);
      } catch (e) {
        conflict = String(e);
      }
    if (apply) {
      if (conflict) throw Error(conflict);
      apply.guard();
      apply.checkpoint();
      const [liveTarget, liveSource, liveHead, liveBranch] = await Promise.all([
        this.tree(root),
        this.tree(directory),
        checkout(root),
        checkout(directory)
      ]);
      if (
        liveTarget !== target ||
        liveSource !== tree ||
        liveHead !== checkoutId ||
        sourceId !== liveBranch ||
        this.resolve(root, owner, id).base !== base
      )
        throw Error('工作区已变化，请重新预览');
      apply.guard();
      await git(root, ['update-ref', 'refs/half-harness-undo/' + item.id, base]);
      await transfer(root, diff, true);
      await this.baseline({ ...item, base: tree, undo: undefined });
    }
    return { id, tree, diff: display, conflict, token: conflict ? undefined : token };
  }
}
