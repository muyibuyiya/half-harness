import React, { useMemo, useState } from 'react';
import { Copy, Plus, Trash2 } from 'lucide-react';
import type { HarnessConfig, PromptProfile } from '../../types';
import { useI18n } from '../../i18n';
import { SETTINGS_INPUT_STYLE, ToggleSwitch } from './shared';

export const PromptsSettingsTab: React.FC<{
  config: HarnessConfig;
  onUpdateConfig: (patch: Partial<HarnessConfig>) => Promise<void>;
}> = ({ config, onUpdateConfig }) => {
  const { t } = useI18n();
  const [selectedPromptId, setSelectedPromptId] = useState<string>(
    config.activePromptProfileId || config.promptProfiles[0]?.id || ''
  );

  const selectedPrompt = useMemo(
    () => config.promptProfiles.find((p) => p.id === selectedPromptId) ?? config.promptProfiles[0],
    [config.promptProfiles, selectedPromptId]
  );

  if (!selectedPrompt) return null;

  const updateSelectedPrompt = (patch: Partial<PromptProfile>) => {
    void onUpdateConfig({
      promptProfiles: config.promptProfiles.map((p) =>
        p.id === selectedPrompt.id ? { ...p, ...patch } : p
      )
    });
  };

  const createPromptProfile = (dup?: PromptProfile) => {
    const id = `prompt-${Date.now()}`;
    const item: PromptProfile = dup
      ? { ...structuredClone(dup), id, name: `${dup.name} (副本)`, builtin: false }
      : {
          id,
          name: '自定义方案',
          description: '自定义系统提示词方案',
          includeCorePrinciples: false,
          includeToolGuidelines: true,
          includeWorkspaceRules: true,
          customPrompt: '',
          builtin: false
        };
    void onUpdateConfig({ promptProfiles: [...config.promptProfiles, item] });
    setSelectedPromptId(id);
  };

  const deletePromptProfile = (id: string) => {
    if (config.promptProfiles.length <= 1) return;
    const remaining = config.promptProfiles.filter((p) => p.id !== id);
    void onUpdateConfig({
      promptProfiles: remaining,
      activePromptProfileId:
        config.activePromptProfileId === id ? remaining[0].id : config.activePromptProfileId
    });
    setSelectedPromptId(remaining[0].id);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-2 pr-10">
        <div>
          <h2 className="text-[18px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
            {t('set.prompts')}
          </h2>
          <p className="mt-1 text-[12.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
            {t('set.promptsDesc')}
          </p>
        </div>
        <button
          type="button"
          onClick={() => createPromptProfile()}
          className="inline-flex shrink-0 items-center gap-1 rounded-full px-3.5 py-1.5 text-[12px] font-medium"
          style={{ backgroundColor: 'var(--hh-accent-soft)', color: 'var(--hh-accent)' }}
        >
          <Plus className="h-3.5 w-3.5" />
          {t('set.newProfile')}
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {config.promptProfiles.map((p) => {
          const active = selectedPrompt.id === p.id;
          const isDef = config.activePromptProfileId === p.id;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => setSelectedPromptId(p.id)}
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-medium transition"
              style={{
                backgroundColor: active ? 'var(--hh-accent-soft)' : 'var(--hh-well)',
                color: active ? 'var(--hh-accent)' : 'var(--hh-fg-secondary)',
                border: active ? '1px solid var(--hh-accent)' : '1px solid var(--hh-border)'
              }}
            >
              <span>{p.name}</span>
              {isDef && (
                <span
                  className="rounded-full px-1.5 py-0.5 text-[9.5px]"
                  style={{ backgroundColor: 'var(--hh-green-bg)', color: 'var(--hh-green)' }}
                >
                  生效中
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div
        className="space-y-3.5 rounded-2xl p-4"
        style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
      >
        <div className="flex items-center gap-2">
          <input
            value={selectedPrompt.name}
            onChange={(e) => updateSelectedPrompt({ name: e.target.value })}
            className="flex-1 rounded-xl px-3 py-1.5 text-[13px] font-semibold outline-none"
            style={SETTINGS_INPUT_STYLE}
          />
          <button
            type="button"
            onClick={() => void onUpdateConfig({ activePromptProfileId: selectedPrompt.id })}
            className="rounded-full px-3 py-1.5 text-[11.5px] font-medium"
            style={{ backgroundColor: 'var(--hh-green-bg)', color: 'var(--hh-green)' }}
          >
            设为全局生效
          </button>
          <button
            type="button"
            title="复制方案"
            onClick={() => createPromptProfile(selectedPrompt)}
            className="rounded-full p-1.5"
            style={SETTINGS_INPUT_STYLE}
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
          {config.promptProfiles.length > 1 && (
            <button
              type="button"
              title="删除方案"
              onClick={() => deletePromptProfile(selectedPrompt.id)}
              className="rounded-full p-1.5"
              style={{ backgroundColor: 'var(--hh-red-bg)', color: 'var(--hh-red)' }}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div
          className="rounded-xl text-[12.5px]"
          style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
        >
          {(
            [
              ['includeCorePrinciples', '内置核心工程原则', '先调查后修改、最小化改动、改后验证'],
              ['includeToolGuidelines', '内置工具与审批环境说明', '告知模型当前平台、工作区路径与权限模式'],
              ['includeWorkspaceRules', '自动加载项目规则文件', '自动读取根目录 AGENTS.md / CLAUDE.md / GEMINI.md']
            ] as const
          ).map(([key, title, desc], idx) => (
            <div
              key={key}
              className="flex items-center justify-between gap-3 px-3.5 py-2.5"
              style={{ borderTop: idx > 0 ? '1px solid var(--hh-divider)' : undefined }}
            >
              <div>
                <div className="font-medium" style={{ color: 'var(--hh-fg)' }}>
                  {title}
                </div>
                <div className="text-[11px]" style={{ color: 'var(--hh-fg-muted)' }}>
                  {desc}
                </div>
              </div>
              <ToggleSwitch
                checked={selectedPrompt[key]}
                onChange={(v) => updateSelectedPrompt({ [key]: v })}
              />
            </div>
          ))}
        </div>

        <div className="space-y-1">
          <div className="text-[12px] font-medium" style={{ color: 'var(--hh-fg-secondary)' }}>
            自定义提示词
          </div>
          <textarea
            rows={6}
            value={selectedPrompt.customPrompt}
            onChange={(e) => updateSelectedPrompt({ customPrompt: e.target.value })}
            placeholder="编写自定义系统提示词…"
            className="hh-code-font w-full rounded-xl p-3 text-[12px] leading-5 outline-none"
            style={SETTINGS_INPUT_STYLE}
          />
        </div>
      </div>
    </div>
  );
};
