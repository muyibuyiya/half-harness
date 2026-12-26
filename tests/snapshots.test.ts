import { execFileSync } from 'node:child_process';
import { symlinkSync, mkdirSync, readdirSync, existsSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SnapshotStore } from '../electron/core/snapshots';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore cleanup error on Windows
    }
  }
});

describe('SnapshotStore — Persistent Workspace Checkpoints', () => {
  it('reports partial restoration and keeps the checkpoint for retry', () => {
    const storage = makeTempDir('hh-retry-');
    const workspaceDir = makeTempDir('hh-ws-');
    const file = path.join(workspaceDir, 'b.txt');
    const first = path.join(workspaceDir, 'a.txt');
    writeFileSync(first, 'first');
    writeFileSync(file, 'original');
    const store = new SnapshotStore(storage);
    store.captureTurnCheckpoint({ workspaceDir, turnMessageId: 't', paneHandle: 'lead' });
    writeFileSync(first, 'changed');
    writeFileSync(file, 'edited');
    const blobs = path.join(storage, 'blobs');
    const missing = readdirSync(blobs).map(f => path.join(blobs, f))
      .find(f => readFileSync(f, 'utf8') === 'original')!;
    unlinkSync(missing);
    expect(store.undoByTurnMessages(['t'])).toMatchObject({ ok: false, count: 1 });
    expect(readFileSync(file, 'utf8')).toBe('edited');
    const retry = new SnapshotStore(storage);
    expect(retry.previewTurnRevert(['t']).hasCheckpoint).toBe(true);
    writeFileSync(missing, 'original');
    expect(retry.undoByTurnMessages(['t']).ok).toBe(true);
    expect(readFileSync(file, 'utf8')).toBe('original');
  });

  it('keeps failed single-file and fallback snapshots when a directory blocks deletion', () => {
    const dir = makeTempDir('hh-fallback-');
    const file = path.join(dir, 'occupied');
    const store = new SnapshotStore();
    const snap = store.recordBeforeWrite(dir, file, 'lead', 't');
    mkdirSync(file);
    expect(store.undo(snap.id).ok).toBe(false);
    expect(store.undoByTurnMessages(['t']).ok).toBe(false);
    expect(store.list()).toHaveLength(1);
    rmSync(file, { recursive: true });
    writeFileSync(file, 'new');
    expect(store.undoByTurnMessages(['t']).ok).toBe(true);
    expect(existsSync(file)).toBe(false);
  });

  it('captures, previews, and reverts non-Git workspace changes across simulated restarts', () => {
    const ckptDir = makeTempDir('hh-ckpt-');
    const wsDir = makeTempDir('hh-nongit-ws-');

    writeFileSync(path.join(wsDir, 'existing.txt'), 'original-v1', 'utf8');
    writeFileSync(path.join(wsDir, 'to-delete.txt'), 'keep-me', 'utf8');

    const store1 = new SnapshotStore(ckptDir);
    const ok = store1.captureTurnCheckpoint({
      workspaceDir: wsDir,
      conversationId: 'conv-1',
      turnMessageId: 'msg-turn-1',
      paneHandle: 'main'
    });
    expect(ok).toBe(true);

    // Simulate edits, creations, and deletions (including via shell/CLI)
    writeFileSync(path.join(wsDir, 'existing.txt'), 'mutated-v2', 'utf8');
    writeFileSync(path.join(wsDir, 'brand-new.txt'), 'new-file', 'utf8');
    unlinkSync(path.join(wsDir, 'to-delete.txt'));

    // Simulate full app restart by instantiating a brand-new SnapshotStore on the same checkpoint dir
    const store2 = new SnapshotStore(ckptDir);
    const preview = store2.previewTurnRevert(['msg-turn-1']);
    expect(preview.hasCheckpoint).toBe(true);
    expect(preview.files).toEqual([
      { relPath: 'brand-new.txt', status: 'added' },
      { relPath: 'existing.txt', status: 'modified' },
      { relPath: 'to-delete.txt', status: 'deleted' }
    ]);

    const res = store2.undoByTurnMessages(['msg-turn-1']);
    expect(res.ok).toBe(true);
    expect(res.count).toBe(3);

    expect(readFileSync(path.join(wsDir, 'existing.txt'), 'utf8')).toBe('original-v1');
    expect(readFileSync(path.join(wsDir, 'to-delete.txt'), 'utf8')).toBe('keep-me');
    expect(existsSync(path.join(wsDir, 'brand-new.txt'))).toBe(false);
  });

  it('captures and reverts Git workspaces via isolated shadow tree without polluting git log or stash', () => {
    const ckptDir = makeTempDir('hh-git-ckpt-');
    const repoDir = makeTempDir('hh-git-ws-');

    const runGit = (args: string[]) =>
      execFileSync('git', args, { cwd: repoDir, encoding: 'utf8', windowsHide: true });

    runGit(['init']);
    runGit(['config', 'core.autocrlf', 'false']);
    runGit(['config', 'user.email', 'test@halfharness.local']);
    runGit(['config', 'user.name', 'Half Harness Test']);
    writeFileSync(path.join(repoDir, 'app.ts'), 'export const v = 1;\n', 'utf8');
    runGit(['add', '.']);
    runGit(['commit', '-m', 'init']);

    const logBefore = runGit(['log', '--oneline']).trim();
    const stashBefore = runGit(['stash', 'list']).trim();

    const store1 = new SnapshotStore(ckptDir);
    expect(
      store1.captureTurnCheckpoint({
        workspaceDir: repoDir,
        conversationId: 'conv-git',
        turnMessageId: 'msg-git-1',
        paneHandle: 'main'
      })
    ).toBe(true);

    // Modify tracked file & add untracked file
    writeFileSync(path.join(repoDir, 'app.ts'), 'export const v = 999;\n', 'utf8');
    writeFileSync(path.join(repoDir, 'untracked.ts'), 'export const tmp = true;\n', 'utf8');

    const store2 = new SnapshotStore(ckptDir);
    const preview = store2.previewTurnRevert(['msg-git-1']);
    expect(preview.hasCheckpoint).toBe(true);
    expect(preview.files).toEqual([
      { relPath: 'app.ts', status: 'modified' },
      { relPath: 'untracked.ts', status: 'added' }
    ]);

    const res = store2.undoByTurnMessages(['msg-git-1']);
    expect(res.ok).toBe(true);
    expect(readFileSync(path.join(repoDir, 'app.ts'), 'utf8')).toBe('export const v = 1;\n');
    expect(existsSync(path.join(repoDir, 'untracked.ts'))).toBe(false);

    // Git history and stash remain 100% untouched
    expect(runGit(['log', '--oneline']).trim()).toBe(logBefore);
    expect(runGit(['stash', 'list']).trim()).toBe(stashBefore);
  });
});

describe('workspace rollback boundaries', () => {
  const capture = (store: SnapshotStore, workspaceDir: string, turnMessageId = 'A',
    conversationId = turnMessageId, running = false) => {
    expect(store.captureTurnCheckpoint({
      workspaceDir, turnMessageId, conversationId, paneHandle: 'lead', running
    })).toBe(true);
  };

  it('restores only the selected Git subtree including Unicode and renamed paths', () => {
    const repo = makeTempDir('hh-subtree-');
    const storage = makeTempDir('hh-data-');
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, windowsHide: true });
    git('init');
    git('config', 'core.quotePath', 'true');
    const dir = path.join(repo, '界面 [app]');
    mkdirSync(dir);
    const outside = path.join(repo, 'notes.md');
    const other = path.join(repo, 'manual.txt');
    const old = path.join(dir, '旧 文件.txt');
    const renamed = path.join(dir, 'new.txt');
    writeFileSync(old, 'original');
    writeFileSync(outside, 'staged');
    git('add', '.');
    const index = git('ls-files', '--stage');
    capture(new SnapshotStore(storage), dir);
    unlinkSync(old);
    writeFileSync(renamed, 'original');
    writeFileSync(outside, 'manual edit');
    writeFileSync(other, 'keep');
    const store = new SnapshotStore(storage);
    const preview = store.previewTurnRevert(['A']);
    expect(preview.files).toHaveLength(2);
    expect(preview.files).toContainEqual({ relPath: '旧 文件.txt', status: 'deleted' });
    expect(store.undoByTurnMessages(['A'])).toMatchObject({ ok: true, count: 2 });
    expect(readFileSync(old, 'utf8')).toBe('original');
    expect(existsSync(renamed)).toBe(false);
    expect(readFileSync(outside, 'utf8')).toBe('manual edit');
    expect(readFileSync(other, 'utf8')).toBe('keep');
    expect(git('ls-files', '--stage')).toEqual(index);
  });

  it('protects concurrent turns in both directions even after restart and conversation deletion', () => {
    const storage = makeTempDir('hh-data-');
    const dir = makeTempDir('hh-concurrent-');
    const nested = path.join(dir, 'nested');
    mkdirSync(nested);
    const store = new SnapshotStore(storage);
    capture(store, dir, 'A', 'conv1', true);
    capture(store, nested, 'B', 'conv2', true);
    const other = path.join(nested, 'other.txt');
    const snap = store.recordBeforeWrite(nested, other, 'lead', 'B');
    writeFileSync(other, 'keep');
    store.finishTurn('A');
    store.finishTurn('B');
    const restored = new SnapshotStore(storage);
    for (const id of ['A', 'B']) {
      expect(restored.previewTurnRevert([id]).blockedReason).toBeTruthy();
      expect(restored.undoByTurnMessages([id]).ok).toBe(false);
      expect(restored.previewTurnRevert([id]).hasCheckpoint).toBe(true);
    }
    expect(restored.undo(snap.id).ok).toBe(false);
    restored.deleteConversationCheckpoints('conv2');
    expect(restored.undoByTurnMessages(['A']).ok).toBe(false);
    expect(readFileSync(other, 'utf8')).toBe('keep');
  });

  it('retains the other session checkpoint and allows the latest isolated turn to revert', () => {
    const dir = makeTempDir('hh-sequential-');
    const store = new SnapshotStore(makeTempDir('hh-data-'));
    capture(store, dir, 'A');
    const file = path.join(dir, 'shared.txt');
    writeFileSync(file, 'A');
    capture(store, dir, 'B');
    writeFileSync(file, 'B');
    expect(store.undoByTurnMessages(['A']).ok).toBe(false);
    expect(readFileSync(file, 'utf8')).toBe('B');
    expect(store.undoByTurnMessages(['B']).ok).toBe(true);
    expect(readFileSync(file, 'utf8')).toBe('A');
  });

  it('keeps every path beyond the blob budget even if enumeration shifts', () => {
    const dir = makeTempDir('hh-many-');
    const storage = makeTempDir('hh-data-');
    for (let i = 0; i <= 1500; i++) writeFileSync(path.join(dir, String(i).padStart(4, '0')), 'keep');
    capture(new SnapshotStore(storage), dir);
    unlinkSync(path.join(dir, '0000'));
    const store = new SnapshotStore(storage);
    expect(store.previewTurnRevert(['A']).files).toEqual([{ relPath: '0000', status: 'deleted' }]);
    expect(store.undoByTurnMessages(['A']).ok).toBe(true);
    expect(readdirSync(dir)).toHaveLength(1501);
    expect(readFileSync(path.join(dir, '1500'), 'utf8')).toBe('keep');
  });

  it('never mistakes a shrinking unbacked file for an addition', () => {
    const dir = makeTempDir('hh-big-');
    const file = path.join(dir, 'large.csv');
    const extra = path.join(dir, 'extra');
    const store = new SnapshotStore(makeTempDir('hh-data-'));
    writeFileSync(file, Buffer.alloc(2 * 1024 * 1024 + 1));
    capture(store, dir);
    writeFileSync(file, 'small');
    writeFileSync(extra, 'keep too');
    expect(store.previewTurnRevert(['A']).blockedReason).toContain('large.csv');
    expect(store.undoByTurnMessages(['A'])).toMatchObject({ ok: false, count: 0 });
    expect(readFileSync(file, 'utf8')).toBe('small');
    expect(existsSync(extra)).toBe(true);
  });

  it('refuses stale previews, then allows a fresh review without losing earlier turns', () => {
    const dir = makeTempDir('hh-preview-');
    const store = new SnapshotStore(makeTempDir('hh-data-'));
    capture(store, dir, 'a', 'conv');
    const file = path.join(dir, 'work');
    writeFileSync(file, 'one');
    capture(store, dir, 'b', 'conv', true);
    writeFileSync(file, 'two');
    expect(store.undoByTurnMessages(['b']).ok).toBe(false);
    store.finishTurn('b');
    const preview = store.previewTurnRevert(['b']);
    expect(preview.revision).toBeTruthy();
    const extra = path.join(dir, 'late');
    writeFileSync(extra, 'manual');
    expect(store.undoByTurnMessages(['b'], preview.revision).ok).toBe(false);
    expect(readFileSync(extra, 'utf8')).toBe('manual');
    expect(readFileSync(file, 'utf8')).toBe('two');
    unlinkSync(extra);
    expect(store.undoByTurnMessages(['b'], store.previewTurnRevert(['b']).revision).ok).toBe(true);
    expect(readFileSync(file, 'utf8')).toBe('one');
    expect(store.previewTurnRevert(['a']).hasCheckpoint).toBe(true);
  });

  it('does not restore through a replaced directory junction', () => {
    const dir = makeTempDir('hh-links-');
    const outside = makeTempDir('hh-outside-');
    const store = new SnapshotStore(makeTempDir('hh-data-'));
    const child = path.join(dir, 'child');
    mkdirSync(child);
    writeFileSync(path.join(child, 'notes'), 'old');
    writeFileSync(path.join(outside, 'notes'), 'keep');
    capture(store, dir);
    rmSync(child, { recursive: true });
    symlinkSync(outside, child, 'junction');
    expect(store.undoByTurnMessages(['A']).ok).toBe(false);
    expect(readFileSync(path.join(outside, 'notes'), 'utf8')).toBe('keep');
  });

  it('does not infer additions from a legacy incomplete manifest', () => {
    const dir = makeTempDir('hh-legacy-');
    const storage = makeTempDir('hh-data-');
    capture(new SnapshotStore(storage), dir);
    const stateFile = path.join(storage, 'checkpoints-v2.json');
    const data = JSON.parse(readFileSync(stateFile, 'utf8'));
    delete data.checkpoints[0].scoped;
    writeFileSync(stateFile, JSON.stringify(data));
    const file = path.join(dir, 'keep');
    writeFileSync(file, 'original');
    const store = new SnapshotStore(storage);
    expect(store.previewTurnRevert(['A']).blockedReason).toBeTruthy();
    expect(store.undoByTurnMessages(['A']).ok).toBe(false);
    expect(existsSync(file)).toBe(true);
  });
});
