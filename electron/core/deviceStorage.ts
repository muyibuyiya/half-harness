import { existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import type {
  StorageCategoryStats,
  StorageCleanAction,
  StorageStatsSnapshot,
  WorkspaceStoreData
} from './types';

function dirStats(targetPath: string, maxDepth = 5): { bytes: number; files: number } {
  if (!existsSync(targetPath)) return { bytes: 0, files: 0 };
  let bytes = 0;
  let files = 0;
  const walk = (p: string, depth: number) => {
    let st;
    try {
      st = statSync(p);
    } catch {
      return;
    }
    if (st.isFile()) {
      bytes += st.size;
      files += 1;
      return;
    }
    if (!st.isDirectory() || depth > maxDepth) return;
    let entries: string[];
    try {
      entries = readdirSync(p);
    } catch {
      return;
    }
    for (const name of entries) {
      walk(path.join(p, name), depth + 1);
    }
  };
  walk(targetPath, 0);
  return { bytes, files };
}

export function scanDeviceStorage(
  userDataDir: string,
  storeData: WorkspaceStoreData
): StorageStatsSnapshot {
  const convDir = path.join(userDataDir, 'conversations');
  const attachDir = path.join(userDataDir, 'attachments');
  const ckptDir = path.join(userDataDir, 'checkpoints');
  const worktreesMeta = path.join(userDataDir, 'worktrees.json');

  const convSt = dirStats(convDir);
  const indexFile = path.join(userDataDir, 'sessions-index.json');
  if (existsSync(indexFile)) {
    try {
      convSt.bytes += statSync(indexFile).size;
    } catch {
      // ignore
    }
  }

  const attachSt = dirStats(attachDir);
  const ckptSt = dirStats(ckptDir);

  let worktreeBytes = 0;
  let activeWorktrees = 0;
  if (existsSync(worktreesMeta)) {
    try {
      const parsed = JSON.parse(readFileSync(worktreesMeta, 'utf8')) as Array<{
        path?: string;
        status?: string;
      }>;
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item.path && existsSync(item.path)) {
            activeWorktrees += 1;
            worktreeBytes += dirStats(item.path, 4).bytes;
          }
        }
      }
    } catch {
      // ignore
    }
  }

  // Remaining Electron cache, usage logs, model catalog, config, etc.
  const trackedNames = new Set([
    'conversations',
    'attachments',
    'checkpoints',
    'sessions-index.json',
    'worktrees.json'
  ]);
  let otherBytes = 0;
  let otherFiles = 0;
  try {
    for (const entry of readdirSync(userDataDir)) {
      if (trackedNames.has(entry)) continue;
      const st = dirStats(path.join(userDataDir, entry), 3);
      otherBytes += st.bytes;
      otherFiles += st.files;
    }
  } catch {
    // ignore
  }

  const categories: StorageCategoryStats[] = [
    {
      id: 'conversations',
      label: '对话记录',
      bytes: convSt.bytes,
      count: storeData.conversations.length,
      color: '#3b82f6',
      path: convDir
    },
    {
      id: 'attachments',
      label: '图片与附件',
      bytes: attachSt.bytes,
      count: attachSt.files,
      color: '#8b5cf6',
      path: attachDir
    },
    {
      id: 'checkpoints',
      label: '检查点快照',
      bytes: ckptSt.bytes,
      count: ckptSt.files,
      color: '#f59e0b',
      path: ckptDir
    },
    {
      id: 'worktrees',
      label: '隔离工作树',
      bytes: worktreeBytes,
      count: activeWorktrees,
      color: '#10b981',
      path: userDataDir
    },
    {
      id: 'cache',
      label: '缓存与其他数据',
      bytes: otherBytes,
      count: otherFiles,
      color: '#64748b',
      path: userDataDir
    }
  ];

  const totalBytes = categories.reduce((sum, c) => sum + c.bytes, 0);
  const archivedConversations = storeData.conversations.filter((c) => c.archived).length;

  return {
    userDataDir,
    totalBytes,
    categories,
    totalConversations: storeData.conversations.length,
    archivedConversations,
    activeWorktrees,
    checkpointCount: ckptSt.files,
    scannedAt: Date.now()
  };
}

export function cleanDeviceStorage(
  userDataDir: string,
  action: StorageCleanAction,
  callbacks: {
    deleteArchivedConversations: () => number;
    clearCheckpoints: () => void;
  }
): { ok: boolean; freedBytes: number; message: string } {
  if (action === 'clean_archived_conversations') {
    const before = dirStats(path.join(userDataDir, 'conversations')).bytes;
    const removed = callbacks.deleteArchivedConversations();
    const after = dirStats(path.join(userDataDir, 'conversations')).bytes;
    return {
      ok: true,
      freedBytes: Math.max(0, before - after),
      message: removed > 0 ? `已清理 ${removed} 个已归档对话` : '没有可清理的已归档对话'
    };
  }

  if (action === 'clean_checkpoints') {
    const ckptDir = path.join(userDataDir, 'checkpoints');
    const before = dirStats(ckptDir).bytes;
    callbacks.clearCheckpoints();
    try {
      if (existsSync(ckptDir)) rmSync(ckptDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
    return {
      ok: true,
      freedBytes: before,
      message: '已清理本地检查点快照缓存'
    };
  }

  if (action === 'clean_cache') {
    const cacheDirs = ['Cache', 'Code Cache', 'GPUCache', 'DawnCache', 'DawnWebGPUCache', 'logs'];
    let freed = 0;
    for (const dirName of cacheDirs) {
      const target = path.join(userDataDir, dirName);
      if (!existsSync(target)) continue;
      const st = dirStats(target, 3);
      try {
        rmSync(target, { recursive: true, force: true });
        freed += st.bytes;
      } catch {
        // some active browser cache files may be locked on Windows
      }
    }
    return {
      ok: true,
      freedBytes: freed,
      message: '已清理应用缓存与日志目录'
    };
  }

  return { ok: false, freedBytes: 0, message: '未知的清理操作' };
}
