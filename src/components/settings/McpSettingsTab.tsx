import React from 'react';
import { Download, Plus, Trash2 } from 'lucide-react';
import type { HarnessConfig, McpServerConfig } from '../../types';
import { useI18n } from '../../i18n';
import { SETTINGS_INPUT_STYLE, SegmentedPill, ToggleSwitch } from './shared';

export const McpSettingsTab: React.FC<{
  config: HarnessConfig;
  onUpdateConfig: (patch: Partial<HarnessConfig>) => Promise<void>;
  onImportLocalMcp: () => Promise<{ importedCount: number; sources: string[] }>;
  onNotice: (msg: string | null) => void;
}> = ({ config, onUpdateConfig, onImportLocalMcp, onNotice }) => {
  const { t } = useI18n();

  const addMcp = (transport: 'http' | 'stdio' = 'http') => {
    const item: McpServerConfig =
      transport === 'stdio'
        ? {
            id: `mcp-stdio-${Date.now()}`,
            name: 'local-stdio-mcp',
            transport: 'stdio',
            url: '',
            command: 'npx',
            args: ['-y', '@modelcontextprotocol/server-filesystem', '.'],
            enabled: true,
            source: 'manual'
          }
        : {
            id: `mcp-${Date.now()}`,
            name: 'custom-mcp',
            transport: 'http',
            url: 'http://127.0.0.1:8080/mcp',
            headers: {},
            enabled: true,
            source: 'manual'
          };
    void onUpdateConfig({ mcpServers: [...config.mcpServers, item] });
  };

  const updateMcp = (id: string, patch: Partial<McpServerConfig>) => {
    void onUpdateConfig({
      mcpServers: config.mcpServers.map((m) => (m.id === id ? {
          ...m, ...patch,
          ...(['command','args','url','transport','env','headers'].some(key => key in patch)
            ? {allowToolImages: false} : {})
        } : m))
    });
  };

  const handleImportLocal = async () => {
    onNotice(null);
    try {
      const res = await onImportLocalMcp();
      onNotice(
        res.importedCount > 0
          ? `已从 ${res.sources.join('、')} 自动导入 ${res.importedCount} 个本机 MCP 服务并尝试连接。`
          : '未在 GDBox / ~/.claude / ~/.codex 中发现可导入的 HTTP MCP 配置。'
      );
    } catch (err) {
      onNotice(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3 pr-10">
        <div>
          <h2 className="text-[18px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
            {t('set.mcp')}
          </h2>
          <p className="mt-1 text-[12.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
            {t('set.mcpDesc')}
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => void handleImportLocal()}
            className="hh-btn-secondary px-3 py-1.5 text-[11.5px]"
            style={{ color: 'var(--hh-accent)' }}
          >
            <Download className="h-3.5 w-3.5" />
            一键导入本机 MCP
          </button>
          <button
            type="button"
            onClick={() => addMcp('http')}
            className="hh-btn-secondary px-3 py-1.5 text-[11.5px]"
          >
            <Plus className="h-3.5 w-3.5" />
            HTTP MCP
          </button>
          <button
            type="button"
            onClick={() => addMcp('stdio')}
            className="hh-btn-secondary px-3 py-1.5 text-[11.5px]"
          >
            <Plus className="h-3.5 w-3.5" />
            Stdio MCP
          </button>
        </div>
      </div>

      {config.mcpServers.length === 0 ? (
        <div
          className="rounded-2xl p-10 text-center text-[12.5px]"
          style={{
            backgroundColor: 'var(--hh-well)',
            border: '1px dashed var(--hh-border-strong)',
            color: 'var(--hh-fg-muted)'
          }}
        >
          尚未配置 MCP 服务。点击右上角「一键导入本机 MCP」可自动读取 GDBox、Claude Code 或 Codex 的 HTTP 与 Stdio 服务配置。
        </div>
      ) : (
        <div className="space-y-3">
          {config.mcpServers.map((srv) => {
            const transport = srv.transport ?? (srv.command && !srv.url ? 'stdio' : 'http');
            return (
              <div
                key={srv.id}
                className="space-y-2 rounded-2xl p-3.5 text-[12px]"
                style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <ToggleSwitch
                    checked={srv.enabled}
                    onChange={(v) => updateMcp(srv.id, { enabled: v })}
                  />
                  <input
                    value={srv.name}
                    onChange={(e) => updateMcp(srv.id, { name: e.target.value })}
                    className="hh-code-font w-36 rounded-xl px-2.5 py-1.5 outline-none"
                    style={SETTINGS_INPUT_STYLE}
                  />
                  <SegmentedPill
                    value={transport}
                    options={[
                      { value: 'http', label: 'HTTP' },
                      { value: 'stdio', label: 'Stdio' }
                    ]}
                    onChange={(v) => updateMcp(srv.id, { transport: v as 'http' | 'stdio' })}
                  />
                  <button
                    type="button"
                    onClick={() =>
                      void onUpdateConfig({
                        mcpServers: config.mcpServers.filter((x) => x.id !== srv.id)
                      })
                    }
                    className="hh-btn-icon ml-auto"
                    style={{ color: 'var(--hh-red)' }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <ToggleSwitch checked={srv.allowToolImages === true}
                    onChange={(allowToolImages) => updateMcp(srv.id, { allowToolImages })} />
                  <span>允许将工具图片发送给模型</span>
                  <span style={{ color: 'var(--hh-fg-muted)' }}>截图可能包含隐私信息，仅对可信服务和视觉模型开启</span>
                </div>
                {transport === 'stdio' ? (
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      value={srv.command ?? ''}
                      onChange={(e) => updateMcp(srv.id, { command: e.target.value })}
                      placeholder="命令（如 npx / uvx / node）"
                      className="hh-code-font rounded-xl px-2.5 py-1.5 outline-none"
                      style={SETTINGS_INPUT_STYLE}
                    />
                    <input
                      value={(srv.args ?? []).join(' ')}
                      onChange={(e) =>
                        updateMcp(srv.id, {
                          args: e.target.value.trim() ? e.target.value.trim().split(/\s+/) : []
                        })
                      }
                      placeholder="参数（空格分隔，如 -y @modelcontextprotocol/server-filesystem .）"
                      className="hh-code-font col-span-2 rounded-xl px-2.5 py-1.5 outline-none"
                      style={SETTINGS_INPUT_STYLE}
                    />
                  </div>
                ) : (
                  <>
                    <input
                      value={srv.url}
                      onChange={(e) => updateMcp(srv.id, { url: e.target.value })}
                      placeholder="http://127.0.0.1:17871/"
                      className="hh-code-font w-full rounded-xl px-2.5 py-1.5 outline-none"
                      style={SETTINGS_INPUT_STYLE}
                    />
                    <input
                      type="password"
                      value={srv.headers?.Authorization ?? ''}
                      onChange={(e) => {
                        const auth = e.target.value.trim();
                        updateMcp(srv.id, {
                          headers: auth ? { ...(srv.headers ?? {}), Authorization: auth } : {}
                        });
                      }}
                      placeholder="Authorization Header（可选，例如 Bearer xxx）"
                      className="hh-code-font w-full rounded-xl px-2.5 py-1.5 outline-none"
                      style={SETTINGS_INPUT_STYLE}
                    />
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
