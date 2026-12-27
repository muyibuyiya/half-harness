import React from 'react';
import { Briefcase, Code2 } from 'lucide-react';
import type { HarnessConfig, UpdateCheckResult } from '../../types';
import { useI18n } from '../../i18n';
import { RuntimeSettings } from '../RuntimeControls';
import { UpdateCard } from '../UpdateCard';
import { SegmentedPill, ToggleSwitch } from './shared';

export const GeneralSettingsTab: React.FC<{
  config: HarnessConfig;
  initialUpdateCheck?: UpdateCheckResult | null;
  onUpdateConfig: (patch: Partial<HarnessConfig>) => Promise<void>;
  onOpenProjectFolder: (path: string) => void;
  onUpdateFound?: (res: UpdateCheckResult) => void;
  onReopenOnboarding?: () => void;
  onClose: () => void;
  onNotice: (msg: string | null) => void;
}> = ({
  config,
  initialUpdateCheck,
  onUpdateConfig,
  onOpenProjectFolder,
  onUpdateFound,
  onReopenOnboarding,
  onClose,
  onNotice
}) => {
  const { t } = useI18n();

  return (
    <div className="space-y-6">
      <div className="pr-10">
        <h2 className="text-[18px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
          {t('set.general')}
        </h2>
        <p className="mt-1 text-[12.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
          {t('set.generalDesc')}
        </p>
      </div>

      <div>
        <div className="mb-2.5 text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
          {t('set.layout')}
        </div>
        <div className="grid grid-cols-2 gap-3">
          {(
            [
              ['knowledge', Briefcase, t('set.layoutKnowledge'), t('set.layoutKnowledgeDesc')],
              ['engineering', Code2, t('set.layoutEngineering'), t('set.layoutEngineeringDesc')]
            ] as const
          ).map(([id, Icon, title, desc]) => {
            const active = config.layoutDensity === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => void onUpdateConfig({ layoutDensity: id })}
                className="rounded-2xl p-4 text-left transition"
                style={{
                  backgroundColor: active ? 'var(--hh-accent-soft)' : 'var(--hh-card)',
                  border: active ? '1.5px solid var(--hh-accent)' : '1px solid var(--hh-border)'
                }}
              >
                <Icon
                  className="mb-2.5 h-5 w-5"
                  style={{ color: active ? 'var(--hh-accent)' : 'var(--hh-fg-muted)' }}
                />
                <div className="text-[13.5px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                  {title}
                </div>
                <div className="mt-1 text-[12px] leading-5" style={{ color: 'var(--hh-fg-muted)' }}>
                  {desc}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <div className="mb-2.5 text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
          {t('set.inputSection')}
        </div>
        <div
          className="rounded-2xl"
          style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5">
            <div>
              <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                {t('set.queueMsg')}
              </div>
              <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                {t('set.queueMsgDesc')}
              </div>
            </div>
            <SegmentedPill
              value={config.queueBehavior}
              options={[
                { value: 'queue', label: t('set.queueOption') },
                { value: 'append', label: t('set.appendOption') },
                { value: 'steer', label: t('set.steerOption') }
              ]}
              onChange={(v) => void onUpdateConfig({ queueBehavior: v as 'queue' | 'steer' | 'append' })}
            />
          </div>

          <div
            className="flex items-center justify-between gap-4 px-4 py-3.5"
            style={{ borderTop: '1px solid var(--hh-divider)' }}
          >
            <div>
              <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                {t('set.sendKey')}
              </div>
              <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                {t('set.sendKeyDesc')}
              </div>
            </div>
            <SegmentedPill
              value={config.sendShortcut}
              options={[
                { value: 'enter', label: 'Enter' },
                { value: 'ctrl+enter', label: 'Ctrl+Enter' }
              ]}
              onChange={(v) => void onUpdateConfig({ sendShortcut: v as 'enter' | 'ctrl+enter' })}
            />
          </div>

          <div
            className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5"
            style={{ borderTop: '1px solid var(--hh-divider)' }}
          >
            <div>
              <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                单轮最大执行步数
              </div>
              <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                长任务默认最多连续执行 200 步，达到后自动暂停并可一键继续（重复死循环仍受安全拦截保护）
              </div>
            </div>
            <SegmentedPill
              value={String(config.maxStepsPerTurn ?? 200)}
              options={[
                { value: '60', label: '60 步' },
                { value: '200', label: '200 步' },
                { value: '500', label: '500 步' },
                { value: '0', label: '无限制' }
              ]}
              onChange={(v) => void onUpdateConfig({ maxStepsPerTurn: Number(v) })}
            />
          </div>
        </div>
      </div>

      <div>
        <div className="mb-2.5 text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
          {t('set.appSection')}
        </div>
        <div
          className="rounded-2xl"
          style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
        >
          <div className="flex items-center justify-between gap-4 px-4 py-3.5">
            <div>
              <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                {t('set.preventSleep')}
              </div>
              <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                {t('set.preventSleepDesc')}
              </div>
            </div>
            <ToggleSwitch
              checked={config.preventSleep}
              onChange={(v) => void onUpdateConfig({ preventSleep: v })}
            />
          </div>

          <div
            className="flex items-center justify-between gap-4 px-4 py-3.5"
            style={{ borderTop: '1px solid var(--hh-divider)' }}
          >
            <div>
              <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                {t('set.tray')}
              </div>
              <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                {t('set.trayDesc')}
              </div>
            </div>
            <ToggleSwitch
              checked={config.minimizeToTray}
              onChange={(v) => void onUpdateConfig({ minimizeToTray: v })}
            />
          </div>
          <RuntimeSettings Toggle={ToggleSwitch} config={config} update={onUpdateConfig} />

          <div
            className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
            style={{ borderTop: '1px solid var(--hh-divider)' }}
          >
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                {t('set.projectsRoot')}
              </div>
              <div
                className="hh-code-font mt-0.5 truncate text-[11.5px]"
                style={{ color: 'var(--hh-fg-muted)' }}
                title={config.defaultProjectsDir}
              >
                {config.defaultProjectsDir}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => onOpenProjectFolder(config.defaultProjectsDir)}
                className="hh-btn-secondary px-2.5 py-1 text-[11.5px]"
              >
                {t('set.open')}
              </button>
              <button
                type="button"
                onClick={async () => {
                  const nextCfg = await window.halfHarness.pickProjectsDir();
                  if (nextCfg) {
                    void onUpdateConfig({ defaultProjectsDir: nextCfg.defaultProjectsDir });
                    onNotice(`${t('set.projectsRoot')}: ${nextCfg.defaultProjectsDir}`);
                  }
                }}
                className="hh-btn-secondary px-2.5 py-1 text-[11.5px]"
              >
                {t('set.change')}
              </button>
            </div>
          </div>

          <div
            className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
            style={{ borderTop: '1px solid var(--hh-divider)' }}
          >
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                {t('set.scratchDir')}
              </div>
              <div
                className="hh-code-font mt-0.5 truncate text-[11.5px]"
                style={{ color: 'var(--hh-fg-muted)' }}
                title={config.defaultScratchDir}
              >
                {config.defaultScratchDir}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => onOpenProjectFolder(config.defaultScratchDir)}
                className="hh-btn-secondary px-2.5 py-1 text-[11.5px]"
              >
                {t('set.open')}
              </button>
              <button
                type="button"
                onClick={async () => {
                  const nextCfg = await window.halfHarness.pickScratchDir();
                  if (nextCfg) {
                    void onUpdateConfig({ defaultScratchDir: nextCfg.defaultScratchDir });
                    onNotice(`${t('set.scratchDir')}: ${nextCfg.defaultScratchDir}`);
                  }
                }}
                className="hh-btn-secondary px-2.5 py-1 text-[11.5px]"
              >
                {t('set.change')}
              </button>
            </div>
          </div>
        </div>
      </div>

      <div>
        <div className="mb-2.5 text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
          数据与诊断
        </div>
        <div
          className="rounded-2xl"
          style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
            <div>
              <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                配置与提示词方案备份
              </div>
              <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                导出或导入主题、提示词方案、快捷键、权限规则与 MCP 列表（不含 API 密钥）
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={async () => {
                  const res = await window.halfHarness.exportPortableConfig();
                  if (res.ok && res.filePath) {
                    onNotice(`已导出配置包至：${res.filePath}`);
                  }
                }}
                className="hh-btn-secondary px-3 py-1 text-[11.5px]"
              >
                导出配置
              </button>
              <button
                type="button"
                onClick={async () => {
                  const res = await window.halfHarness.importPortableConfig();
                  if (res.ok && res.config) {
                    void onUpdateConfig(res.config);
                    onNotice(res.summary ?? '已导入配置包。');
                  } else if (!res.canceled && res.error) {
                    onNotice(res.error);
                  }
                }}
                className="hh-btn-secondary px-3 py-1 text-[11.5px]"
              >
                导入配置
              </button>
            </div>
          </div>

          <div
            className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
            style={{ borderTop: '1px solid var(--hh-divider)' }}
          >
            <div>
              <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                导出脱敏诊断报告
              </div>
              <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                自动隐去所有 API Key 与认证头，打包当前环境、插件与近期工具轨迹用于排错
              </div>
            </div>
            <button
              type="button"
              onClick={async () => {
                const res = await window.halfHarness.exportDiagnostics();
                if (res.ok && res.filePath) {
                  onNotice(`已导出脱敏诊断报告至：${res.filePath}`);
                }
              }}
              className="hh-btn-secondary px-3 py-1 text-[11.5px]"
            >
              导出诊断包
            </button>
          </div>
        </div>
      </div>

      <div>
        <div className="mb-2.5 text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
          {t('set.versionSection')}与自动更新
        </div>
        {window.halfHarness.platform === 'win32' && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-[13px] font-medium">更新通道</div>
              <p className="text-[12px]" style={{color:'var(--hh-fg-muted)'}}>
                切换后请检查更新。安装后生效，保留本地项目和设置，不自动降级。
              </p>
            </div>
            <SegmentedPill value={config.updateChannel ?? 'stable'}
              options={[{value:'stable', label:'正式版'}, {value:'beta', label:'Beta 测试版'}]}
              onChange={v => void onUpdateConfig({updateChannel: v === 'beta' ? 'beta' : 'stable'})} />
          </div>
        )}
        <UpdateCard key={config.updateChannel}
          autoCheckUpdates={config.autoCheckUpdates !== false}
          initialResult={(initialUpdateCheck?.channel ?? 'stable') === (config.updateChannel ?? 'stable') ? initialUpdateCheck : null}
          onToggleAutoCheck={(next) => void onUpdateConfig({ autoCheckUpdates: next })}
          onUpdateFound={onUpdateFound}
          onReopenOnboarding={
            onReopenOnboarding
              ? () => {
                  onClose();
                  onReopenOnboarding();
                }
              : undefined
          }
        />
      </div>
    </div>
  );
};
