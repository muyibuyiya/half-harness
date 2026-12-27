import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { McpManager } from '../electron/core/mcp';
import { SnapshotStore } from '../electron/core/snapshots';
import { toolRegistry } from '../electron/core/toolRegistry';
import { executeBuiltinOrMcpTool, previewToolAction } from '../electron/core/tools';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  toolRegistry.unregisterByPlugin('test-plugin');
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
});

describe('Tools — Atomic Multi-Edit, Ripgrep Search & ToolRegistry', () => {
  it('applies atomic multi-edit edits array and rolls back completely if any target misses', async () => {
    const ws = makeTempDir('hh-tools-');
    const filePath = path.join(ws, 'sample.ts');
    writeFileSync(filePath, 'const a = 1;\nconst b = 2;\nconst c = 3;\n', 'utf8');

    const mcp = new McpManager();
    const snaps = new SnapshotStore();

    // Failing 2nd edit must NOT partially apply 1st edit!
    await expect(
      executeBuiltinOrMcpTool({
        workspaceDir: ws,
        paneHandle: 'main',
        mcpManager: mcp,
        snapshotStore: snaps,
        onSnapshotsChanged: () => undefined,
        name: 'edit_file',
        args: {
          path: 'sample.ts',
          edits: [
            { target: 'const a = 1;', replacement: 'const a = 10;' },
            { target: 'const nonexistent = 99;', replacement: 'const z = 0;' }
          ]
        }
      })
    ).rejects.toThrow();

    // File must remain completely untouched
    expect(readFileSync(filePath, 'utf8')).toBe('const a = 1;\nconst b = 2;\nconst c = 3;\n');

    // Valid atomic multi-edit succeeds all-at-once
    const okRes = await executeBuiltinOrMcpTool({
      workspaceDir: ws,
      paneHandle: 'main',
      mcpManager: mcp,
      snapshotStore: snaps,
      onSnapshotsChanged: () => undefined,
      name: 'edit_file',
      args: {
        path: 'sample.ts',
        edits: [
          { target: 'const a = 1;', replacement: 'const a = 10;' },
          { target: 'const c = 3;', replacement: 'const c = 30;' }
        ]
      }
    });
    expect(okRes.output).toContain('2 edits');
    expect(readFileSync(filePath, 'utf8')).toBe('const a = 10;\nconst b = 2;\nconst c = 30;\n');
  });

  it('matches LF targets against Windows CRLF files, preserves CRLF, and keeps $&/$1 literals intact', async () => {
    const ws = makeTempDir('hh-tools-crlf-');
    const filePath = path.join(ws, 'win.ts');
    writeFileSync(filePath, 'const a = 1;\r\nconst b = 2;\r\nconst c = 3;\r\n', 'utf8');

    const res = await executeBuiltinOrMcpTool({
      workspaceDir: ws,
      paneHandle: 'main',
      mcpManager: new McpManager(),
      snapshotStore: new SnapshotStore(),
      onSnapshotsChanged: () => undefined,
      name: 'edit_file',
      args: {
        path: 'win.ts',
        target: 'const a = 1;\nconst b = 2;',
        replacement: 'const a = "$& $1 $$";\nconst b = 20;'
      }
    });

    expect(res.output).toContain('Updated win.ts');
    expect(readFileSync(filePath, 'utf8')).toBe(
      'const a = "$& $1 $$";\r\nconst b = 20;\r\nconst c = 3;\r\n'
    );
  });

  it('never throws EISDIR in previewToolAction when edit_file/write_file receives an empty or directory path', () => {
    const ws = makeTempDir('hh-tools-eisdir-');
    expect(() => previewToolAction(ws, 'edit_file', { _raw: '{"path": "broken' })).not.toThrow();
    expect(() => previewToolAction(ws, 'write_file', { _raw: '{"path": "broken' })).not.toThrow();
    expect(() => previewToolAction(ws, 'edit_file', { path: '.' })).not.toThrow();
    expect(() => previewToolAction(ws, 'write_file', { path: '.' })).not.toThrow();
  });

  it('searches workspace files with grep_files (ripgrep-backed)', async () => {
    const ws = makeTempDir('hh-grep-');
    writeFileSync(path.join(ws, 'alpha.ts'), 'export function findNeedleHere() { return 42; }\n', 'utf8');
    writeFileSync(path.join(ws, 'beta.ts'), 'export const other = 1;\n', 'utf8');

    const res = await executeBuiltinOrMcpTool({
      workspaceDir: ws,
      paneHandle: 'main',
      mcpManager: new McpManager(),
      snapshotStore: new SnapshotStore(),
      onSnapshotsChanged: () => undefined,
      name: 'grep_files',
      args: { pattern: 'findNeedleHere' }
    });
    expect(res.output).toContain('alpha.ts:1:');
    expect(res.output).not.toContain('beta.ts');
  });

  it('dispatches dynamically registered plugin tools through ToolRegistry', async () => {
    toolRegistry.registerTool({
      pluginId: 'test-plugin',
      definition: {
        name: 'plugin_echo',
        description: 'Echoes text',
        risk: 'read',
        source: 'plugin',
        pluginId: 'test-plugin',
        inputSchema: { type: 'object', properties: { text: { type: 'string' } } }
      },
      execute: async (args) => ({ output: `ECHO:${String(args.text ?? '')}` })
    });

    const res = await executeBuiltinOrMcpTool({
      workspaceDir: os.tmpdir(),
      paneHandle: 'main',
      mcpManager: new McpManager(),
      snapshotStore: new SnapshotStore(),
      onSnapshotsChanged: () => undefined,
      name: 'plugin_echo',
      args: { text: 'hello-plugin' }
    });
    expect(res.output).toBe('ECHO:hello-plugin');
  });
});
