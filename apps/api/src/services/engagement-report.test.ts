import { describe, expect, it } from 'vitest';
import {
  extractEngagementId,
  renderEngagementReportHtml,
  renderEngagementReportPdf,
  type EngagementReportData,
} from './engagement-report.js';

function makeSampleReportData(
  overrides: Partial<EngagementReportData> = {},
): EngagementReportData {
  return {
    engagementId: 42,
    engagementName: 'CI/CD - main',
    productName: 'demo-app',
    branch: 'main',
    repoUrl: 'https://github.com/org/demo-app',
    generatedAt: '2026-12-11T04:30:00.000Z',
    activeOnly: true,
    tests: [
      { id: 101, title: 'Semgrep Scan', testTypeName: 'Semgrep JSON Report' },
      { id: 102, title: 'Trivy Scan', testTypeName: 'Trivy Scan' },
    ],
    findings: [
      {
        id: 1,
        title: 'SQL Injection <script>alert(1)</script>',
        severity: 'Critical',
        active: true,
        verified: true,
        isMitigated: false,
        falsePositive: false,
        filePath: 'src/db.ts',
        line: 88,
        cwe: 89,
        description: 'Unsanitized input in query <b>bad</b>.',
        mitigation: 'Use parameterized queries.',
        testId: 101,
        toolName: 'Semgrep JSON Report',
      },
      {
        id: 2,
        title: 'Outdated lodash dependency',
        severity: 'High',
        active: true,
        verified: false,
        isMitigated: false,
        falsePositive: false,
        filePath: 'package-lock.json',
        line: null,
        cwe: null,
        description: 'Prototype pollution in lodash.',
        mitigation: 'Upgrade lodash to >= 4.17.21.',
        testId: 102,
        toolName: 'Trivy Scan',
      },
    ],
    ...overrides,
  };
}

describe('extractEngagementId', () => {
  it('extracts numeric engagement ID from standard DefectDojo URLs', () => {
    expect(extractEngagementId('http://localhost:8081/engagement/42')).toBe(42);
    expect(extractEngagementId('https://dojo.example.com/engagement/123/')).toBe(123);
    expect(extractEngagementId('http://defectdojo-nginx:8080/engagement/7?tab=tests')).toBe(7);
  });

  it('returns null for missing or invalid URLs', () => {
    expect(extractEngagementId(null)).toBeNull();
    expect(extractEngagementId(undefined)).toBeNull();
    expect(extractEngagementId('')).toBeNull();
    expect(extractEngagementId('http://localhost:8081/product/10')).toBeNull();
    expect(extractEngagementId('not-a-url')).toBeNull();
  });
});

describe('renderEngagementReportHtml', () => {
  it('renders standalone HTML with summary counts and escapes XSS payloads', () => {
    const html = renderEngagementReportHtml(makeSampleReportData());

    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('CI/CD - main');
    expect(html).toContain('demo-app');
    expect(html).toContain('CWE-89');
    expect(html).toContain('src/db.ts:88');
    // Must escape raw HTML/script tags
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<b>bad</b>');
    expect(html).toContain('&lt;b&gt;bad&lt;/b&gt;');
  });

  it('handles empty findings gracefully', () => {
    const html = renderEngagementReportHtml(
      makeSampleReportData({ findings: [] }),
    );
    expect(html).toContain('No findings matched');
  });
});

describe('renderEngagementReportPdf', () => {
  it('generates a valid PDF buffer starting with %PDF-', async () => {
    const buffer = await renderEngagementReportPdf(makeSampleReportData());
    expect(Buffer.isBuffer(buffer)).toBe(true);
    expect(buffer.length).toBeGreaterThan(500);
    expect(buffer.subarray(0, 5).toString('ascii')).toBe('%PDF-');
  });

  it('generates a valid PDF buffer when findings are empty', async () => {
    const buffer = await renderEngagementReportPdf(
      makeSampleReportData({ findings: [] }),
    );
    expect(buffer.subarray(0, 5).toString('ascii')).toBe('%PDF-');
  });
});
