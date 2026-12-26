import { BrowserWindow, dialog, ipcMain } from 'electron';
import { mkdirSync, writeFileSync } from 'node:fs';
import type { BackgroundProcessManager } from '../core/processManager';
import type { SnapshotStore } from '../core/snapshots';
import type { TerminalManager } from '../core/terminal';
import type { HarnessConfig } from '../core/types';
import type { UsageStore } from '../core/usageStore';

export interface RuntimeIpcDeps {
  getConfig: () => HarnessConfig;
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
    getMainWindow,
    terminalManager,
    processManager,
    snapshotStore,
    getUsageStore
  } = deps;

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
}
