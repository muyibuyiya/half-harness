import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';
import { APP_VERSION } from '../../shared/version';
import {
  buildPortableConfigExport,
  buildSanitizedDiagnosticBundle,
  mergeImportedConfig
} from '../core/diagnostics';
import { discoverLocalMcpServers } from '../core/importers';
import type { McpManager } from '../core/mcp';
import type { PluginRuntime } from '../core/pluginRuntime';
import type { PluginManager } from '../core/plugins';
import { discoverSkillsAndCommands } from '../core/skills';
import type { WorkspaceStore } from '../core/store';
import { toolRegistry } from '../core/toolRegistry';
import type { HarnessConfig, PluginSourceKind, ThemeMode } from '../core/types';
import type { AppUpdater } from '../core/updater';

export interface PluginsMcpIpcDeps {
  getMainWindow: () => BrowserWindow | null;
  getConfig: () => HarnessConfig;
  setConfig: (next: HarnessConfig) => void;
  persistConfig: (cfg: HarnessConfig) => void;
  applySystemBehaviors: (cfg: HarnessConfig) => void;
  applyWindowChrome: (theme: ThemeMode) => void;
  syncAllMcpServers: () => Promise<ReturnType<McpManager['getStatus']>>;
  confirmExit: () => boolean;
  markQuitting: () => void;
  mcpManager: McpManager;
  pluginRuntime: PluginRuntime;
  appUpdater: AppUpdater;
  getPluginManager: () => PluginManager;
  getWorkspaceStore: () => WorkspaceStore;
}

/**
 * Registers In-App Auto-Updater, MCP, Cross-Harness Plugins, and Diagnostics/Portable Config IPC handlers.
 */
export function registerPluginsMcpIpc(deps: PluginsMcpIpcDeps): void {
  const {
    getMainWindow,
    getConfig,
    setConfig,
    persistConfig,
    applySystemBehaviors,
    applyWindowChrome,
    syncAllMcpServers,
    confirmExit,
    markQuitting,
    mcpManager,
    pluginRuntime,
    appUpdater,
    getPluginManager,
    getWorkspaceStore
  } = deps;

  // --- In-App Auto-Updater IPC ---
  ipcMain.handle('update:getState', () => appUpdater.getState());
  ipcMain.handle('update:check', async () => appUpdater.checkForUpdates());
  ipcMain.handle(
    'update:download',
    async (_event, opts: { downloadUrl: string; assetName: string; expectedSha256?: string }) =>
      appUpdater.downloadUpdate(opts)
  );
  ipcMain.handle('update:cancel', () => {
    appUpdater.cancelDownload();
    return { ok: true };
  });
  ipcMain.handle('update:install', async (_event, filePath: string) => {
    if (!confirmExit()) return { ok: false, error: '已取消安装' };
    const res = await appUpdater.launchInstallerForUpdate({
      installerPath: filePath,
      isPackaged: app.isPackaged,
      execPath: process.execPath
    });
    if (res.ok && res.mode === 'dev_reveal') {
      shell.showItemInFolder(filePath);
    } else if (res.ok && res.mode === 'updater') {
      markQuitting();
      setTimeout(() => app.quit(), 250);
    }
    return res;
  });

  // --- MCP IPC ---
  ipcMain.handle('mcp:status', () => mcpManager.getStatus());
  ipcMain.handle('mcp:reconnect', async () => syncAllMcpServers());

  ipcMain.handle('mcp:importLocal', async () => {
    const cur = getConfig();
    const { servers, sources } = discoverLocalMcpServers();
    if (servers.length === 0) {
      return { importedCount: 0, sources: [], config: cur, status: mcpManager.getStatus() };
    }
    const serverKey = (s: HarnessConfig['mcpServers'][number]) =>
      s.transport === 'stdio'
        ? `stdio:${(s.command ?? '').toLowerCase()}|${(s.args ?? []).join(' ')}`
        : `http:${s.url.replace(/\/+$/, '').toLowerCase()}`;
    const existingByKey = new Map(cur.mcpServers.map((s) => [serverKey(s), s]));
    for (const s of servers) {
      existingByKey.set(serverKey(s), s);
    }
    const next = { ...cur, mcpServers: Array.from(existingByKey.values()) };
    setConfig(next);
    persistConfig(next);
    const status = await syncAllMcpServers();
    return { importedCount: servers.length, sources, config: next, status };
  });

  // --- Universal Cross-Harness Plugins IPC ---
  ipcMain.handle('plugins:list', () => {
    const pm = getPluginManager();
    return {
      installed: pm.listInstalled(),
      marketplace: pm.getMarketplaceCatalog(),
      external: pm.scanExternalHarnessPlugins()
    };
  });

  ipcMain.handle('plugins:installMarketplace', async (_event, marketplaceId: string) => {
    const pm = getPluginManager();
    pm.installFromMarketplace(marketplaceId);
    const mcpStatus = await syncAllMcpServers();
    const skills = discoverSkillsAndCommands(getConfig().workspaceDir);
    return { installed: pm.listInstalled(), mcpStatus, skills };
  });

  ipcMain.handle(
    'plugins:mountDir',
    async (_event, opts?: { dirPath?: string; source?: PluginSourceKind; name?: string }) => {
      let dirPath = opts?.dirPath;
      if (!dirPath) {
        const win = getMainWindow();
        if (!win) return null;
        const res = await dialog.showOpenDialog(win, {
          title: '选择插件或技能目录（兼容 Antigravity / Claude Code / Codex / Cursor）',
          properties: ['openDirectory']
        });
        if (res.canceled || res.filePaths.length === 0) return null;
        dirPath = res.filePaths[0];
      }
      const pm = getPluginManager();
      pm.mountDirectory(dirPath, opts?.source ?? 'local', opts?.name);
      const mcpStatus = await syncAllMcpServers();
      const skills = discoverSkillsAndCommands(getConfig().workspaceDir);
      return { installed: pm.listInstalled(), mcpStatus, skills };
    }
  );

  ipcMain.handle('plugins:toggle', async (_event, pluginId: string, enabled: boolean) => {
    const installed = getPluginManager().toggle(pluginId, enabled);
    const mcpStatus = await syncAllMcpServers();
    const skills = discoverSkillsAndCommands(getConfig().workspaceDir);
    return { installed, mcpStatus, skills };
  });

  ipcMain.handle('plugins:uninstall', async (_event, pluginId: string) => {
    const installed = getPluginManager().uninstall(pluginId);
    const mcpStatus = await syncAllMcpServers();
    const skills = discoverSkillsAndCommands(getConfig().workspaceDir);
    return { installed, mcpStatus, skills };
  });

  ipcMain.handle('plugins:panels', () => pluginRuntime.getActivePanels());

  ipcMain.handle(
    'plugins:invokeTool',
    async (_event, pluginId: string, toolName: string, args: Record<string, unknown>) => {
      const entry = toolRegistry.get(toolName);
      if (!entry || entry.pluginId !== pluginId) {
        return { ok: false, error: `工具 ${toolName} 未由该插件注册或未启用。` };
      }
      const cur = getConfig();
      try {
        const res = await toolRegistry.execute(toolName, args ?? {}, {
          workspaceDir: cur.workspaceDir || cur.defaultScratchDir,
          defaultScratchDir: cur.defaultScratchDir,
          paneHandle: `plugin:${pluginId}`
        });
        return { ok: true, output: res.output };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  );

  // --- Diagnostics & Portable Config Import/Export IPC ---
  ipcMain.handle('diagnostics:export', async () => {
    const win = getMainWindow();
    if (!win) return { ok: false };
    const storeData = getWorkspaceStore().getData();
    const activeConv =
      storeData.conversations.find((c) => c.id === storeData.activeConversationId) ?? null;
    const bundle = buildSanitizedDiagnosticBundle({
      appVersion: app.getVersion() || APP_VERSION,
      config: getConfig(),
      plugins: getPluginManager().listInstalled(),
      mcpStatus: mcpManager.getStatus(),
      activeConversation: activeConv
    });
    const res = await dialog.showSaveDialog(win, {
      title: '导出脱敏诊断报告',
      defaultPath: `half-harness-diagnostic-${new Date().toISOString().slice(0, 10)}.json`,
      filters: [{ name: 'JSON 文件', extensions: ['json'] }]
    });
    if (res.canceled || !res.filePath) return { ok: false };
    writeFileSync(res.filePath, JSON.stringify(bundle, null, 2), 'utf8');
    return { ok: true, filePath: res.filePath };
  });

  ipcMain.handle('config:exportPortable', async () => {
    const win = getMainWindow();
    if (!win) return { ok: false };
    const bundle = buildPortableConfigExport(getConfig());
    const res = await dialog.showSaveDialog(win, {
      title: '导出配置与提示词方案（不含 API 密钥）',
      defaultPath: `half-harness-config-${new Date().toISOString().slice(0, 10)}.json`,
      filters: [{ name: 'JSON 文件', extensions: ['json'] }]
    });
    if (res.canceled || !res.filePath) return { ok: false };
    writeFileSync(res.filePath, JSON.stringify(bundle, null, 2), 'utf8');
    return { ok: true, filePath: res.filePath };
  });

  ipcMain.handle('config:importPortable', async () => {
    const win = getMainWindow();
    if (!win) return { ok: false, error: '窗口未就绪' };
    const res = await dialog.showOpenDialog(win, {
      title: '导入 Half Harness 配置包',
      properties: ['openFile'],
      filters: [{ name: 'JSON 文件', extensions: ['json'] }]
    });
    if (res.canceled || res.filePaths.length === 0) return { ok: false, canceled: true };
    try {
      const raw = JSON.parse(readFileSync(res.filePaths[0], 'utf8')) as unknown;
      const merged = mergeImportedConfig(getConfig(), raw);
      if (!merged.ok || !merged.config) return { ok: false, error: merged.error };
      setConfig(merged.config);
      persistConfig(merged.config);
      applySystemBehaviors(merged.config);
      applyWindowChrome(merged.config.theme);
      await syncAllMcpServers();
      return { ok: true, config: merged.config, summary: merged.summary };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });
}
