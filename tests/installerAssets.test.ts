import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';

const compiler = path.join(process.env.SystemRoot ?? 'C:/Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');

it.skipIf(process.platform !== 'win32' || !existsSync(compiler))(
  'retires only obsolete, unmodified Vite assets after a successful overlay',
  () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'hh-overlay-'));
    try {
      const dist = path.join(dir, 'resources/app/dist');
      const assets = path.join(dist, 'assets');
      mkdirSync(assets, { recursive: true });
      writeFileSync(path.join(dir, 'Half Harness.exe'), '');
      const digest = createHash('sha256').update('built').digest('hex');
      const files = ['index-aaaaaaaa.js', 'TerminalView-bbbbbbbb.css', 'react-cccccccc.js'];
      for (const f of files) writeFileSync(path.join(assets, f), 'built');
      writeFileSync(path.join(assets, files[1]), 'customized');
      writeFileSync(path.join(assets, 'custom-dddddddd.js'), 'built');
      writeFileSync(path.join(dist, 'outside-eeeeeeee.js'), 'built');
      writeFileSync(path.join(dist, 'hh-assets.sha256'),
        [...files, '../outside-eeeeeeee.js'].map(f => digest + '  ' + f).join('\n'));
      writeFileSync(path.join(dir, 'next'), digest + '  ' + files[2]);
      const source = path.join(dir, 'Test.cs');
      const exe = path.join(dir, 'Test.exe');
      writeFileSync(source, `
        using System.IO;
        using HalfHarnessSetup;
        class Test {
          static void Main() {
            var old = AssetCleanup.Capture(".");
            File.Copy("next", "resources/app/dist/hh-assets.sha256", true);
            AssetCleanup.Retire(".", old);
          }
        }
      `);
      execFileSync(compiler, ['/nologo', '/out:' + exe, path.resolve('installer/HalfHarnessSetup/AssetCleanup.cs'), source], { windowsHide: true });
      execFileSync(exe, [], { cwd: dir, windowsHide: true });
      expect(readdirSync(assets).sort()).toEqual([files[1], files[2], 'custom-dddddddd.js'].sort());
      expect(existsSync(path.join(dist, 'outside-eeeeeeee.js'))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 15000
);
