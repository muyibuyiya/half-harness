import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { cleanGeneratedTitle } from '../electron/core/assistantModels';
import { IdeBridgeServer } from '../electron/core/ideBridge';
import { BUILTIN_TOOLS } from '../electron/core/tools';
import { buildCustomCliArgs, detectLocalClis } from '../electron/core/providers/localCli';
import {
  computeOutwardCollapseBounds,
  computeOutwardExpandBounds
} from '../electron/core/windowLayout';
import { parseDiffHunks } from '../src/utils/diffHunks';

describe('v1.3.0 windowLayout outward drawer expansion', () => {
  const workArea = { x: 0, y: 0, width: 1920, height: 1040 };

  it('expands rightward when sufficient space exists', () => {
    const res = computeOutwardExpandBounds({ x: 100, y: 60, width: 1100, height: 800 }, workArea, 440);
    expect(res.next).toEqual({ x: 100, y: 60, width: 1540, height: 800 });
    expect(res.expandedBy).toBe(440);
  });

  it('shifts left cleanly when expanding near the right edge', () => {
    const res = computeOutwardExpandBounds({ x: 700, y: 60, width: 1100, height: 800 }, workArea, 440);
    expect(res.next.width).toBe(1540);
    expect(res.next.x).toBe(1920 - 1540);
    expect(res.expandedBy).toBe(440);
  });

  it('restores exact pre-expand bounds on close when user did not manually resize', () => {
    const before = { x: 700, y: 60, width: 1100, height: 800 };
    const { next: expanded } = computeOutwardExpandBounds(before, workArea, 440);
    const collapsed = computeOutwardCollapseBounds(expanded, { before, expanded });
    expect(collapsed).toEqual({ x: 700, y: 60, width: 1100, height: 800 });
  });
});

describe('v1.3.0 local CLI bridge expansion', () => {
  it('lists gemini, opencode, and custom CLI options alongside existing CLIs', () => {
    const kinds = detectLocalClis().map((c) => c.kind);
    expect(kinds).toEqual(['dsh', 'codex', 'claude', 'gemini', 'opencode', 'custom']);
  });

  it('parses custom CLI args template with placeholders and quoted tokens', () => {
    const res = buildCustomCliArgs('run --format "json" --model {{model}} --prompt {{prompt}}', 'hello world', 'my-model');
    expect(res.usedPromptPlaceholder).toBe(true);
    expect(res.args).toEqual(['run', '--format', 'json', '--model', 'my-model', '--prompt', 'hello world']);

    const stdinMode = buildCustomCliArgs('--json --quiet', 'hello', '');
    expect(stdinMode.usedPromptPlaceholder).toBe(false);
    expect(stdinMode.args).toEqual(['--json', '--quiet']);
  });
});

describe('v1.3.0 Diff hunk parsing', () => {
  it('splits multi-hunk unified diffs with header indices and line numbers', () => {
    const diff = [
      '--- a/foo.ts',
      '+++ b/foo.ts',
      '@@ -10,3 +10,4 @@ function a() {',
      ' line1',
      '+added1',
      ' line2',
      '@@ -40,2 +41,3 @@ function b() {',
      '-old',
      '+new'
    ].join('\n');
    const hunks = parseDiffHunks(diff);
    expect(hunks).toHaveLength(2);
    expect(hunks[0].headerLineIndex).toBe(2);
    expect(hunks[0].oldStart).toBe(10);
    expect(hunks[0].newStart).toBe(10);
    expect(hunks[1].headerLineIndex).toBe(6);
    expect(hunks[1].oldStart).toBe(40);
    expect(hunks[1].newStart).toBe(41);
  });
});

describe('v1.3.0 IDE Bridge loopback server', () => {
  it('authenticates requests, receives context/chat pushes, drains commands, and cleans up', async () => {
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'hh-ide-bridge-'));
    const receivedChats: string[] = [];
    const bridge = new IdeBridgeServer(
      {
        onSendToChat: ({ text }) => receivedChats.push(text)
      },
      tmpDir
    );
    try {
      const info = await bridge.start();
      expect(info.port).toBeGreaterThan(0);
      expect(existsSync(path.join(tmpDir, 'ide-bridge.json'))).toBe(true);

      const unauth = await fetch(`http://127.0.0.1:${info.port}/health`);
      expect(unauth.status).toBe(401);

      const headers = {
        Authorization: `Bearer ${info.token}`,
        'Content-Type': 'application/json'
      };
      const health = await fetch(`http://127.0.0.1:${info.port}/health`, { headers });
      expect(health.status).toBe(200);

      const sendRes = await fetch(`http://127.0.0.1:${info.port}/send-to-chat`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ text: '[IDE 引用] src/App.tsx:12', focusWindow: false })
      });
      expect(sendRes.status).toBe(200);
      expect(receivedChats).toEqual(['[IDE 引用] src/App.tsx:12']);

      bridge.enqueueCommand({ type: 'open_file', filePath: 'src/App.tsx', line: 42 });
      const cmdRes = await fetch(`http://127.0.0.1:${info.port}/commands`, { headers });
      const cmdJson = (await cmdRes.json()) as { ok: boolean; commands: Array<{ type: string; line?: number }> };
      expect(cmdJson.ok).toBe(true);
      expect(cmdJson.commands).toEqual([{ type: 'open_file', filePath: 'src/App.tsx', line: 42 }]);

      await bridge.stop();
      expect(existsSync(path.join(tmpDir, 'ide-bridge.json'))).toBe(false);
    } finally {
      await bridge.stop();
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('v1.3.1 browser_console & AI auto-title', () => {
  it('exposes browser_console alongside browser_screenshot in BUILTIN_TOOLS', () => {
    const names = BUILTIN_TOOLS.map((t) => t.name);
    expect(names).toContain('browser_console');
    expect(names).toContain('browser_screenshot');
  });

  it('cleans generated conversation titles and rejects secrets', () => {
    expect(cleanGeneratedTitle('「排查 R2 镜像下载速度。」')).toBe('排查 R2 镜像下载速度');
    expect(cleanGeneratedTitle('标题：重构右侧工作区\n多余解释')).toBe('重构右侧工作区');
    expect(cleanGeneratedTitle('sk-1234567890abcdef')).toBe('');
  });
});
