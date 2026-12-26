import os from 'node:os';
import { validWorkerPool } from '../../shared/team';
import type {
  ConversationRecord,
  HarnessConfig,
  InstalledPluginRecord,
  McpStatusItem
} from './types';

const SECRET_KEY_RX = /(api[_-]?key|token|secret|password|authorization|cookie|bearer|private[_-]?key)/i;

function redactValue(val: unknown, depth = 0): unknown {
  if (depth > 8 || val === null || val === undefined) return val;
  if (typeof val === 'string') {
    if (val.startsWith('enc:v1:') || /^sk-[A-Za-z0-9_-]{12,}/.test(val)) {
      return '[REDACTED]';
    }
    return val;
  }
  if (Array.isArray(val)) {
    return val.map((item) => redactValue(item, depth + 1));
  }
  if (typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (SECRET_KEY_RX.test(k) && typeof v === 'string' && v.trim()) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactValue(v, depth + 1);
      }
    }
    return out;
  }
  return val;
}

/**
 * Builds a privacy-safe diagnostic report (all API keys, tokens, and auth headers redacted)
 * suitable for troubleshooting or bug reports.
 */
export function buildSanitizedDiagnosticBundle(opts: {
  appVersion: string;
  config: HarnessConfig;
  plugins: InstalledPluginRecord[];
  mcpStatus: McpStatusItem[];
  activeConversation?: ConversationRecord | null;
}): Record<string, unknown> {
  const { appVersion, config, plugins, mcpStatus, activeConversation } = opts;

  const safeConv = activeConversation
    ? {
        id: activeConversation.id,
        title: activeConversation.title,
        updatedAt: activeConversation.updatedAt,
        panes: activeConversation.panes.map((p) => ({
          id: p.id,
          handle: p.handle,
          protocol: p.protocol,
          model: p.model,
          reasoningEffort: p.reasoningEffort,
          approvalMode: p.approvalMode,
          messageCount: p.messages.length,
          recentTurns: p.messages.slice(-12).map((m) => ({
            role: m.role,
            createdAt: m.createdAt,
            model: m.model,
            error: m.error,
            usage: m.usage,
            contentPreview: m.content.slice(0, 400),
            toolCalls: (m.toolCalls ?? []).map((tc) => ({
              name: tc.name,
              status: tc.status,
              risk: tc.risk,
              durationMs: tc.finishedAt ? tc.finishedAt - tc.startedAt : undefined,
              resultPreview: tc.result?.slice(0, 300)
            }))
          }))
        }))
      }
    : null;

  return {
    schema: 'half-harness-diagnostic-v1',
    exportedAt: new Date().toISOString(),
    environment: {
      appVersion,
      platform: process.platform,
      arch: process.arch,
      osRelease: os.release(),
      nodeVersion: process.version,
      electronVersion: process.versions.electron ?? 'node'
    },
    config: redactValue(config),
    plugins: plugins.map((p) => ({
      id: p.id,
      name: p.name,
      source: p.source,
      enabled: p.enabled,
      stats: p.stats
    })),
    mcpStatus,
    activeConversation: safeConv
  };
}

export interface PortableConfigBundle {
  schema: 'half-harness-config-export-v1';
  exportedAt: string;
  theme: HarnessConfig['theme'];
  layoutDensity: HarnessConfig['layoutDensity'];
  language: HarnessConfig['language'];
  fontFamily: HarnessConfig['fontFamily'];
  customFontFamily: string;
  fontSize: number;
  fontWeight: number;
  highContrast: boolean;
  accentColor: string;
  sendShortcut: HarnessConfig['sendShortcut'];
  queueBehavior: HarnessConfig['queueBehavior'];
  stepDetailLevel: HarnessConfig['stepDetailLevel'];
  activePromptProfileId: string;
  promptProfiles: HarnessConfig['promptProfiles'];
  shortcuts: HarnessConfig['shortcuts'];
  permissions: HarnessConfig['permissions'];
  hooks: HarnessConfig['hooks'];
  orchestrator: Pick<
    HarnessConfig['orchestrator'],
    'enabled' | 'workerApprovalMode' | 'plannerInstruction'
  >;
  ensemble: Omit<HarnessConfig['ensemble'], 'workerPool'>;
  browser: Pick<HarnessConfig['browser'], 'linkOpenMode' | 'allowUrlPatterns' | 'denyUrlPatterns'>;
  mcpServers: Array<{
    id: string;
    name: string;
    transport?: 'http' | 'stdio';
    url: string;
    command?: string;
    args?: string[];
    enabled: boolean;
  }>;
}

/**
 * Exports shareable preferences, prompt profiles, shortcuts, permissions, hooks,
 * and sanitized MCP definitions (never exports API keys or secret headers).
 */
export function buildPortableConfigExport(cfg: HarnessConfig): PortableConfigBundle {
  const { workerPool: _localOnly, ...ensemble } = cfg.ensemble;
  return {
    schema: 'half-harness-config-export-v1',
    exportedAt: new Date().toISOString(),
    theme: cfg.theme,
    layoutDensity: cfg.layoutDensity,
    language: cfg.language,
    fontFamily: cfg.fontFamily,
    customFontFamily: cfg.customFontFamily,
    fontSize: cfg.fontSize,
    fontWeight: cfg.fontWeight,
    highContrast: cfg.highContrast,
    accentColor: cfg.accentColor,
    sendShortcut: cfg.sendShortcut,
    queueBehavior: cfg.queueBehavior,
    stepDetailLevel: cfg.stepDetailLevel,
    activePromptProfileId: cfg.activePromptProfileId,
    promptProfiles: cfg.promptProfiles,
    shortcuts: cfg.shortcuts,
    permissions: cfg.permissions,
    hooks: cfg.hooks,
    orchestrator: {
      enabled: cfg.orchestrator.enabled,
      workerApprovalMode: cfg.orchestrator.workerApprovalMode,
      plannerInstruction: cfg.orchestrator.plannerInstruction
    },
    ensemble,
    browser: {
      linkOpenMode: cfg.browser.linkOpenMode,
      allowUrlPatterns: cfg.browser.allowUrlPatterns,
      denyUrlPatterns: cfg.browser.denyUrlPatterns
    },
    mcpServers: cfg.mcpServers
      .filter((m) => m.source !== 'plugin')
      .map((m) => ({
        id: m.id,
        name: m.name,
        transport: m.transport,
        url: m.url,
        command: m.command,
        args: m.args,
        enabled: m.enabled
      }))
  };
}

/**
 * Safely merges an imported PortableConfigBundle into the active config without touching API keys or paths.
 */
export function mergeImportedConfig(
  current: HarnessConfig,
  raw: unknown
): { ok: boolean; config?: HarnessConfig; summary?: string; error?: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: '无效的配置 JSON 格式。' };
  }
  const obj = raw as Partial<PortableConfigBundle>;
  if (obj.schema !== 'half-harness-config-export-v1') {
    return { ok: false, error: '不是有效的 Half Harness 配置导出文件。' };
  }

  // Older bundles may contain grants. Validate their shape but never import them.
  const imported = obj.ensemble as HarnessConfig['ensemble'] | undefined;
  if (imported?.workerPool !== undefined && !validWorkerPool(imported.workerPool))
    return { ok: false, error: '协奏模型池格式无效。' };
  const { workerPool: _ignored, ...preferences } = imported ?? {};
  const importedProfiles = Array.isArray(obj.promptProfiles) ? obj.promptProfiles : [];
  const mergedProfiles = [...current.promptProfiles];
  for (const p of importedProfiles) {
    if (!p || typeof p.id !== 'string' || typeof p.name !== 'string') continue;
    const idx = mergedProfiles.findIndex((x) => x.id === p.id);
    if (idx >= 0) mergedProfiles[idx] = { ...mergedProfiles[idx], ...p };
    else mergedProfiles.push(p);
  }

  const importedMcp = Array.isArray(obj.mcpServers) ? obj.mcpServers : [];
  const mergedMcp = [...current.mcpServers];
  for (const m of importedMcp) {
    if (!m || typeof m.name !== 'string') continue;
    if (!mergedMcp.some((x) => x.name === m.name)) {
      mergedMcp.push({
        id: m.id || `mcp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: m.name,
        transport: m.transport ?? 'http',
        url: m.url ?? '',
        command: m.command,
        args: m.args,
        enabled: m.enabled !== false,
        source: 'manual'
      });
    }
  }

  const next: HarnessConfig = {
    ...current,
    theme: obj.theme ?? current.theme,
    layoutDensity: obj.layoutDensity ?? current.layoutDensity,
    language: obj.language ?? current.language,
    fontFamily: obj.fontFamily ?? current.fontFamily,
    customFontFamily: obj.customFontFamily ?? current.customFontFamily,
    fontSize: typeof obj.fontSize === 'number' ? obj.fontSize : current.fontSize,
    fontWeight: typeof obj.fontWeight === 'number' ? obj.fontWeight : current.fontWeight,
    highContrast: typeof obj.highContrast === 'boolean' ? obj.highContrast : current.highContrast,
    accentColor: typeof obj.accentColor === 'string' ? obj.accentColor : current.accentColor,
    sendShortcut: obj.sendShortcut ?? current.sendShortcut,
    queueBehavior: obj.queueBehavior ?? current.queueBehavior,
    stepDetailLevel: obj.stepDetailLevel ?? current.stepDetailLevel,
    activePromptProfileId: obj.activePromptProfileId ?? current.activePromptProfileId,
    promptProfiles: mergedProfiles,
    shortcuts: { ...current.shortcuts, ...(obj.shortcuts ?? {}) },
    permissions: {
      allowCommandPrefixes: obj.permissions?.allowCommandPrefixes ?? current.permissions.allowCommandPrefixes,
      denyCommandPatterns: obj.permissions?.denyCommandPatterns ?? current.permissions.denyCommandPatterns
    },
    hooks: { ...current.hooks, ...(obj.hooks ?? {}) },
    orchestrator: {
      ...current.orchestrator,
      enabled: obj.orchestrator?.enabled ?? current.orchestrator.enabled,
      workerApprovalMode:
        obj.orchestrator?.workerApprovalMode ?? current.orchestrator.workerApprovalMode,
      plannerInstruction:
        obj.orchestrator?.plannerInstruction ?? current.orchestrator.plannerInstruction
    },
    ensemble: { ...current.ensemble, ...preferences },
    browser: {
      ...current.browser,
      linkOpenMode: obj.browser?.linkOpenMode ?? current.browser.linkOpenMode,
      allowUrlPatterns: obj.browser?.allowUrlPatterns ?? current.browser.allowUrlPatterns,
      denyUrlPatterns: obj.browser?.denyUrlPatterns ?? current.browser.denyUrlPatterns
    },
    mcpServers: mergedMcp
  };

  return {
    ok: true,
    config: next,
    summary: `已导入配置（合并 ${importedProfiles.length} 个提示词方案、${importedMcp.length} 个 MCP 定义，未改动本地 API 密钥）。`
  };
}
