import { describe, expect, it } from 'vitest';
import { compareSemver, extractSha256FromNotes } from '../electron/core/updater';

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
});
