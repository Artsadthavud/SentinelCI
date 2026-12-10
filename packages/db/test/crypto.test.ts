import { describe, expect, it } from 'vitest';
import { decryptSecret, encryptSecret } from '../src/crypto.js';

describe('Credential Vault Crypto (AES-256-GCM)', () => {
  const validKey = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  const anotherValidKey = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';

  it('encrypts and decrypts secret payload cleanly (round-trip)', () => {
    const secret = 'glpat-super-secret-token-12345';
    const encrypted = encryptSecret(secret, validKey);

    expect(encrypted).not.toContain(secret);
    const parts = encrypted.split(':');
    expect(parts).toHaveLength(3);
    expect(parts[0]).toHaveLength(24); // 12-byte IV in hex
    expect(parts[1]).toHaveLength(32); // 16-byte authTag in hex
    expect(decryptSecret(encrypted, validKey)).toBe(secret);
  });

  it('supports empty strings and UTF-8 / JSON payloads', () => {
    expect(decryptSecret(encryptSecret('', validKey), validKey)).toBe('');

    const jsonSecret = JSON.stringify({ token: 'สวัสดี-🔐', key: '-----BEGIN OPENSSH PRIVATE KEY-----' });
    const encrypted = encryptSecret(jsonSecret, validKey);
    expect(decryptSecret(encrypted, validKey)).toBe(jsonSecret);
  });

  it('generates a unique random IV on every encryption call', () => {
    const secret = 'identical-secret-value';
    const first = encryptSecret(secret, validKey);
    const second = encryptSecret(secret, validKey);

    expect(first).not.toBe(second);
    expect(first.split(':')[0]).not.toBe(second.split(':')[0]);
    expect(decryptSecret(first, validKey)).toBe(secret);
    expect(decryptSecret(second, validKey)).toBe(secret);
  });

  it('rejects invalid hex keys on encrypt and decrypt', () => {
    const encrypted = encryptSecret('secret', validKey);

    const invalidKeys = [
      '',
      'short-key',
      '0123456789abcdef', // too short
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef00', // too long (66 chars)
      'zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz', // non-hex
    ];

    for (const badKey of invalidKeys) {
      expect(() => encryptSecret('secret', badKey)).toThrow(/Invalid encryption key/i);
      expect(() => decryptSecret(encrypted, badKey)).toThrow(/Invalid encryption key/i);
    }
  });

  it('rejects tampered ciphertext, authTag, IV, wrong key, and malformed payloads', () => {
    const encrypted = encryptSecret('top-secret-value', validKey);
    const [ivHex, authTagHex, ciphertextHex] = encrypted.split(':');

    // Flip first hex character of ciphertext
    const flippedByte = ciphertextHex[0] === '0' ? '1' : '0';
    const tamperedCiphertext = `${ivHex}:${authTagHex}:${flippedByte}${ciphertextHex.slice(1)}`;
    expect(() => decryptSecret(tamperedCiphertext, validKey)).toThrow(/Failed to decrypt secret/i);

    // Flip first hex character of authTag
    const flippedTag = authTagHex[0] === '0' ? '1' : '0';
    const tamperedTag = `${ivHex}:${flippedTag}${authTagHex.slice(1)}:${ciphertextHex}`;
    expect(() => decryptSecret(tamperedTag, validKey)).toThrow(/Failed to decrypt secret/i);

    // Flip first hex character of IV
    const flippedIv = ivHex[0] === '0' ? '1' : '0';
    const tamperedIv = `${flippedIv}${ivHex.slice(1)}:${authTagHex}:${ciphertextHex}`;
    expect(() => decryptSecret(tamperedIv, validKey)).toThrow(/Failed to decrypt secret/i);

    // Wrong valid key
    expect(() => decryptSecret(encrypted, anotherValidKey)).toThrow(/Failed to decrypt secret/i);

    // Malformed payload
    expect(() => decryptSecret('not-a-valid-payload', validKey)).toThrow(/Invalid encrypted payload/i);
    expect(() => decryptSecret('abcd:ef01:2345', validKey)).toThrow(/Invalid encrypted payload/i);
  });
});
