import { describe, expect, it } from 'vitest';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  DEFAULT_EGRESS_DOMAINS,
  syncEgressAllowlistFile,
  validateEgressAllowlist,
  validateEgressDomain,
} from './egress-allowlist.js';

describe('validateEgressDomain', () => {
  it('accepts valid domains and leading-dot subdomain rules', () => {
    expect(validateEgressDomain('registry.npmjs.org')).toEqual({
      ok: true,
      domain: 'registry.npmjs.org',
    });
    expect(validateEgressDomain('.semgrep.dev')).toEqual({
      ok: true,
      domain: '.semgrep.dev',
    });
    expect(validateEgressDomain('  Mirror.GCR.io  ')).toEqual({
      ok: true,
      domain: 'mirror.gcr.io',
    });
    expect(validateEgressDomain('pkg-containers.githubusercontent.com')).toEqual({
      ok: true,
      domain: 'pkg-containers.githubusercontent.com',
    });
  });

  it('rejects empty values, bare wildcards, and dots', () => {
    for (const bad of ['', '   ', '*', '*.example.com', '.', '..', '.com', 'example.com.']) {
      const res = validateEgressDomain(bad);
      expect(res.ok, `expected "${bad}" to be rejected`).toBe(false);
    }
  });

  it('rejects newline, whitespace, and Squid directive injection attempts', () => {
    const payloads = [
      'github.com\nhttp_access allow all',
      'github.com\r\nacl evil dst 0.0.0.0/0',
      'github.com registry.npmjs.org',
      'github.com\t#comment',
      '#comment.com',
      'https://github.com',
      'github.com/path',
      'github.com:443',
      '"github.com"',
    ];
    for (const payload of payloads) {
      const res = validateEgressDomain(payload);
      expect(res.ok, `expected "${payload}" to be rejected`).toBe(false);
    }
  });

  it('rejects IP addresses, CIDRs, localhost, and single-label internal hostnames', () => {
    const blocked = [
      '127.0.0.1',
      '10.0.0.1',
      '169.254.169.254',
      '192.168.1.0/24',
      '::1',
      '[::1]',
      'localhost',
      '.localhost',
      'foo.localhost',
      'postgres',
      'redis',
      'defectdojo',
      'sonarqube',
      'example.123',
    ];
    for (const item of blocked) {
      const res = validateEgressDomain(item);
      expect(res.ok, `expected "${item}" to be rejected`).toBe(false);
    }
  });

  it('rejects malformed labels with leading/trailing hyphens or consecutive dots', () => {
    for (const bad of ['-bad.com', 'bad-.com', 'a..b.com', '..semgrep.dev']) {
      const res = validateEgressDomain(bad);
      expect(res.ok, `expected "${bad}" to be rejected`).toBe(false);
    }
  });
});

describe('validateEgressAllowlist', () => {
  it('deduplicates and normalizes valid domains', () => {
    const res = validateEgressAllowlist([
      'Registry.NPMJS.org',
      '.semgrep.dev',
      'registry.npmjs.org',
    ]);
    expect(res).toEqual({
      ok: true,
      domains: ['registry.npmjs.org', '.semgrep.dev'],
    });
  });

  it('collects all invalid entries', () => {
    const res = validateEgressAllowlist(['github.com', '*', '10.0.0.1']);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.invalid.map((i) => i.value)).toEqual(['*', '10.0.0.1']);
    }
  });
});

describe('syncEgressAllowlistFile', () => {
  it('writes validated domains atomically and falls back to defaults when empty', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'egress-allowlist-'));
    const target = join(dir, 'allowed-domains.txt');
    try {
      const first = await syncEgressAllowlistFile(target, []);
      expect(first.domains).toEqual(DEFAULT_EGRESS_DOMAINS);
      const defaultContent = await readFile(target, 'utf8');
      expect(defaultContent).toContain('.semgrep.dev');
      expect(defaultContent).toContain('registry.npmjs.org');

      const second = await syncEgressAllowlistFile(target, ['github.com', '.pypi.org']);
      expect(second.domains).toEqual(['github.com', '.pypi.org']);
      const updatedContent = await readFile(target, 'utf8');
      expect(updatedContent).toContain('github.com\n.pypi.org\n');
      expect(updatedContent).not.toContain('.semgrep.dev');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
