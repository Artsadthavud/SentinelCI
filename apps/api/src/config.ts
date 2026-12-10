export interface AppConfig {
  port: number;
  host: string;
  databaseUrl: string;
  redisUrl: string;
  jwtSecret: string;
  masterEncryptionKey: string;
  corsOrigin: string;
}

const DEFAULT_DEV_ENCRYPTION_KEY =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

export function loadConfig(): AppConfig {
  const port = Number(process.env.PORT ?? 4000);
  if (!Number.isFinite(port) || port <= 0) {
    throw new Error(`Invalid PORT: ${process.env.PORT}`);
  }

  return {
    port,
    host: process.env.HOST ?? '0.0.0.0',
    databaseUrl:
      process.env.DATABASE_URL ??
      'postgres://scanner:scanner@localhost:5432/scanner',
    redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
    jwtSecret: process.env.JWT_SECRET ?? 'dev-jwt-secret-change-in-production',
    masterEncryptionKey:
      process.env.VAULT_MASTER_KEY ??
      process.env.MASTER_ENCRYPTION_KEY ??
      DEFAULT_DEV_ENCRYPTION_KEY,
    corsOrigin: process.env.CORS_ORIGIN ?? '*',
  };
}
