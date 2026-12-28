import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import {
  existsSync,
  lstatSync,
  realpathSync,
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
import type { FileSnapshotItem, TurnRevertPreview, RevertFileChange } from './types';

interface StoredSnapshot extends FileSnapshotItem {
  workspaceDir?: string;
  blocked?: string;
  blobHash?: string;
  /** Legacy inline fallback if no persistence dir is configured */
  previousContent?: string;
}

interface NonGitFileEntry {
  sha1?: string;
  mtimeMs: number;
  size: number;
}

interface TurnCheckpointRecord {
  id: string;
  conversationId?: string | null;
  turnMessageId: string;
  paneHandle: string;
  workspaceDir: string;
  // Missing on legacy records whose workspace boundaries cannot be verified.
  scoped?: boolean;
  blocked?: string;
  repoRoot?: string;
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

export type { TurnRevertPreview, RevertFileChange } from './types';

function revision(ids: string[], paths: string[]): string {
  const hash = crypto.createHash('sha256').update(JSON.stringify(ids));
  for (const file of paths) {
    const st = lstatSync(file, { throwIfNoEntry: false });
    hash.update(JSON.stringify([file, st?.size, st?.mtimeMs, st?.ctimeMs, st?.ino]));
  }
  return hash.digest('hex');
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

const MAX_BACKED_UP_FILES = 1500;
const MAX_BLOB_FILE_BYTES = 2 * 1024 * 1024; // 2 MB

const CONFLICT = '该目录有其他会话或分屏的操作，无法安全区分文件归属，已停止还原。';
const LEGACY = '旧版检查点缺少工作区范围或完整文件清单，已停用自动还原。';

function inside(root: string, file: string): boolean {
  const rel = path.relative(root, file);
  return !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep);
}

function overlaps(a: string, b: string): boolean {
  return inside(a, b) || inside(b, a);
}

// Reject moved roots and reparse points before any file mutation.
function checkPath(root: string, rel: string): string {
  const full = path.resolve(root, rel);
  if (!rel || full === root || !inside(root, full) || path.isAbsolute(rel)) {
    throw new Error('文件不在工作区内：' + rel);
  }
  let current = root;
  for (const segment of path.relative(root, full).split(path.sep)) {
    current = path.join(current, segment);
    const st = lstatSync(current, { throwIfNoEntry: false });
    if (!st) break;
    if (st.isSymbolicLink() || (current === full && (!st.isFile() || st.nlink > 1))) {
      throw new Error('不支持自动还原链接或目录：' + rel);
    }
  }
  return full;
}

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
  private activeTurns = new Map<string, string>();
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
    running?: boolean;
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

    let resolvedDir: string;
    try {
      resolvedDir = realpathSync.native(workspaceDir);
    } catch {
      return false;
    }
    // A whole-directory diff cannot attribute concurrent changes to individual agents.
    // Persist conflicts even when the other conversation is later removed or evicted.
    let blocked: string | undefined;
    for (const [id, dir] of this.activeTurns) {
      if (id !== turnMessageId && overlaps(dir, resolvedDir)) blocked = CONFLICT;
    }
    for (const prior of this.checkpoints) {
      if (!overlaps(prior.workspaceDir, resolvedDir)) continue;
      if (this.activeTurns.has(prior.turnMessageId) || prior.conversationId !== (conversationId ?? null) ||
          prior.paneHandle !== paneHandle || prior.workspaceDir !== resolvedDir) prior.blocked = CONFLICT;
    }
    for (const snap of this.stack) {
      const owner = this.checkpoints.find(c => c.turnMessageId === snap.turnMessageId);
      if (inside(resolvedDir, snap.filePath) && (!owner || owner.blocked)) snap.blocked = CONFLICT;
    }
    if (opts.running) this.activeTurns.set(turnMessageId, resolvedDir);

    // Strategy 1: Git shadow tree via temporary GIT_INDEX_FILE (zero repo pollution!)
    if (isGitRepo(resolvedDir)) {
      const repoRoot = getGitTopLevel(resolvedDir);
      const tmpIndex = path.join(
        os.tmpdir(),
        `hh-idx-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      );
      try {
        if (!repoRoot) throw new Error('无法定位仓库');
        runGitSync(resolvedDir, ['add', '-A', '--', '.'], { GIT_INDEX_FILE: tmpIndex });
        const treeHash = runGitSync(repoRoot, ['write-tree'], {
          GIT_INDEX_FILE: tmpIndex
        }).trim();
        if (/^[0-9a-f]{40}$/i.test(treeHash)) {
          this.checkpoints.push({
            id: `ckpt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            conversationId: conversationId ?? null,
            turnMessageId,
            paneHandle,
            workspaceDir: resolvedDir,
            repoRoot,
            scoped: true,
            blocked,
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
        scoped: true,
        blocked,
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
      this.persist();
      return false;
    }
  }

  finishTurn(turnMessageId: string): void {
    this.activeTurns.delete(turnMessageId);
  }

  private scanAndStoreManifest(
    rootDir: string, baseline?: Record<string, NonGitFileEntry>
  ): Record<string, NonGitFileEntry> {
    const manifest: Record<string, NonGitFileEntry> = Object.create(null);
    let count = 0;

    const walk = (dir: string) => {
      let entries;
      try {
        entries = readdirSync(dir, { withFileTypes: true });
      } catch (error) {
        throw new Error('无法扫描目录 ' + dir + '：' + String(error));
      }
      for (const entry of entries) {
        if (entry.isSymbolicLink()) continue;
        if (entry.isDirectory()) {
          if (!IGNORE_DIRS.has(entry.name)) {
            walk(path.join(dir, entry.name));
          }
        } else if (entry.isFile()) {
          const full = path.join(dir, entry.name);
          try {
            const st = statSync(full);
            const rel = path.relative(rootDir, full).split(path.sep).join('/');
            // Limit stored contents, never the inventory. Recheck exactly the paths
            // backed up at capture time, regardless of today's enumeration order.
            const record: NonGitFileEntry = { size: st.size, mtimeMs: st.mtimeMs };
            manifest[rel] = record;
            const needsContent = baseline
              ? Object.hasOwn(baseline, rel) && !!baseline[rel].sha1
              : count < MAX_BACKED_UP_FILES;
            if (needsContent && st.size <= MAX_BLOB_FILE_BYTES) {
              const buf = readFileSync(full);
              record.sha1 = baseline ? sha1Buf(buf) : this.writeBlob(buf);
              count++;
            }
          } catch (error) {
            throw new Error('无法读取文件 ' + full + '：' + String(error));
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
        // Leave unavailable content unset so undo cannot overwrite a file with empty text.
      }
    }

    let canonicalWorkspaceDir: string | undefined;
    if (workspaceDir) {
      try {
        canonicalWorkspaceDir = realpathSync.native(workspaceDir);
      } catch {
        canonicalWorkspaceDir = path.resolve(workspaceDir);
      }
    }

    const relPath = workspaceDir
      ? path.relative(workspaceDir, fullPath).replace(/\\/g, '/')
      : fullPath;
    const canonicalFullPath =
      canonicalWorkspaceDir && !path.isAbsolute(relPath) && !relPath.startsWith('..')
        ? path.resolve(canonicalWorkspaceDir, relPath)
        : path.resolve(fullPath);

    // A write can target a nested project or a second workspace. Protect any
    // overlapping checkpoint even when its own capture predates this write.
    const owner = this.checkpoints.find(c => c.turnMessageId === turnMessageId);
    for (const checkpoint of this.checkpoints) {
      if (!inside(checkpoint.workspaceDir, canonicalFullPath) || checkpoint === owner) continue;
      if (!owner || owner.conversationId !== checkpoint.conversationId ||
          owner.paneHandle !== checkpoint.paneHandle) checkpoint.blocked = CONFLICT;
    }
    const item: StoredSnapshot = {
      id: `snap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      filePath: canonicalFullPath,
      workspaceDir: canonicalWorkspaceDir,
      blocked: owner?.blocked,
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

    const res = this.restoreSnapshot(this.stack[idx]);
    if (!res.ok) return res;
    this.stack.splice(idx, 1);
    this.persist();
    return res;
  }

  /**
   * Computes exact file changes that will be reverted for a set of turn message IDs
   * (used by RevertDialog to show transparent, Antigravity-style preview).
   */
  previewTurnRevert(turnMessageIds: string[]): TurnRevertPreview {
    try {
      return this.previewChecked(turnMessageIds);
    } catch (err) {
      return { hasCheckpoint: true, files: [], blockedReason: err instanceof Error ? err.message : String(err) };
    }
  }

  private previewChecked(turnMessageIds: string[]): TurnRevertPreview {
    const idSet = new Set(turnMessageIds.filter(Boolean));
    if (idSet.size === 0) return { hasCheckpoint: false, files: [] };

    const matchingCkpts = this.checkpoints.filter(c => idSet.has(c.turnMessageId));

    const fileMap = new Map<string, RevertFileChange>();

    if (matchingCkpts.length > 0) {
      const earliest = matchingCkpts[0];
      this.checkSelection(earliest, idSet);
      const diffFiles = this.diffAgainstCheckpoint(earliest);
      for (const f of diffFiles) {
        fileMap.set(f.relPath, f);
      }
      return {
        hasCheckpoint: true,
        revision: revision(matchingCkpts.map(c => c.id), diffFiles.map(f => path.join(earliest.workspaceDir, f.relPath))),
        files: Array.from(fileMap.values()).sort((a, b) => a.relPath.localeCompare(b.relPath))
      };
    }

    // Fallback: inspect per-file pre-write snapshots
    const matchingSnaps = this.stack.filter(
      (s) => s.turnMessageId && idSet.has(s.turnMessageId)
    );
    for (const s of matchingSnaps) {
      this.checkSnapshot(s);
      if (!fileMap.has(s.relPath)) {
        fileMap.set(s.relPath, {
          relPath: s.relPath,
          status: s.existedBefore ? 'modified' : 'added'
        });
      }
    }
    return {
      hasCheckpoint: matchingSnaps.length > 0,
      revision: revision(matchingSnaps.map(s => s.id), matchingSnaps.map(s => s.filePath)),
      files: Array.from(fileMap.values()).sort((a, b) => a.relPath.localeCompare(b.relPath))
    };
  }

  private checkSelection(first: TurnCheckpointRecord, ids: Set<string>): void {
    for (const c of this.checkpoints.slice(this.checkpoints.indexOf(first))) {
      if (ids.has(c.turnMessageId)) {
        if (!c.scoped) throw new Error(LEGACY);
        if (c.blocked) throw new Error(c.blocked);
        if (c.conversationId !== first.conversationId || c.workspaceDir !== first.workspaceDir ||
            c.paneHandle !== first.paneHandle) throw new Error(CONFLICT);
      } else if (overlaps(c.workspaceDir, first.workspaceDir)) {
        throw new Error('该目录有未选中的后续操作，已停止还原。');
      }
    }
    this.checkIdle(first.workspaceDir);
  }

  private checkIdle(dir: string): void {
    if (!existsSync(dir)) throw new Error('目标工作区目录不存在，无法还原文件。');
    if (path.relative(dir, realpathSync.native(dir)) !== '') throw new Error('工作区路径已改变。');
    for (const active of this.activeTurns.values()) {
      if (overlaps(active, dir)) throw new Error('工作区正在执行任务，请等待任务结束后重试。');
    }
  }

  private checkSnapshot(s: StoredSnapshot): void {
    if (!s.workspaceDir) throw new Error(LEGACY);
    const conflict = s.blocked ?? this.checkpoints.find(c => c.turnMessageId === s.turnMessageId)?.blocked;
    if (conflict) throw new Error(conflict);
    this.checkIdle(s.workspaceDir);
    const full = checkPath(s.workspaceDir, s.relPath);
    if (path.relative(full, s.filePath)) throw new Error('文件路径与快照不一致。');
  }

  private diffAgainstCheckpoint(ckpt: TurnCheckpointRecord): RevertFileChange[] {
    const files = this.collectChanges(ckpt);
    const paths = new Set<string>();
    for (const file of files) {
      const full = checkPath(ckpt.workspaceDir, file.relPath);
      const key = process.platform === 'win32' ? full.toLowerCase() : full;
      if (paths.has(key)) throw new Error('文件路径存在大小写冲突：' + file.relPath);
      paths.add(key);
    }
    return files;
  }

  private collectChanges(ckpt: TurnCheckpointRecord): RevertFileChange[] {
    if (ckpt.kind === 'git-tree' && ckpt.gitTreeHash) {
      const tmpIndex = path.join(
        os.tmpdir(),
        `hh-diff-idx-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      );
      try {
        if (!ckpt.repoRoot || getGitTopLevel(ckpt.workspaceDir) !== ckpt.repoRoot) {
          throw new Error('工作区所属仓库已改变，无法还原。');
        }
        runGitSync(ckpt.workspaceDir, ['add', '-A', '--', '.'], { GIT_INDEX_FILE: tmpIndex });
        // diff between saved tree (old) and current working tree staged in tmpIndex (new)
        const raw = runGitSync(
          ckpt.workspaceDir,
          ['diff', '--cached', '--relative', '--no-renames', '--name-status', '-z', ckpt.gitTreeHash, '--', '.'],
          { GIT_INDEX_FILE: tmpIndex }
        );
        const results: RevertFileChange[] = [];
        // NUL framing preserves Unicode paths. Renames are delete/add pairs.
        const fields = raw.split('\0');
        for (let i = 0; i < fields.length - 1; i += 2) {
          const code = fields[i];
          const relPath = fields[i + 1];
          if (!relPath || !['A', 'D', 'M'].includes(code)) throw new Error('无法安全解析 Git 变更。');
          results.push({ relPath, status: code === 'A' ? 'added' : code === 'D' ? 'deleted' : 'modified' });
        }
        return results;
      } finally {
        try {
          if (existsSync(tmpIndex)) unlinkSync(tmpIndex);
        } catch {
          // ignore
        }
      }
    }

    if (ckpt.kind === 'fs-manifest' && ckpt.manifest) {
      const current = this.scanAndStoreManifest(ckpt.workspaceDir, ckpt.manifest);
      const results: RevertFileChange[] = [];
      for (const [rel, curEntry] of Object.entries(current)) {
        const prev = Object.hasOwn(ckpt.manifest, rel) ? ckpt.manifest[rel] : undefined;
        if (!prev) {
          results.push({ relPath: rel, status: 'added' });
        } else if (!prev.sha1) {
          if (prev.size !== curEntry.size || prev.mtimeMs !== curEntry.mtimeMs) {
            throw new Error('文件超过备份限制且已变更，已停止还原：' + rel);
          }
        } else if (prev.sha1 !== curEntry.sha1) {
          results.push({ relPath: rel, status: 'modified' });
        }
      }
      for (const rel of Object.keys(ckpt.manifest)) {
        if (!current[rel]) {
          if (!ckpt.manifest[rel].sha1) throw new Error('文件未备份且已移除，无法还原：' + rel);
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
  undoByTurnMessages(turnMessageIds: string[], expectedRevision?: string): { ok: boolean; count: number; message: string } {
    const idSet = new Set(turnMessageIds.filter(Boolean));
    if (idSet.size === 0) {
      return { ok: true, count: 0, message: '该轮及之后没有需要回滚的文件改动。' };
    }

    const matchingCkpts = this.checkpoints.filter(c => idSet.has(c.turnMessageId));

    const preview = this.previewTurnRevert(turnMessageIds);
    if (preview.blockedReason) return { ok: false, count: 0, message: preview.blockedReason };
    if (expectedRevision !== undefined && preview.revision !== expectedRevision) {
      return { ok: false, count: 0, message: '预览后文件或检查点已变化，请重新预览后再确认。' };
    }

    // Prefer turn-level persistent workspace checkpoint if available
    if (matchingCkpts.length > 0) {
      const earliest = matchingCkpts[0];
      const restoreRes = this.restoreCheckpoint(earliest, preview.files);
      if (!restoreRes.ok) return restoreRes;

      // Clean up reverted checkpoints and per-file snapshots for those turns
      this.checkpoints = this.checkpoints.filter(c => !idSet.has(c.turnMessageId));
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

    try {
      for (const idx of matchingIndices) this.checkSnapshot(this.stack[idx]);
    } catch (err) {
      return { ok: false, count: 0, message: String(err) };
    }
    let restoredCount = 0;
    for (const idx of matchingIndices) {
      const snap = this.stack[idx];
      const res = this.restoreSnapshot(snap);
      if (!res.ok) {
        this.persist();
        return { ok: false, count: restoredCount, message: `已还原 ${restoredCount} 处，${snap.relPath} ${res.message}` };
      }
      this.stack.splice(idx, 1);
      restoredCount++;
    }
    this.persist();
    return {
      ok: true,
      count: restoredCount,
      message: `已撤回对话并还原 ${restoredCount} 处文件改动。`
    };
  }

  private restoreCheckpoint(
    ckpt: TurnCheckpointRecord, diffFiles: RevertFileChange[]
  ): { ok: boolean; count: number; message: string } {
    if (!existsSync(ckpt.workspaceDir)) {
      return { ok: false, count: 0, message: '目标工作区目录不存在，无法还原文件。' };
    }

    let count = 0;
    const failed = (err: unknown) => ({
      ok: false, count,
      message: `已还原 ${count} 个文件，回滚中断，已保留检查点：${err instanceof Error ? err.message : String(err)}`
    });
    if (!(ckpt.kind === 'git-tree' && ckpt.gitTreeHash) &&
        !(ckpt.kind === 'fs-manifest' && ckpt.manifest)) {
      return failed('检查点信息不完整');
    }
    if (diffFiles.length === 0) {
      return { ok: true, count: 0, message: '已撤回对话，该轮未产生需要还原的文件改动。' };
    }

    if (ckpt.kind === 'git-tree' && ckpt.gitTreeHash) {
      const tmpIndex = path.join(
        os.tmpdir(),
        `hh-restore-idx-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      );
      try {
        // Validate the source tree before deleting anything.
        runGitSync(ckpt.workspaceDir, ['read-tree', ckpt.gitTreeHash], {
          GIT_INDEX_FILE: tmpIndex
        });
        // 1. Delete files newly added after checkpoint
        for (const f of diffFiles) {
          if (f.status !== 'added') continue;
          rmSync(path.join(ckpt.workspaceDir, f.relPath), { force: true });
          count++;
        }

        // 2. Restore modified & deleted files from shadow tree via temporary index
        const toCheckout = diffFiles
          .filter((f) => f.status === 'modified' || f.status === 'deleted')
          .map((f) => f.relPath);

        if (toCheckout.length > 0) {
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
        return failed(err);
      } finally {
        try {
          if (existsSync(tmpIndex)) unlinkSync(tmpIndex);
        } catch {
          // ignore
        }
      }
    }

    if (ckpt.kind === 'fs-manifest' && ckpt.manifest) {
      try {
        // Restore backups before removing newly created files.
        for (const f of diffFiles) {
          if (f.status === 'added') continue;
          const full = path.join(ckpt.workspaceDir, f.relPath);
          const entry = ckpt.manifest[f.relPath];
          const buf = entry?.sha1 && this.readBlob(entry.sha1);
          if (!buf || sha1Buf(buf) !== entry.sha1) {
            throw new Error('缺少或损坏的备份：' + f.relPath);
          }
          mkdirSync(path.dirname(full), { recursive: true });
          writeFileSync(full, buf);
          count++;
        }
        for (const f of diffFiles) {
          if (f.status !== 'added') continue;
          rmSync(path.join(ckpt.workspaceDir, f.relPath), { force: true });
          count++;
        }
      } catch (err) {
        return failed(err);
      }
      return {
        ok: true,
        count,
        message: `已撤回对话并还原 ${count} 个文件改动。`
      };
    }

    return failed('不支持的检查点格式');
  }

  deleteConversationCheckpoints(conversationId: string): void {
    const before = this.checkpoints.length;
    this.checkpoints = this.checkpoints.filter((c) => c.conversationId !== conversationId);
    if (this.checkpoints.length !== before) {
      this.persist();
    }
  }

  clearAll(): void {
    this.stack = [];
    this.checkpoints = [];
    this.activeTurns.clear();
    this.persist();
  }

  private restoreSnapshot(
    snap: StoredSnapshot
  ): { ok: boolean; message: string; restored?: FileSnapshotItem } {
    try {
      this.checkSnapshot(snap);
      if (snap.existedBefore) {
        mkdirSync(path.dirname(snap.filePath), { recursive: true });
        const blobBuf = snap.blobHash ? this.readBlob(snap.blobHash) : null;
        if (blobBuf && snap.blobHash && sha1Buf(blobBuf) !== snap.blobHash) {
          throw new Error('原文件备份损坏：' + snap.relPath);
        }
        if (blobBuf !== null) {
          writeFileSync(snap.filePath, blobBuf);
        } else if (snap.previousContent !== undefined) {
          writeFileSync(snap.filePath, snap.previousContent, 'utf8');
        } else {
          throw new Error('缺少原文件备份：' + snap.relPath);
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
