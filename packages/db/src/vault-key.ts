export const DEFAULT_DEV_VAULT_KEY =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

const HEX_KEY_REGEX = /^[0-9a-fA-F]{64}$/;

function assertValidHexKey(value: string, envName: string): string {
  if (!HEX_KEY_REGEX.test(value)) {
    throw new Error(
      `${envName} must be 64 hex characters (32 bytes). Generate one with: openssl rand -hex 32`,
    );
  }
  return value;
}

/**
 * Single source of truth for the Credentials Vault master key.
 * Both `apps/api` and `apps/worker` MUST use this so that secrets encrypted by
 * the API can be decrypted by the Worker. Invalid keys fail fast at startup
 * instead of silently skipping credentials.
 */
export function resolveVaultMasterKey(
  env: Record<string, string | undefined>,
): string {
  const fromVault = env.VAULT_MASTER_KEY?.trim();
  if (fromVault) {
    return assertValidHexKey(fromVault, 'VAULT_MASTER_KEY');
  }
  const fromLegacy = env.MASTER_ENCRYPTION_KEY?.trim();
  if (fromLegacy) {
    return assertValidHexKey(fromLegacy, 'MASTER_ENCRYPTION_KEY');
  }
  return DEFAULT_DEV_VAULT_KEY;
}
