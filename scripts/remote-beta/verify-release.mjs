// Offline GitHub fixture, actual updater and actual installer bytes. Never executes Setup.
import { buildSync } from 'esbuild';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync, createReadStream } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Readable } from 'node:stream';

export async function verifyUpdate({ root, file, name, tag, version, notes, digest, size }) {
  const temp = mkdtempSync(join(tmpdir(), 'hh-verify-release-'));
  const oldFetch = globalThis.fetch;
  const vars = ['TMP', 'TEMP', 'TMPDIR'].map((k) => [k, process.env[k]]);
  try {
    const entry = join(temp, 'updater.cjs');
    buildSync({
      entryPoints: [join(root, 'electron/core/updater.ts')],
      bundle: true,
      platform: 'node',
      format: 'cjs',
      external: ['electron'],
      outfile: entry,
    });
    const { AppUpdater, extractSha256FromNotes } = createRequire(import.meta.url)(entry);
    assert.equal(extractSha256FromNotes(notes, name), digest);
    for (const [k] of vars) process.env[k] = temp;
    assert.equal(tmpdir(), temp);
    const browser_download_url =
      'https://github.com/muyibuyiya/half-harness/releases/download/' + tag + '/' + name;
    const asset = {
      name,
      size,
      browser_download_url,
      state: 'uploaded',
      digest: 'sha256:' + digest,
    };
    const row = { tag_name: tag, prerelease: true, draft: false, body: notes, assets: [asset] };
    let ranges = 0;
    globalThis.fetch = async (url, init) => {
      if (url === 'https://api.github.com/repos/muyibuyiya/half-harness/releases?per_page=50')
        return Response.json([row]);
      assert.equal(url, browser_download_url);
      const range = new Headers(init.headers).get('range');
      const [, a, b] = /^bytes=(\d+)-(\d+)$/.exec(range);
      const start = Number(a),
        end = Number(b);
      assert.ok(end >= start && end < size);
      ranges++;
      return new Response(Readable.toWeb(createReadStream(file, { start, end })), {
        status: 206,
        headers: {
          'content-range': 'bytes ' + a + '-' + b + '/' + size,
          'content-length': String(end - start + 1),
        },
      });
    };
    const match = /^v(.+-beta\.)(\d+)$/.exec(tag);
    if (match && Number(match[2]) > 1) {
      const prior = new AppUpdater(match[1] + (Number(match[2])-1), () => {}, 'win32', 'x64');
      prior.setChannel('beta', true);
      const next = await prior.checkForUpdates();
      assert.equal(next.status, 'available', next.error);
      assert.equal(next.latestVersion, tag.slice(1));
      assert.equal(next.expectedSha256,digest);
    }
    const current = new AppUpdater(tag.slice(1), () => {}, 'win32', 'x64');
    current.setChannel('beta', true);
    assert.equal((await current.checkForUpdates()).status,'up-to-date');
    const updater = new AppUpdater(version, () => {}, 'win32', 'x64');
    updater.setChannel('beta');
    const check = await updater.checkForUpdates();
    assert.equal(check.status, 'available', check.error);
    assert.equal(check.latestVersion, tag.slice(1));
    assert.equal(check.expectedSha256, digest);
    const result = await updater.downloadUpdate(check);
    assert.equal(result.ok, true, result.error);
    assert.equal(result.sha256, digest);
    assert.equal(ranges, 5);
    assert.equal(updater.getState().progress.stage, 'ready');
    const options = { isPackaged: false, installerPath: result.filePath, execPath: '' };
    assert.equal((await updater.launchInstallerForUpdate(options)).mode, 'dev_reveal');
    updater.setChannel('stable');
    assert.equal((await updater.launchInstallerForUpdate(options)).ok, false);
    console.log(
      'Offline Beta discovery, four ranges, real installer SHA-256 and channel reset passed.',
    );
  } finally {
    globalThis.fetch = oldFetch;
    for (const [k, v] of vars) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
  }
}
