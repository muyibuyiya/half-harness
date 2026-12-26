import { build } from 'esbuild';
import { mkdirSync, readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const define = {
  __APP_VERSION__: JSON.stringify(pkg.version)
};

mkdirSync('dist-electron', { recursive: true });

await Promise.all([
  build({
    entryPoints: ['electron/runtime.ts'],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    outfile: 'dist-electron/runtime.cjs',
    define,
    sourcemap: true,
    target: 'node22'
  }),
  build({
    entryPoints: ['electron/main.ts'],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    outfile: 'dist-electron/main.cjs',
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
    outfile: 'dist-electron/preload.cjs',
    external: ['electron'],
    define,
    sourcemap: true,
    target: 'node22'
  })
]);

console.log(`Built electron main & preload v${pkg.version} into dist-electron/`);
