import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { build } from 'esbuild';
import { mkdirSync, readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const unified = process.env.HH_UNIFIED_BETA === '1';
const version = unified ? pkg.remoteBetaVersion : pkg.version;
const out = unified ? 'release/.unified-build/dist-electron' : 'dist-electron';
const define = {
  __APP_VERSION__: JSON.stringify(version)
};

mkdirSync(out, { recursive: true });

if (process.platform === 'win32') {
  const fx = join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319');
  execFileSync(join(fx, 'csc.exe'), [
    '/nologo', '/utf8output', '/codepage:65001', '/optimize+', '/platform:x64',
    '/out:' + join(out, 'hh-computer.exe'), '/r:System.Web.Extensions.dll',
    ...['UIAutomationClient', 'UIAutomationTypes', 'WindowsBase'].map(lib => '/r:' + join(fx, 'WPF', lib + '.dll')),
    join('electron','native','ComputerStep.cs'), join('electron','native','ForegroundStep.cs'), join('electron','native','InputStep.cs')
  ], { stdio:'inherit', windowsHide:true });
}

await Promise.all([
  build({
    entryPoints: ['electron/runtime.ts'],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    outfile: out + '/runtime.cjs',
    define,
    sourcemap: true,
    target: 'node22'
  }),
  build({
    entryPoints: ['electron/main.ts'],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    outfile: out + '/main.cjs',
    external: ['electron', '@lydell/node-pty', '@vscode/ripgrep'],
    define,
    sourcemap: true,
    target: 'node22'
  }),
  build({
    entryPoints: ['electron/preload.ts'],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    outfile: out + '/preload.cjs',
    external: ['electron'],
    define,
    sourcemap: true,
    target: 'node22'
  })
]);

console.log(`Built electron main & preload v${version} into ${out}/`);
