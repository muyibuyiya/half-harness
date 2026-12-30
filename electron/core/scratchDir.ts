import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const GENERIC_TITLES = new Set(['', '新对话', 'new chat', '未命名对话', 'untitled']);

export function sanitizeScratchSlug(titleHint?: string): string {
  const raw = (titleHint ?? '').trim();
  if (!raw || GENERIC_TITLES.has(raw.toLowerCase())) return 'chat';
  const cleaned = raw
    .replace(/[\\/:*?"<>|\r\n\t]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[\s.-]+|[\s.-]+$/g, '')
    .slice(0, 40)
    .replace(/[\s.-]+$/g, '');
  if (!cleaned || GENERIC_TITLES.has(cleaned.toLowerCase())) return 'chat';
  return cleaned;
}

/**
 * Allocates a per-conversation scratch directory grouped by local date:
 *   <scratchRoot>/<YYYY-MM-DD>/<slug> (or <slug>-2, <slug>-3, ...)
 */
export function allocateDatedScratchDir(
  scratchRoot: string,
  titleHint?: string,
  now: Date = new Date()
): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const dayDir = path.join(scratchRoot, `${y}-${m}-${d}`);
  mkdirSync(dayDir, { recursive: true });

  const base = sanitizeScratchSlug(titleHint);
  let target = path.join(dayDir, base);
  if (existsSync(target)) {
    let found = false;
    for (let i = 2; i < 999; i++) {
      const candidate = path.join(dayDir, `${base}-${i}`);
      if (!existsSync(candidate)) {
        target = candidate;
        found = true;
        break;
      }
    }
    if (!found) {
      target = path.join(dayDir, `${base}-${Date.now().toString(36)}`);
    }
  }
  mkdirSync(target, { recursive: true });
  return target;
}
