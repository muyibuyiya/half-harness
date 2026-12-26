import React from 'react';
import { Volume2 } from 'lucide-react';
import type { HarnessConfig } from '../../types';
import { useI18n } from '../../i18n';
import { playNotificationChime } from '../../utils/sound';
import { ToggleSwitch } from './shared';

export const NotificationsSettingsTab: React.FC<{
  config: HarnessConfig;
  onUpdateConfig: (patch: Partial<HarnessConfig>) => Promise<void>;
}> = ({ config, onUpdateConfig }) => {
  const { t } = useI18n();

  return (
    <div className="space-y-6">
      <div className="pr-10">
        <h2 className="text-[18px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
          {t('set.notifications')}
        </h2>
        <p className="mt-1 text-[12.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
          {t('set.notifDesc')}
        </p>
      </div>

      <div
        className="rounded-2xl"
        style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
      >
        <div className="flex items-center justify-between gap-4 px-4 py-3.5">
          <div>
            <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
              {t('set.notifEnable')}
            </div>
            <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
              {t('set.notifEnableDesc')}
            </div>
          </div>
          <ToggleSwitch
            checked={config.notifications.enabled}
            onChange={(v) =>
              void onUpdateConfig({
                notifications: { ...config.notifications, enabled: v }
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
              {t('set.notifBackgroundOnly')}
            </div>
            <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
              {t('set.notifBackgroundOnlyDesc')}
            </div>
          </div>
          <ToggleSwitch
            checked={config.notifications.onlyWhenUnfocused !== false}
            onChange={(v) =>
              void onUpdateConfig({
                notifications: { ...config.notifications, onlyWhenUnfocused: v }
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
              {t('set.notifSound')}
            </div>
            <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
              {t('set.notifSoundDesc')}
            </div>
          </div>
          <ToggleSwitch
            checked={config.notifications.soundEnabled}
            onChange={(v) =>
              void onUpdateConfig({
                notifications: { ...config.notifications, soundEnabled: v }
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
              提示音音量
            </div>
            <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
              调节完成与审批提示音的响度
            </div>
          </div>
          <div className="flex items-center gap-3">
            <input
              type="range"
              min={10}
              max={100}
              step={5}
              value={config.notifications.volume}
              onChange={(e) =>
                void onUpdateConfig({
                  notifications: {
                    ...config.notifications,
                    volume: Number(e.target.value)
                  }
                })
              }
              className="w-32 accent-[var(--hh-accent)]"
            />
            <span className="tabular-nums w-9 text-right text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
              {config.notifications.volume}%
            </span>
            <button
              type="button"
              onClick={() => playNotificationChime(config.notifications.volume, 'done')}
              className="hh-btn-secondary px-2.5 py-1 text-[11px]"
            >
              <Volume2 className="h-3 w-3" />
              试听
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
