import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { mkdirSync, copyFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { clientHash } from './enroll.mjs';

export async function packageRemote(appDir, unified = false) {
  const dir = join(appDir, 'scripts/remote-beta');
  mkdirSync(dir, { recursive: true });
  for (const file of [
    ...(unified ? [] : ['windows.mjs', 'enroll.mjs']),
    'bridge.mjs',
    'saved.mjs',
    'settings.mjs',
    'controller.mjs',
    'live.mjs',
    'index.html',
    'reader.js',
    'demo.js',
    'app.js',
    'style.css',
    'manifest.webmanifest',
    'icon192.png',
  ])
    copyFileSync(new URL(file, import.meta.url), join(dir, file));
  if (unified) {
    await build({
      entryPoints: ['scripts/remote-beta/relay/client.mjs'],
      platform: 'node',
      format: 'esm',
      bundle: true,
      banner: {
        js: "import { createRequire } from 'node:module';const require = createRequire(import.meta.url);",
      },
      external: ['../saved.mjs', 'bufferutil', 'utf-8-validate'],
      outfile: join(dir, 'relay/client.mjs'),
    });
    for (const file of ['ws/LICENSE', 'jose/LICENSE.md']) {
      copyFileSync(
        join('scripts/remote-beta/node_modules', file),
        join(dir, 'relay', file.replace('/', '-')),
      );
    }
  } else {
    for (const file of ['hh-tunwg.exe', 'NOTICES.txt'])
      copyFileSync(join('release/remote-beta-tools', file), join(dir, file));
    if (
      createHash('sha256')
        .update(readFileSync(join(dir, 'hh-tunwg.exe')))
        .digest('hex') !== clientHash
    )
      throw Error('Unexpected remote client build');
  }
  await build({
    entryPoints: ['scripts/remote-beta/markdown.js'],
    bundle: true,
    minify: true,
    platform: 'browser',
    format: 'esm',
    outfile: join(dir, 'markdown.bundle.js'),
  });
  await build({
    entryPoints: ['./scripts/remote-beta/node_modules/qrcode/lib/index.js'],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    outfile: join(dir, 'node_modules/qrcode/index.js'),
  });
  copyFileSync(
    'scripts/remote-beta/node_modules/qrcode/license',
    join(dir, 'node_modules/qrcode/LICENSE'),
  );
}
