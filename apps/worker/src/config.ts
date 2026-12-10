import { resolve } from 'node:path';

export interface WorkerConfig {
  databaseUrl: string;
  redisUrl: string;
  dockerProxyHost: string;
  egressProxyUrl: string;
  vaultMasterKey: string;
  artifactsDir: string;
  workerConcurrency: number;
}

const DEFAULT_DEV_VAULT_KEY =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

export function loadConfig(): WorkerConfig {
  const rawConcurrency = process.env.WORKER_CONCURRENCY ?? '2';
  const workerConcurrency = Number.parseInt(rawConcurrency, 10);
  if (!Number.isFinite(workerConcurrency) || workerConcurrency < 1) {
    throw new Error(`Invalid WORKER_CONCURRENCY: ${rawConcurrency}`);
  }

  return {
    databaseUrl:
      process.env.DATABASE_URL ??
      'postgres://scanner:scanner_dev_password@localhost:5432/gitlab_ci_scanner',
    redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
    dockerProxyHost: process.env.DOCKER_PROXY_HOST ?? 'http://127.0.0.1:2375',
    egressProxyUrl: process.env.EGRESS_PROXY_URL ?? 'http://egress-proxy:3128',
    vaultMasterKey:
      process.env.VAULT_MASTER_KEY ??
      process.env.MASTER_ENCRYPTION_KEY ??
      DEFAULT_DEV_VAULT_KEY,
    artifactsDir: resolve(
      process.env.ARTIFACTS_DIR ?? resolve(process.cwd(), 'artifacts'),
    ),
    workerConcurrency,
  };
}
