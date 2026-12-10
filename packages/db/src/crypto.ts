import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH_BYTES = 12;
const AUTH_TAG_LENGTH_BYTES = 16;
const HEX_KEY_REGEX = /^[0-9a-fA-F]{64}$/;
const HEX_REGEX = /^[0-9a-fA-F]*$/;

function parseHexKey(hexKey: string): Buffer {
  if (typeof hexKey !== 'string' || !HEX_KEY_REGEX.test(hexKey)) {
    throw new Error('Invalid encryption key: expected 64 hex characters (32 bytes)');
  }
  return Buffer.from(hexKey, 'hex');
}

export function encryptSecret(plaintext: string, hexKey: string): string {
  const key = parseHexKey(hexKey);
  const iv = randomBytes(IV_LENGTH_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);

  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(payload: string, hexKey: string): string {
  const key = parseHexKey(hexKey);

  if (typeof payload !== 'string') {
    throw new Error('Invalid encrypted payload: expected string in format ivHex:authTagHex:ciphertextHex');
  }

  const parts = payload.split(':');
  if (parts.length !== 3) {
    throw new Error('Invalid encrypted payload format: expected ivHex:authTagHex:ciphertextHex');
  }

  const [ivHex, authTagHex, ciphertextHex] = parts;

  if (
    ivHex.length !== IV_LENGTH_BYTES * 2 ||
    !HEX_REGEX.test(ivHex) ||
    authTagHex.length !== AUTH_TAG_LENGTH_BYTES * 2 ||
    !HEX_REGEX.test(authTagHex) ||
    ciphertextHex.length % 2 !== 0 ||
    !HEX_REGEX.test(ciphertextHex)
  ) {
    throw new Error('Invalid encrypted payload encoding: malformed hex components');
  }

  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(authTagHex, 'hex');
  const ciphertext = Buffer.from(ciphertextHex, 'hex');

  try {
    const decipher = createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    throw new Error('Failed to decrypt secret: invalid key or tampered payload');
  }
}
