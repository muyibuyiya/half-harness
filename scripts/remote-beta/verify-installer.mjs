// Build a separate WPF test entry point. This never runs Setup on the host.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { compileInstaller } from '../compile-installer.mjs';

const root = process.cwd();
const { version, remoteBetaVersion } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const base = join(root, 'release', 'Half-Harness-' + version);
const beta = join(root, 'release', 'Half-Harness-' + remoteBetaVersion + '-unified-beta-Setup.exe');
const stable = base + '-Setup.exe';
if (!existsSync(beta) || !existsSync(stable))
  throw Error('Build the Windows stable and unified Beta installers first');
const temp = mkdtempSync(join(tmpdir(), 'hh-setup-test-'));
try {
  const exe = join(temp, 'installer-check.exe');
  compileInstaller(root, remoteBetaVersion, temp, exe, {
    testSource: join(import.meta.dirname, 'installer-check.cs'),
  });
  execFileSync(exe, [stable, beta], {
    cwd: temp,
    timeout: 90000,
    stdio: 'inherit',
    windowsHide: true,
  });
} finally {
  rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
}
