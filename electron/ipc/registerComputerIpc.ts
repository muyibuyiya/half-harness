import {
  desktopCapturer,
  globalShortcut,
  ipcMain,
  powerMonitor,
  screen,
  type BrowserWindow,
  type IpcMainInvokeEvent
} from 'electron';
import type { ComputerAction, SourceKind, ObservationTarget } from '../../shared/computer';
import { classifyActionRisk } from '../core/computerPolicy';
import { HalfSkyOverlayWindow } from '../core/halfskyOverlayWindow';
import { computerTasks, type ProposalResult } from '../core/computerTask';
import type { ComputerProposal } from '../../shared/computer';
import { inspectWindow } from '../core/windowsControls';
import { Observation } from '../core/observation';
import type { AssistantService } from '../core/assistantModels';
import type { HarnessConfig, WorkspaceStoreData } from '../core/types';

export function registerComputerIpc(deps: {
  enabled: boolean;
  window: () => BrowserWindow | null;
  config: () => HarnessConfig;
  store: () => WorkspaceStoreData;
  assistant: AssistantService;
}) {
  const desktop = (event: IpcMainInvokeEvent) =>
    deps.enabled &&
    event.sender === deps.window()?.webContents &&
    event.senderFrame === event.sender.mainFrame;
  ipcMain.handle('computer:available', desktop);
  if (!deps.enabled) return;

  let pointerUnchanged: (() => boolean) | undefined;
  const overlayWindow = new HalfSkyOverlayWindow();
  const session = new Observation({
    ...deps,
    inspect: inspectWindow,
    foreground: () => !!deps.window()?.isFocused() && (!pointerUnchanged || pointerUnchanged()),
    armStop: (pause, handingOff, movingCursor) => {
      const key = 'Control+Alt+Shift+X';
      const win = deps.window();
      const origin = screen.getCursorScreenPoint();
      if (!win || !globalShortcut.register(key, revoke)) return;
      const unchanged = () => {
        try {
          const pos = screen.getCursorScreenPoint();
          return pos.x === origin.x && pos.y === origin.y;
        } catch { return false; }
      };
      pointerUnchanged = unchanged;
      // Hover moves the OS pointer once. After handoff the native helper checks
      // real input timestamps until dispatch, so its own move won't cancel it.
      const monitor = setInterval(() => { if (!movingCursor() && !unchanged()) pause(); }, 20);
      const mouse = (_: Electron.Event, input: Electron.InputEvent) => {
        if (['mouseDown','mouseWheel','gestureScrollBegin','touchStart'].includes(input.type)) pause();
      };
      win.webContents.on('input-event', mouse);
      // Native code verifies HH -> exact retained HWND during this one dispatch.
      // All other blur events, including the countdown, revoke immediately.
      const blur = () => { if (!handingOff()) revoke(); };
      win.once('blur', blur);
      const takeover = (_: Electron.Event, input: Electron.Input) => {
        if (input.type === 'keyDown') pause();
      };
      win.webContents.on('before-input-event', takeover);
      return () => {
        clearInterval(monitor);
        pointerUnchanged = undefined;
        win.removeListener('blur', blur);
        if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
          win.webContents.removeListener('before-input-event', takeover);
          win.webContents.removeListener('input-event', mouse);
        }
        globalShortcut.unregister(key);
      };
    },
    sources: (kind, size) =>
      desktopCapturer.getSources({
        types: [kind],
        thumbnailSize: { width: size, height: size },
        fetchWindowIcons: false
      }),
    stopped: (id) => {
      overlayWindow.hide();
      const win = deps.window();
      if (win && !win.isDestroyed() && !win.webContents.isDestroyed())
        win.webContents.send('computer:stopped', id);
    }
  });
  let proposal: ComputerProposal | undefined;
  let bound: string | undefined;
  let outcome: ProposalResult = 'cancelled';
  computerTasks.host = {
    present(request) {
      const win = deps.window();
      if (!win?.isFocused() || deps.store().activeConversationId !== request.cid) return false;
      proposal = request;
      outcome = 'cancelled';
      win.webContents.send('computer:proposal', request);
      return true;
    },
    dismiss(id) {
      if (proposal?.id !== id) return;
      proposal = undefined;
      if (bound) session.stop(bound);
      bound = undefined;
      const win = deps.window();
      if (win && !win.isDestroyed() && !win.webContents.isDestroyed())
        win.webContents.send('computer:dismiss', id);
    }
  };
  ipcMain.on('computer:decline', (event, id: string) => {
    if (desktop(event)) computerTasks.finish(id, outcome);
  });
  const revoke = () => {
    overlayWindow.hide();
    session.stop();
    if (proposal) computerTasks.finish(proposal.id, outcome);
  };
  powerMonitor.on('lock-screen', revoke);
  powerMonitor.on('suspend', revoke);
  let owner: BrowserWindow | undefined;
  function foreground(event: IpcMainInvokeEvent) {
    return desktop(event) && deps.window()?.isFocused();
  }
  ipcMain.handle('computer:list', async (event, id: string, kind: SourceKind, target: ObservationTarget, proposalId?: string) => {
    if (!foreground(event)) return null;
    if (proposalId && (!proposal || proposal.id !== proposalId || target?.cid !== proposal.cid ||
        target.paneId !== proposal.paneId || kind !== 'window')) return null;
    if (proposalId) bound = id;
    else if (bound) return null;
    const win = deps.window()!;
    if (owner !== win) {
      owner = win;
      win.on('hide', revoke);
      win.on('minimize', revoke);
      win.on('closed', revoke);
      win.webContents.on('did-start-loading', revoke);
      win.webContents.on('render-process-gone', revoke);
    }
    try {
      return await session.list(id, kind, target);
    } catch {
      return null;
    }
  });
  ipcMain.handle('computer:preview', async (event, id: string, token: string) => {
    if (!foreground(event)) return null;
    try {
      return await session.preview(id, token);
    } catch {
      return null;
    }
  });
  ipcMain.handle('computer:describe', async (event, id: string, locale: string) => {
    if (!foreground(event)) return '';
    try {
      return await session.describe(id, locale);
    } catch {
      return '';
    }
  });
  ipcMain.handle('computer:controls', async (event, id: string) => {
    if (!foreground(event)) return null;
    try {
      return await session.controls(id);
    } catch {
      return null;
    }
  });
  ipcMain.handle('computer:suggest', async (event, id: string, goal: string) => {
    if (!foreground(event)) return null;
    try {
      return await session.suggest(id, goal);
    } catch {
      return null;
    }
  });
  ipcMain.handle('computer:next', async (event, id: string, round: number) => {
    if (!foreground(event)) return null;
    return session.next(id, round).catch(() => null);
  });
  ipcMain.handle('computer:ocr', async (event, id: string, locale: string) => {
    if (!foreground(event)) return [];
    return session.ocr(id, locale).catch(() => []);
  });
  ipcMain.handle('computer:classify', (event, action: ComputerAction, label: string, text: string) => {
    if (!desktop(event)) return 'unclassified';
    return classifyActionRisk({ action, label, text });
  });
  ipcMain.handle('computer:instant', (event, id: string, goal: string) => {
    if (!foreground(event)) return null;
    return session.instantSuggest(id, goal);
  });
  ipcMain.on('computer:highlight', (event, id: string, targetX?: number, targetY?: number, label?: string) => {
    if (!desktop(event)) return;
    if (!id || (targetX === undefined && targetY === undefined && !label)) {
      overlayWindow.hide();
      return;
    }
    const phys = session.activeWindowBounds(id);
    if (!phys) {
      overlayWindow.hide();
      return;
    }
    const dip = process.platform === 'win32'
      ? screen.screenToDipRect(deps.window(), phys)
      : phys;
    overlayWindow.show({ windowBounds: dip, targetX, targetY, label });
  });
  ipcMain.handle('computer:execute', async (event, id: string, index: number, text: string, round?: number, count?: number) => {
    if (!foreground(event)) return 'blocked';
    const taskId = bound === id ? proposal?.id : undefined;
    const settle = taskId ? computerTasks.reserve(taskId, count ?? 1) : undefined;
    if (taskId && !settle) return 'blocked';
    let status: ProposalResult = 'uncertain';
    try {
      const result = await session.execute(id, index, text, round, count);
      status = result === 'paused' ? 'cancelled' : result === 'shortcut' ? 'blocked' : result;
      return result;
    } catch {
      return 'uncertain';
    } finally {
      settle?.(status);
      if (taskId && proposal?.id === taskId && bound === id) outcome = status;
    }
  });
  ipcMain.on('computer:stop', (event, id: string) => {
    if (desktop(event)) session.stop(id);
  });
}
