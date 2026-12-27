import React from 'react';
import { AssistantSettings } from './AssistantSettings';
import { Database, Edit3, Plus, RefreshCw, Shield, Sparkles, Trash2 } from 'lucide-react';
import type { ApiEndpointConfig, HarnessConfig } from '../../types';
import { useI18n } from '../../i18n';
import { protocolShortLabel } from '../../utils/reasoning';
import { ToggleSwitch, extractHost } from './shared';

export const ModelsSettingsTab: React.FC<{
  config: HarnessConfig;
  catalogInfo: { count: number; updatedAt: number | null; source: string | null };
  syncingCatalog: boolean;
  securityStatus: { secretEncryptionAvailable: boolean; storageMode: string } | null;
  onUpdateConfig: (patch: Partial<HarnessConfig>) => Promise<void>;
  onOpenEditor: (endpoint: ApiEndpointConfig | null) => void;
  onRemoveEndpoint: (id: string) => void;
  onSyncCatalog: () => void;
}> = ({
  config,
  catalogInfo,
  syncingCatalog,
  securityStatus,
  onUpdateConfig,
  onOpenEditor,
  onRemoveEndpoint,
  onSyncCatalog
}) => {
  const { t } = useI18n();

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-3 pr-10">
        <div>
          <h2 className="text-[18px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
            {t('set.models')}
          </h2>
          <p className="mt-1 text-[12.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
            {t('set.modelsDesc')}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onOpenEditor(null)}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-4 py-1.5 text-[12px] font-semibold transition"
          style={{ backgroundColor: 'var(--hh-accent)', color: 'var(--hh-accent-fg)' }}
        >
          <Plus className="h-3.5 w-3.5" />
          {t('set.addProvider')}
        </button>
      </div>

      <AssistantSettings config={config} update={onUpdateConfig} />
      {config.endpoints.length === 0 ? (
        <div
          className="rounded-2xl p-10 text-center"
          style={{
            backgroundColor: 'var(--hh-well)',
            border: '1px dashed var(--hh-border-strong)'
          }}
        >
          <Sparkles className="mx-auto mb-2.5 h-6 w-6 opacity-50" style={{ color: 'var(--hh-accent)' }} />
          <div className="text-[13.5px] font-medium" style={{ color: 'var(--hh-fg)' }}>
            尚未添加任何模型提供商
          </div>
          <p className="mx-auto mt-1 max-w-sm text-[12px] leading-5" style={{ color: 'var(--hh-fg-muted)' }}>
            点击右上角「添加提供商」，配置 API 接口或桥接本机 CLI 客户端。
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {config.endpoints.map((ep) => {
            const enabledModels = ep.models.filter((m) => m.enabled);
            return (
              <div
                key={ep.id}
                className="flex items-center justify-between gap-3 rounded-full px-4 py-2.5 transition"
                style={{
                  backgroundColor: 'var(--hh-card)',
                  border: '1px solid var(--hh-border)',
                  boxShadow: 'var(--hh-bevel)'
                }}
              >
                <button
                  type="button"
                  onClick={() => onOpenEditor(ep)}
                  className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                >
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{
                      backgroundColor:
                        ep.enabled && enabledModels.length > 0
                          ? 'var(--hh-green)'
                          : 'var(--hh-fg-subtle)'
                    }}
                  />
                  <span className="truncate text-[13px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                    {ep.name}
                  </span>
                  <span
                    className="hh-code-font shrink-0 rounded-full px-2 py-0.5 text-[10.5px]"
                    style={{
                      backgroundColor: 'var(--hh-accent-soft)',
                      color: 'var(--hh-accent)'
                    }}
                  >
                    {protocolShortLabel(ep.protocol)}
                  </span>
                  <span
                    className="hh-code-font hidden truncate text-[11.5px] sm:inline"
                    style={{ color: 'var(--hh-fg-muted)' }}
                  >
                    {extractHost(ep.baseUrl)}
                  </span>
                  <span
                    className="tabular-nums shrink-0 rounded-full px-2 py-0.5 text-[10.5px]"
                    style={{
                      backgroundColor: 'var(--hh-well)',
                      color: 'var(--hh-fg-secondary)'
                    }}
                  >
                    {enabledModels.length} 个模型
                  </span>
                </button>

                <div className="flex shrink-0 items-center gap-2">
                  <ToggleSwitch
                    checked={ep.enabled}
                    onChange={(v) =>
                      void onUpdateConfig({
                        endpoints: config.endpoints.map((x) =>
                          x.id === ep.id ? { ...x, enabled: v } : x
                        )
                      })
                    }
                  />
                  <button
                    type="button"
                    title="编辑提供商与模型列表"
                    onClick={() => onOpenEditor(ep)}
                    className="rounded-full p-1.5 transition"
                    style={{ color: 'var(--hh-fg-muted)' }}
                    onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
                    onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    title="删除提供商"
                    onClick={() => onRemoveEndpoint(ep.id)}
                    className="rounded-full p-1.5 transition"
                    style={{ color: 'var(--hh-red)' }}
                    onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-red-bg)')}
                    onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Open-Source Model Capability Catalog Sync Bar */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3"
        style={{
          backgroundColor: 'var(--hh-well)',
          border: '1px solid var(--hh-border)'
        }}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <Database className="h-4 w-4 shrink-0" style={{ color: 'var(--hh-accent)' }} />
          <div className="min-w-0">
            <div className="text-[12.5px] font-medium" style={{ color: 'var(--hh-fg)' }}>
              模型能力目录
            </div>
            <div className="mt-0.5 text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
              {catalogInfo.count > 0
                ? `已同步 ${catalogInfo.count} 条模型元数据，自动匹配思考强度与上下文容量`
                : '同步公开模型目录以获取更准确的思考强度与上下文容量'}
            </div>
          </div>
        </div>
        <button
          type="button"
          disabled={syncingCatalog}
          onClick={onSyncCatalog}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-medium transition disabled:opacity-50"
          style={{
            backgroundColor: 'var(--hh-card)',
            border: '1px solid var(--hh-border-strong)',
            color: 'var(--hh-fg)'
          }}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${syncingCatalog ? 'animate-spin' : ''}`} />
          {syncingCatalog ? '同步中…' : '同步目录'}
        </button>
      </div>

      {/* OS-level API Key Encryption & Split Storage Status */}
      {securityStatus && (
        <div
          className="flex items-center justify-between gap-3 rounded-2xl px-4 py-2.5 text-[11.5px]"
          style={{
            backgroundColor: 'var(--hh-well)',
            border: '1px solid var(--hh-border)',
            color: 'var(--hh-fg-muted)'
          }}
        >
          <div className="flex items-center gap-2">
            <Shield
              className="h-3.5 w-3.5 shrink-0"
              style={{
                color: securityStatus.secretEncryptionAvailable
                  ? 'var(--hh-green)'
                  : 'var(--hh-fg-subtle)'
              }}
            />
            <span>
              {securityStatus.secretEncryptionAvailable
                ? 'API 密钥已通过系统安全存储加密保存'
                : '当前系统不支持原生密钥库加密，密钥以本地配置文件保存'}
            </span>
          </div>
          <span className="hh-code-font shrink-0 text-[10.5px] opacity-75">
            {securityStatus.secretEncryptionAvailable ? 'OS Keystore' : 'Local'} · Split Store
          </span>
        </div>
      )}
    </div>
  );
};
