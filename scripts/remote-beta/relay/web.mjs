import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { assets } from '../bridge.mjs';
import { fileURLToPath } from 'node:url';

export async function mobileAssets() {
  const files = new Map(assets);
  const { outputFiles } = await build({
    absWorkingDir: fileURLToPath(new URL('../', import.meta.url)),
    entryPoints: ['app.js'],
    inject: ['./relay/mobile.mjs'],
    bundle: true,
    platform: 'browser',
    format: 'esm',
    minify: true,
    write: false,
  });
  const portal = await build({
    absWorkingDir: fileURLToPath(new URL('../', import.meta.url)),
    entryPoints: ['relay/portal.js'],
    bundle: true,
    platform: 'browser',
    format: 'esm',
    minify: true,
    write: false,
  });
  const entry =
    "if(location.pathname==='/') {await import('/portal.js')} else {await import('/client.js')}";
  files.set('/portal.js', ['text/javascript', Buffer.from(portal.outputFiles[0].contents)]);
  files.set('/style.css', [
    'text/css',
    Buffer.concat([
      files.get('/style.css')[1],
      readFileSync(new URL('./portal.css', import.meta.url)),
    ]),
  ]);
  files.set('/licenses.txt', [
    'text/plain',
    Buffer.concat(
      ['jsqr/LICENSE', 'jose/LICENSE.md'].map((name) =>
        readFileSync(new URL('../node_modules/' + name, import.meta.url)),
      ),
    ),
  ]);
  files.set('/app.js', ['text/javascript', Buffer.from(entry)]);
  files.set('/client.js', ['text/javascript', Buffer.from(outputFiles[0].contents)]);
  return files;
}
