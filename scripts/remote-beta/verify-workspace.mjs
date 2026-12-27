import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import electron from 'electron';

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
const assistants = process.argv.includes('--assistants');
const temp = mkdtempSync(join(tmpdir(), 'hh-accept-'));
try {
  const env = { ...process.env, TEMP: temp, TMP: temp, TMPDIR: temp };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawnSync(
    electron,
    [join(import.meta.dirname, 'device-lab.cjs'), '--check', '--encrypted', assistants ? '--assistants' : '--workflow'],
    { env, windowsHide: true, timeout: 85000, encoding: 'utf8' },
  );
  const result = child.stdout || '';
  console.log(result.trim());
  if (child.status !== 0 || !result.includes(assistants ? 'Assistant acceptance passed' : 'Workspace acceptance passed')) {
    console.error((child.stderr || '').slice(-900).replace(/[\w-]{30,}/g, '[redacted]'));
    process.exitCode = 1;
  }
} finally {
  rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
}
