const { app, safeStorage } = require('electron');
const { join, resolve } = require('node:path');
const { mkdirSync } = require('node:fs');
const { pathToFileURL } = require('node:url');
const { once } = require('node:events');
const dir = join(app.getPath('temp'), 'hh-g1-isolated-smoke');
mkdirSync(dir, { recursive: true });
app.setPath('userData', dir);
const base = resolve(process.argv[2], 'scripts/remote-beta');
app
  .whenReady()
  .then(async () => {
    const { deviceBridge } = await import(pathToFileURL(join(base, 'windows.mjs')));
    const { createRemoteSettings } = await import(pathToFileURL(join(base, 'settings.mjs')));
    let first;
    for (let i = 0; i < 2; i++) {
      const connection = await deviceBridge(join(base, 'hh-tunwg.exe'), dir, safeStorage, () => {});
      try {
        console.log('connected', i);
        if (first && first !== connection.origin) throw Error('Origin changed');
        first = connection.origin;
        for (let j = 0; j < 4; j++) {
          try {
            const res = await fetch(first + '/remote', {
              redirect: 'error',
              signal: AbortSignal.timeout(25000),
            });
            if (res.status !== 503 || !(await res.text()).includes('电脑尚未开启共享'))
              throw Error('Unexpected response ' + res.status);
            console.log('TLS and closed sharing verified');
            break;
          } catch (err) {
            console.log(err.cause?.code || err.name);
            if (j === 3) throw err;
            await new Promise((r) => setTimeout(r, 3000));
          }
        }
        const settings = createRemoteSettings({
          profile: dir,
          getStore: () => ({ projects: [], conversations: [] }),
          connect: async () => connection,
        });
        const state = await settings.command({
          kind: 'start',
          confirmedScope: 'all-projects-and-independent',
          access: 'read',
        });
        if (!state.enabled || !state.image?.startsWith('data:image/png') || !state.code)
          throw Error('Pairing UI unavailable');
        const page = await fetch(first + '/remote', { signal: AbortSignal.timeout(15000) });
        if (!page.ok || !page.url.startsWith(first + '/read/')) throw Error('Reader unavailable');
        await page.text();
        console.log('QR and fixed address verified');
      } finally {
        const done =
          connection.child.exitCode === null && !connection.child.signalCode
            ? once(connection.child, 'exit')
            : Promise.resolve();
        connection.stop();
        await done;
      }
    }
    console.log('same origin after restart');
    app.exit(0);
  })
  .catch((err) => {
    console.error(err.message, err.cause?.code);
    app.exit(1);
  });
