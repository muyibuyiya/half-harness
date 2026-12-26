import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = process.cwd();
const args = new Set(process.argv.slice(2));
const wantInstall = args.has('--install');
const wantDmg = !args.has('--app-only');

if (process.platform !== 'darwin') {
  console.error(
    [
      'Half Harness macOS self-packaging must be run on a macOS machine.',
      `Current host platform: ${process.platform} (${process.arch}).`,
      '',
      'On macOS (Apple Silicon or Intel), run:',
      '  git clone https://github.com/muyibuyiya/half-harness.git',
      '  cd half-harness',
      '  npm ci',
      '  npm run package:mac',
      '',
      'Optional flags:',
      '  npm run package:mac -- --install    Copy built Half Harness.app into /Applications',
      '  npm run package:mac -- --app-only   Build .app bundle only (skip .dmg)'
    ].join('\n')
  );
  process.exit(1);
}

function run(cmd, cmdArgs) {
  const res = spawnSync(cmd, cmdArgs, {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: 'false' }
  });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

console.log(`[Half Harness] Building renderer + Electron runtime for macOS (${os.arch()})...`);
run('npm', ['run', 'build']);

const builderArgs = ['electron-builder', '--config', 'electron-builder.yml', '--mac', '--publish', 'never'];
if (!wantDmg) {
  builderArgs.push('--dir');
} else {
  builderArgs.push('dmg');
}

console.log(`[Half Harness] Packaging local macOS bundle (${wantDmg ? '.app + .dmg' : '.app only'})...`);
run('npx', builderArgs);

const outRoot = path.join(ROOT, 'release', 'cross-platform');
const appDirCandidates = ['mac-arm64', 'mac', 'mac-x64']
  .map((sub) => path.join(outRoot, sub, 'Half Harness.app'))
  .filter((p) => existsSync(p));

const builtApp = appDirCandidates[0];
const dmgFile = existsSync(outRoot)
  ? readdirSync(outRoot).find((name) => name.endsWith('.dmg'))
  : undefined;

console.log('');
console.log('=== Half Harness macOS local build complete ===');
if (builtApp) console.log(`App bundle : ${builtApp}`);
if (dmgFile) console.log(`DMG image  : ${path.join(outRoot, dmgFile)}`);

if (wantInstall && builtApp) {
  const targetApp = '/Applications/Half Harness.app';
  console.log(`Installing to ${targetApp}...`);
  rmSync(targetApp, { recursive: true, force: true });
  cpSync(builtApp, targetApp, { recursive: true });
  console.log('Installed! You can launch Half Harness directly from Applications or Spotlight.');
} else if (builtApp) {
  console.log('Tip: Run `npm run package:mac -- --install` to copy directly into /Applications.');
  console.log('Because this bundle was built locally on your Mac, it has no Gatekeeper quarantine flag.');
}
