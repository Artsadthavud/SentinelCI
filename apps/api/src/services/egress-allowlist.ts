import { mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { randomBytes } from 'node:crypto';

export const DEFAULT_EGRESS_DOMAINS: readonly string[] = [
  '.semgrep.dev',
  '.aquasecurity.github.io',
  'ghcr.io',
  'pkg-containers.githubusercontent.com',
  'mirror.gcr.io',
  'registry.npmjs.org',
];

const LABEL_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const ALLOWED_CHARS_REGEX = /^[a-z0-9.-]+$/;
const ALL_DIGITS_REGEX = /^\d+$/;

export type DomainValidationResult =
  | { ok: true; domain: string }
  | { ok: false; error: string };

export function validateEgressDomain(raw: string): DomainValidationResult {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Domain must be a string' };
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: 'Domain cannot be empty' };
  }

  // Reject any internal whitespace or control characters (prevents Squid directive injection)
  if (/[\s\r\n\t\0]/.test(trimmed)) {
    return { ok: false, error: 'Domain must not contain whitespace or control characters' };
  }

  const normalized = trimmed.toLowerCase();

  if (normalized.length > 253) {
    return { ok: false, error: 'Domain exceeds maximum length (253)' };
  }

  if (!ALLOWED_CHARS_REGEX.test(normalized)) {
    return {
      ok: false,
      error: 'Domain may only contain letters, digits, hyphens, and dots',
    };
  }

  if (normalized.endsWith('.') || normalized.includes('..')) {
    return { ok: false, error: 'Invalid dot placement in domain' };
  }

  const hasLeadingDot = normalized.startsWith('.');
  const host = hasLeadingDot ? normalized.slice(1) : normalized;

  if (!host) {
    return { ok: false, error: 'Bare dot is not allowed' };
  }

  const labels = host.split('.');
  if (labels.length < 2) {
    return {
      ok: false,
      error: 'Domain must include a top-level domain (single-label hostnames are not allowed)',
    };
  }

  const tld = labels[labels.length - 1];
  if (tld === 'localhost' || host === 'localhost') {
    return { ok: false, error: 'localhost is not allowed in egress allowlist' };
  }

  if (ALL_DIGITS_REGEX.test(tld)) {
    return { ok: false, error: 'IP addresses and numeric TLDs are not allowed' };
  }

  for (const label of labels) {
    if (!LABEL_REGEX.test(label)) {
      return { ok: false, error: `Invalid domain label "${label}"` };
    }
  }

  return { ok: true, domain: normalized };
}

export type AllowlistValidationResult =
  | { ok: true; domains: string[] }
  | { ok: false; invalid: Array<{ value: string; error: string }> };

export function validateEgressAllowlist(entries: readonly string[]): AllowlistValidationResult {
  const valid: string[] = [];
  const seen = new Set<string>();
  const invalid: Array<{ value: string; error: string }> = [];

  for (const entry of entries) {
    const res = validateEgressDomain(entry);
    if (!res.ok) {
      invalid.push({ value: entry, error: res.error });
    } else if (!seen.has(res.domain)) {
      seen.add(res.domain);
      valid.push(res.domain);
    }
  }

  if (invalid.length > 0) {
    return { ok: false, invalid };
  }

  return { ok: true, domains: valid };
}

export async function syncEgressAllowlistFile(
  filePath: string,
  entries: readonly string[],
): Promise<{ filePath: string; domains: string[] }> {
  const source = entries.length > 0 ? entries : DEFAULT_EGRESS_DOMAINS;
  const validated = validateEgressAllowlist(source);
  if (!validated.ok) {
    const first = validated.invalid[0];
    throw new Error(`Invalid egress domain "${first?.value}": ${first?.error}`);
  }

  const dir = dirname(filePath);
  await mkdir(dir, { recursive: true });

  const content = [
    '# Managed by SentinelCI API — do not edit manually',
    ...validated.domains,
    '',
  ].join('\n');

  const tmpFile = join(dir, `.allowed-domains.${randomBytes(6).toString('hex')}.tmp`);
  await writeFile(tmpFile, content, { encoding: 'utf8', mode: 0o644 });
  await rename(tmpFile, filePath);

  return { filePath, domains: validated.domains };
}
