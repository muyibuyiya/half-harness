import { createHash } from 'node:crypto';
import { cpSync, readdirSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { rcedit } from 'rcedit';

const ROOT = process.cwd();
const PKG = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const unified = process.argv.includes("--unified-beta");
const DISPLAY_VERSION = String(unified ? PKG.remoteBetaVersion : PKG.version);
if (unified && !/^\d+\.\d+\.\d+-beta\.(0|[1-9]\d*)$/.test(DISPLAY_VERSION))
  throw Error('Expected X.Y.Z-beta.N for the unified Windows build');
const PE_VERSION = `${DISPLAY_VERSION.split('-')[0]}.0`;
const remoteBeta = unified || process.argv.includes("--remote-beta");
const RELEASE_NAME = `Half-Harness-${DISPLAY_VERSION}` + (unified ? "-unified-beta" : remoteBeta ? "-remote-beta" : "");
const BUILD_ROOT = unified ? path.join(ROOT, 'release', '.unified-build') : ROOT;
const OUT_DIR = path.join(ROOT, 'release', RELEASE_NAME);
// Electron 44 downloads its binary on first resolution, including on a clean npm ci.
const require = createRequire(import.meta.url);
const ELECTRON_DIST = path.dirname(require('electron'));
const expectedRuntime = require('electron/package.json').version;
const getRuntime = dir => {
  const file = path.join(dir, 'version');
  return existsSync(file) ? readFileSync(file, 'utf8').trim() : null;
};
if (getRuntime(ELECTRON_DIST) !== expectedRuntime || expectedRuntime !== PKG.devDependencies.electron) {
  throw new Error('Electron runtime does not match the pinned version. Run npm ci and retry.');
}

if (!existsSync(path.join(ELECTRON_DIST, 'electron.exe'))) {
  throw new Error(`Electron runtime not found at ${ELECTRON_DIST}`);
}
if (!existsSync(path.join(BUILD_ROOT, 'dist', 'index.html'))) {
  throw new Error('dist/index.html missing. Run `npm run build` first.');
}
if (!existsSync(path.join(BUILD_ROOT, 'dist-electron', 'runtime.cjs'))) {
  throw new Error('dist-electron/runtime.cjs missing. Run npm run build first.');
}
if (!existsSync(path.join(BUILD_ROOT, 'dist-electron', 'main.cjs'))) {
  throw new Error('dist-electron/main.cjs missing. Run `npm run build` first.');
}

const dstExe = path.join(OUT_DIR, 'Half Harness.exe');
const previousRuntime = getRuntime(OUT_DIR);
let inPlaceRefresh = false;

console.log(`Packaging standalone release into: ${OUT_DIR}`);
try {
  rmSync(OUT_DIR, { recursive: true, force: true });
} catch (err) {
  const code = (err && typeof err === 'object' && 'code' in err ? String(err.code) : '') || '';
  if ((code === 'EPERM' || code === 'EBUSY') && existsSync(dstExe) && previousRuntime === expectedRuntime) {
    console.warn(
      'Half Harness.exe is currently running; performing clean in-place refresh of resources/app/...'
    );
    inPlaceRefresh = true;
  } else {
    throw err;
  }
}

if (!inPlaceRefresh) {
  mkdirSync(OUT_DIR, { recursive: true });
  cpSync(ELECTRON_DIST, OUT_DIR, { recursive: true });

  const srcExe = path.join(OUT_DIR, 'electron.exe');
  renameSync(srcExe, dstExe);

  // Patch Windows PE icon & product metadata on Half Harness.exe
  const iconIco = path.join(ROOT, 'assets', 'icon.ico');
  if (existsSync(iconIco)) {
    console.log(`Patching executable icon with ${iconIco}...`);
    await rcedit(dstExe, {
      icon: iconIco,
      'version-string': {
        CompanyName: 'Half Harness',
        FileDescription: 'Half Harness',
        ProductName: 'Half Harness',
        OriginalFilename: 'Half Harness.exe',
        InternalName: 'Half Harness'
      },
      'file-version': PE_VERSION,
      'product-version': PE_VERSION
    });
  }

  const defaultAsar = path.join(OUT_DIR, 'resources', 'default_app.asar');
  if (existsSync(defaultAsar)) {
    rmSync(defaultAsar, { force: true });
  }
}

const appDir = path.join(OUT_DIR, 'resources', 'app');
mkdirSync(appDir, { recursive: true });

const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const includeUnifiedRemote = unified || !remoteBeta;
const releasePkg = {
  ...(remoteBeta ? { hhRemoteBeta: true } : {}),
  ...(includeUnifiedRemote ? { hhUnifiedRelay: true } : {}),
  name: pkg.name,
  productName: pkg.productName ?? 'Half Harness',
  version: DISPLAY_VERSION,
  main: 'dist-electron/main.cjs'
};
writeFileSync(path.join(appDir, 'package.json'), JSON.stringify(releasePkg, null, 2), 'utf8');

rmSync(path.join(appDir, 'dist'), { recursive: true, force: true });
rmSync(path.join(appDir, 'dist-electron'), { recursive: true, force: true });
cpSync(path.join(BUILD_ROOT, 'dist'), path.join(appDir, 'dist'), { recursive: true });
// The next installer may retire only these exact, unchanged frontend assets.
const distDir = path.join(appDir, 'dist');
const chunkDir = path.join(distDir, 'assets');
const assets = readdirSync(chunkDir)
  .filter(name => /\.(js|css)$/.test(name))
  .sort()
  .map(name => createHash('sha256').update(readFileSync(path.join(chunkDir, name))).digest('hex') + '  ' + name);
writeFileSync(path.join(distDir, 'hh-assets.sha256'), assets.join('\n') + '\n', 'utf8');

cpSync(path.join(BUILD_ROOT, 'dist-electron'), path.join(appDir, 'dist-electron'), {
  recursive: true
});
if (process.platform === 'win32' && !existsSync(path.join(appDir, 'dist-electron', 'hh-computer.exe'))) {
  throw Error('Missing Windows HalfSky helper (hh-computer.exe). Rebuild on Windows.');
}
if (existsSync(path.join(ROOT, 'assets'))) {
  cpSync(path.join(ROOT, 'assets'), path.join(appDir, 'assets'), { recursive: true });
}

// Bundle native N-API PTY module (@lydell/node-pty + platform prebuild) for real ConPTY terminal
const lydellSrc = path.join(ROOT, 'node_modules', '@lydell');
if (existsSync(lydellSrc)) {
  const lydellDst = path.join(appDir, 'node_modules', '@lydell');
  rmSync(lydellDst, { recursive: true, force: true });
  mkdirSync(path.dirname(lydellDst), { recursive: true });
  cpSync(lydellSrc, lydellDst, { recursive: true });
}

// Bundle @vscode/ripgrep native binary for fast .gitignore-aware codebase search
const vscodeSrc = path.join(ROOT, 'node_modules', '@vscode');
if (existsSync(vscodeSrc)) {
  const vscodeDst = path.join(appDir, 'node_modules', '@vscode');
  rmSync(vscodeDst, { recursive: true, force: true });
  mkdirSync(path.dirname(vscodeDst), { recursive: true });
  cpSync(vscodeSrc, vscodeDst, { recursive: true });
}

writeFileSync(
  path.join(OUT_DIR, 'VERSION.txt'),
  `Half Harness ${DISPLAY_VERSION} (${unified ? "Beta" : pkg.version})\nBuilt: ${new Date().toISOString()}\nRun "Half Harness.exe" to launch.\n`,
  'utf8'
);

if (remoteBeta || includeUnifiedRemote) {
  const { packageRemote } = await import('./remote-beta/package.mjs');
  await packageRemote(appDir, includeUnifiedRemote);
}

console.log(
  inPlaceRefresh
    ? `In-place app bundle refreshed: ${dstExe} (relaunch Half Harness.exe to load updates)`
    : `Standalone package ready: ${dstExe}`
);
