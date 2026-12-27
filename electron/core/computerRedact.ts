// HalfSky pre-capture privacy redaction (inspired by Freefall redact.py).
// Automatically detects password managers / security dialogs so they are never
// listed or sent to vision models, and blacks out sensitive rects on raw RGBA buffers.
import type { Rect } from './computerCoordinates';

const PASSWORD_MANAGER_PATTERNS: RegExp[] = [
  /\b(1password|bitwarden|keepass|keepassxc|lastpass|dashlane|enpass|nordpass|proton ?pass|roboform|keeper)\b/i,
  /\b(windows security|credential ?ui|user account control|bitlocker|authenticator)\b/i,
  /(密码管理器|Windows 安全中心|凭据|用户帐户控制|密钥链|パスワードマネージャー)/i
];

/**
 * Returns true if a window title or process name belongs to a password manager
 * or OS credential/security dialog that must be excluded from HalfSky capture.
 */
export function isSensitivePrivacyWindow(titleOrApp: string): boolean {
  if (!titleOrApp || typeof titleOrApp !== 'string') return false;
  return PASSWORD_MANAGER_PATTERNS.some((re) => re.test(titleOrApp));
}

/**
 * Blacks out (RGB = 0,0,0, A = 255) every pixel inside `sensitiveRects` on an
 * in-memory RGBA buffer before encoding or sending to a vision model.
 * Returns the number of redacted rectangles that overlapped the frame.
 */
export function redactRgbaRegions(
  rgba: Uint8Array,
  width: number,
  height: number,
  sensitiveRects: Rect[]
): number {
  if (!rgba.length || width <= 0 || height <= 0 || !sensitiveRects.length) return 0;
  let redactedCount = 0;

  for (const rect of sensitiveRects) {
    const x0 = Math.max(0, Math.floor(rect.x));
    const y0 = Math.max(0, Math.floor(rect.y));
    const x1 = Math.min(width, Math.ceil(rect.x + rect.width));
    const y1 = Math.min(height, Math.ceil(rect.y + rect.height));
    if (x0 >= x1 || y0 >= y1) continue;

    redactedCount++;
    for (let y = y0; y < y1; y++) {
      let off = (y * width + x0) * 4;
      for (let x = x0; x < x1; x++) {
        rgba[off] = 0;
        rgba[off + 1] = 0;
        rgba[off + 2] = 0;
        rgba[off + 3] = 255;
        off += 4;
      }
    }
  }
  return redactedCount;
}
