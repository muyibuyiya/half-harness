import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import { mkdirSync, writeFileSync } from 'node:fs';
import { cleanDeviceStorage, scanDeviceStorage, scanProjectStorage } from '../core/deviceStorage';
import { installPwshViaWinget, resolveWindowsShellInfo, setWindowsShellPreference } from '../core/platform';
import { ModelVerifyStore, runModelVerification } from '../core/modelVerify';
import type { BackgroundProcessManager } from '../core/processManager';
import type { SnapshotStore } from '../core/snapshots';
import type { WorkspaceStore } from '../core/store';
import type { TerminalManager } from '../core/terminal';
import type {
  HarnessConfig,
  ModelVerifyBaseline,
  ModelVerifyOptions,
  StorageCleanAction
} from '../core/types';
import type { UsageStore } from '../core/usageStore';

export interface RuntimeIpcDeps {
  getConfig: () => HarnessConfig;
  getWorkspaceStore: () => WorkspaceStore;
  terminalDirectory: (id:string,key:string)=>string;
  getMainWindow: () => BrowserWindow | null;
  terminalManager: TerminalManager;
  processManager: BackgroundProcessManager;
  snapshotStore: SnapshotStore;
  getUsageStore: () => UsageStore;
}

/**
 * Registers Terminal, Background Process, Usage History, and Checkpoint Snapshot IPC handlers.
 */
export function registerRuntimeIpc(deps: RuntimeIpcDeps): void {
  const {
    getConfig,
    getWorkspaceStore,
    getMainWindow,
    terminalManager,
    processManager,
    snapshotStore,
    getUsageStore
  } = deps;
  let verifyStore: ModelVerifyStore | null = null;
  const getVerifyStore = () => {
    if (!verifyStore) verifyStore = new ModelVerifyStore(app.getPath('userData'));
    return verifyStore;
  };
  let activeVerifyAbort: AbortController | null = null;

  // --- Built-in Terminal IPC ---
  ipcMain.handle('terminal:ensure', () => {
    const cfg = getConfig();
    const dir = cfg.workspaceDir || cfg.defaultScratchDir;
    if (dir) mkdirSync(dir, { recursive: true });
    terminalManager.ensureStarted(dir);
    return terminalManager.getStatus();
  });

  ipcMain.handle('terminal:write', (_event, command: string) => {
    terminalManager.write(command);
    return { ok: true };
  });

  ipcMain.handle('terminal:writeRaw', (_event, data: string) => {
    terminalManager.writeRaw(data);
    return { ok: true };
  });

  ipcMain.handle('terminal:resize', (_event, cols: number, rows: number) => {
    terminalManager.resize(cols, rows);
    return { ok: true };
  });

  ipcMain.handle('terminal:interrupt', () => {
    terminalManager.interrupt();
    return terminalManager.getStatus();
  });

  ipcMain.handle('terminal:restart', (_event,target?:{id:string;key:string}) => {
    const cfg = getConfig();
    const dir = target ? deps.terminalDirectory(target.id,target.key) : cfg.workspaceDir || cfg.defaultScratchDir;
    if (dir) mkdirSync(dir, { recursive: true });
    terminalManager.start(dir);
    return terminalManager.getStatus();
  });

  ipcMain.handle('terminal:status', () => terminalManager.getStatus());

  // --- Windows Shell (pwsh / PowerShell 5.1) IPC ---
  ipcMain.handle('system:getShellStatus', () => {
    const cfg = getConfig();
    setWindowsShellPreference(cfg.windowsShellPreference);
    return resolveWindowsShellInfo(cfg.windowsShellPreference ?? 'auto');
  });

  ipcMain.handle('system:installPwsh', async () => {
    const cfg = getConfig();
    setWindowsShellPreference(cfg.windowsShellPreference);
    return installPwshViaWinget((line) => {
      const win = getMainWindow();
      if (win && !win.isDestroyed()) {
        win.webContents.send('shell:installLog', line);
      }
    });
  });

  // --- Background Processes IPC ---
  ipcMain.handle('process:list', () => processManager.list());

  ipcMain.handle('process:readOutput', (_event, id: string, tailChars?: number) =>
    processManager.readOutput(id, tailChars)
  );

  ipcMain.handle('process:stop', (_event, id: string) => processManager.stop(id));

  // --- Usage History IPC ---
  ipcMain.handle('usage:list', () => getUsageStore().list());

  ipcMain.handle('usage:clear', () => getUsageStore().clear());

  ipcMain.handle('usage:exportCsv', async () => {
    const win = getMainWindow();
    if (!win) return { ok: false };
    const csv = getUsageStore().exportCsv();
    const res = await dialog.showSaveDialog(win, {
      title: '导出用量历史 CSV',
      defaultPath: `half-harness-usage-${new Date().toISOString().slice(0, 10)}.csv`,
      filters: [{ name: 'CSV 文件', extensions: ['csv'] }]
    });
    if (res.canceled || !res.filePath) return { ok: false };
    writeFileSync(res.filePath, `\uFEFF${csv}`, 'utf8');
    return { ok: true, filePath: res.filePath };
  });

  // --- Checkpoint & Snapshot IPC ---
  const emitSnapshots = () => {
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('agent:event', {
        type: 'snapshots_updated',
        snapshots: snapshotStore.list()
      });
    }
  };

  ipcMain.handle('snapshots:list', () => snapshotStore.list());

  ipcMain.handle('snapshots:undo', (_event, snapshotId?: string) => {
    const res = snapshotStore.undo(snapshotId);
    emitSnapshots();
    return res;
  });

  ipcMain.handle('snapshots:previewTurnRevert', (_event, turnMessageIds: string[]) =>
    snapshotStore.previewTurnRevert(turnMessageIds)
  );

  ipcMain.handle('snapshots:undoByTurns', (_event, turnMessageIds: string[], revision: string) => {
    if (!revision) return { ok: false, count: 0, message: '请先预览文件改动。' };
    const res = snapshotStore.undoByTurnMessages(turnMessageIds, revision);
    emitSnapshots();
    return res;
  });

  // --- Device Storage IPC ---
  ipcMain.handle('storage:scan', () =>
    scanDeviceStorage(app.getPath('userData'), getWorkspaceStore().getData())
  );

  ipcMain.handle('storage:scanProjects', () => {
    const cfg = getConfig();
    return scanProjectStorage(getWorkspaceStore().getData(), {
      defaultProjectsDir: cfg.defaultProjectsDir,
      defaultScratchDir: cfg.defaultScratchDir
    });
  });

  ipcMain.handle('storage:clean', (_event, action: StorageCleanAction) => {
    const store = getWorkspaceStore();
    const res = cleanDeviceStorage(app.getPath('userData'), action, {
      deleteArchivedConversations: () => {
        const archivedIds = store
          .getData()
          .conversations.filter((c) => c.archived)
          .map((c) => c.id);
        for (const id of archivedIds) {
          store.deleteConversation(id);
          snapshotStore.deleteConversationCheckpoints(id);
        }
        return archivedIds.length;
      },
      clearCheckpoints: () => {
        snapshotStore.clearAll();
        emitSnapshots();
      }
    });
    return {
      ...res,
      snapshot: scanDeviceStorage(app.getPath('userData'), store.getData())
    };
  });

  // --- Model Fingerprint & Capability Verification IPC ---
  ipcMain.handle('verify:bankInfo', () => getVerifyStore().getBankInfo());
  ipcMain.handle('verify:baselines', () => getVerifyStore().listBaselines());
  ipcMain.handle(
    'verify:saveBaseline',
    (_event, item: Omit<ModelVerifyBaseline, 'id' | 'createdAt'>) => getVerifyStore().saveBaseline(item)
  );
  ipcMain.handle('verify:deleteBaseline', (_event, id: string) => getVerifyStore().deleteBaseline(id));
  ipcMain.handle('verify:history', () => getVerifyStore().listHistory());
  ipcMain.handle('verify:clearHistory', () => {
    getVerifyStore().clearHistory();
    return { ok: true };
  });
  ipcMain.handle('verify:cancel', () => {
    activeVerifyAbort?.abort();
    activeVerifyAbort = null;
    return { ok: true };
  });
  ipcMain.handle('verify:run', async (_event, opts: ModelVerifyOptions) => {
    const cfg = getConfig();
    const ep = cfg.endpoints.find((e) => e.id === opts.endpointId);
    if (!ep) throw new Error('未找到指定的 API 提供商');
    if (ep.protocol === 'local-cli') throw new Error('本地 CLI 桥接暂不支持直接运行指纹验真');
    activeVerifyAbort?.abort();
    const controller = new AbortController();
    activeVerifyAbort = controller;
    try {
      return await runModelVerification(ep, opts, getVerifyStore(), controller.signal);
    } finally {
      if (activeVerifyAbort === controller) activeVerifyAbort = null;
    }
  });
}
