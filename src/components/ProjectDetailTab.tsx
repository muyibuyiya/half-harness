import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Edit3,
  ExternalLink,
  FileText,
  Folder,
  FolderOpen,
  Plus,
  RefreshCw,
  Save,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X
} from 'lucide-react';
import type {
  ApprovalMode,
  ProjectCustomizationItem,
  ProjectCustomizationSummary,
  ProjectRecord
} from '../types';

const APPROVAL_OPTIONS: Array<{
  value: 'inherit' | ApprovalMode;
  label: string;
  shortLabel: string;
}> = [
  { value: 'inherit', label: '跟随全局', shortLabel: '跟随全局' },
  { value: 'auto', label: '受信任（自动执行）', shortLabel: '信任 · 自动' },
  { value: 'ask', label: '每次询问审批', shortLabel: '询问审批' },
  { value: 'read-only', label: '仅只读模式', shortLabel: '仅只读' },
  { value: 'unrestricted', label: '完全放行', shortLabel: '完全放行' }
];

function formatNumber(n: number): string {
  return n.toLocaleString();
}

export const ProjectDetailTab: React.FC<{
  project: ProjectRecord;
  onUpdateProject: (
    projectId: string,
    patch: Partial<Pick<ProjectRecord, 'name' | 'approvalModeOverride' | 'extraDirectories'>>
  ) => Promise<void>;
  onDeleteProject: (projectId: string) => Promise<void>;
  onOpenFolder: (folderPath: string) => void;
  onNotice: (msg: string) => void;
}> = ({ project, onUpdateProject, onDeleteProject, onOpenFolder, onNotice }) => {
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState(project.name);
  const [summary, setSummary] = useState<ProjectCustomizationSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [expandedBuckets, setExpandedBuckets] = useState<Record<string, boolean>>({});
  const [skillsOpen, setSkillsOpen] = useState(true);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [memoryDraft, setMemoryDraft] = useState('');
  const [savingMemory, setSavingMemory] = useState(false);

  useEffect(() => {
    setNameDraft(project.name);
    setRenaming(false);
  }, [project.id, project.name]);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    try {
      const res = await window.halfHarness.inspectProjectCustomizations(project.path);
      setSummary(res);
      setMemoryDraft(res.memoryContent || '');
    } catch {
      setSummary(null);
    } finally {
      setLoading(false);
    }
  }, [project.path]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const commitRename = async () => {
    const trimmed = nameDraft.trim();
    setRenaming(false);
    if (!trimmed || trimmed === project.name) {
      setNameDraft(project.name);
      return;
    }
    await onUpdateProject(project.id, { name: trimmed });
    onNotice(`已将项目重命名为「${trimmed}」。`);
  };

  const handleAddExtraDir = async () => {
    const picked = await window.halfHarness.pickExtraProjectDir(project.path);
    if (!picked) return;
    const prev = project.extraDirectories ?? [];
    if (prev.some((d) => d.toLowerCase() === picked.toLowerCase())) {
      onNotice('该目录已在关联列表中。');
      return;
    }
    await onUpdateProject(project.id, { extraDirectories: [...prev, picked] });
    onNotice(`已关联附加目录：${picked}`);
  };

  const handleRemoveExtraDir = async (dir: string) => {
    const next = (project.extraDirectories ?? []).filter((d) => d !== dir);
    await onUpdateProject(project.id, { extraDirectories: next });
    onNotice('已移除附加关联目录。');
  };

  const handleSaveMemory = async () => {
    setSavingMemory(true);
    try {
      await window.halfHarness.saveProjectMemoryAtPath(project.path, memoryDraft);
      await loadSummary();
      onNotice('已保存该项目持久记忆 (.halfharness/MEMORY.md)。');
    } catch (err) {
      onNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingMemory(false);
    }
  };

  const buckets = useMemo(() => {
    if (!summary) return [];
    const sum = (items: ProjectCustomizationItem[]) => items.reduce((a, b) => a + b.tokens, 0);
    return [
      {
        id: 'rules',
        label: '项目与插件规则',
        color: '#8b5cf6',
        tokens: sum(summary.rules),
        items: summary.rules
      },
      {
        id: 'memory',
        label: '持久记忆 (MEMORY.md)',
        color: '#f59e0b',
        tokens: sum(summary.memory),
        items: summary.memory
      },
      {
        id: 'skills',
        label: 'Skills',
        color: '#3b82f6',
        tokens: sum(summary.skills),
        items: summary.skills
      },
      {
        id: 'mcp',
        label: 'MCP Tools',
        color: '#10b981',
        tokens: sum(summary.mcpTools),
        items: summary.mcpTools
      }
    ].filter((b) => b.items.length > 0 || b.id === 'skills' || b.id === 'mcp');
  }, [summary]);

  const budgetTokens = summary?.budgetTokens ?? 20_000;
  const totalTokens = summary?.totalTokens ?? 0;
  const budgetPct = Math.min(100, Math.round((totalTokens / Math.max(1, budgetTokens)) * 1000) / 10);
  const effectiveTrust = project.approvalModeOverride ?? 'inherit';

  const trustTone =
    effectiveTrust === 'auto' || effectiveTrust === 'unrestricted'
      ? { color: 'var(--hh-green)', icon: ShieldCheck }
      : effectiveTrust === 'ask' || effectiveTrust === 'read-only'
        ? { color: 'var(--hh-amber)', icon: ShieldAlert }
        : { color: 'var(--hh-fg-muted)', icon: Shield };
  const TrustIcon = trustTone.icon;

  return (
    <div className="space-y-6">
      {/* Project Header with Inline Rename */}
      <div className="flex items-start justify-between gap-3 pr-10">
        <div className="min-w-0 flex-1">
          {renaming ? (
            <div className="flex items-center gap-1.5">
              <input
                autoFocus
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void commitRename();
                  if (e.key === 'Escape') {
                    setNameDraft(project.name);
                    setRenaming(false);
                  }
                }}
                className="rounded-xl px-2.5 py-1 text-[17px] font-semibold outline-none"
                style={{
                  backgroundColor: 'var(--hh-card)',
                  border: '1px solid var(--hh-accent)',
                  color: 'var(--hh-fg)'
                }}
              />
              <button
                type="button"
                onClick={() => void commitRename()}
                className="hh-btn-icon"
                title="保存名称"
              >
                <Check className="h-4 w-4" style={{ color: 'var(--hh-green)' }} />
              </button>
              <button
                type="button"
                onClick={() => {
                  setNameDraft(project.name);
                  setRenaming(false);
                }}
                className="hh-btn-icon"
                title="取消"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <h2 className="truncate text-[19px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                {project.name}
              </h2>
              <button
                type="button"
                onClick={() => setRenaming(true)}
                title="重命名项目"
                className="rounded-lg p-1 transition"
                style={{ color: 'var(--hh-fg-muted)' }}
                onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
                onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
              >
                <Edit3 className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          <p className="mt-1 text-[12.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
            管理项目文件夹、权限信任度与自定义项 Token 预算。
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => onOpenFolder(project.path)}
            className="hh-btn-secondary px-3 py-1.5 text-[11.5px]"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            打开文件夹
          </button>
          <button
            type="button"
            onClick={() => void onDeleteProject(project.id)}
            className="hh-btn-secondary px-2.5 py-1.5 text-[11.5px]"
            style={{ color: 'var(--hh-red)' }}
            title="从项目列表移除（不删除本地文件）"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Section 1: Folders & Trust / Permission Override */}
      <div className="space-y-2">
        <div className="text-[13px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
          文件夹
        </div>
        <div
          className="overflow-hidden rounded-2xl"
          style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
        >
          {/* Primary Project Folder Row */}
          <div className="flex items-center justify-between gap-3 px-4 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <Folder className="h-4 w-4 shrink-0 opacity-75" style={{ color: 'var(--hh-fg-secondary)' }} />
              <div className="min-w-0">
                <div className="truncate text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                  {project.name}/
                </div>
                <div
                  className="hh-code-font truncate text-[11px]"
                  style={{ color: 'var(--hh-fg-subtle)' }}
                  title={project.path}
                >
                  {project.path}
                </div>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <div
                className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px]"
                style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
              >
                <TrustIcon className="h-3.5 w-3.5 shrink-0" style={{ color: trustTone.color }} />
                <select
                  value={effectiveTrust}
                  onChange={(e) =>
                    void onUpdateProject(project.id, {
                      approvalModeOverride: e.target.value as 'inherit' | ApprovalMode
                    }).then(() => onNotice('已更新该项目的默认执行权限策略。'))
                  }
                  className="bg-transparent text-[11.5px] font-medium outline-none"
                  style={{ color: 'var(--hh-fg)' }}
                >
                  {APPROVAL_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Extra Associated Directories */}
          {(project.extraDirectories ?? []).map((dir) => (
            <div
              key={dir}
              className="flex items-center justify-between gap-3 px-4 py-2.5"
              style={{ borderTop: '1px solid var(--hh-divider)' }}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <Folder className="h-3.5 w-3.5 shrink-0 opacity-60" />
                <span
                  className="hh-code-font truncate text-[12px]"
                  style={{ color: 'var(--hh-fg-secondary)' }}
                  title={dir}
                >
                  {dir}
                </span>
                <span
                  className="shrink-0 rounded-full px-1.5 py-0.5 text-[10px]"
                  style={{ backgroundColor: 'var(--hh-well)', color: 'var(--hh-fg-muted)' }}
                >
                  关联目录
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => onOpenFolder(dir)}
                  title="打开目录"
                  className="hh-btn-icon"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleRemoveExtraDir(dir)}
                  title="移除关联目录"
                  className="hh-btn-icon"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}

          {/* Add Extra Directory Row */}
          <button
            type="button"
            onClick={() => void handleAddExtraDir()}
            className="flex w-full items-center justify-center gap-1.5 py-2.5 text-[12.5px] font-medium transition"
            style={{
              borderTop: '1px solid var(--hh-divider)',
              backgroundColor: 'var(--hh-well)',
              color: 'var(--hh-fg-secondary)'
            }}
            onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
            onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-well)')}
          >
            <Plus className="h-3.5 w-3.5" />
            添加关联文件夹
          </button>
        </div>
      </div>

      {/* Section 2: Customizations Token Budget Card (Antigravity Style) */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[13px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
            自定义项与插件上下文预算
          </span>
          <button
            type="button"
            onClick={() => void loadSummary()}
            className="hh-btn-icon"
            title="重新扫描项目自定义项"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        <div
          className="space-y-3.5 rounded-2xl p-4"
          style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
        >
          <p className="text-[12px] leading-relaxed" style={{ color: 'var(--hh-fg-muted)' }}>
            下方明细显示了来自项目规则、持久记忆、技能和 MCP 工具等自定义项的 Token
            占用情况，帮助你把控上下文开销。
          </p>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-[12px]">
              <span className="font-medium" style={{ color: 'var(--hh-fg)' }}>
                自定义项
              </span>
              <span className="tabular-nums" style={{ color: 'var(--hh-fg-muted)' }}>
                {formatNumber(totalTokens)} / {formatNumber(budgetTokens)} 个 token ({budgetPct}%)
              </span>
            </div>

            {/* Multi-segment progress bar */}
            <div
              className="flex h-2 w-full overflow-hidden rounded-full"
              style={{ backgroundColor: 'var(--hh-well)' }}
            >
              {buckets.map((b) => {
                const segPct = Math.min(100, (b.tokens / Math.max(1, budgetTokens)) * 100);
                if (segPct <= 0) return null;
                return (
                  <div
                    key={b.id}
                    title={`${b.label}: ${formatNumber(b.tokens)} tok`}
                    style={{ width: `${Math.max(1.2, segPct)}%`, backgroundColor: b.color }}
                  />
                );
              })}
            </div>
          </div>

          {/* Per-category expandable rows */}
          <div className="space-y-2 pt-1">
            {buckets.map((b) => {
              const pct = Math.round((b.tokens / Math.max(1, budgetTokens)) * 1000) / 10;
              const open = Boolean(expandedBuckets[b.id]);
              return (
                <div key={b.id} className="space-y-1.5">
                  <div className="flex items-center justify-between text-[12px]">
                    <div className="flex items-center gap-2">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: b.color }}
                      />
                      <span className="font-medium" style={{ color: 'var(--hh-fg)' }}>
                        {b.label}
                      </span>
                      <span className="tabular-nums text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                        ({formatNumber(b.tokens)} 个 token) {pct}%
                      </span>
                    </div>

                    {b.items.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedBuckets((prev) => ({ ...prev, [b.id]: !prev[b.id] }))
                        }
                        className="text-[11.5px] font-medium transition hover:underline"
                        style={{ color: 'var(--hh-accent)' }}
                      >
                        {open ? '收起明细' : `显示 ${b.items.length} 项明细`}
                      </button>
                    )}
                  </div>

                  {open && b.items.length > 0 && (
                    <div
                      className="max-h-44 space-y-1 overflow-y-auto rounded-xl p-2"
                      style={{
                        backgroundColor: 'var(--hh-well)',
                        border: '1px solid var(--hh-border)'
                      }}
                    >
                      {b.items.map((item) => (
                        <div
                          key={item.id}
                          className="flex items-center justify-between gap-2 rounded-lg px-2 py-1 text-[11.5px]"
                        >
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className="hh-code-font truncate font-medium" style={{ color: 'var(--hh-fg)' }}>
                              {item.name}
                            </span>
                            {item.pluginName && (
                              <span
                                className="shrink-0 rounded-md px-1.5 py-0.5 text-[10px]"
                                style={{
                                  backgroundColor: 'rgba(139, 92, 246, 0.12)',
                                  color: '#7c3aed'
                                }}
                              >
                                插件: {item.pluginName}
                              </span>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <span className="tabular-nums text-[11px]" style={{ color: 'var(--hh-fg-subtle)' }}>
                              {formatNumber(item.tokens)} tok
                            </span>
                            {item.filePath && (
                              <button
                                type="button"
                                onClick={() =>
                                  void window.halfHarness.openFileWithDefaultApp(item.filePath!)
                                }
                                title="打开源文件"
                                className="rounded p-0.5 opacity-70 hover:opacity-100"
                              >
                                <FileText className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Section 3: Project Persistent Memory Quick Editor */}
      <div
        className="overflow-hidden rounded-2xl"
        style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
      >
        <button
          type="button"
          onClick={() => setMemoryOpen((v) => !v)}
          className="flex w-full items-center justify-between px-4 py-3 text-left transition"
          onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
          onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
        >
          <div className="flex items-center gap-2">
            {memoryOpen ? (
              <ChevronDown className="h-4 w-4 opacity-60" />
            ) : (
              <ChevronRight className="h-4 w-4 opacity-60" />
            )}
            <span className="text-[13px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
              项目持久记忆 (MEMORY.md)
            </span>
            <span
              className="rounded-full px-2 py-0.5 text-[10.5px]"
              style={{ backgroundColor: 'var(--hh-well)', color: 'var(--hh-fg-muted)' }}
            >
              {memoryDraft.trim() ? `${memoryDraft.trim().length} 字` : '未编写'}
            </span>
          </div>
          <span className="text-[11.5px]" style={{ color: 'var(--hh-fg-subtle)' }}>
            {memoryOpen ? '收起' : '展开编辑'}
          </span>
        </button>

        {memoryOpen && (
          <div
            className="space-y-2.5 p-4"
            style={{ borderTop: '1px solid var(--hh-divider)' }}
          >
            <textarea
              rows={5}
              value={memoryDraft}
              onChange={(e) => setMemoryDraft(e.target.value)}
              placeholder="记录该项目的架构约定、常用命令、禁止踩坑项等，每轮对话自动注入上下文…"
              className="hh-code-font w-full rounded-xl p-3 text-[12px] leading-relaxed outline-none"
              style={{
                backgroundColor: 'var(--hh-well)',
                border: '1px solid var(--hh-border-strong)',
                color: 'var(--hh-fg)'
              }}
            />
            <div className="flex items-center justify-between">
              <span className="hh-code-font text-[10.5px]" style={{ color: 'var(--hh-fg-subtle)' }}>
                .halfharness/MEMORY.md
              </span>
              <button
                type="button"
                disabled={savingMemory}
                onClick={() => void handleSaveMemory()}
                className="hh-btn-primary px-3.5 py-1.5 text-[12px]"
              >
                <Save className="h-3.5 w-3.5" />
                {savingMemory ? '保存中…' : '保存项目记忆'}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Section 4: Active Skills List (Antigravity Style) */}
      <div className="space-y-2.5">
        <button
          type="button"
          onClick={() => setSkillsOpen((v) => !v)}
          className="inline-flex items-center gap-2 text-[13px] font-semibold"
          style={{ color: 'var(--hh-fg)' }}
        >
          <span>Skill</span>
          <span
            className="tabular-nums rounded-full px-2 py-0.5 text-[11px] font-medium"
            style={{ backgroundColor: 'var(--hh-well)', color: 'var(--hh-fg-muted)' }}
          >
            {summary?.skills.length ?? 0}
          </span>
          {skillsOpen ? (
            <ChevronDown className="h-3.5 w-3.5 opacity-60" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 opacity-60" />
          )}
        </button>

        {skillsOpen && (
          <div
            className="overflow-hidden rounded-2xl"
            style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
          >
            {!summary || summary.skills.length === 0 ? (
              <div className="px-4 py-6 text-center text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                当前项目暂无生效的 Skill。可在「技能与指令」或「插件中心」添加。
              </div>
            ) : (
              summary.skills.map((sk, idx) => (
                <div
                  key={sk.id}
                  className="flex items-start justify-between gap-3 px-4 py-3"
                  style={{ borderTop: idx > 0 ? '1px solid var(--hh-divider)' : undefined }}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className="hh-code-font text-[13px] font-semibold"
                        style={{ color: 'var(--hh-fg)' }}
                      >
                        {sk.name}
                      </span>
                      <span
                        className="rounded-md px-1.5 py-0.5 text-[10px] font-medium"
                        style={
                          sk.scope === 'project'
                            ? { backgroundColor: 'var(--hh-accent-soft)', color: 'var(--hh-accent)' }
                            : { backgroundColor: 'var(--hh-well)', color: 'var(--hh-fg-muted)' }
                        }
                      >
                        {sk.scope === 'project' ? '项目' : '全局'}
                      </span>
                      {sk.pluginName && (
                        <span
                          className="rounded-md px-1.5 py-0.5 text-[10px] font-medium"
                          style={{
                            backgroundColor: 'rgba(139, 92, 246, 0.12)',
                            color: '#7c3aed'
                          }}
                        >
                          插件: {sk.pluginName}
                        </span>
                      )}
                    </div>
                    {sk.detail && (
                      <p
                        className="mt-1 line-clamp-2 text-[11.5px] leading-relaxed"
                        style={{ color: 'var(--hh-fg-muted)' }}
                      >
                        {sk.detail}
                      </p>
                    )}
                  </div>

                  {sk.filePath && (
                    <button
                      type="button"
                      onClick={() => void window.halfHarness.openFileWithDefaultApp(sk.filePath!)}
                      title={`打开 ${sk.filePath}`}
                      className="hh-btn-icon shrink-0"
                    >
                      <FileText className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
};
