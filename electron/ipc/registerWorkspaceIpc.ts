import { BrowserWindow, clipboard as electronClipboard, dialog, ipcMain, Notification, screen, shell, webContents } from 'electron';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validWorkerPool } from '../../shared/team';
import type { AutomationManager } from '../core/automations';
import type { EmbeddedBrowserController } from '../core/browserController';
import type { ModelCatalog } from '../core/catalog';
import { cliSessionStore } from '../core/cliSessionStore';
import { extractDocumentText, isSupportedDocumentPath } from '../core/documents';
import { openInExternalIde, openInExternalTerminal } from '../core/externalTools';
import {
  createGitWorktree,
  generateAiCommitMessage,
  getGitDiff,
  getGitStatus,
  gitStageAndCommit,
  removeGitWorktree
} from '../core/git';
import type { McpManager } from '../core/mcp';
import type { PluginManager } from '../core/plugins';
import type { PresetStore } from '../core/presetStore';
import { windowMotion } from '../core/windowMotion';
import { loadProjectContext, saveProjectMemory } from '../core/projectContext';
import { detectLocalClis } from '../core/providers/localCli';
import { discoverProviderModels } from '../core/providers/models';
import { isSecretEncryptionAvailable } from '../core/secretStore';
import type { SessionManager } from '../core/sessionManager';
import { createStarterSkillOrCommand, discoverSkillsAndCommands } from '../core/skills';
import type { SnapshotStore } from '../core/snapshots';
import type { WorkspaceStore } from '../core/store';
import { listWorkspaceFiles, resolveWorkspacePath } from '../core/tools';
import type {
  ApiProtocol,
  AutomationStatus,
  AutomationTask,
  ConversationRecord,
  HarnessConfig,
  ProjectCustomizationItem,
  ProjectCustomizationSummary,
  ProjectRecord,
  ThemeMode
} from '../core/types';

export interface WorkspaceIpcDeps {
  getMainWindow: () => BrowserWindow | null;
  getConfig: () => HarnessConfig;
  setConfig: (next: HarnessConfig) => void;
  persistConfig: (cfg: HarnessConfig) => void;
  applySystemBehaviors: (cfg: HarnessConfig) => void;
  applyWindowChrome: (theme: ThemeMode) => void;
  syncAllMcpServers: () => Promise<unknown>;
  createProjectInsideRoot: (opts?: { name?: string; bindConversationId?: string | null }) => {
    project: ReturnType<WorkspaceStore['upsertProject']>;
    store: ReturnType<WorkspaceStore['getData']>;
    config: HarnessConfig;
  };
  resolveAppIconPath: () => string | undefined;
  getWorkspaceStore: () => WorkspaceStore;
  getPresetStore: () => PresetStore;
  getModelCatalog: () => ModelCatalog;
  getAutomationManager: () => AutomationManager;
  getBrowserController: () => EmbeddedBrowserController;
  getPluginManager: () => PluginManager;
  sessionManager: SessionManager;
  snapshotStore: SnapshotStore;
  mcpManager: McpManager;
}

/**
 * Registers Window controls, Config, Store/Projects, Automations, Shell, Browser,
 * Git/Worktree, Skills, Attachments, Project Rules/Memory, and Notification IPC handlers.
 */
export function registerWorkspaceIpc(deps: WorkspaceIpcDeps): void {
  const {
    getMainWindow,
    getConfig,
    setConfig,
    persistConfig,
    applySystemBehaviors,
    applyWindowChrome,
    syncAllMcpServers,
    createProjectInsideRoot,
    resolveAppIconPath,
    getWorkspaceStore,
    getPresetStore,
    getModelCatalog,
    getAutomationManager,
    getBrowserController,
    getPluginManager,
    sessionManager,
    snapshotStore,
    mcpManager
  } = deps;

  // --- Window Controls IPC ---
  ipcMain.handle('window:minimize', () => {
    getMainWindow()?.minimize();
    return { ok: true };
  });

  ipcMain.handle('window:toggleMaximize', () => {
    const win = getMainWindow();
    if (!win) return { maximized: false };
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
    return { maximized: win.isMaximized() };
  });

  ipcMain.handle('window:zoom', (_event, action: 'in' | 'out' | 'reset') => {
    const win = getMainWindow();
    if (!win || win.isDestroyed()) return { zoomLevel: 0 };
    const cur = win.webContents.getZoomLevel();
    const next =
      action === 'reset'
        ? 0
        : action === 'in'
          ? Math.min(4, cur + 0.5)
          : Math.max(-3, cur - 0.5);
    win.webContents.setZoomLevel(next);
    return { zoomLevel: next };
  });

  ipcMain.handle('window:close', () => {
    getMainWindow()?.close();
    return { ok: true };
  });

  ipcMain.handle('window:isMaximized', () => getMainWindow()?.isMaximized() ?? false);

  ipcMain.handle('window:adjustRightDrawer', (event, action: 'open' | 'close', width: number, reduced: boolean, rail: boolean, retainCss?: number) => {
    const win = getMainWindow();
    if (!win || win.isDestroyed() || event.sender !== win.webContents ||
        !['open', 'close'].includes(action) || !Number.isFinite(width)) return { adjusted: false };
    const display = screen.getDisplayMatching(win.getBounds());
    return windowMotion(win).adjust(action === 'open', width, display.workArea, reduced,
      process.platform === 'win32' ? display.scaleFactor : 1, rail ? 84 : 128,
      typeof retainCss === 'number' && Number.isFinite(retainCss) ? Math.max(0, retainCss) : 0);
  });
  ipcMain.on('window:drawerReady', (event, id: number) => {
    const win = getMainWindow();
    if (win && !win.isDestroyed() && event.sender === win.webContents && Number.isInteger(id)) windowMotion(win).reveal(id);
  });

  // --- Config & Discovery IPC ---
  ipcMain.handle('config:get', () => getConfig());

  ipcMain.handle('config:update', async (_event, next: Partial<HarnessConfig>) => {
    if (next.ensemble?.workerPool !== undefined && !validWorkerPool(next.ensemble.workerPool)) {
      throw Error('Invalid ensemble model pool.');
    }
    const cur = getConfig();
    const prevMcp = JSON.stringify(cur.mcpServers);
    const prevTheme = cur.theme;
    const updated: HarnessConfig = {
      ...cur,
      ...next,
      endpoints: next.endpoints ?? cur.endpoints,
      mcpServers: next.mcpServers ?? cur.mcpServers,
      promptProfiles: next.promptProfiles ?? cur.promptProfiles,
      orchestrator: { ...cur.orchestrator, ...(next.orchestrator ?? {}) },
      ensemble: { ...cur.ensemble, ...(next.ensemble ?? {}) },
      notifications: { ...cur.notifications, ...(next.notifications ?? {}) },
      shortcuts: { ...cur.shortcuts, ...(next.shortcuts ?? {}) },
      permissions: { ...cur.permissions, ...(next.permissions ?? {}) },
      hooks: { ...cur.hooks, ...(next.hooks ?? {}) },
      browser: { ...cur.browser, ...(next.browser ?? {}) },
      customModelPricing:
        next.customModelPricing !== undefined ? next.customModelPricing : cur.customModelPricing,
      usageCurrency: next.usageCurrency ?? cur.usageCurrency
    };
    setConfig(updated);
    persistConfig(updated);
    applySystemBehaviors(updated);

    if (updated.theme !== prevTheme) {
      applyWindowChrome(updated.theme);
    }
    if (JSON.stringify(updated.mcpServers) !== prevMcp) {
      await syncAllMcpServers();
    }
    return updated;
  });

  ipcMain.handle(
    'provider:discoverModels',
    async (_event, opts: { protocol: ApiProtocol; baseUrl: string; apiKey: string }) => {
      return discoverProviderModels({ ...opts, catalog: getModelCatalog() });
    }
  );

  ipcMain.handle('cli:detect', () => detectLocalClis());
  ipcMain.handle('catalog:info', () => getModelCatalog().getInfo());
  ipcMain.handle('catalog:sync', async () => getModelCatalog().syncFromPublicSources());
  ipcMain.handle('security:status', () => ({
    secretEncryptionAvailable: isSecretEncryptionAvailable(),
    storageMode: 'split-files-v2'
  }));

  // --- Store & Projects IPC ---
  ipcMain.handle('store:get', () => getWorkspaceStore().getData());

  ipcMain.handle('store:addProject', async () => {
    const win = getMainWindow();
    if (!win) return null;
    const cur = getConfig();
    const res = await dialog.showOpenDialog(win, {
      properties: ['openDirectory'],
      defaultPath: cur.workspaceDir || undefined
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    const proj = getWorkspaceStore().upsertProject(res.filePaths[0]);
    const next = { ...cur, workspaceDir: proj.path };
    setConfig(next);
    persistConfig(next);
    return { project: proj, store: getWorkspaceStore().getData() };
  });

  ipcMain.handle(
    'store:createProjectInRoot',
    (_event, opts?: { name?: string; bindConversationId?: string | null }) =>
      createProjectInsideRoot(opts)
  );

  ipcMain.handle('store:bindConversationProject', async (_event, conversationId: string) => {
    const win = getMainWindow();
    if (!win) return null;
    const cur = getConfig();
    const res = await dialog.showOpenDialog(win, {
      properties: ['openDirectory'],
      defaultPath: cur.workspaceDir || cur.defaultProjectsDir || undefined
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    const bound = getWorkspaceStore().bindConversationToProject(conversationId, res.filePaths[0]);
    const next = { ...cur, workspaceDir: bound.project.path };
    setConfig(next);
    persistConfig(next);
    return bound;
  });

  ipcMain.handle(
    'store:assignConversationProject',
    (_event, conversationId: string, projectId: string | null) => {
      const store = getWorkspaceStore().assignConversationProjectId(conversationId, projectId);
      const proj = projectId ? store.projects.find((p) => p.id === projectId) : null;
      const next = { ...getConfig(), workspaceDir: proj?.path ?? '' };
      setConfig(next);
      persistConfig(next);
      return { store, config: next };
    }
  );

  ipcMain.handle('config:pickProjectsDir', async () => {
    const win = getMainWindow();
    if (!win) return null;
    const cur = getConfig();
    const res = await dialog.showOpenDialog(win, {
      title: '选择默认项目根目录（Projects Root）',
      properties: ['openDirectory', 'createDirectory'],
      defaultPath: cur.defaultProjectsDir || undefined
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    const next = { ...cur, defaultProjectsDir: res.filePaths[0] };
    setConfig(next);
    persistConfig(next);
    return next;
  });

  ipcMain.handle('config:pickScratchDir', async () => {
    const win = getMainWindow();
    if (!win) return null;
    const cur = getConfig();
    const res = await dialog.showOpenDialog(win, {
      properties: ['openDirectory', 'createDirectory'],
      defaultPath: cur.defaultScratchDir || undefined
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    const next = { ...cur, defaultScratchDir: res.filePaths[0] };
    setConfig(next);
    persistConfig(next);
    return next;
  });

  ipcMain.handle('store:deleteProject', (_event, projectId: string) => {
    const ws = getWorkspaceStore();
    const cur = getConfig();
    const state = ws.getData();
    if (!state.projects.some((p) => p.id === projectId)) return state;
    const presets = getPresetStore();
    const hasLocalPresets = presets
      .act(projectId, { type: 'list' }, cur)
      .items.some((x) => x.projectId === projectId);
    if (sessionManager.hasProjectNotes(projectId) || hasLocalPresets) {
      const cancel =
        dialog.showMessageBoxSync({
          type: 'warning',
          buttons: ['取消', '移除项目及本地记录'],
          defaultId: 0,
          cancelId: 0,
          message:
            '移除项目将删除项目级协奏组合与 HH 本地项目笔记，包括交接记录和待审建议。项目目录中的文件和 MEMORY.md 将保留。'
        }) !== 1;
      if (cancel) return state;
    }
    const affected = state.conversations.filter((c) => c.projectId === projectId);
    const next = ws.deleteProject(projectId);
    if (hasLocalPresets) presets.removeProject(projectId);
    if (projectId) sessionManager.removeProjectNotes(projectId);
    for (const conv of affected) {
      if (!next.conversations.some((c) => c.id === conv.id)) {
        sessionManager.forgetConversation(conv.id);
      }
    }
    const activeProj = next.projects.find((p) => p.id === next.activeProjectId);
    const nextCfg = { ...cur, workspaceDir: activeProj?.path ?? '' };
    setConfig(nextCfg);
    persistConfig(nextCfg);
    return next;
  });

  ipcMain.handle(
    'store:updateProject',
    (
      _event,
      projectId: string,
      patch: Partial<Pick<ProjectRecord, 'name' | 'approvalModeOverride' | 'extraDirectories'>>
    ) => getWorkspaceStore().updateProject(projectId, patch)
  );

  ipcMain.handle('project:pickExtraDir', async (_event, defaultDir?: string) => {
    const win = getMainWindow();
    if (!win) return null;
    const res = await dialog.showOpenDialog(win, {
      title: '选择要关联到项目的目录',
      properties: ['openDirectory'],
      defaultPath: defaultDir || getConfig().workspaceDir || undefined
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0];
  });

  ipcMain.handle(
    'store:saveConversation',
    (_event, conv: ConversationRecord, opts?: { keepActive?: boolean }) =>
      getWorkspaceStore().saveConversation(conv, opts)
  );

  ipcMain.handle('store:renameConversation', (_event, id: string, title: string) =>
    getWorkspaceStore().renameConversation(id, title)
  );

  ipcMain.handle('store:togglePin', (_event, id: string) =>
    getWorkspaceStore().togglePinConversation(id)
  );

  ipcMain.handle('store:toggleArchive', (_event, id: string) =>
    getWorkspaceStore().toggleArchiveConversation(id)
  );

  ipcMain.handle('store:deleteConversation', (_event, conversationId: string) => {
    sessionManager.forgetConversation(conversationId);
    snapshotStore.deleteConversationCheckpoints(conversationId);
    cliSessionStore.clearConversation(conversationId);
    return getWorkspaceStore().deleteConversation(conversationId);
  });

  ipcMain.handle(
    'store:setActive',
    (_event, projectId: string | null, conversationId: string | null) => {
      const next = getWorkspaceStore().setActive(projectId, conversationId);
      const proj = projectId ? next.projects.find((p) => p.id === projectId) : undefined;
      const nextDir = proj?.path ?? '';
      const cur = getConfig();
      if (nextDir !== cur.workspaceDir) {
        const nextCfg = { ...cur, workspaceDir: nextDir };
        setConfig(nextCfg);
        persistConfig(nextCfg);
      }
      return next;
    }
  );

  // --- Automations Scheduler IPC ---
  ipcMain.handle('automations:list', () => getAutomationManager().list());
  ipcMain.handle('automations:save', (_event, task: AutomationTask) =>
    getAutomationManager().save(task)
  );
  ipcMain.handle('automations:delete', (_event, id: string) =>
    getAutomationManager().delete(id)
  );
  ipcMain.handle('automations:toggle', (_event, id: string, status: AutomationStatus) =>
    getAutomationManager().toggle(id, status)
  );
  ipcMain.handle('automations:runNow', async (_event, id: string) =>
    getAutomationManager().runNow(id)
  );

  // --- Shell & File Reveal IPC ---
  ipcMain.handle('shell:openFolder', async (_event, folderPath: string) => {
    if (!folderPath) return { ok: false };
    const cur = getConfig();
    if (
      !existsSync(folderPath) &&
      (folderPath === cur.defaultProjectsDir || folderPath === cur.defaultScratchDir)
    ) {
      mkdirSync(folderPath, { recursive: true });
    }
    if (existsSync(folderPath)) await shell.openPath(folderPath);
    return { ok: true };
  });

  ipcMain.handle('shell:revealInFolder', async (_event, targetPath: string) => {
    if (!targetPath) return { ok: false };
    const wsDir = getConfig().workspaceDir;
    const resolved = path.isAbsolute(targetPath)
      ? targetPath
      : wsDir
        ? path.resolve(wsDir, targetPath)
        : targetPath;
    if (!existsSync(resolved)) return { ok: false };
    shell.showItemInFolder(resolved);
    return { ok: true };
  });

  ipcMain.handle('shell:openPath', async (_event, targetPath: string) => {
    if (!targetPath) return { ok: false };
    const wsDir = getConfig().workspaceDir;
    const resolved = path.isAbsolute(targetPath)
      ? targetPath
      : wsDir
        ? path.resolve(wsDir, targetPath)
        : targetPath;
    if (!existsSync(resolved)) return { ok: false };
    const errMsg = await shell.openPath(resolved);
    return { ok: !errMsg, error: errMsg || undefined };
  });

  // --- Embedded Browser Management IPC ---
  ipcMain.handle('browser:openExternal', async (_event, url: string) => {
    if (/^https?:\/\//i.test(url)) {
      await shell.openExternal(url);
      return { ok: true };
    }
    return { ok: false };
  });

  ipcMain.handle('browser:pickDownloadDir', async () => {
    const win = getMainWindow();
    if (!win) return null;
    const cur = getConfig();
    const res = await dialog.showOpenDialog(win, {
      properties: ['openDirectory', 'createDirectory'],
      defaultPath: cur.browser.downloadDir || undefined
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    const next = {
      ...cur,
      browser: { ...cur.browser, downloadDir: res.filePaths[0] }
    };
    setConfig(next);
    persistConfig(next);
    return next;
  });

  ipcMain.handle('browser:listCookies', async () => getBrowserController().listSiteCookies());
  ipcMain.handle('browser:clearDomainCookies', async (_event, domain: string) =>
    getBrowserController().clearDomainCookies(domain)
  );
  ipcMain.handle('browser:clearAllData', async () => {
    await getBrowserController().clearAllData();
    return { ok: true };
  });

  ipcMain.handle('browser:setActiveWebContents', (_event, webContentsId: number) => {
    const wc = webContents.fromId(webContentsId);
    if (wc && !wc.isDestroyed() && wc.getType() === 'webview') {
      getBrowserController().registerWebview(wc);
      return { ok: true };
    }
    return { ok: false };
  });

  ipcMain.handle('browser:captureDataUrl', async () =>
    getBrowserController().capturePageDataUrl()
  );

  const getEffectiveWorkspaceDir = (): string => {
    const wsDir = getConfig().workspaceDir;
    if (wsDir) return wsDir;
    const data = getWorkspaceStore().getData();
    const conv = data.conversations.find((c) => c.id === data.activeConversationId);
    return conv?.scratchDir ?? '';
  };

  ipcMain.handle('clipboard:readFilePaths', () => {
    const found: string[] = [];
    const pushPath = (raw: string) => {
      const cleaned = raw.trim().replace(/^["']|["']$/g, '');
      if (cleaned && existsSync(cleaned) && !found.includes(cleaned)) {
        found.push(cleaned);
      }
    };
    const clip = electronClipboard as unknown as {
      readBuffer: (format: string) => Buffer;
      read: (format: string) => string;
    };
    try {
      if (process.platform === 'win32') {
        // Multi-file CF_HDROP (DROPFILES struct: 20-byte header + double-NUL UTF-16LE list)
        const hdrop = clip.readBuffer('CF_HDROP');
        if (hdrop && hdrop.length > 20) {
          const offset = hdrop.readUInt32LE(0);
          const isWide = hdrop.readUInt32LE(16) !== 0;
          if (offset >= 20 && offset < hdrop.length) {
            const payload = hdrop.subarray(offset);
            const decoded = isWide ? payload.toString('utf16le') : payload.toString('utf8');
            for (const part of decoded.split('\0')) {
              if (!part) break;
              pushPath(part);
            }
          }
        }
        // Single-file fallback (FileNameW)
        if (found.length === 0) {
          const rawW = clip.readBuffer('FileNameW');
          if (rawW && rawW.length > 2) {
            const decoded = rawW.toString('utf16le').replace(/\0+$/, '');
            if (decoded) pushPath(decoded);
          }
        }
      } else if (process.platform === 'darwin') {
        const fileUrl = clip.read('public.file-url');
        if (fileUrl && fileUrl.startsWith('file://')) {
          try {
            pushPath(fileURLToPath(fileUrl));
          } catch {
            // ignore
          }
        }
      } else {
        const uriList = clip.read('text/uri-list');
        if (uriList) {
          for (const line of uriList.split(/\r?\n/)) {
            if (line.startsWith('file://')) {
              try {
                pushPath(fileURLToPath(line.trim()));
              } catch {
                // ignore
              }
            }
          }
        }
      }
    } catch {
      // ignore clipboard read errors
    }
    return found;
  });

  // --- Workspace Files & Git IPC ---
  ipcMain.handle('workspace:listFiles', () => listWorkspaceFiles(getEffectiveWorkspaceDir()));

  ipcMain.handle('workspace:openInIde', async (_event, targetPath: string, line?: number) =>
    openInExternalIde(targetPath, line)
  );

  ipcMain.handle('workspace:openExternalTerminal', (_event, dirPath: string) =>
    openInExternalTerminal(dirPath)
  );

  ipcMain.handle('workspace:readFile', (_event, relPath: string) => {
    const wsDir = getEffectiveWorkspaceDir();
    const trimmed = String(relPath || '').trim();
    if (!trimmed) return { ok: false, error: '文件路径为空' };
    const full = path.isAbsolute(trimmed)
      ? path.normalize(trimmed)
      : wsDir
        ? resolveWorkspacePath(wsDir, trimmed)
        : '';
    if (!full) return { ok: false, error: '当前未关联工作区项目' };
    if (!existsSync(full)) return { ok: false, error: '文件不存在' };
    try {
      const st = statSync(full);
      if (st.isDirectory()) return { ok: false, error: '无法预览文件夹' };
      if (st.size > 300_000) return { ok: false, error: '文件超过 300KB，暂不内联预览' };
      return { ok: true, content: readFileSync(full, 'utf8'), fullPath: full };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle('git:status', async () => getGitStatus(getConfig().workspaceDir));
  ipcMain.handle('git:diff', async (_event, relPath?: string) =>
    getGitDiff(getConfig().workspaceDir, relPath)
  );
  ipcMain.handle('git:commit', async (_event, message: string) =>
    gitStageAndCommit(getConfig().workspaceDir, message)
  );

  ipcMain.handle('git:generateCommitMessage', async () => {
    const cur = getConfig();
    const ep =
      cur.endpoints.find((e) => e.id === cur.defaultEndpointId && e.enabled) ??
      cur.endpoints.find((e) => e.enabled && e.apiKey.trim());
    if (!ep) return { ok: false, error: '尚未配置可用 API，无法自动生成提交信息。' };
    const model = cur.defaultModel || ep.models.find((m) => m.enabled)?.id || '';
    if (!model) return { ok: false, error: '尚未启用可用模型。' };
    return generateAiCommitMessage({
      workspaceDir: cur.workspaceDir,
      endpoint: ep,
      model
    });
  });

  ipcMain.handle('git:createWorktree', async (_event, branchName: string) => {
    const cur = getConfig();
    const res = await createGitWorktree(cur.workspaceDir, branchName);
    if (!res.ok || !res.worktreePath) return res;
    const proj = getWorkspaceStore().upsertProject(res.worktreePath);
    const next = { ...cur, workspaceDir: proj.path };
    setConfig(next);
    persistConfig(next);
    return { ...res, project: proj, store: getWorkspaceStore().getData() };
  });

  ipcMain.handle('git:removeWorktree', async (_event, worktreePath: string) =>
    removeGitWorktree(getConfig().workspaceDir, worktreePath)
  );

  // --- Skills & File Attachment Dialogs ---
  ipcMain.handle('skills:list', () => discoverSkillsAndCommands(getConfig().workspaceDir));

  ipcMain.handle(
    'skills:create',
    (
      _event,
      opts: {
        kind: 'skill' | 'command';
        scope: 'project' | 'global';
        name: string;
        description: string;
        body: string;
      }
    ) => createStarterSkillOrCommand({ ...opts, workspaceDir: getConfig().workspaceDir })
  );

  ipcMain.handle('dialog:pickAttachments', async () => {
    const win = getMainWindow();
    if (!win) return { images: [], files: [], notices: [] };
    const res = await dialog.showOpenDialog(win, {
      properties: ['openFile', 'multiSelections'],
      defaultPath: getConfig().workspaceDir || undefined
    });
    if (res.canceled || res.filePaths.length === 0) return { images: [], files: [], notices: [] };

    const images: Array<{ id: string; name: string; mimeType: string; dataUrl: string; filePath?: string }> = [];
    const files: Array<{ id: string; name: string; content: string; filePath?: string }> = [];
    const notices: string[] = [];
    const imgExts: Record<string, string> = {
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.webp': 'image/webp',
      '.gif': 'image/gif'
    };
    const videoExts: Record<string, string> = {
      '.mp4': 'video/mp4',
      '.webm': 'video/webm',
      '.mov': 'video/quicktime',
      '.m4v': 'video/x-m4v',
      '.mpeg': 'video/mpeg',
      '.mpg': 'video/mpeg',
      '.3gp': 'video/3gpp'
    };
    const MAX_INLINE_IMAGE_BYTES = 8 * 1024 * 1024;
    const MAX_INLINE_VIDEO_BYTES = 20 * 1024 * 1024;
    const MAX_PICK = 10;
    if (res.filePaths.length > MAX_PICK) {
      notices.push(`单次最多选择 ${MAX_PICK} 个附件，已截取前 ${MAX_PICK} 个`);
    }

    for (const fp of res.filePaths.slice(0, MAX_PICK)) {
      try {
        const st = statSync(fp);
        const ext = path.extname(fp).toLowerCase();
        const name = path.basename(fp);
        if (st.isDirectory()) {
          files.push({
            id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name,
            filePath: fp,
            content: ''
          });
        } else if (imgExts[ext] && st.size <= MAX_INLINE_IMAGE_BYTES) {
          const b64 = readFileSync(fp).toString('base64');
          images.push({
            id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name,
            mimeType: imgExts[ext],
            dataUrl: `data:${imgExts[ext]};base64,${b64}`,
            filePath: fp
          });
        } else if (videoExts[ext] && st.size <= MAX_INLINE_VIDEO_BYTES) {
          const b64 = readFileSync(fp).toString('base64');
          images.push({
            id: `vid-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name,
            mimeType: videoExts[ext],
            dataUrl: `data:${videoExts[ext]};base64,${b64}`,
            filePath: fp
          });
        } else if (isSupportedDocumentPath(fp)) {
          const doc = await extractDocumentText(fp, { maxChars: 24_000 });
          if (doc.ok) {
            files.push({
              id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              name: `${name} (${doc.summary})`,
              filePath: fp,
              content: doc.content
            });
          } else {
            files.push({
              id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              name,
              filePath: fp,
              content: ''
            });
          }
        } else if (st.size <= 256_000) {
          const text = readFileSync(fp, 'utf8');
          if (!text.includes('\u0000')) {
            files.push({
              id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              name,
              filePath: fp,
              content: text.slice(0, 24_000)
            });
          } else {
            files.push({
              id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              name,
              filePath: fp,
              content: ''
            });
          }
        } else {
          if (imgExts[ext]) {
            notices.push(`${name} 超过 8 MB 直传上限，已改为路径芯片附带`);
          } else if (videoExts[ext]) {
            notices.push(`${name} 超过 20 MB 视频直传上限，已改为路径芯片附带`);
          }
          // Unified fallback: large text, videos > 20 MB, audio, archives, binaries attach as path chips
          files.push({
            id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name,
            filePath: fp,
            content: ''
          });
        }
      } catch {
        // ignore unreadable file
      }
    }
    return { images, files, notices };
  });

  ipcMain.handle(
    'dialog:exportMarkdown',
    async (_event, opts: { defaultName: string; content: string }) => {
      const win = getMainWindow();
      if (!win) return { ok: false };
      const safeName = opts.defaultName.replace(/[\\/:*?"<>|]+/g, '-').slice(0, 60) || 'conversation';
      const res = await dialog.showSaveDialog(win, {
        title: '导出对话为 Markdown',
        defaultPath: `${safeName}.md`,
        filters: [{ name: 'Markdown 文件', extensions: ['md'] }]
      });
      if (res.canceled || !res.filePath) return { ok: false };
      writeFileSync(res.filePath, opts.content, 'utf8');
      return { ok: true, filePath: res.filePath };
    }
  );

  // --- Project Rules, Memory & Customizations IPC ---
  ipcMain.handle('project:context', () => loadProjectContext(getConfig().workspaceDir).snapshot);
  ipcMain.handle('project:saveMemory', (_event, content: string) =>
    saveProjectMemory(getConfig().workspaceDir, content, 'replace')
  );
  ipcMain.handle('project:appendMemory', (_event, snippet: string) =>
    saveProjectMemory(getConfig().workspaceDir, snippet, 'append')
  );
  ipcMain.handle('project:saveMemoryAtPath', (_event, projectPath: string, content: string) =>
    saveProjectMemory(projectPath, content, 'replace')
  );

  ipcMain.handle(
    'project:inspectCustomizations',
    (_event, projectPath: string): ProjectCustomizationSummary => {
      const toTok = (chars: number) => Math.max(1, Math.round(chars / 3.2));
      const projCtx = loadProjectContext(projectPath);
      const rules: ProjectCustomizationItem[] = [];
      const memory: ProjectCustomizationItem[] = [];

      for (const r of projCtx.snapshot.rules) {
        const fullPath = path.join(projectPath, r.relPath);
        const item: ProjectCustomizationItem = {
          id: `${r.kind}:${r.relPath}`,
          name: r.name,
          tokens: toTok(r.size),
          detail: r.relPath,
          filePath: fullPath,
          scope: 'project'
        };
        if (r.kind === 'memory') memory.push(item);
        else rules.push(item);
      }

      const pluginBundle = getPluginManager().getActiveBundle();
      for (const pr of pluginBundle.rules) {
        rules.push({
          id: `plugin-rule:${pr.pluginName}:${pr.name}`,
          name: pr.name,
          tokens: toTok(pr.content.length),
          detail: `插件规则 · ${pr.pluginName}`,
          scope: 'plugin',
          pluginName: pr.pluginName
        });
      }

      const skillsSnap = discoverSkillsAndCommands(projectPath);
      const skills: ProjectCustomizationItem[] = skillsSnap.skills.map((s) => ({
        id: s.id,
        name: s.name,
        tokens: toTok(s.name.length + s.description.length + 18),
        detail: s.description,
        filePath: s.filePath,
        scope: s.pluginName ? 'plugin' : s.scope,
        pluginName: s.pluginName
      }));

      const mcpToolsList = mcpManager.getTools();
      const mcpTools: ProjectCustomizationItem[] = mcpToolsList.map((t) => ({
        id: `mcp:${t.name}`,
        name: t.name,
        tokens: toTok(JSON.stringify({ name: t.name, desc: t.description, schema: t.inputSchema }).length),
        detail: t.description || 'MCP 工具',
        scope: 'global'
      }));

      const sum = (arr: ProjectCustomizationItem[]) => arr.reduce((a, b) => a + b.tokens, 0);
      const totalTokens = sum(rules) + sum(memory) + sum(skills) + sum(mcpTools);
      return {
        projectPath,
        budgetTokens: 20_000,
        totalTokens,
        rules,
        memory,
        skills,
        mcpTools,
        memoryContent: projCtx.snapshot.memoryContent,
        memoryPath: projCtx.snapshot.memoryPath
      };
    }
  );

  // --- OS Notifications IPC ---
  ipcMain.handle(
    'notify:show',
    (_event, opts: { title: string; body: string; conversationId?: string | null }) => {
      const cur = getConfig();
      const win = getMainWindow();
      if (!cur.notifications.enabled) return { ok: false };
      const onlyUnfocused = cur.notifications.onlyWhenUnfocused !== false;
      if (onlyUnfocused && win && win.isFocused()) return { ok: false };
      if (Notification.isSupported()) {
        const iconPath = resolveAppIconPath();
        const n = new Notification({
          title: opts.title,
          body: opts.body,
          icon: iconPath,
          silent: true
        });
        n.on('click', () => {
          const targetWin = getMainWindow();
          if (targetWin) {
            if (targetWin.isMinimized()) targetWin.restore();
            targetWin.show();
            targetWin.focus();
            if (opts.conversationId) {
              targetWin.webContents.send('agent:event', {
                type: 'focus_conversation',
                conversationId: opts.conversationId
              });
            }
          }
        });
        n.show();
        return { ok: true };
      }
      return { ok: false };
    }
  );
}
