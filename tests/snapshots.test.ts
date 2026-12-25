import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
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
