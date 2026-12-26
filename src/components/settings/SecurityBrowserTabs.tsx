import React, { useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { ApprovalMode, BrowserSiteCookieSummary, HarnessConfig, LinkOpenMode } from '../../types';
import { useI18n } from '../../i18n';
import { SETTINGS_INPUT_STYLE, SegmentedPill, ToggleSwitch } from './shared';

export const PermissionsSettingsTab: React.FC<{
  config: HarnessConfig;
  onUpdateConfig: (patch: Partial<HarnessConfig>) => Promise<void>;
}> = ({ config, onUpdateConfig }) => {
  const { t } = useI18n();

  return (
    <div className="space-y-5">
      <div className="pr-10">
        <h2 className="text-[18px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
          {t('set.permissions')}
        </h2>
        <p className="mt-1 text-[12.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
          {t('set.permDesc')}
        </p>
      </div>

      <div
        className="rounded-2xl"
        style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
      >
        <div className="flex items-center justify-between gap-4 px-4 py-3.5">
          <div>
            <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
              {t('set.defaultPerm')}
            </div>
            <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
              {t('set.defaultPermDesc')}
            </div>
          </div>
          <SegmentedPill
            value={config.approvalMode}
            options={[
              { value: 'read-only', label: t('comp.readOnly') },
              { value: 'ask', label: t('comp.ask') },
              { value: 'auto', label: t('comp.auto') },
              { value: 'unrestricted', label: t('comp.unrestricted') }
            ]}
            onChange={(v) => void onUpdateConfig({ approvalMode: v as ApprovalMode })}
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 text-[12px]">
        <div className="space-y-1.5">
          <div className="font-medium" style={{ color: 'var(--hh-fg)' }}>
            {t('set.allowCmds')}
          </div>
          <textarea
            rows={4}
            value={config.permissions.allowCommandPrefixes.join('\n')}
            onChange={(e) =>
              void onUpdateConfig({
                permissions: {
                  ...config.permissions,
                  allowCommandPrefixes: e.target.value
                    .split(/\r?\n/)
                    .map((s) => s.trim())
                    .filter(Boolean)
                }
              })
            }
            placeholder={'git status\ngit diff\nnpm run typecheck'}
            className="hh-code-font w-full rounded-2xl p-3 text-[11.5px] leading-5 outline-none"
            style={SETTINGS_INPUT_STYLE}
          />
        </div>
        <div className="space-y-1.5">
          <div className="font-medium" style={{ color: 'var(--hh-red)' }}>
            {t('set.denyCmds')}
          </div>
          <textarea
            rows={4}
            value={config.permissions.denyCommandPatterns.join('\n')}
            onChange={(e) =>
              void onUpdateConfig({
                permissions: {
                  ...config.permissions,
                  denyCommandPatterns: e.target.value
                    .split(/\r?\n/)
                    .map((s) => s.trim())
                    .filter(Boolean)
                }
              })
            }
            placeholder={'rm -rf\nRemove-Item -Recurse -Force'}
            className="hh-code-font w-full rounded-2xl p-3 text-[11.5px] leading-5 outline-none"
            style={SETTINGS_INPUT_STYLE}
          />
        </div>
      </div>

      {/* Lifecycle Hooks */}
      <div
        className="space-y-3 rounded-2xl p-4 text-[12.5px]"
        style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
      >
        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
              启用生命周期钩子（Hooks）
            </div>
            <div className="mt-0.5 text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
              在 Agent 改写文件或结束带改动的一轮后自动执行校验命令（如 lint / typecheck）
            </div>
          </div>
          <ToggleSwitch
            checked={config.hooks.enabled}
            onChange={(v) => void onUpdateConfig({ hooks: { ...config.hooks, enabled: v } })}
          />
        </div>

        {config.hooks.enabled && (
          <div className="grid grid-cols-1 gap-2.5 pt-1">
            <label className="space-y-1">
              <span className="text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                after_file_edit（每次写入/编辑文件后运行，留空跳过）
              </span>
              <input
                value={config.hooks.afterFileEditCommand}
                onChange={(e) =>
                  void onUpdateConfig({
                    hooks: { ...config.hooks, afterFileEditCommand: e.target.value }
                  })
                }
                placeholder="例如：npx eslint --quiet ."
                className="hh-code-font w-full rounded-xl px-3 py-1.5 text-[12px] outline-none"
                style={SETTINGS_INPUT_STYLE}
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                after_turn（本轮有文件改动结束后自动运行，留空跳过）
              </span>
              <input
                value={config.hooks.afterTurnCommand}
                onChange={(e) =>
                  void onUpdateConfig({
                    hooks: { ...config.hooks, afterTurnCommand: e.target.value }
                  })
                }
                placeholder="例如：npm.cmd run typecheck"
                className="hh-code-font w-full rounded-xl px-3 py-1.5 text-[12px] outline-none"
                style={SETTINGS_INPUT_STYLE}
              />
            </label>
          </div>
        )}
      </div>
    </div>
  );
};

export const BrowserSettingsTab: React.FC<{
  config: HarnessConfig;
  onUpdateConfig: (patch: Partial<HarnessConfig>) => Promise<void>;
  onNotice: (msg: string | null) => void;
}> = ({ config, onUpdateConfig, onNotice }) => {
  const { t } = useI18n();
  const [browserCookiesOpen, setBrowserCookiesOpen] = useState(false);
  const [browserCookies, setBrowserCookies] = useState<BrowserSiteCookieSummary[]>([]);
  const [browserRulesOpen, setBrowserRulesOpen] = useState(false);

  const loadBrowserCookies = async () => {
    const list = await window.halfHarness.listBrowserCookies().catch(() => []);
    setBrowserCookies(list);
  };

  return (
    <div className="space-y-6">
      <div className="pr-10">
        <h2 className="text-[18px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
          {t('set.browser')}
        </h2>
        <p className="mt-1 text-[12.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
          {t('set.browserDesc')}
        </p>
      </div>

      <div>
        <div className="mb-2.5 text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
          {t('set.browserBuiltinSection')}
        </div>
        <div
          className="rounded-2xl"
          style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
        >
          <div className="flex items-center justify-between gap-4 px-4 py-3.5">
            <div>
              <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                {t('set.linkOpenMode')}
              </div>
              <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                {t('set.linkOpenModeDesc')}
              </div>
            </div>
            <SegmentedPill
              value={config.browser.linkOpenMode}
              options={[
                { value: 'external', label: t('set.externalBrowser') },
                { value: 'builtin', label: t('set.builtinBrowser') }
              ]}
              onChange={(v) =>
                void onUpdateConfig({
                  browser: { ...config.browser, linkOpenMode: v as LinkOpenMode }
                })
              }
            />
          </div>

          <div
            className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
            style={{ borderTop: '1px solid var(--hh-divider)' }}
          >
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                {t('set.downloadDir')}
              </div>
              <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                {t('set.downloadDirDesc')}
              </div>
              <div
                className="hh-code-font mt-1 truncate text-[11.5px]"
                style={{ color: 'var(--hh-fg)' }}
                title={config.browser.downloadDir}
              >
                {config.browser.downloadDir}
              </div>
            </div>
            <button
              type="button"
              onClick={async () => {
                const nextCfg = await window.halfHarness.pickBrowserDownloadDir();
                if (nextCfg) {
                  void onUpdateConfig({ browser: nextCfg.browser });
                  onNotice(`${t('set.downloadDir')}: ${nextCfg.browser.downloadDir}`);
                }
              }}
              className="hh-btn-secondary shrink-0 px-3 py-1.5 text-[12px]"
            >
              {t('set.change')}…
            </button>
          </div>

          <div className="px-4 py-3.5" style={{ borderTop: '1px solid var(--hh-divider)' }}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                  {t('set.browsingData')}
                </div>
                <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                  {t('set.browsingDataDesc')}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const nextOpen = !browserCookiesOpen;
                    setBrowserCookiesOpen(nextOpen);
                    if (nextOpen) void loadBrowserCookies();
                  }}
                  className="hh-btn-secondary px-3 py-1 text-[12px]"
                >
                  {t('set.manage')}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await window.halfHarness.clearBrowserAllData();
                    setBrowserCookies([]);
                    onNotice(`${t('set.browsingData')} ✓`);
                  }}
                  className="hh-btn-secondary px-3 py-1 text-[12px]"
                  style={{ color: 'var(--hh-red)' }}
                >
                  {t('set.clear')}
                </button>
              </div>
            </div>

            {browserCookiesOpen && (
              <div
                className="mt-3 max-h-44 overflow-y-auto rounded-xl p-2"
                style={{
                  backgroundColor: 'var(--hh-well)',
                  border: '1px solid var(--hh-border)'
                }}
              >
                {browserCookies.length === 0 ? (
                  <div
                    className="py-4 text-center text-[11.5px]"
                    style={{ color: 'var(--hh-fg-muted)' }}
                  >
                    {t('set.noCookies')}
                  </div>
                ) : (
                  browserCookies.map((site, idx) => (
                    <div
                      key={site.domain}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[12px]"
                      style={{
                        borderTop: idx > 0 ? '1px solid var(--hh-divider)' : undefined
                      }}
                    >
                      <span className="hh-code-font truncate" style={{ color: 'var(--hh-fg)' }}>
                        {site.domain}
                        <span className="ml-2 text-[11px]" style={{ color: 'var(--hh-fg-subtle)' }}>
                          ({site.count})
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          const next = await window.halfHarness.clearBrowserDomainCookies(site.domain);
                          setBrowserCookies(next);
                        }}
                        className="rounded-md p-1 transition hover:bg-red-500/10"
                        style={{ color: 'var(--hh-red)' }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      <div>
        <div className="mb-2.5 text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
          {t('set.browserAgentSection')}
        </div>
        <div
          className="rounded-2xl px-4 py-3.5"
          style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                {t('set.browserRules')}
              </div>
              <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                {t('set.browserRulesDesc')}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setBrowserRulesOpen((v) => !v)}
              className="hh-btn-secondary shrink-0 px-3 py-1 text-[12px]"
            >
              {browserRulesOpen ? t('set.done') : t('set.edit')}
            </button>
          </div>

          {browserRulesOpen && (
            <div className="mt-3.5 grid grid-cols-1 gap-3 text-[12px] sm:grid-cols-2">
              <div className="space-y-1.5">
                <div className="font-medium" style={{ color: 'var(--hh-fg)' }}>
                  {t('set.allowUrls')}
                </div>
                <textarea
                  rows={4}
                  value={config.browser.allowUrlPatterns.join('\n')}
                  onChange={(e) =>
                    void onUpdateConfig({
                      browser: {
                        ...config.browser,
                        allowUrlPatterns: e.target.value
                          .split(/\r?\n/)
                          .map((s) => s.trim())
                          .filter(Boolean)
                      }
                    })
                  }
                  placeholder={'localhost\n127.0.0.1\n*.github.com'}
                  className="hh-code-font w-full rounded-xl p-2.5 text-[11.5px] leading-5 outline-none"
                  style={SETTINGS_INPUT_STYLE}
                />
              </div>
              <div className="space-y-1.5">
                <div className="font-medium" style={{ color: 'var(--hh-red)' }}>
                  {t('set.denyUrls')}
                </div>
                <textarea
                  rows={4}
                  value={config.browser.denyUrlPatterns.join('\n')}
                  onChange={(e) =>
                    void onUpdateConfig({
                      browser: {
                        ...config.browser,
                        denyUrlPatterns: e.target.value
                          .split(/\r?\n/)
                          .map((s) => s.trim())
                          .filter(Boolean)
                      }
                    })
                  }
                  placeholder={'*bank*\n*paypal*\n*stripe.com/checkout*'}
                  className="hh-code-font w-full rounded-xl p-2.5 text-[11.5px] leading-5 outline-none"
                  style={SETTINGS_INPUT_STYLE}
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
