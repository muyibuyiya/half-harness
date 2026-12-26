// Run with Electron. Only the public routing ID and a digest leave the profile.
const { app, safeStorage } = require('electron');
const { join } = require('node:path');
const { createHash } = require('node:crypto');
const { mkdirSync, writeFileSync } = require('node:fs');
const dir = join(app.getPath('appData'), 'Half Harness Beta Relay Lab');
mkdirSync(dir, { recursive: true });
mkdirSync(join(dir, 'enrollment'), { recursive: true });
app.setPath('userData', join(dir, 'enrollment'));
app
  .whenReady()
  .then(async () => {
    const { loadHost } = await import('./lab.mjs');
    const { id, token } = await loadHost(dir, safeStorage);
    writeFileSync(
      join(dir, 'registration.json'),
      JSON.stringify({ id, hash: createHash('sha256').update(token).digest('hex') }),
      { mode: 0o600 },
    );
    app.exit(0);
  })
  .catch(() => app.exit(1));
