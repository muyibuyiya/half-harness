import { safeStorage } from 'electron';

const ENC_PREFIX = 'enc:v1:';

export function isSecretEncryptionAvailable(): boolean {
  try {
    return safeStorage.isEncryptionAvailable();
  } catch {
    return false;
  }
}

export function encryptSecret(plain: string): string {
  if (!plain || !plain.trim()) return plain;
  if (plain.startsWith(ENC_PREFIX)) return plain;
  if (!isSecretEncryptionAvailable()) return plain;
  try {
    const buf = safeStorage.encryptString(plain);
    return `${ENC_PREFIX}${buf.toString('base64')}`;
  } catch {
    return plain;
  }
}

export function decryptSecret(stored: string): string {
  if (!stored || !stored.startsWith(ENC_PREFIX)) return stored;
  if (!isSecretEncryptionAvailable()) return '';
  try {
    const b64 = stored.slice(ENC_PREFIX.length);
    return safeStorage.decryptString(Buffer.from(b64, 'base64'));
  } catch {
    return '';
  }
}
