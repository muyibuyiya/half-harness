import React, { useEffect, useState } from 'react';
import { BookOpen, Command, Plus, RefreshCw, Sparkles } from 'lucide-react';
import type { SkillsSnapshot } from '../types';

export const SkillsTab: React.FC<{
  hasWorkspace: boolean;
  onChanged: (snap: SkillsSnapshot) => void;
  onNotice: (msg: string) => void;
}> = ({ hasWorkspace, onChanged, onNotice }) => {
  const [snap, setSnap] = useState<SkillsSnapshot>({ skills: [], commands: [] });
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [kind, setKind] = useState<'skill' | 'command'>('command');
  const [scope, setScope] = useState<'project' | 'global'>(hasWorkspace ? 'project' : 'global');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [body, setBody] = useState('');

  const inputStyle: React.CSSProperties = {
    backgroundColor: 'var(--hh-card)',
    border: '1px solid var(--hh-border-strong)',
    color: 'var(--hh-fg)'
  };

  const reload = async () => {
    setLoading(true);
    try {
      const next = await window.halfHarness.listSkills();
      setSnap(next);
      onChanged(next);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void reload();
  }, []);

  const handleCreate = async () => {
    if (!name.trim() || !body.trim()) {
      onNotice('请填写英文名称与内容模板。');
      return;
    }
    try {
      const res = await window.halfHarness.createSkillOrCommand({
        kind,
        scope: hasWorkspace ? scope : 'global',
        name: name.trim(),
        description: description.trim(),
        body: body.trim()
      });
      setSnap(res.snapshot);
      onChanged(res.snapshot);
      setCreating(false);
      setName('');
      setDescription('');
      setBody('');
      onNotice(`已创建并自动加载：${res.filePath}`);
    } catch (err) {
      onNotice(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-3 pr-10">
        <div>
          <h2 className="text-[18px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
            技能与自定义指令
          </h2>
          <p className="mt-1 text-[12.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
            自动扫描项目 `.halfharness/` 与全局 `~/.halfharness/` 下的 `skills/`（Agent 按需加载）与 `commands/`（自动出现在 `/` 面板）。
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button type="button" onClick={() => void reload()} title="重新扫描" className="hh-btn-icon">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => setCreating((v) => !v)}
            className="hh-btn-primary px-3.5 py-1.5 text-[12px]"
          >
            <Plus className="h-3.5 w-3.5" />
            新建
          </button>
        </div>
      </div>

      {creating && (
        <div
          className="space-y-3 rounded-2xl p-4 text-[12.5px]"
          style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="hh-segmented text-[11.5px]">
              <button
                type="button"
                data-active={kind === 'command'}
                onClick={() => setKind('command')}
                className="hh-segmented-item px-3 py-1"
              >
                自定义 /指令
              </button>
              <button
                type="button"
                data-active={kind === 'skill'}
                onClick={() => setKind('skill')}
                className="hh-segmented-item px-3 py-1"
              >
                Agent 技能包 (Skill)
              </button>
            </div>

            {hasWorkspace && (
              <div className="hh-segmented text-[11.5px]">
                <button
                  type="button"
                  data-active={scope === 'project'}
                  onClick={() => setScope('project')}
                  className="hh-segmented-item px-2.5 py-1"
                >
                  当前项目
                </button>
                <button
                  type="button"
                  data-active={scope === 'global'}
                  onClick={() => setScope('global')}
                  className="hh-segmented-item px-2.5 py-1"
                >
                  全局通用
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={kind === 'command' ? '指令名（如 review-pr）' : '技能名（如 react-perf）'}
              className="hh-code-font rounded-xl px-3 py-1.5 outline-none"
              style={inputStyle}
            />
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="简短描述（展示在菜单或提示词中）"
              className="rounded-xl px-3 py-1.5 outline-none"
              style={inputStyle}
            />
          </div>

          <textarea
            rows={4}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={
              kind === 'command'
                ? '输入命令展开模板（可用 $ARGUMENTS 占位用户输入参数）…'
                : '输入 Markdown 格式的技能指南，Agent 遇到相关任务时会自动调用 load_skill 读取…'
            }
            className="hh-code-font w-full rounded-xl p-3 text-[12px] leading-5 outline-none"
            style={inputStyle}
          />

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreating(false)}
              className="hh-btn-secondary px-3.5 py-1.5 text-[12px]"
            >
              取消
            </button>
            <button
              type="button"
              onClick={() => void handleCreate()}
              className="hh-btn-primary px-4 py-1.5 text-[12px]"
            >
              保存并加载
            </button>
          </div>
        </div>
      )}

      {/* Custom Slash Commands List */}
      <div className="space-y-2">
        <div className="flex items-center gap-1.5 text-[12.5px] font-medium" style={{ color: 'var(--hh-fg)' }}>
          <Command className="h-3.5 w-3.5" style={{ color: 'var(--hh-accent)' }} />
          自定义斜杠指令 ({snap.commands.length})
        </div>
        {snap.commands.length === 0 ? (
          <div
            className="rounded-2xl p-5 text-center text-[12px]"
            style={{ backgroundColor: 'var(--hh-well)', color: 'var(--hh-fg-muted)' }}
          >
            暂无自定义指令。点击右上角「新建」或在 `.halfharness/commands/*.md` 中放入模板文件。
          </div>
        ) : (
          <div
            className="overflow-hidden rounded-2xl"
            style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
          >
            {snap.commands.map((c, idx) => (
              <div
                key={c.id}
                className="flex items-center justify-between gap-2 px-4 py-2.5 text-[12px]"
                style={{ borderTop: idx > 0 ? '1px solid var(--hh-divider)' : undefined }}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="hh-code-font font-semibold" style={{ color: 'var(--hh-accent)' }}>
                      {c.cmd}
                    </span>
                    <span
                      className="rounded-full px-1.5 py-0.5 text-[10px]"
                      style={{ backgroundColor: 'var(--hh-well)', color: 'var(--hh-fg-muted)' }}
                    >
                      {c.scope === 'project' ? '项目' : '全局'}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                    {c.description}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Skills List */}
      <div className="space-y-2">
        <div className="flex items-center gap-1.5 text-[12.5px] font-medium" style={{ color: 'var(--hh-fg)' }}>
          <Sparkles className="h-3.5 w-3.5" style={{ color: 'var(--hh-accent)' }} />
          可用技能包 Skills ({snap.skills.length})
        </div>
        {snap.skills.length === 0 ? (
          <div
            className="rounded-2xl p-5 text-center text-[12px]"
            style={{ backgroundColor: 'var(--hh-well)', color: 'var(--hh-fg-muted)' }}
          >
            暂无自定义技能包。可在 `.halfharness/skills/&lt;name&gt;/SKILL.md` 中添加领域规范，Agent 会自动按需读取。
          </div>
        ) : (
          <div
            className="overflow-hidden rounded-2xl"
            style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
          >
            {snap.skills.map((s, idx) => (
              <div
                key={s.id}
                className="flex items-center justify-between gap-2 px-4 py-2.5 text-[12px]"
                style={{ borderTop: idx > 0 ? '1px solid var(--hh-divider)' : undefined }}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <BookOpen className="h-3.5 w-3.5 shrink-0 opacity-70" />
                    <span className="hh-code-font font-semibold" style={{ color: 'var(--hh-fg)' }}>
                      {s.name}
                    </span>
                    <span
                      className="rounded-full px-1.5 py-0.5 text-[10px]"
                      style={{ backgroundColor: 'var(--hh-well)', color: 'var(--hh-fg-muted)' }}
                    >
                      {s.scope === 'project' ? '项目' : '全局'}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                    {s.description}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
