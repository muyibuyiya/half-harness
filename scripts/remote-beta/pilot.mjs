// Maintainer-only pilot. No SSH credentials or relay secrets distributed with HH.
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { betaBridge } from './windows.mjs';
import { controls } from './bridge.mjs';

const [auth, contact] = execFileSync(
  'ssh',
  [
    '-o',
    'BatchMode=yes',
    '-o',
    'StrictHostKeyChecking=yes',
    'hh-beta',
    'cd ~/hh-remote-beta/deploy && cat auth contact.env',
  ],
  { encoding: 'utf8', windowsHide: true },
)
  .trim()
  .split(/\r?\n/);
const pilot = await betaBridge(
  process.argv[2],
  join(homedir(), '.hh-remote-beta', 'pilot'),
  auth,
  contact?.replace(/^TUNWG_SSL_EMAIL=/, ''),
);
console.log('Half Harness Remote Beta · Lumen 示例', pilot.origin);
const cli = await controls(pilot.app);
cli.on('close', pilot.stop);
pilot.child.once('exit', () => cli.close());
process.once('SIGINT', () => cli.close());
