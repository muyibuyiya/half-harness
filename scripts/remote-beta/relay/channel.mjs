// This module runs on the phone as well as the desktop. The relay never gets
// the QR fragment, reply key, URL path inside the workspace, or plaintext.
import { CompactEncrypt, compactDecrypt, base64url } from 'jose';

const encode = (value) => new TextEncoder().encode(JSON.stringify(value));
const decode = (input) => JSON.parse(new TextDecoder().decode(input));
const options = (alg) => ({
  keyManagementAlgorithms: [alg],
  contentEncryptionAlgorithms: ['A256GCM'],
});
const encrypt = (value, alg, key) =>
  new CompactEncrypt(encode(value)).setProtectedHeader({ alg, enc: 'A256GCM' }).encrypt(key);

export async function prepare(publicKey, scope, path, body) {
  const key = await crypto.subtle.importKey(
    'raw',
    base64url.decode(publicKey),
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  );
  const reply = crypto.getRandomValues(new Uint8Array(32));
  const envelope = await encrypt(
    { scope, path, body, reply: base64url.encode(reply), until: Date.now() + 30000 },
    'ECDH-ES',
    key,
  );
  return {
    envelope,
    async open(response) {
      const { plaintext } = await compactDecrypt(response, reply, options('dir'));
      return decode(plaintext);
    },
  };
}

export function receiver(privateKey, getReader) {
  const seen = new Map();
  return async (envelope) => {
    const { plaintext } = await compactDecrypt(envelope, privateKey, options('ECDH-ES'));
    const { scope, path, body, reply, until } = decode(plaintext);
    const now = Date.now();
    for (const [id, expiry] of seen) if (expiry <= now) seen.delete(id);
    if (
      !Number.isSafeInteger(until) ||
      until <= now ||
      until > now + 90000 ||
      typeof reply !== 'string' ||
      !/^[\w-]{43}$/.test(reply) ||
      seen.has(reply) ||
      seen.size >= 2048
    )
      throw Error('Expired or duplicate envelope');
    seen.set(reply, until);
    const reader = getReader();
    const result = reader && reader.route === scope ? await reader.dispatch(path, body) : [403];
    return encrypt(reader === getReader() ? result : [403], 'dir', base64url.decode(reply));
  };
}
