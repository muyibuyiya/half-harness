import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { buildUnifiedDiff } from './diff';
import { singleInference } from './runtimeHost';
import type { ApiEndpointConfig, GitFileChange, GitStatusSnapshot, GitWorktreeInfo } from './types';

function runGit(cwd: string, args: string[], timeoutMs = 15_000): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile(
      'git',
      args,
      { cwd, timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024, windowsHide: true },
      (err, stdout, stderr) => {
        if (err) {
          resolve({ ok: false, stdout: stdout ?? '', stderr: stderr || err.message });
          return;
        }
        resolve({ ok: true, stdout: stdout ?? '', stderr: stderr ?? '' });
      }
    );
  });
}

export async function getGitStatus(workspaceDir: string): Promise<GitStatusSnapshot> {
  if (!workspaceDir || !existsSync(workspaceDir)) {
    return { isRepo: false, branch: '', files: [], worktrees: [] };
  }

  const check = await runGit(workspaceDir, ['rev-parse', '--is-inside-work-tree']);
  if (!check.ok || check.stdout.trim() !== 'true') {
    return { isRepo: false, branch: '', files: [], worktrees: [] };
  }

  const [branchRes, statusRes, wtRes] = await Promise.all([
    runGit(workspaceDir, ['rev-parse', '--abbrev-ref', 'HEAD']),
    runGit(workspaceDir, ['status', '--porcelain=v1', '-uall']),
    runGit(workspaceDir, ['worktree', 'list', '--porcelain'])
  ]);

  const branch = branchRes.ok ? branchRes.stdout.trim() : 'HEAD';

  const files: GitFileChange[] = [];
  if (statusRes.ok) {
    for (const line of statusRes.stdout.split(/\r?\n/)) {
      if (!line || line.length < 4) continue;
      const x = line[0];
      const y = line[1];
      let rel = line.slice(3).trim();
      if (rel.includes(' -> ')) rel = rel.split(' -> ').pop()!.trim();
      if (rel.startsWith('"') && rel.endsWith('"')) rel = rel.slice(1, -1);
      const untracked = x === '?' && y === '?';
      const staged = x !== ' ' && x !== '?';
      const status = untracked ? '??' : `${x}${y}`.trim() || 'M';
      files.push({ path: rel, status, staged, untracked });
    }
  }

  const worktrees: GitWorktreeInfo[] = [];
  if (wtRes.ok) {
    const blocks = wtRes.stdout.trim().split(/\r?\n\r?\n/);
    blocks.forEach((block, idx) => {
      const wtPath = block.match(/^worktree\s+(.+)$/m)?.[1]?.trim();
      const head = block.match(/^HEAD\s+(.+)$/m)?.[1]?.trim().slice(0, 7) ?? '';
      const rawBranch = block.match(/^branch\s+refs\/heads\/(.+)$/m)?.[1]?.trim();
      const isDetached = /^detached$/m.test(block);
      if (wtPath) {
        worktrees.push({
          path: wtPath,
          branch: rawBranch ?? (isDetached ? `detached@${head}` : 'HEAD'),
          head,
          locked: /^locked(?:\s|$)/m.test(block),
          isMain: idx === 0
        });
      }
    });
  }

  return { isRepo: true, branch, files, worktrees };
}

export async function getGitDiff(
  workspaceDir: string,
  relPath?: string
): Promise<{ ok: boolean; diff: string; error?: string }> {
  if (!workspaceDir || !existsSync(workspaceDir)) {
    return { ok: false, diff: '', error: '未关联项目目录' };
  }

  if (relPath) {
    const res = await runGit(workspaceDir, ['diff', 'HEAD', '--', relPath]);
    if (res.ok && res.stdout.trim()) {
      return { ok: true, diff: res.stdout };
    }
    // Check untracked file fallback
    const full = path.join(workspaceDir, relPath);
    if (existsSync(full)) {
      try {
        const content = readFileSync(full, 'utf8');
        return { ok: true, diff: buildUnifiedDiff(relPath, '', content.slice(0, 40_000)) };
      } catch (err) {
        return { ok: false, diff: '', error: err instanceof Error ? err.message : String(err) };
      }
    }
    return { ok: true, diff: '(无差异)' };
  }

  const allRes = await runGit(workspaceDir, ['diff', 'HEAD']);
  return {
    ok: allRes.ok,
    diff: allRes.stdout.trim() || '(工作区暂无已跟踪文件改动)',
    error: allRes.ok ? undefined : allRes.stderr
  };
}

export async function gitStageAndCommit(
  workspaceDir: string,
  message: string
): Promise<{ ok: boolean; message: string }> {
  const cleanMsg = message.trim();
  if (!cleanMsg) return { ok: false, message: '请填写 Commit 提交信息。' };
  if (!workspaceDir || !existsSync(workspaceDir)) {
    return { ok: false, message: '未关联本地项目文件夹。' };
  }

  const addRes = await runGit(workspaceDir, ['add', '-A']);
  if (!addRes.ok) {
    return { ok: false, message: `git add 失败: ${addRes.stderr}` };
  }

  const commitRes = await runGit(workspaceDir, ['commit', '-m', cleanMsg]);
  if (!commitRes.ok) {
    return { ok: false, message: commitRes.stderr.trim() || 'git commit 失败（可能没有待提交改动）' };
  }

  return { ok: true, message: `已提交：${cleanMsg.split('\n')[0]}` };
}

export async function generateAiCommitMessage(opts: {
  workspaceDir: string;
  endpoint: ApiEndpointConfig;
  model: string;
}): Promise<{ ok: boolean; message?: string; error?: string }> {
  const { workspaceDir, endpoint, model } = opts;
  const status = await getGitStatus(workspaceDir);
  if (!status.isRepo) return { ok: false, error: '当前项目不是 Git 仓库。' };
  if (status.files.length === 0) return { ok: false, error: '当前没有未提交的改动。' };

  const diffRes = await runGit(workspaceDir, ['diff', 'HEAD', '--stat']);
  const fullDiff = await runGit(workspaceDir, ['diff', 'HEAD']);
  const summaryInput = [
    `Branch: ${status.branch}`,
    `Changed files:\n${status.files.map((f) => `${f.status} ${f.path}`).join('\n')}`,
    diffRes.stdout ? `\nDiff stat:\n${diffRes.stdout.slice(0, 3000)}` : '',
    fullDiff.stdout ? `\nDiff preview:\n${fullDiff.stdout.slice(0, 8000)}` : ''
  ].join('\n');

  try {
    const turn = await singleInference({
      endpoint,
      model,
      reasoningEffort: 'off',
      systemPrompt:
        'Generate a concise, high-quality Conventional Commit message (one line, e.g. "feat: add git worktree isolation") describing the git changes. Output ONLY the commit message text with no quotes or markdown fences.',
      messages: [{ role: 'user', content: summaryInput }],
      tools: [],
      onTextDelta: () => undefined,
      signal: AbortSignal.timeout(25_000)
    });
    const text = turn.text.trim().replace(/^```[\s\S]*?\n|```$/g, '').trim();
    if (!text) return { ok: false, error: '模型未返回提交信息。' };
    return { ok: true, message: text };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function createGitWorktree(
  workspaceDir: string,
  branchName: string
): Promise<{ ok: boolean; worktreePath?: string; branch?: string; error?: string }> {
  const cleanBranch = branchName
    .trim()
    .replace(/[^a-zA-Z0-9/_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!cleanBranch) {
    return { ok: false, error: '请输入合法的新分支名称（如 feat/auth）。' };
  }
  const parentDir = path.dirname(workspaceDir);
  const baseName = path.basename(workspaceDir);
  const safeFolder = `${baseName}-wt-${cleanBranch.replace(/[\\/]+/g, '-')}`;
  const targetPath = path.join(parentDir, safeFolder);

  if (existsSync(targetPath)) {
    return { ok: false, error: `目标目录已存在：${targetPath}` };
  }

  const res = await runGit(workspaceDir, ['worktree', 'add', '-b', cleanBranch, targetPath]);
  if (!res.ok) {
    // Retry without -b in case branch already exists
    const res2 = await runGit(workspaceDir, ['worktree', 'add', targetPath, cleanBranch]);
    if (!res2.ok) {
      return { ok: false, error: res.stderr.trim() || res2.stderr.trim() || '创建 Worktree 失败' };
    }
  }
  return { ok: true, worktreePath: targetPath, branch: cleanBranch };
}

export async function removeGitWorktree(
  workspaceDir: string,
  worktreePath: string
): Promise<{ ok: boolean; error?: string }> {
  if(!path.isAbsolute(worktreePath))return {ok:false,error:'无效的工作区路径'};
  const status=await runGit(worktreePath,['status','--porcelain','--ignored','--untracked-files=normal']);
  if(!status.ok || status.stdout.trim())return {ok:false,error:'请先检查工作区内的修改、未跟踪文件及忽略文件'};
  const res = await runGit(workspaceDir, ['worktree', 'remove', '--', worktreePath]);
  if (!res.ok) {
    return { ok: false, error: res.stderr.trim() || '移除 Worktree 失败' };
  }
  return { ok: true };
}
