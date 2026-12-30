import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { allocateDatedScratchDir, sanitizeScratchSlug } from '../electron/core/scratchDir';

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('allocateDatedScratchDir', () => {
  it('groups multiple same-day chats under a single YYYY-MM-DD folder with unique subdirs', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'hh-scratch-test-'));
    tempDirs.push(root);
    const fixedDate = new Date(2026, 11, 30, 7, 30, 0);

    const first = allocateDatedScratchDir(root, '新对话', fixedDate);
    const second = allocateDatedScratchDir(root, 'New Chat', fixedDate);
    const named = allocateDatedScratchDir(root, 'Pascal Relay: 测试?', fixedDate);

    expect(first).toBe(path.join(root, '2026-12-30', 'chat'));
    expect(second).toBe(path.join(root, '2026-12-30', 'chat-2'));
    expect(named).toBe(path.join(root, '2026-12-30', 'Pascal-Relay-测试'));
    expect(existsSync(first)).toBe(true);
    expect(existsSync(second)).toBe(true);
    expect(existsSync(named)).toBe(true);
  });

  it('sanitizes unsafe path characters and generic titles cleanly', () => {
    expect(sanitizeScratchSlug('')).toBe('chat');
    expect(sanitizeScratchSlug('新对话')).toBe('chat');
    expect(sanitizeScratchSlug('  foo/bar:baz*qux  ')).toBe('foo-bar-baz-qux');
  });
});
