import React, { useState } from 'react';
import {
  Check,
  GitBranch,
  GitCommitHorizontal,
  GitFork,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2
} from 'lucide-react';
import type { GitStatusSnapshot } from '../types';
import { DiffView } from './DiffView';

export const GitPanel: React.FC<{
  status: GitStatusSnapshot;
  onRefresh: () => Promise<void>;
  onWorktreeCreated: (branchName: string) => Promise<void>;
  onWorktreeRemoved: (wtPath: string) => Promise<void>;
  onToast: (msg: string) => void;
  onSendReviewComment?: (text: string) => void;
}> = ({ status, onRefresh, onWorktreeCreated, onWorktreeRemoved, onToast, onSendReviewComment }) => {
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [diffText, setDiffText] = useState<string>('');
  const [loadingDiff, setLoadingDiff] = useState(false);

  const [commitMsg, setCommitMsg] = useState('');
  const [generatingMsg, setGeneratingMsg] = useState(false);
  const [committing, setCommitting] = useState(false);

  const [newBranch, setNewBranch] = useState('');
  const [creatingWt, setCreatingWt] = useState(false);
  const [showWt, setShowWt] = useState(false);

  const loadDiff = async (relPath?: string) => {
    setSelectedFile(relPath ?? null);
    setLoadingDiff(true);
    try {
      const res = await window.halfHarness.getGitDiff(relPath);
      setDiffText(res.ok ? res.diff : res.error ?? '读取差异失败');
    } finally {
      setLoadingDiff(false);
    }
  };

  const handleGenerateCommit = async () => {
    setGeneratingMsg(true);
    try {
      const res = await window.halfHarness.generateCommitMessage();
      if (res.ok && res.message) {
        setCommitMsg(res.message);
      } else {
        onToast(res.error ?? '生成提交信息失败');
      }
    } finally {
      setGeneratingMsg(false);
    }
  };

  const handleCommit = async () => {
    if (!commitMsg.trim()) return;
    setCommitting(true);
    try {
      const res = await window.halfHarness.gitCommit(commitMsg.trim());
      onToast(res.message);
      if (res.ok) {
        setCommitMsg('');
        setSelectedFile(null);
        setDiffText('');
        await onRefresh();
      }
    } finally {
      setCommitting(false);
    }
  };

  const handleCreateWorktree = async () => {
    if (!newBranch.trim()) return;
    setCreatingWt(true);
    try {
      await onWorktreeCreated(newBranch.trim());
      setNewBranch('');
    } finally {
      setCreatingWt(false);
    }
  };

  if (!status.isRepo) {
    return (
      <div
        className="flex flex-1 flex-col items-center justify-center rounded-2xl p-6 text-center text-xs"
        style={{ color: 'var(--hh-fg-muted)' }}
      >
        <GitBranch className="mb-2 h-6 w-6 opacity-40" />
        <div>当前项目不是 Git 仓库</div>
        <p className="mt-1 text-[11px] opacity-80">
          关联一个 Git 项目文件夹后，可在此实时查看真实工作区 Diff、AI 一键提交与 Worktree 隔离开发。
        </p>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-hidden text-xs">
      {/* Branch Header + Worktree Toggle */}
      <div
        className="flex items-center justify-between gap-2 rounded-xl px-3 py-2"
        style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <GitBranch className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--hh-accent)' }} />
          <span className="hh-code-font truncate font-semibold" style={{ color: 'var(--hh-fg)' }}>
            {status.branch}
          </span>
          <span
            className="tabular-nums shrink-0 rounded-full px-1.5 py-0.5 text-[10px]"
            style={{ backgroundColor: 'var(--hh-card)', color: 'var(--hh-fg-muted)' }}
          >
            {status.files.length} 改动
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => setShowWt((v) => !v)}
            className="hh-btn-secondary px-2 py-0.5 text-[10.5px]"
          >
            <GitFork className="h-3 w-3" />
            Worktree ({status.worktrees.length})
          </button>
          <button type="button" onClick={() => void onRefresh()} title="刷新 Git 状态" className="hh-btn-icon">
            <RefreshCw className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* Worktree Isolation Panel */}
      {showWt && (
        <div
          className="space-y-2 rounded-xl p-2.5"
          style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
        >
          <div className="text-[11px] font-medium" style={{ color: 'var(--hh-fg)' }}>
            Git Worktree 隔离开发（新建分支并自动挂载为独立项目）
          </div>
          <div className="flex gap-1.5">
            <input
              value={newBranch}
              onChange={(e) => setNewBranch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleCreateWorktree();
              }}
              placeholder="新分支名（如 feat/new-ui）"
              className="hh-code-font flex-1 rounded-lg px-2.5 py-1 text-[11.5px] outline-none"
              style={{
                backgroundColor: 'var(--hh-card)',
                border: '1px solid var(--hh-border-strong)',
                color: 'var(--hh-fg)'
              }}
            />
            <button
              type="button"
              disabled={creatingWt || !newBranch.trim()}
              onClick={() => void handleCreateWorktree()}
              className="hh-btn-primary px-2.5 py-1 text-[11px]"
            >
              {creatingWt ? <Loader2 className="h-3 w-3 animate-spin" /> : <Plus className="h-3 w-3" />}
              创建
            </button>
          </div>

          <div className="max-h-28 space-y-1 overflow-y-auto">
            {status.worktrees.map((wt) => (
              <div
                key={wt.path}
                className="flex items-center justify-between gap-2 rounded-lg px-2 py-1 text-[11px]"
                style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
              >
                <div className="min-w-0">
                  <div className="hh-code-font truncate font-medium" style={{ color: 'var(--hh-fg)' }}>
                    {wt.branch} {wt.isMain ? '(主仓库)' : wt.locked ? ' · 🔒' : ''}
                  </div>
                  <div className="hh-code-font truncate text-[10px]" style={{ color: 'var(--hh-fg-subtle)' }}>
                    {wt.path}
                  </div>
                </div>
                {!wt.isMain && !wt.locked && (
                  <button
                    type="button"
                    title="移除此 Worktree"
                    onClick={() => { if(window.confirm('确认移除此 Worktree？\n'+wt.path)) void onWorktreeRemoved(wt.path); }}
                    className="hh-btn-icon"
                    style={{ color: 'var(--hh-red)' }}
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Changed Files List */}
      {status.files.length === 0 ? (
        <div
          className="rounded-xl py-5 text-center text-[11.5px]"
          style={{ backgroundColor: 'var(--hh-well)', color: 'var(--hh-fg-muted)' }}
        >
          工作区干净，暂无未提交改动。
        </div>
      ) : (
        <>
          <div className="max-h-40 space-y-0.5 overflow-y-auto pr-0.5">
            {status.files.map((f) => {
              const active = selectedFile === f.path;
              return (
                <button
                  key={f.path}
                  type="button"
                  onClick={() => void loadDiff(f.path)}
                  className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left transition"
                  style={{
                    backgroundColor: active ? 'var(--hh-selected)' : 'transparent',
                    color: 'var(--hh-fg)'
                  }}
                  onMouseEnter={(e) => {
                    if (!active) e.currentTarget.style.backgroundColor = 'var(--hh-muted)';
                  }}
                  onMouseLeave={(e) => {
                    if (!active) e.currentTarget.style.backgroundColor = 'transparent';
                  }}
                >
                  <span className="hh-code-font truncate text-[11.5px]">{f.path}</span>
                  <span
                    className="hh-code-font shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold"
                    style={{
                      backgroundColor: f.untracked
                        ? 'var(--hh-green-bg)'
                        : f.status.includes('D')
                          ? 'var(--hh-red-bg)'
                          : 'var(--hh-amber-bg)',
                      color: f.untracked
                        ? 'var(--hh-green)'
                        : f.status.includes('D')
                          ? 'var(--hh-red)'
                          : 'var(--hh-amber)'
                    }}
                  >
                    {f.status}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Commit Box with AI Commit Message Generator */}
          <div
            className="space-y-1.5 rounded-xl p-2.5"
            style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
          >
            <div className="flex items-center gap-1.5">
              <input
                value={commitMsg}
                onChange={(e) => setCommitMsg(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void handleCommit();
                }}
                placeholder="输入 Commit 信息，或点右侧 AI 生成…"
                className="flex-1 rounded-lg px-2.5 py-1 text-[11.5px] outline-none"
                style={{
                  backgroundColor: 'var(--hh-card)',
                  border: '1px solid var(--hh-border-strong)',
                  color: 'var(--hh-fg)'
                }}
              />
              <button
                type="button"
                disabled={generatingMsg}
                onClick={() => void handleGenerateCommit()}
                title="AI 自动生成 Commit 信息"
                className="hh-btn-secondary px-2 py-1 text-[11px]"
              >
                {generatingMsg ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Sparkles className="h-3 w-3" style={{ color: 'var(--hh-accent)' }} />
                )}
                AI
              </button>
              <button
                type="button"
                disabled={committing || !commitMsg.trim()}
                onClick={() => void handleCommit()}
                className="hh-btn-primary px-2.5 py-1 text-[11px]"
              >
                {committing ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <GitCommitHorizontal className="h-3 w-3" />
                )}
                提交
              </button>
            </div>
          </div>
        </>
      )}

      {/* Selected File Diff Viewer */}
      {selectedFile && (
        <div className="min-h-0 flex-1 overflow-auto">
          <div className="mb-1 flex items-center justify-between text-[11px]" style={{ color: 'var(--hh-fg-muted)' }}>
            <span className="hh-code-font truncate font-medium">{selectedFile}</span>
            {loadingDiff && <Loader2 className="h-3 w-3 animate-spin" />}
          </div>
          <DiffView
            diff={diffText || '(加载中…)'}
            filePath={selectedFile}
            maxHeightClass="max-h-none"
            onCommentHunk={
              onSendReviewComment
                ? ({ filePath: fp, header, patch, comment }) => {
                    const snippet = patch.split('\n').slice(0, 24).join('\n');
                    onSendReviewComment(
                      `[Diff 审查批注] ${fp || selectedFile} (${header})\n修改要求：${comment}\n\`\`\`diff\n${snippet}\n\`\`\``
                    );
                  }
                : undefined
            }
          />
        </div>
      )}
    </div>
  );
};
