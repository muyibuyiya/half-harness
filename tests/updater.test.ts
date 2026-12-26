import crypto from 'node:crypto';
import { mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AppUpdater, compareSemver, extractSha256FromNotes } from '../electron/core/updater';

describe('AppUpdater utilities', () => {
  it('compares semantic versions including v-prefix and prereleases accurately', () => {
    expect(compareSemver('1.1.0', '1.0.0')).toBeGreaterThan(0);
    expect(compareSemver('v1.2.0', '1.1.9')).toBeGreaterThan(0);
    expect(compareSemver('1.1.0', 'v1.1.0')).toBe(0);
    expect(compareSemver('1.1.0', '1.1.0-rc.1')).toBeGreaterThan(0);
    expect(compareSemver('1.0.0', '1.1.0')).toBeLessThan(0);
  });

  it('extracts published SHA-256 checksum from GitHub release notes', () => {
    const hash = 'a'.repeat(64);
    expect(extractSha256FromNotes(`SHA-256: \`${hash}\``)).toBe(hash);
    expect(extractSha256FromNotes(`Release notes without hash`)).toBeUndefined();
  });

  it('reuses a verified cached installer on disk and persists ready state across view switches', async () => {
    const assetName = `Half-Harness-test-cache-${Date.now()}-Setup.exe`;
    const cacheDir = path.join(os.tmpdir(), 'HalfHarnessUpdates');
    mkdirSync(cacheDir, { recursive: true });
    const cachedPath = path.join(cacheDir, assetName);
    const payload = Buffer.from('mock-installer-binary-payload');
    const expectedSha = crypto.createHash('sha256').update(payload).digest('hex');
    writeFileSync(cachedPath, payload);

    try {
      const events: string[] = [];
      const updater = new AppUpdater('1.1.1', (ev) => events.push(ev.stage));
      const res = await updater.downloadUpdate({
        downloadUrl: `https://github.com/muyibuyiya/half-harness/releases/download/v1.1.2/${assetName}`,
        assetName,
        expectedSha256: expectedSha
      });

      expect(res.ok).toBe(true);
      expect(res.filePath).toBe(cachedPath);
      expect(res.sha256).toBe(expectedSha);
      expect(events).toEqual(['ready']);
      expect(updater.getState().progress?.stage).toBe('ready');
      expect(updater.getState().progress?.filePath).toBe(cachedPath);
    } finally {
      try {
        unlinkSync(cachedPath);
      } catch {
        // ignore cleanup
      }
    }
  });
});
