// HalfSky zero-vision instant action matcher & per-app operational notes
// (inspired by Freefall instant.py + app_notes.py).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { ActionMenu } from '../../shared/computer';

export interface AppNoteEntry {
  app: string;
  tips: string[];
  updatedAt: number;
}

const BUILTIN_APP_NOTES: Record<string, string[]> = {
  msedge: [
    'Use Ctrl+L to focus address bar, Ctrl+T for new tab, Ctrl+W to close tab.',
    'Web page buttons may not expose UIA InvokePattern; fall back to OCR/vision coordinates when needed.'
  ],
  chrome: [
    'Use Ctrl+L for address bar and Alt+Left / Alt+Right for history navigation.',
    'Prefer keyboard shortcuts for tab management over clicking small close icons.'
  ],
  code: [
    'Use Ctrl+Shift+P for Command Palette and Ctrl+P for Quick Open.',
    'Editor canvas is custom-rendered; use keyboard navigation or command palette rather than UIA tree.'
  ],
  notepad: [
    'Windows 11 Notepad supports tabs (Ctrl+T, Ctrl+W) and standard Edit UIA controls.',
    'Use Ctrl+S to save; avoid closing unsaved tabs without user confirmation.'
  ],
  explorer: [
    'Use Alt+D to focus path bar, Backspace/Alt+Left to go back, F2 to rename.'
  ]
};

/**
 * Deterministic zero-vision matcher: when the user's goal directly names a single
 * unambiguous safe UIA control (or scroll direction), returns its menu index
 * immediately in <1ms with zero vision model call or token cost.
 */
export function resolveInstantAction(goal: string, menu: ActionMenu): number | null {
  if (!goal || !menu?.controls?.length) return null;
  const normalized = goal.trim().toLowerCase();
  if (!normalized || normalized.length > 120) return null;

  // 1. Direct scroll intent when there is a single matching scroll control
  const scrollMap: Array<{ re: RegExp; action: 'up' | 'down' | 'left' | 'right' }> = [
    { re: /^(向下滚动|往下滚|下一页|scroll down|page down)$/i, action: 'down' },
    { re: /^(向上滚动|往上滚|上一页|scroll up|page up)$/i, action: 'up' },
    { re: /^(向右滚动|往右滚|scroll right)$/i, action: 'right' },
    { re: /^(向左滚动|往左滚|scroll left)$/i, action: 'left' }
  ];
  for (const s of scrollMap) {
    if (s.re.test(normalized)) {
      const matches = menu.controls
        .map((c, i) => ({ c, i }))
        .filter(({ c }) => c.action === s.action);
      if (matches.length === 1) return matches[0].i;
    }
  }

  // 2. Direct click/check/select intent matching an exact unique named control
  const stripped = normalized
    .replace(/^(请|帮我|帮忙)?(点击|点一下|按下|选择|勾选|取消勾选|click|press|tap|select|check|uncheck)\s*/i, '')
    .replace(/[「」『』"'“”按钮]+/g, '')
    .trim();
  if (!stripped || stripped.length < 2) return null;

  const exactMatches = menu.controls
    .map((c, i) => ({ c, i }))
    .filter(({ c }) => c.label && c.label.trim().toLowerCase() === stripped);
  if (exactMatches.length === 1) {
    return exactMatches[0].i;
  }

  return null;
}

export class HalfSkyAppNotesStore {
  private custom = new Map<string, AppNoteEntry>();

  constructor(private readonly filePath?: string) {
    if (filePath && existsSync(filePath)) {
      try {
        const raw = JSON.parse(readFileSync(filePath, 'utf8'));
        if (Array.isArray(raw)) {
          for (const item of raw) {
            if (item && typeof item.app === 'string' && Array.isArray(item.tips)) {
              this.custom.set(item.app.toLowerCase(), {
                app: item.app.toLowerCase(),
                tips: item.tips.filter((t: unknown): t is string => typeof t === 'string').slice(0, 8),
                updatedAt: Number(item.updatedAt) || Date.now()
              });
            }
          }
        }
      } catch {
        // Ignore corrupted notes file
      }
    }
  }

  getTips(appName: string): string[] {
    const key = appName.trim().toLowerCase().replace(/\.exe$/i, '');
    const builtin = BUILTIN_APP_NOTES[key] ?? [];
    const userTips = this.custom.get(key)?.tips ?? [];
    return Array.from(new Set([...builtin, ...userTips])).slice(0, 10);
  }

  addTip(appName: string, tip: string): boolean {
    const key = appName.trim().toLowerCase().replace(/\.exe$/i, '');
    const clean = tip.replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim().slice(0, 200);
    if (!key || !clean) return false;
    const prev = this.custom.get(key)?.tips ?? [];
    const next = Array.from(new Set([...prev, clean])).slice(-8);
    this.custom.set(key, { app: key, tips: next, updatedAt: Date.now() });
    this.persist();
    return true;
  }

  private persist() {
    if (!this.filePath) return;
    try {
      mkdirSync(dirname(this.filePath), { recursive: true });
      writeFileSync(this.filePath, JSON.stringify(Array.from(this.custom.values()), null, 2), 'utf8');
    } catch {
      // Ignore write failures
    }
  }
}
