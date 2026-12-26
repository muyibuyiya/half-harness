import { build } from 'esbuild';
import { mkdirSync, writeFileSync, copyFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { mobileAssets } from './web.mjs';

const out = resolve('release/hh-v2-service');
mkdirSync(join(out, 'web'), { recursive: true });
for (const [name, [, data]] of await mobileAssets()) {
  const file = name === '/' ? 'index.html' : name.slice(1);
  if (!/^[a-z0-9.-]+$/.test(file)) throw Error('Unexpected mobile asset');
  writeFileSync(join(out, 'web', file), data);
}
for (const name of ['compose.yaml', 'Caddyfile'])
  copyFileSync(new URL(name, import.meta.url), join(out, name));
await build({
  entryPoints: ['scripts/remote-beta/relay/production.mjs'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  banner: {
    js: "import { createRequire } from 'node:module';const require = createRequire(import.meta.url);",
  },
  external: ['bufferutil', 'utf-8-validate'],
  outfile: join(out, 'relay.mjs'),
});
