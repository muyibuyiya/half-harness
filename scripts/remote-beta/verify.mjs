import { buildSync } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import electron from 'electron';
const dir = mkdtempSync(join(tmpdir(), 'hh-beta-check-'));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
try {
  buildSync({
    entryPoints: ['electron/core/configStore.ts'],
    platform: 'node',
    bundle: true,
    external: ['electron'],
    outfile: join(dir, 'config.cjs'),
  });
  for (const phase of ['desktop', 'pair', 'resume', 'reader', 'saved', 'workspace', 'relay']) {
    const r = spawnSync(electron, [join(import.meta.dirname, 'check.cjs'), dir, phase], {
      env,
      stdio: 'inherit',
      timeout: 35000,
      windowsHide: true,
    });
    if (r.status !== 0) throw r.error ?? Error(phase + ' failed');
  }
} finally {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
}
