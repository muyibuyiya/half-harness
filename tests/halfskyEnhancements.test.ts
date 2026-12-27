import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isSensitivePrivacyWindow, redactRgbaRegions } from '../electron/core/computerRedact';
import { HalfSkyAppNotesStore, resolveInstantAction } from '../electron/core/computerAppNotes';
import type { ActionMenu } from '../shared/computer';

describe('HalfSky privacy redaction, instant matcher, and app notes', () => {
  it('blocks password managers and OS security dialogs from capture', () => {
    expect(isSensitivePrivacyWindow('1Password — Personal Vault')).toBe(true);
    expect(isSensitivePrivacyWindow('Bitwarden')).toBe(true);
    expect(isSensitivePrivacyWindow('KeePassXC - passwords.kdbx')).toBe(true);
    expect(isSensitivePrivacyWindow('Windows Security')).toBe(true);
    expect(isSensitivePrivacyWindow('系统密码管理器')).toBe(true);

    expect(isSensitivePrivacyWindow('Notepad - notes.txt')).toBe(false);
    expect(isSensitivePrivacyWindow('Visual Studio Code')).toBe(false);
  });

  it('blacks out overlapping sensitive rects on raw RGBA buffers', () => {
    const rgba = new Uint8Array(20 * 20 * 4).fill(200);
    const count = redactRgbaRegions(rgba, 20, 20, [
      { x: 5, y: 5, width: 6, height: 6 },
      { x: 50, y: 50, width: 10, height: 10 } // outside frame
    ]);
    expect(count).toBe(1);
    // Inside redacted rect (6,6) -> (0,0,0,255)
    const inside = (6 * 20 + 6) * 4;
    expect([rgba[inside], rgba[inside + 1], rgba[inside + 2], rgba[inside + 3]]).toEqual([0, 0, 0, 255]);
    // Outside redacted rect (1,1) -> untouched (200)
    const outside = (1 * 20 + 1) * 4;
    expect(rgba[outside]).toBe(200);
  });

  it('resolves unambiguous instant zero-vision actions and defers ambiguous ones to vision model', () => {
    const menu: ActionMenu = {
      app: 'Demo',
      title: 'Demo',
      controls: [
        { action: 'click', label: 'Preview', x: 20, y: 20 },
        { action: 'click', label: 'Save', x: 50, y: 20 },
        { action: 'down', label: '', x: 50, y: 60 },
        { action: 'click', label: 'Item', x: 10, y: 80 },
        { action: 'click', label: 'Item', x: 30, y: 80 }
      ]
    };

    expect(resolveInstantAction('点击 Preview', menu)).toBe(0);
    expect(resolveInstantAction('click Save', menu)).toBe(1);
    expect(resolveInstantAction('向下滚动', menu)).toBe(2);
    // Ambiguous duplicate label returns null (defers to vision model)
    expect(resolveInstantAction('click Item', menu)).toBeNull();
    // Descriptive goal returns null (defers to vision model)
    expect(resolveInstantAction('Find Preview', menu)).toBeNull();
  });

  it('provides built-in Windows app notes and persists custom user tips', () => {
    const dir = mkdtempSync(join(tmpdir(), 'hh-app-notes-'));
    try {
      const file = join(dir, 'notes.json');
      const store = new HalfSkyAppNotesStore(file);
      expect(store.getTips('msedge.exe').length).toBeGreaterThan(0);
      expect(store.addTip('Notepad.exe', 'Press F5 to insert timestamp')).toBe(true);

      const reloaded = new HalfSkyAppNotesStore(file);
      expect(reloaded.getTips('notepad')).toContain('Press F5 to insert timestamp');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
