import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FileSnapshotItem } from './types';

interface StoredSnapshot extends FileSnapshotItem {
  blobHash?: string;
  /** Legacy inline fallback if no persistence dir is configured */
  previousContent?: string;
}

interface NonGitFileEntry {
  sha1: string;
  size: number;
}

interface TurnCheckpointRecord {
  id: string;
  conversationId?: string | null;
  turnMessageId: string;
  paneHandle: string;
  workspaceDir: string;
  kind: 'git-tree' | 'fs-manifest';
  gitTreeHash?: string;
  manifest?: Record<string, NonGitFileEntry>;
  createdAt: number;
}

interface PersistedSnapshotState {
  version: 2;
  snapshots: StoredSnapshot[];
  checkpoints: TurnCheckpointRecord[];
}

export interface RevertFileChange {
  relPath: string;
  status: 'modified' | 'added' | 'deleted';
}

export interface TurnRevertPreview {
  hasCheckpoint: boolean;
  files: RevertFileChange[];
}

const IGNORE_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'dist-electron',
  '.next',
  'build',
  'release',
  'out',
  'target',
  '.venv',
  '__pycache__',
  '.cache'
]);

const MAX_MANIFEST_FILES = 1500;
const MAX_BLOB_FILE_BYTES = 2 * 1024 * 1024; // 2 MB

function sha1Buf(buf: Buffer): string {
  return crypto.createHash('sha1').update(buf).digest('hex');
}

function cleanGitEnv(extra?: Record<string, string>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, ...extra };
  delete env.ELECTRON_RUN_AS_NODE;
  return env;
}

function runGitSync(cwd: string, args: string[], envExtra?: Record<string, string>): string {
  return execFileSync('git', args, {
    cwd,
    env: cleanGitEnv(envExtra),
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024,
    timeout: 12_000,
    stdio: ['ignore', 'pipe', 'pipe']
  });
}

function isGitRepo(dir: string): boolean {
  if (!dir || !existsSync(dir)) return false;
  try {
    const out = runGitSync(dir, ['rev-parse', '--is-inside-work-tree']).trim();
    return out === 'true';
  } catch {
    return false;
  }
}

function getGitTopLevel(dir: string): string | null {
  try {
    const out = runGitSync(dir, ['rev-parse', '--show-toplevel']).trim();
    return out ? path.resolve(out) : null;
  } catch {
    return null;
  }
}

/**
 * Persistent Checkpoint & Pre-Edit Snapshot Store.
 *
 * - Persists both per-file snapshots (`write_file`/`edit_file`) and full turn-level
 *   workspace checkpoints to disk (`<baseDir>/checkpoints-v2.json` + content-addressed `blobs/`).
 * - For Git workspaces, uses an isolated `GIT_INDEX_FILE` + `git write-tree` shadow tree
 *   so every file edit, creation, deletion, shell `run_command`, or local CLI change can be
 *   reverted cleanly across restarts without ever touching the user's `git log`, `git stash`,
 *   or staging index.
 * - For non-Git workspaces, stores a deduplicated SHA-1 content-addressed manifest snapshot.
 */
export class SnapshotStore {
  private stack: StoredSnapshot[] = [];
  private checkpoints: TurnCheckpointRecord[] = [];
  private maxSnapshots = 120;
  private maxCheckpoints = 60;
  private baseDir: string | null = null;

  constructor(baseDir?: string) {
    if (baseDir) {
      this.configureStorage(baseDir);
    }
  }

  configureStorage(baseDir: string): void {
    this.baseDir = baseDir;
    mkdirSync(this.blobsDir(), { recursive: true });
    this.loadFromDisk();
  }

  private stateFile(): string {
    return path.join(this.baseDir!, 'checkpoints-v2.json');
  }

  private blobsDir(): string {
    return path.join(this.baseDir!, 'blobs');
  }

  private writeBlob(buf: Buffer): string {
    const hash = sha1Buf(buf);
    if (this.baseDir) {
      const target = path.join(this.blobsDir(), hash);
      if (!existsSync(target)) {
        try {
          mkdirSync(this.blobsDir(), { recursive: true });
          writeFileSync(target, buf);
        } catch {
          // ignore blob write errors
        }
      }
    }
    return hash;
  }

  private readBlob(hash: string): Buffer | null {
    if (!this.baseDir || !hash) return null;
    const target = path.join(this.blobsDir(), hash);
    if (!existsSync(target)) return null;
    try {
      return readFileSync(target);
    } catch {
      return null;
    }
  }

  private loadFromDisk(): void {
    if (!this.baseDir) return;
    const file = this.stateFile();
    if (!existsSync(file)) return;
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8')) as Partial<PersistedSnapshotState>;
      if (Array.isArray(parsed.snapshots)) {
        this.stack = parsed.snapshots.slice(-this.maxSnapshots);
      }
      if (Array.isArray(parsed.checkpoints)) {
        this.checkpoints = parsed.checkpoints.slice(-this.maxCheckpoints);
      }
    } catch {
      // ignore corrupted state file
    }
  }

  private persist(): void {
    if (!this.baseDir) return;
    try {
      mkdirSync(this.baseDir, { recursive: true });
      const data: PersistedSnapshotState = {
        version: 2,
        snapshots: this.stack.slice(-this.maxSnapshots),
        checkpoints: this.checkpoints.slice(-this.maxCheckpoints)
      };
      const tmp = `${this.stateFile()}.tmp`;
      writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
      writeFileSync(this.stateFile(), readFileSync(tmp));
      try {
        unlinkSync(tmp);
      } catch {
        // ignore
      }
    } catch {
      // ignore persistence errors
    }
  }

  /**
   * Captures a persistent workspace checkpoint before an agent turn runs, covering
   * `write_file`, `edit_file`, `run_command`, and local CLI edits.
   */
  captureTurnCheckpoint(opts: {
    workspaceDir: string;
    conversationId?: string | null;
    turnMessageId: string;
    paneHandle: string;
  }): boolean {
    const { workspaceDir, conversationId, turnMessageId, paneHandle } = opts;
    if (!workspaceDir || !existsSync(workspaceDir) || !turnMessageId) return false;

    // Avoid duplicate checkpoint for the same turn
    if (this.checkpoints.some((c) => c.turnMessageId === turnMessageId)) {
      return true;
    }

    const resolvedDir = path.resolve(workspaceDir);

    // Strategy 1: Git shadow tree via temporary GIT_INDEX_FILE (zero repo pollution!)
    if (isGitRepo(resolvedDir)) {
      const repoRoot = getGitTopLevel(resolvedDir) ?? resolvedDir;
      const tmpIndex = path.join(
        os.tmpdir(),
        `hh-idx-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      );
      try {
        runGitSync(repoRoot, ['add', '-A'], { GIT_INDEX_FILE: tmpIndex });
        const treeHash = runGitSync(repoRoot, ['write-tree'], {
          GIT_INDEX_FILE: tmpIndex
        }).trim();
        if (/^[0-9a-f]{40}$/i.test(treeHash)) {
          this.checkpoints.push({
            id: `ckpt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            conversationId: conversationId ?? null,
            turnMessageId,
            paneHandle,
            workspaceDir: repoRoot,
            kind: 'git-tree',
            gitTreeHash: treeHash,
            createdAt: Date.now()
          });
          if (this.checkpoints.length > this.maxCheckpoints) {
            this.checkpoints.shift();
          }
          this.persist();
          return true;
        }
      } catch {
        // Fall through to filesystem manifest strategy
      } finally {
        try {
          if (existsSync(tmpIndex)) unlinkSync(tmpIndex);
        } catch {
          // ignore
        }
      }
    }

    // Strategy 2: Deduplicated SHA-1 content-addressed filesystem manifest for non-Git folders
    try {
      const manifest = this.scanAndStoreManifest(resolvedDir);
      this.checkpoints.push({
        id: `ckpt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        conversationId: conversationId ?? null,
        turnMessageId,
        paneHandle,
        workspaceDir: resolvedDir,
        kind: 'fs-manifest',
        manifest,
        createdAt: Date.now()
      });
      if (this.checkpoints.length > this.maxCheckpoints) {
        this.checkpoints.shift();
      }
      this.persist();
      return true;
    } catch {
      return false;
    }
  }

  private scanAndStoreManifest(rootDir: string, storeBlobs = true): Record<string, NonGitFileEntry> {
    const manifest: Record<string, NonGitFileEntry> = {};
    let count = 0;

    const walk = (dir: string) => {
      if (count >= MAX_MANIFEST_FILES) return;
      let entries;
      try {
        entries = readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        if (count >= MAX_MANIFEST_FILES) break;
        if (entry.isSymbolicLink()) continue;
        if (entry.isDirectory()) {
          if (!IGNORE_DIRS.has(entry.name)) {
            walk(path.join(dir, entry.name));
          }
        } else if (entry.isFile()) {
          const full = path.join(dir, entry.name);
          try {
            const st = statSync(full);
            if (st.size > MAX_BLOB_FILE_BYTES) continue;
            const buf = readFileSync(full);
            const hash = storeBlobs ? this.writeBlob(buf) : sha1Buf(buf);
            const rel = path.relative(rootDir, full).replace(/\\/g, '/');
            manifest[rel] = { sha1: hash, size: st.size };
            count++;
          } catch {
            // ignore unreadable file
          }
        }
      }
    };

    walk(rootDir);
    return manifest;
  }

  recordBeforeWrite(
    workspaceDir: string,
    fullPath: string,
    paneHandle: string,
    turnMessageId?: string
  ): FileSnapshotItem {
    const existedBefore = existsSync(fullPath);
    let blobHash: string | undefined;
    let previousContent: string | undefined;

    if (existedBefore) {
      try {
        const buf = readFileSync(fullPath);
        if (this.baseDir) {
          blobHash = this.writeBlob(buf);
        } else {
          previousContent = buf.toString('utf8');
        }
      } catch {
        previousContent = '';
      }
    }

    const relPath = workspaceDir
      ? path.relative(workspaceDir, fullPath).replace(/\\/g, '/')
      : fullPath;

    const item: StoredSnapshot = {
      id: `snap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      filePath: fullPath,
      relPath,
      existedBefore,
      blobHash,
      previousContent,
      paneHandle,
      turnMessageId,
      createdAt: Date.now()
    };

    this.stack.push(item);
    if (this.stack.length > this.maxSnapshots) {
      this.stack.shift();
    }
    this.persist();
    return this.toPublic(item);
  }

  list(): FileSnapshotItem[] {
    return this.stack.map((s) => this.toPublic(s)).reverse();
  }

  undo(snapshotId?: string): { ok: boolean; message: string; restored?: FileSnapshotItem } {
    if (this.stack.length === 0) {
      return { ok: false, message: '没有可回滚的文件修改快照。' };
    }

    let idx = this.stack.length - 1;
    if (snapshotId) {
      idx = this.stack.findIndex((s) => s.id === snapshotId);
      if (idx === -1) {
        return { ok: false, message: '未找到指定快照。' };
      }
    }

    const [snap] = this.stack.splice(idx, 1);
    const res = this.restoreSnapshot(snap);
    this.persist();
    return res;
  }

  /**
   * Computes exact file changes that will be reverted for a set of turn message IDs
   * (used by RevertDialog to show transparent, Antigravity-style preview).
   */
  previewTurnRevert(turnMessageIds: string[]): TurnRevertPreview {
    const idSet = new Set(turnMessageIds.filter(Boolean));
    if (idSet.size === 0) return { hasCheckpoint: false, files: [] };

    const matchingCkpts = this.checkpoints
      .filter((c) => idSet.has(c.turnMessageId))
      .sort((a, b) => a.createdAt - b.createdAt);

    const fileMap = new Map<string, RevertFileChange>();

    if (matchingCkpts.length > 0) {
      const earliest = matchingCkpts[0];
      const diffFiles = this.diffAgainstCheckpoint(earliest);
      for (const f of diffFiles) {
        fileMap.set(f.relPath, f);
      }
      return {
        hasCheckpoint: true,
        files: Array.from(fileMap.values()).sort((a, b) => a.relPath.localeCompare(b.relPath))
      };
    }

    // Fallback: inspect per-file pre-write snapshots
    const matchingSnaps = this.stack.filter(
      (s) => s.turnMessageId && idSet.has(s.turnMessageId)
    );
    for (const s of matchingSnaps) {
      if (!fileMap.has(s.relPath)) {
        fileMap.set(s.relPath, {
          relPath: s.relPath,
          status: s.existedBefore ? 'modified' : 'added'
        });
      }
    }
    return {
      hasCheckpoint: matchingSnaps.length > 0,
      files: Array.from(fileMap.values()).sort((a, b) => a.relPath.localeCompare(b.relPath))
    };
  }

  private diffAgainstCheckpoint(ckpt: TurnCheckpointRecord): RevertFileChange[] {
    if (!existsSync(ckpt.workspaceDir)) return [];

    if (ckpt.kind === 'git-tree' && ckpt.gitTreeHash) {
      const tmpIndex = path.join(
        os.tmpdir(),
        `hh-diff-idx-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      );
      try {
        runGitSync(ckpt.workspaceDir, ['add', '-A'], { GIT_INDEX_FILE: tmpIndex });
        // diff between saved tree (old) and current working tree staged in tmpIndex (new)
        const raw = runGitSync(
          ckpt.workspaceDir,
          ['diff', '--cached', '--name-status', ckpt.gitTreeHash],
          { GIT_INDEX_FILE: tmpIndex }
        );
        const results: RevertFileChange[] = [];
        for (const line of raw.split(/\r?\n/)) {
          if (!line.trim()) continue;
          const parts = line.split('\t');
          const code = parts[0]?.[0];
          const relPath = parts[parts.length - 1]?.replace(/\\/g, '/');
          if (!relPath) continue;
          if (code === 'A') results.push({ relPath, status: 'added' });
          else if (code === 'D') results.push({ relPath, status: 'deleted' });
          else results.push({ relPath, status: 'modified' });
        }
        return results;
      } catch {
        return [];
      } finally {
        try {
          if (existsSync(tmpIndex)) unlinkSync(tmpIndex);
        } catch {
          // ignore
        }
      }
    }

    if (ckpt.kind === 'fs-manifest' && ckpt.manifest) {
      const current = this.scanAndStoreManifest(ckpt.workspaceDir, false);
      const results: RevertFileChange[] = [];
      for (const [rel, curEntry] of Object.entries(current)) {
        const prev = ckpt.manifest[rel];
        if (!prev) {
          results.push({ relPath: rel, status: 'added' });
        } else if (prev.sha1 !== curEntry.sha1) {
          results.push({ relPath: rel, status: 'modified' });
        }
      }
      for (const rel of Object.keys(ckpt.manifest)) {
        if (!current[rel]) {
          results.push({ relPath: rel, status: 'deleted' });
        }
      }
      return results;
    }

    return [];
  }

  /**
   * Reverts workspace files to the state captured before the earliest reverted turn.
   * Covers write_file, edit_file, run_command, and local CLI edits, persisted across restarts.
   */
  undoByTurnMessages(turnMessageIds: string[]): { ok: boolean; count: number; message: string } {
    const idSet = new Set(turnMessageIds.filter(Boolean));
    if (idSet.size === 0) {
      return { ok: true, count: 0, message: '该轮及之后没有需要回滚的文件改动。' };
    }

    const matchingCkpts = this.checkpoints
      .filter((c) => idSet.has(c.turnMessageId))
      .sort((a, b) => a.createdAt - b.createdAt);

    // Prefer turn-level persistent workspace checkpoint if available
    if (matchingCkpts.length > 0) {
      const earliest = matchingCkpts[0];
      const restoreRes = this.restoreCheckpoint(earliest);

      // Clean up reverted checkpoints and per-file snapshots for those turns
      this.checkpoints = this.checkpoints.filter(
        (c) => !idSet.has(c.turnMessageId) && !(c.workspaceDir === earliest.workspaceDir && c.createdAt >= earliest.createdAt)
      );
      this.stack = this.stack.filter((s) => !(s.turnMessageId && idSet.has(s.turnMessageId)));
      this.persist();
      return restoreRes;
    }

    // Fallback: per-file snapshots in reverse chronological order
    const matchingIndices: number[] = [];
    for (let i = this.stack.length - 1; i >= 0; i--) {
      const tid = this.stack[i].turnMessageId;
      if (tid && idSet.has(tid)) {
        matchingIndices.push(i);
      }
    }
    if (matchingIndices.length === 0) {
      return { ok: true, count: 0, message: '该轮及之后没有需要回滚的文件改动。' };
    }

    let restoredCount = 0;
    for (const idx of matchingIndices) {
      const [snap] = this.stack.splice(idx, 1);
      const res = this.restoreSnapshot(snap);
      if (res.ok) restoredCount++;
    }
    this.persist();
    return {
      ok: true,
      count: restoredCount,
      message: `已撤回对话并还原 ${restoredCount} 处文件改动。`
    };
  }

  private restoreCheckpoint(
    ckpt: TurnCheckpointRecord
  ): { ok: boolean; count: number; message: string } {
    if (!existsSync(ckpt.workspaceDir)) {
      return { ok: false, count: 0, message: '目标工作区目录不存在，无法还原文件。' };
    }

    const diffFiles = this.diffAgainstCheckpoint(ckpt);
    if (diffFiles.length === 0) {
      return { ok: true, count: 0, message: '已撤回对话，该轮未产生需要还原的文件改动。' };
    }

    if (ckpt.kind === 'git-tree' && ckpt.gitTreeHash) {
      const tmpIndex = path.join(
        os.tmpdir(),
        `hh-restore-idx-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      );
      try {
        // 1. Delete files newly added after checkpoint
        let count = 0;
        for (const f of diffFiles) {
          if (f.status === 'added') {
            const full = path.join(ckpt.workspaceDir, f.relPath);
            try {
              if (existsSync(full)) {
                rmSync(full, { force: true });
                count++;
              }
            } catch {
              // ignore locked file
            }
          }
        }

        // 2. Restore modified & deleted files from shadow tree via temporary index
        const toCheckout = diffFiles
          .filter((f) => f.status === 'modified' || f.status === 'deleted')
          .map((f) => f.relPath);

        if (toCheckout.length > 0) {
          runGitSync(ckpt.workspaceDir, ['read-tree', ckpt.gitTreeHash], {
            GIT_INDEX_FILE: tmpIndex
          });
          // Checkout in chunks to avoid Windows command-line length limits
          const chunkSize = 80;
          for (let i = 0; i < toCheckout.length; i += chunkSize) {
            const chunk = toCheckout.slice(i, i + chunkSize);
            runGitSync(ckpt.workspaceDir, ['checkout-index', '-f', '--', ...chunk], {
              GIT_INDEX_FILE: tmpIndex
            });
            count += chunk.length;
          }
        }

        return {
          ok: true,
          count,
          message: `已撤回对话并还原 ${count} 个文件改动。`
        };
      } catch (err) {
        return {
          ok: false,
          count: 0,
          message: `还原文件检查点失败：${err instanceof Error ? err.message : String(err)}`
        };
      } finally {
        try {
          if (existsSync(tmpIndex)) unlinkSync(tmpIndex);
        } catch {
          // ignore
        }
      }
    }

    if (ckpt.kind === 'fs-manifest' && ckpt.manifest) {
      let count = 0;
      for (const f of diffFiles) {
        const full = path.join(ckpt.workspaceDir, f.relPath);
        if (f.status === 'added') {
          try {
            if (existsSync(full)) {
              rmSync(full, { force: true });
              count++;
            }
          } catch {
            // ignore
          }
        } else {
          const entry = ckpt.manifest[f.relPath];
          if (!entry) continue;
          const buf = this.readBlob(entry.sha1);
          if (buf !== null) {
            try {
              mkdirSync(path.dirname(full), { recursive: true });
              writeFileSync(full, buf);
              count++;
            } catch {
              // ignore
            }
          }
        }
      }
      return {
        ok: true,
        count,
        message: `已撤回对话并还原 ${count} 个文件改动。`
      };
    }

    return { ok: true, count: 0, message: '已撤回对话。' };
  }

  deleteConversationCheckpoints(conversationId: string): void {
    const before = this.checkpoints.length;
    this.checkpoints = this.checkpoints.filter((c) => c.conversationId !== conversationId);
    if (this.checkpoints.length !== before) {
      this.persist();
    }
  }

  private restoreSnapshot(
    snap: StoredSnapshot
  ): { ok: boolean; message: string; restored?: FileSnapshotItem } {
    try {
      if (snap.existedBefore) {
        mkdirSync(path.dirname(snap.filePath), { recursive: true });
        const blobBuf = snap.blobHash ? this.readBlob(snap.blobHash) : null;
        if (blobBuf !== null) {
          writeFileSync(snap.filePath, blobBuf);
        } else {
          writeFileSync(snap.filePath, snap.previousContent ?? '', 'utf8');
        }
        return {
          ok: true,
          message: `已将 ${snap.relPath} 回滚到修改前状态。`,
          restored: this.toPublic(snap)
        };
      } else {
        if (existsSync(snap.filePath)) {
          unlinkSync(snap.filePath);
        }
        return {
          ok: true,
          message: `已撤销新建文件 ${snap.relPath}。`,
          restored: this.toPublic(snap)
        };
      }
    } catch (err) {
      return {
        ok: false,
        message: `回滚失败: ${err instanceof Error ? err.message : String(err)}`
      };
    }
  }

  private toPublic(s: StoredSnapshot): FileSnapshotItem {
    return {
      id: s.id,
      filePath: s.filePath,
      relPath: s.relPath,
      existedBefore: s.existedBefore,
      paneHandle: s.paneHandle,
      turnMessageId: s.turnMessageId,
      createdAt: s.createdAt
    };
  }
}
