import path from 'node:path';
import { expect, it } from 'vitest';
import { PluginRuntime } from '../electron/core/pluginRuntime';
import { toolRegistry } from '../electron/core/toolRegistry';

it('loads the documented Text Stats example, validates input and unregisters it', async () => {
  const runtime = new PluginRuntime();
  const dirPath = path.resolve('examples/text-stats');
  const plugin = { id: 'example-stats', name: 'Text Stats', enabled: true, dirPath };
  const run = (text: unknown) => toolRegistry.execute('hh_text_stats', { text }, {
    workspaceDir: dirPath, paneHandle: 'example'
  });
  try {
    const panels = runtime.sync([plugin]);
    expect(panels).toHaveLength(1);
    expect(panels[0].html).toContain("callTool('hh_text_stats'");
    expect(JSON.parse((await run('Hello\n世界')).output)).toEqual({ points: 8, lines: 2 });
    expect(JSON.parse((await run('😀\r\n \n')).output)).toEqual({ points: 5, lines: 1 });
    await expect(run(23)).rejects.toThrow(/text/i);
    await expect(run('x'.repeat(100001))).rejects.toThrow(/100,000/);
  } finally {
    runtime.sync([]);
  }
  expect(toolRegistry.has('hh_text_stats')).toBe(false);
});
