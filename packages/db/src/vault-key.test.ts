import { describe, expect, it } from 'vitest';
import { resolveVaultMasterKey, DEFAULT_DEV_VAULT_KEY } from './vault-key.js';

const VAULT_KEY = 'a'.repeat(64);
const LEGACY_KEY = 'b'.repeat(64);

describe('resolveVaultMasterKey', () => {
  it('prefers VAULT_MASTER_KEY over MASTER_ENCRYPTION_KEY', () => {
    expect(
      resolveVaultMasterKey({
        VAULT_MASTER_KEY: VAULT_KEY,
        MASTER_ENCRYPTION_KEY: LEGACY_KEY,
      }),
    ).toBe(VAULT_KEY);
  });

  it('falls back to MASTER_ENCRYPTION_KEY when VAULT_MASTER_KEY is missing', () => {
    expect(resolveVaultMasterKey({ MASTER_ENCRYPTION_KEY: LEGACY_KEY })).toBe(LEGACY_KEY);
  });

  it('falls back to the dev default when neither env var is set', () => {
    expect(resolveVaultMasterKey({})).toBe(DEFAULT_DEV_VAULT_KEY);
  });

  it('treats an empty VAULT_MASTER_KEY as unset', () => {
    expect(
      resolveVaultMasterKey({ VAULT_MASTER_KEY: '', MASTER_ENCRYPTION_KEY: LEGACY_KEY }),
    ).toBe(LEGACY_KEY);
  });

  it('throws a clear error when VAULT_MASTER_KEY is not 64 hex characters', () => {
    expect(() => resolveVaultMasterKey({ VAULT_MASTER_KEY: 'not-a-valid-key-32-chars-long!' })).toThrow(
      /VAULT_MASTER_KEY must be 64 hex characters/,
    );
  });

  it('throws when the legacy MASTER_ENCRYPTION_KEY is invalid', () => {
    expect(() => resolveVaultMasterKey({ MASTER_ENCRYPTION_KEY: 'short' })).toThrow(
      /MASTER_ENCRYPTION_KEY must be 64 hex characters/,
    );
  });
});
