import React from 'react';
import type { ApprovalMode, HarnessConfig } from '../../types';
import { useI18n } from '../../i18n';
import { SuggestionSettings } from '../EnsembleSuggestion';
import { PopoverMenu, type PopoverOption } from '../PopoverMenu';
import { WorkerPool } from '../TeamDialog';
import { SETTINGS_INPUT_STYLE, SegmentedPill, ToggleSwitch } from './shared';

export const OrchestratorSettingsTab: React.FC<{
  config: HarnessConfig;
  allEnabledModelOptions: PopoverOption[];
  onUpdateConfig: (patch: Partial<HarnessConfig>) => Promise<void>;
}> = ({ config, allEnabledModelOptions, onUpdateConfig }) => {
  const { t } = useI18n();

  return (
    <div className="space-y-6">
      <div className="pr-10">
        <h2 className="text-[18px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
          {t('set.orchestratorHeading')}
        </h2>
        <p className="mt-1 text-[12.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
          {t('set.orchestratorDesc')}
        </p>
      </div>

      <div
        className="rounded-2xl"
        style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
      >
        <div className="flex items-center justify-between gap-4 px-4 py-3.5">
          <div>
            <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
              {t('set.orchEnable')}
            </div>
            <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
              {t('set.orchEnableDesc')}
            </div>
          </div>
          <ToggleSwitch
            checked={config.orchestrator.enabled}
            onChange={(v) =>
              void onUpdateConfig({
                orchestrator: { ...config.orchestrator, enabled: v }
              })
            }
          />
        </div>

        <div
          className="flex items-center justify-between gap-4 px-4 py-3.5"
          style={{ borderTop: '1px solid var(--hh-divider)' }}
        >
          <div>
            <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
              {t('set.orchPlanner')}
            </div>
            <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
              {t('set.orchPlannerDesc')}
            </div>
          </div>
          <PopoverMenu
            value={
              config.orchestrator.plannerEndpointId && config.orchestrator.plannerModel
                ? `${config.orchestrator.plannerEndpointId}::${config.orchestrator.plannerModel}`
                : ''
            }
            options={allEnabledModelOptions}
            placeholder="选择规划模型"
            searchable
            align="right"
            direction="down"
            widthClass="w-64"
            onChange={(val) => {
              const [epId, ...rest] = val.split('::');
              void onUpdateConfig({
                orchestrator: {
                  ...config.orchestrator,
                  plannerEndpointId: epId,
                  plannerModel: rest.join('::')
                }
              });
            }}
          />
        </div>

        <div
          className="flex items-center justify-between gap-4 px-4 py-3.5"
          style={{ borderTop: '1px solid var(--hh-divider)' }}
        >
          <div>
            <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
              {t('set.orchWorker')}
            </div>
            <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
              {t('set.orchWorkerDesc')}
            </div>
          </div>
          <PopoverMenu
            value={
              config.orchestrator.workerEndpointId && config.orchestrator.workerModel
                ? `${config.orchestrator.workerEndpointId}::${config.orchestrator.workerModel}`
                : ''
            }
            options={allEnabledModelOptions}
            placeholder="选择执行模型"
            searchable
            align="right"
            direction="down"
            widthClass="w-64"
            onChange={(val) => {
              const [epId, ...rest] = val.split('::');
              void onUpdateConfig({
                orchestrator: {
                  ...config.orchestrator,
                  workerEndpointId: epId,
                  workerModel: rest.join('::')
                }
              });
            }}
          />
        </div>

        <div
          className="flex items-center justify-between gap-4 px-4 py-3.5"
          style={{ borderTop: '1px solid var(--hh-divider)' }}
        >
          <div>
            <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
              {t('set.orchWorkerPerm')}
            </div>
            <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
              {t('set.orchWorkerPermDesc')}
            </div>
          </div>
          <SegmentedPill
            value={config.orchestrator.workerApprovalMode}
            options={[
              { value: 'read-only', label: t('comp.readOnly') },
              { value: 'ask', label: t('comp.ask') },
              { value: 'auto', label: t('comp.auto') }
            ]}
            onChange={(v) =>
              void onUpdateConfig({
                orchestrator: {
                  ...config.orchestrator,
                  workerApprovalMode: v as ApprovalMode
                }
              })
            }
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="text-[12.5px] font-medium" style={{ color: 'var(--hh-fg)' }}>
          {t('set.orchInstruction')}
        </div>
        <textarea
          rows={5}
          value={config.orchestrator.plannerInstruction}
          onChange={(e) =>
            void onUpdateConfig({
              orchestrator: {
                ...config.orchestrator,
                plannerInstruction: e.target.value
              }
            })
          }
          className="hh-code-font w-full rounded-2xl p-3 text-[12px] leading-5 outline-none"
          style={SETTINGS_INPUT_STYLE}
        />
      </div>
    </div>
  );
};

export const EnsembleSettingsTab: React.FC<{
  config: HarnessConfig;
  onUpdateConfig: (patch: Partial<HarnessConfig>) => Promise<void>;
}> = ({ config, onUpdateConfig }) => {
  const { t } = useI18n();

  return (
    <div className="space-y-6">
      <div className="pr-10">
        <h2 className="text-[18px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
          {t('set.ensembleHeading')}
        </h2>
        <p className="mt-1 text-[12.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
          {t('set.ensembleDesc')}
        </p>
      </div>

      <div
        className="rounded-2xl"
        style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
      >
        <div className="flex items-center justify-between gap-4 px-4 py-3.5">
          <div>
            <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
              {t('set.ensBus')}
            </div>
            <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
              {t('set.ensBusDesc')}
            </div>
          </div>
          <ToggleSwitch
            checked={config.ensemble.busEnabled}
            onChange={(v) =>
              void onUpdateConfig({ ensemble: { ...config.ensemble, busEnabled: v } })
            }
          />
        </div>

        <div
          className="flex items-center justify-between gap-4 px-4 py-3.5"
          style={{ borderTop: '1px solid var(--hh-divider)' }}
        >
          <div>
            <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
              {t('set.ensHops')}
            </div>
            <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
              {t('set.ensHopsDesc')}
            </div>
          </div>
          <SegmentedPill
            value={String(config.ensemble.maxAutoRelayHops)}
            options={[
              { value: '2', label: '2' },
              { value: '3', label: '3' },
              { value: '5', label: '5' },
              { value: '8', label: '8' }
            ]}
            onChange={(v) =>
              void onUpdateConfig({
                ensemble: { ...config.ensemble, maxAutoRelayHops: Number(v) }
              })
            }
          />
        </div>

        <div
          className="flex items-center justify-between gap-4 px-4 py-3.5"
          style={{ borderTop: '1px solid var(--hh-divider)' }}
        >
          <div>
            <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
              {t('set.ensBoard')}
            </div>
            <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
              {t('set.ensBoardDesc')}
            </div>
          </div>
          <ToggleSwitch
            checked={config.ensemble.injectSharedBoard}
            onChange={(v) =>
              void onUpdateConfig({
                ensemble: { ...config.ensemble, injectSharedBoard: v }
              })
            }
          />
        </div>
      </div>

      <WorkerPool
        config={config}
        update={(workerPool) => void onUpdateConfig({ ensemble: { ...config.ensemble, workerPool } })}
      />
      <SuggestionSettings
        value={config.ensemble}
        update={(ensemble) => void onUpdateConfig({ ensemble })}
      />
    </div>
  );
};
