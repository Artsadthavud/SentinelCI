import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildDefectDojoProjectLabel,
  importToDefectDojo,
  resolveDefectDojoEngagementName,
  resolveDefectDojoProductName,
  resolveDefectDojoPublicBaseUrl,
} from './defectdojo.js';

describe('resolveDefectDojoProductName', () => {
  it('prefers explicit admin productName over projectName and repoUrl', () => {
    expect(
      resolveDefectDojoProductName(
        'Custom Product',
        'My App Project',
        'https://github.com/org/repo.git',
      ),
    ).toBe('Custom Product');
  });

  it('uses SentinelCI projectName when admin productName is empty', () => {
    expect(
      resolveDefectDojoProductName(
        '',
        'Payment Service',
        'https://github.com/org/payment-service.git',
      ),
    ).toBe('Payment Service');
  });

  it('falls back to host + repo path when projectName is missing', () => {
    expect(
      resolveDefectDojoProductName(
        undefined,
        undefined,
        'https://github.com/org/payment-service.git',
      ),
    ).toBe('github.com/org/payment-service');
  });

  it('keeps different hosts with the same repo path distinct in fallback', () => {
    expect(
      resolveDefectDojoProductName(
        undefined,
        undefined,
        'https://gitlab.company.com/org/payment-service.git',
      ),
    ).toBe('gitlab.company.com/org/payment-service');
  });
});

describe('buildDefectDojoProjectLabel', () => {
  it('uses the plain project name when no other project shares it', () => {
    expect(
      buildDefectDojoProjectLabel('mimi', 'https://github.com/tichakon/mimi.git', false),
    ).toBe('mimi');
  });

  it('appends the repo path only when the project name collides with another repo', () => {
    expect(
      buildDefectDojoProjectLabel('mimi', 'https://github.com/tichakon/mimi.git', true),
    ).toBe('mimi (github.com/tichakon/mimi)');
  });

  it('keeps same-named projects from different hosts distinct when colliding', () => {
    expect(
      buildDefectDojoProjectLabel('api', 'https://gitlab.company.com/team/api.git', true),
    ).toBe('api (gitlab.company.com/team/api)');
  });
});

describe('resolveDefectDojoPublicBaseUrl', () => {
  it('rewrites internal docker service hosts to publicBaseUrl', () => {
    expect(
      resolveDefectDojoPublicBaseUrl(
        'http://defectdojo-nginx:8080',
        'http://localhost:8081',
      ),
    ).toBe('http://localhost:8081');

    expect(
      resolveDefectDojoPublicBaseUrl(
        'http://defectdojo:8080/',
        'http://localhost:8081/',
      ),
    ).toBe('http://localhost:8081');
  });

  it('keeps external DefectDojo URLs untouched', () => {
    expect(
      resolveDefectDojoPublicBaseUrl(
        'https://dojo.company.com/',
        'http://localhost:8081',
      ),
    ).toBe('https://dojo.company.com');
  });
});

describe('resolveDefectDojoEngagementName', () => {
  it('uses branch-based CI/CD engagement name so engagements do not grow per scan', () => {
    expect(resolveDefectDojoEngagementName('main')).toBe('CI/CD - main');
    expect(resolveDefectDojoEngagementName(' feature/login ')).toBe('CI/CD - feature/login');
    expect(resolveDefectDojoEngagementName(undefined)).toBe('CI/CD - default');
  });
});

describe('importToDefectDojo', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('sends product_type_name, projectName as product_name, auto_create_context and returns public engagement URL', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dojo-test-'));
    const reportPath = join(dir, 'semgrep.json');
    await writeFile(reportPath, JSON.stringify({ results: [] }), 'utf8');

    let capturedFormData: FormData | undefined;
    let capturedUrl = '';

    globalThis.fetch = vi.fn(async (input, init) => {
      capturedUrl = String(input);
      capturedFormData = init?.body as FormData;
      return new Response(JSON.stringify({ engagement_id: 42 }), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;

    try {
      const result = await importToDefectDojo(
        {
          url: 'http://defectdojo-nginx:8080',
          publicUrl: 'http://localhost:8081',
          apiToken: 'test-token',
        },
        {
          repoUrl: 'https://github.com/acme/web-portal.git',
          projectName: 'Web Portal',
          scanId: 'scan-123',
          filePath: reportPath,
          scanType: 'Semgrep JSON Report',
          tool: 'Semgrep',
          branch: 'main',
          commitSha: 'abc1234',
        },
      );

      expect(capturedUrl).toBe('http://defectdojo-nginx:8080/api/v2/reimport-scan/');
      expect(capturedFormData?.get('product_type_name')).toBe('SentinelCI');
      expect(capturedFormData?.get('product_name')).toBe('Web Portal');
      expect(capturedFormData?.get('engagement_name')).toBe('CI/CD - main');
      expect(capturedFormData?.get('test_title')).toBe('Semgrep');
      expect(capturedFormData?.get('build_id')).toBe('scan-123');
      expect(capturedFormData?.get('close_old_findings')).toBe('true');
      expect(capturedFormData?.get('auto_create_context')).toBe('true');
      expect(result.engagementUrl).toBe('http://localhost:8081/engagement/42');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
