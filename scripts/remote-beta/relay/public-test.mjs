import electron from 'electron';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'hh-public-verify-'));
try {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const p = spawnSync(electron, [join(import.meta.dirname, '../check.cjs'), dir, 'public-relay'], {
    env,
    windowsHide: true,
    timeout: 90000,
    encoding: 'utf8',
  });
  const clean = (s) =>
    s
      ?.replace(/https?:\/\/[^\s]+/g, '[URL]')
      .replace(/[\w-]{30,}/g, '[redacted]')
      .slice(-750);
  console.log(clean(p.stdout));
  if (p.status !== 0 || !p.stdout.includes('Encrypted relay pairing')) {
    console.error('Public test failed', p.status, p.signal, clean(p.stderr));
    process.exitCode = 1;
  }
} finally {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
}
