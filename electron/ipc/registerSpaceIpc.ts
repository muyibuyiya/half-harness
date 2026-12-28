import { ipcMain } from 'electron';
import type { SpaceHub } from '../core/spaceHub';
import type { PaneDescriptor, SpaceDeliverableStatus } from '../core/types';

export interface SpaceIpcDeps {
  getSpaceHub: () => SpaceHub;
}

export function registerSpaceIpc(deps: SpaceIpcDeps): void {
  const { getSpaceHub } = deps;

  ipcMain.handle('space:getSnapshot', (_event, spaceId: string) => {
    return getSpaceHub().getSnapshot(spaceId);
  });

  ipcMain.handle(
    'space:syncPanes',
    (
      _event,
      opts: {
        spaceId: string;
        title: string;
        workspaceDir: string;
        panes: Array<
          Pick<PaneDescriptor, 'id' | 'handle' | 'title' | 'protocol' | 'model' | 'role'> & {
            running?: boolean;
          }
        >;
      }
    ) => {
      return getSpaceHub().syncPanes(opts.spaceId, opts.title, opts.workspaceDir, opts.panes);
    }
  );

  ipcMain.handle(
    'space:postUserMessage',
    (_event, opts: { spaceId: string; text: string; replyToSeq?: number }) => {
      return getSpaceHub().postMessage(opts.spaceId, {
        senderHandle: 'user',
        senderName: '你',
        senderKind: 'user',
        text: opts.text,
        replyToSeq: opts.replyToSeq
      }).snapshot;
    }
  );

  ipcMain.handle('space:setPaused', (_event, opts: { spaceId: string; paused: boolean }) => {
    return getSpaceHub().setPaused(opts.spaceId, opts.paused);
  });

  ipcMain.handle('space:resetRelay', (_event, spaceId: string) => {
    return getSpaceHub().resetRelay(spaceId);
  });

  ipcMain.handle('space:setMaxRelayHops', (_event, opts: { spaceId: string; hops: number }) => {
    return getSpaceHub().setMaxRelayHops(opts.spaceId, opts.hops);
  });

  ipcMain.handle(
    'space:publishDeliverable',
    (
      _event,
      opts: {
        spaceId: string;
        authorHandle: string;
        title: string;
        summary: string;
        reviewerHandle?: string;
      }
    ) => {
      return getSpaceHub().publishDeliverable(opts.spaceId, opts).snapshot;
    }
  );

  ipcMain.handle(
    'space:updateDeliverableStatus',
    (
      _event,
      opts: {
        spaceId: string;
        deliverableId: string;
        status: SpaceDeliverableStatus;
        reviewerHandle?: string;
      }
    ) => {
      return getSpaceHub().updateDeliverableStatus(
        opts.spaceId,
        opts.deliverableId,
        opts.status,
        opts.reviewerHandle
      );
    }
  );

  ipcMain.handle('space:startMcpServer', (_event, spaceId: string) => {
    return getSpaceHub().startMcpServer(spaceId);
  });

  ipcMain.handle('space:stopMcpServer', async () => {
    await getSpaceHub().stopMcpServer();
    return { ok: true };
  });

  ipcMain.handle('space:removeMember', (_event, opts: { spaceId: string; handle: string }) => {
    return getSpaceHub().removeMember(opts.spaceId, opts.handle);
  });

  ipcMain.handle('space:clearMessages', (_event, spaceId: string) => {
    return getSpaceHub().clearMessages(spaceId);
  });
}
