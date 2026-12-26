import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstat, readdir, readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { runShellStreaming } from './tools';
import type { CheckName, VerificationCheck, VerificationPlan, VerificationReport } from './types';

const exec = promisify(execFile);
const scripts = { typecheck: 'npm run typecheck', test: 'npm test', build: 'npm run build' };
const excluded = new Set(['node_modules', 'dist', 'dist-electron', 'coverage', 'release', '.git']);
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function validatePlan(plan: VerificationPlan): VerificationPlan {
  if (
    !plan ||
    !['advisory', 'strict'].includes(plan.mode) ||
    !Array.isArray(plan.checks) ||
    !plan.checks.length ||
    plan.checks.some((k) => typeof k !== 'string' || (k !== 'diff' && !Object.hasOwn(scripts, k)))
  ) {
    throw Error('请选择有效的验收项目');
  }
  return { mode: plan.mode, checks: [...new Set(plan.checks)] };
}

async function git(root: string, args: string[], signal?: AbortSignal) {
  return (
    await exec('git', ['--no-optional-locks', ...args], {
      cwd: root,
      windowsHide: true,
      timeout: 20000,
      maxBuffer: 8 * 1024 * 1024,
      signal
    })
  ).stdout;
}

async function hasRepo(root: string) {
  for (let p = root; ; p = path.dirname(p)) {
    try {
      await lstat(path.join(p, '.git'));
      return true;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
    if (path.dirname(p) === p) return false;
  }
}

// Git index + contents of tracked and nonignored untracked files, scoped to the opened folder.
// Reading files directly avoids writing Git objects or touching the user's index.
export async function workspaceRevision(directory: string, signal?: AbortSignal) {
  if (!directory || !path.isAbsolute(directory)) throw Error('请先绑定本地项目');
  const root = await realpath(directory);
  const hash = createHash('sha256').update(root);
  const files = new Set<string>();
  function add(name: string) {
    if (name) files.add(name);
    if (files.size > 30000) throw Error('项目超过 30000 个文件，无法确认版本');
  }
  async function walk(dir: string) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      signal?.throwIfAborted();
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!excluded.has(entry.name)) await walk(full);
      } else add(path.relative(root, full));
    }
  }
  if (await hasRepo(root)) {
    hash.update(await git(root, ['ls-files', '--stage', '-z', '--', '.'], signal));
    hash.update(
      await git(
        root,
        ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=no', '--', '.'],
        signal
      )
    );
    const listing = await git(
      root,
      ['ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', '.'],
      signal
    );
    if (listing.includes('\uFFFD')) throw Error('无法准确解析项目文件名');
    listing.split('\0').forEach(add);
  } else await walk(root);

  let bytes = 0;
  for (const name of [...files].sort()) {
    signal?.throwIfAborted();
    const full = path.join(root, name);
    hash.update(JSON.stringify(name));
    let stat;
    try {
      stat = await lstat(full);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') {
        hash.update('deleted');
        continue;
      }
      throw e;
    }
    if (!stat.isFile() || path.relative(root, await realpath(full)) !== path.normalize(name))
      throw Error('无法验证链接、子模块或特殊文件: ' + name);
    bytes += stat.size;
    if (stat.size > 64 * 1024 * 1024 || bytes > 512 * 1024 * 1024) throw Error('超出验收扫描大小限制');
    hash.update(String(stat.mode)).update(
      createHash('sha256')
        .update(await readFile(full, { signal }))
        .digest()
    );
  }
  return hash.digest('hex');
}

async function diffCheck(
  root: string,
  signal: AbortSignal
): Promise<Pick<VerificationCheck, 'status' | 'output'>> {
  if (!(await hasRepo(root))) return { status: 'skipped', output: '当前目录没有 Git 工作区' };
  const parts: string[] = [];
  let failed = false;
  for (const staged of [true, false]) {
    const args = ['diff', '--no-ext-diff', '--no-textconv', ...(staged ? ['--cached'] : [])];
    parts.push(staged ? '--- Staged ---' : '--- Unstaged ---');
    try {
      await git(root, [...args, '--check', '--', '.'], signal);
    } catch (e) {
      failed = true;
      parts.push((e as { stdout?: string }).stdout || message(e));
    }
    parts.push(await git(root, [...args, '--', '.'], signal));
  }
  const untracked = await git(root, ['ls-files', '--others', '--exclude-standard', '--', '.'], signal);
  if (untracked) parts.unshift('--- Untracked (names only) ---', untracked);
  const output = parts.join('\n');
  return {
    status: failed ? 'failed' : 'passed',
    output: output.length > 32000 ? output.slice(0, 32000) + '\n[truncated]' : output
  };
}

export type AuthorizeCheck = (command: string) => Promise<boolean>;

export async function verifyWorkspace(
  root: string,
  plan: VerificationPlan,
  report: VerificationReport,
  authorize: AuthorizeCheck,
  signal: AbortSignal,
  progress: (r: VerificationReport) => void
): Promise<VerificationReport> {
  const result: VerificationReport = { ...report, checks: [] };
  try {
    const before = await workspaceRevision(root, signal);
    for (const name of validatePlan(plan).checks) {
      signal.throwIfAborted();
      const started = Date.now();
      let check: Omit<VerificationCheck, 'name' | 'durationMs'>;
      try {
        if (name === 'diff') check = await diffCheck(root, signal);
        else check = await checkScript(name, root, authorize, signal);
      } catch (e) {
        check = { status: 'failed', output: message(e) };
      }
      result.checks.push({ name, durationMs: Date.now() - started, ...check });
      progress(structuredClone(result));
    }
    result.revision = before;
    result.status =
      before !== (await workspaceRevision(root, signal))
        ? 'stale'
        : result.checks.every((c) => c.status === 'passed')
        ? 'passed'
        : 'failed';
  } catch (e) {
    result.status = signal.aborted ? 'cancelled' : 'failed';
    result.error = message(e);
  }
  if (signal.aborted) result.status = 'cancelled';
  result.finishedAt = Date.now();
  return result;
}

async function checkScript(
  name: Exclude<CheckName, 'diff'>,
  root: string,
  authorize: AuthorizeCheck,
  signal: AbortSignal
): Promise<Omit<VerificationCheck, 'name' | 'durationMs'>> {
  const command = scripts[name];
  const manifest = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  if (typeof manifest.scripts?.[name] !== 'string' || !manifest.scripts[name].trim())
    return { status: 'skipped', output: '未定义脚本 ' + name };
  if (!(await authorize(command)))
    return { status: 'skipped', output: '未获执行授权，请检查分屏权限或手动运行验证' };
  signal.throwIfAborted();
  const { commandResult, output } = await runShellStreaming(command, root, 120000, undefined, signal);
  return {
    exitCode: commandResult.exitCode,
    status: commandResult.timedOut ? 'timeout' : commandResult.exitCode === 0 ? 'passed' : 'failed',
    output: output.slice(-6000)
  };
}
