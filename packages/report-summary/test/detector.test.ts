import { describe, expect, it } from 'vitest';
import { parseReportAuto } from '../src/detector.js';

describe('parseReportAuto', () => {
  it('auto-detects and parses SARIF 2.1.0 reports', () => {
    const sarif = {
      version: '2.1.0',
      runs: [
        {
          tool: { driver: { name: 'Semgrep OSS' } },
          results: [
            {
              ruleId: 'python.lang.security.audit.exec-detected',
              level: 'error',
              message: { text: 'Detected the use of exec().' },
              locations: [
                {
                  physicalLocation: {
                    artifactLocation: { uri: 'app/runner.py' },
                    region: { startLine: 12 },
                  },
                },
              ],
            },
          ],
        },
      ],
    };

    const summary = parseReportAuto(JSON.stringify(sarif), 'semgrep.sarif');
    expect(summary).not.toBeNull();
    expect(summary?.defectDojoScanType).toBe('SARIF');
    expect(summary?.tool).toBe('Semgrep OSS');
    expect(summary?.counts).toEqual({
      critical: 0,
      high: 1,
      medium: 0,
      low: 0,
      info: 0,
      total: 1,
    });
    expect(summary?.findings[0]).toMatchObject({
      tool: 'Semgrep OSS',
      severity: 'high',
      filePath: 'app/runner.py',
      line: 12,
      ruleId: 'python.lang.security.audit.exec-detected',
    });
  });

  it('auto-detects and parses Semgrep JSON reports', () => {
    const semgrep = {
      version: '1.90.0',
      errors: [],
      results: [
        {
          check_id: 'javascript.express.security.audit.xss',
          path: 'src/routes/search.ts',
          start: { line: 27, col: 5 },
          extra: {
            message: 'Unescaped user input rendered in response.',
            severity: 'ERROR',
          },
        },
        {
          check_id: 'javascript.lang.best-practice.console-log',
          path: 'src/index.ts',
          start: { line: 4, col: 1 },
          extra: {
            message: 'Avoid console.log in production.',
            severity: 'WARNING',
          },
        },
        {
          check_id: 'javascript.lang.security.hardcoded-token',
          path: 'src/config.ts',
          start: { line: 9, col: 1 },
          extra: {
            message: 'Critical hardcoded token.',
            severity: 'CRITICAL',
          },
        },
      ],
    };

    const summary = parseReportAuto(JSON.stringify(semgrep), 'semgrep.json');
    expect(summary).not.toBeNull();
    expect(summary?.defectDojoScanType).toBe('Semgrep JSON Report');
    expect(summary?.tool).toBe('Semgrep');
    expect(summary?.counts).toEqual({
      critical: 1,
      high: 1,
      medium: 1,
      low: 0,
      info: 0,
      total: 3,
    });
    expect(summary?.findings[0]).toEqual({
      tool: 'Semgrep',
      severity: 'high',
      title: 'Unescaped user input rendered in response.',
      filePath: 'src/routes/search.ts',
      line: 27,
      ruleId: 'javascript.express.security.audit.xss',
      description: 'Unescaped user input rendered in response.',
    });
  });

  it('auto-detects and parses Trivy JSON reports (vulnerabilities and misconfigurations)', () => {
    const trivy = {
      SchemaVersion: 2,
      Results: [
        {
          Target: 'package-lock.json',
          Class: 'lang-pkgs',
          Type: 'npm',
          Vulnerabilities: [
            {
              VulnerabilityID: 'CVE-2024-12345',
              PkgName: 'lodash',
              Title: 'Prototype Pollution in lodash',
              Description: 'A prototype pollution vulnerability affects lodash.',
              Severity: 'CRITICAL',
            },
            {
              VulnerabilityID: 'CVE-2024-67890',
              PkgName: 'axios',
              Title: 'SSRF in axios',
              Description: 'Server-side request forgery.',
              Severity: 'HIGH',
            },
          ],
        },
        {
          Target: 'Dockerfile',
          Class: 'config',
          Type: 'dockerfile',
          Misconfigurations: [
            {
              ID: 'DS002',
              Title: 'Image user should not be root',
              Description: 'Running containers with root user can lead to container escape.',
              Severity: 'MEDIUM',
              CauseMetadata: { StartLine: 15 },
            },
          ],
        },
      ],
    };

    const summary = parseReportAuto(JSON.stringify(trivy), 'trivy-report.json');
    expect(summary).not.toBeNull();
    expect(summary?.defectDojoScanType).toBe('Trivy Scan');
    expect(summary?.tool).toBe('Trivy');
    expect(summary?.counts).toEqual({
      critical: 1,
      high: 1,
      medium: 1,
      low: 0,
      info: 0,
      total: 3,
    });
    expect(summary?.findings[0]).toEqual({
      tool: 'Trivy',
      severity: 'critical',
      title: 'Prototype Pollution in lodash',
      filePath: 'package-lock.json',
      ruleId: 'CVE-2024-12345',
      description: 'A prototype pollution vulnerability affects lodash.',
    });
    expect(summary?.findings[2]).toEqual({
      tool: 'Trivy',
      severity: 'medium',
      title: 'Image user should not be root',
      filePath: 'Dockerfile',
      line: 15,
      ruleId: 'DS002',
      description: 'Running containers with root user can lead to container escape.',
    });
  });

  it('auto-detects and parses Gitleaks JSON WITHOUT leaking raw Secret or Match values', () => {
    const rawSecretValue = 'glpat-SUPER_SECRET_TOKEN_9876543210';
    const rawMatchLine = `GITLAB_TOKEN="${rawSecretValue}"`;

    const gitleaks = [
      {
        Description: 'GitLab Personal Access Token',
        StartLine: 14,
        EndLine: 14,
        StartColumn: 15,
        EndColumn: 50,
        Match: rawMatchLine,
        Secret: rawSecretValue,
        File: '.env.production',
        Commit: 'abc123def',
        RuleID: 'gitlab-pat',
        Fingerprint: 'abc123def:.env.production:gitlab-pat:14',
      },
    ];

    const summary = parseReportAuto(JSON.stringify(gitleaks), 'gitleaks-report.json');
    expect(summary).not.toBeNull();
    expect(summary?.defectDojoScanType).toBe('Gitleaks Scan');
    expect(summary?.tool).toBe('Gitleaks');
    expect(summary?.counts).toEqual({
      critical: 0,
      high: 1,
      medium: 0,
      low: 0,
      info: 0,
      total: 1,
    });

    const finding = summary?.findings[0];
    expect(finding).toMatchObject({
      tool: 'Gitleaks',
      severity: 'high',
      filePath: '.env.production',
      line: 14,
      ruleId: 'gitlab-pat',
    });

    // Critical security assertion: raw secret and match must NEVER appear anywhere in parsed summary
    const serialized = JSON.stringify(summary);
    expect(serialized).not.toContain(rawSecretValue);
    expect(serialized).not.toContain(rawMatchLine);
    expect(serialized).not.toContain('SUPER_SECRET_TOKEN');
  });

  it('handles empty Gitleaks array when fileName hints gitleaks', () => {
    const summary = parseReportAuto('[]', 'gitleaks.json');
    expect(summary).not.toBeNull();
    expect(summary?.defectDojoScanType).toBe('Gitleaks Scan');
    expect(summary?.counts.total).toBe(0);
  });

  it('returns null cleanly on invalid JSON, empty content, or unrecognized formats (never throws)', () => {
    expect(parseReportAuto('')).toBeNull();
    expect(parseReportAuto('   ')).toBeNull();
    expect(parseReportAuto('{not valid json')).toBeNull();
    expect(parseReportAuto('42')).toBeNull();
    expect(parseReportAuto('"hello"')).toBeNull();
    expect(parseReportAuto('[]')).toBeNull();
    expect(parseReportAuto(JSON.stringify({ foo: 'bar', items: [1, 2, 3] }))).toBeNull();
    expect(parseReportAuto(JSON.stringify([{ unrelated: true }]))).toBeNull();
  });
});
