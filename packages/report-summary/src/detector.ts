import { parseSarifObject, type SarifLog } from './sarif.js';
import {
  computeSeverityCounts,
  type NormalizedFinding,
  type ParsedReportSummary,
  type Severity,
} from './types.js';

interface SemgrepResultItem {
  check_id?: unknown;
  path?: unknown;
  start?: {
    line?: unknown;
  };
  extra?: {
    message?: unknown;
    severity?: unknown;
    metadata?: Record<string, unknown>;
  };
}

interface SemgrepReport {
  results?: unknown;
  errors?: unknown;
  paths?: unknown;
  version?: unknown;
}

interface TrivyVulnerability {
  VulnerabilityID?: unknown;
  PkgName?: unknown;
  Title?: unknown;
  Description?: unknown;
  Severity?: unknown;
}

interface TrivyMisconfiguration {
  ID?: unknown;
  Title?: unknown;
  Description?: unknown;
  Message?: unknown;
  Severity?: unknown;
  CauseMetadata?: {
    StartLine?: unknown;
  };
}

interface TrivyResult {
  Target?: unknown;
  Vulnerabilities?: unknown;
  Misconfigurations?: unknown;
}

interface TrivyReport {
  SchemaVersion?: unknown;
  Results?: unknown;
}

interface GitleaksItem {
  RuleID?: unknown;
  Description?: unknown;
  File?: unknown;
  StartLine?: unknown;
  // Intentionally NOT reading Secret or Match to prevent secret leakage
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function mapSemgrepSeverity(rawSeverity: unknown): Severity {
  if (typeof rawSeverity !== 'string') {
    return 'info';
  }
  switch (rawSeverity.toUpperCase()) {
    case 'CRITICAL':
      return 'critical';
    case 'ERROR':
    case 'HIGH':
      return 'high';
    case 'WARNING':
    case 'MEDIUM':
      return 'medium';
    case 'LOW':
      return 'low';
    case 'INFO':
    default:
      return 'info';
  }
}

function mapTrivySeverity(rawSeverity: unknown): Severity {
  if (typeof rawSeverity !== 'string') {
    return 'info';
  }
  switch (rawSeverity.toUpperCase()) {
    case 'CRITICAL':
      return 'critical';
    case 'HIGH':
      return 'high';
    case 'MEDIUM':
      return 'medium';
    case 'LOW':
      return 'low';
    case 'UNKNOWN':
    case 'INFO':
    default:
      return 'info';
  }
}

function isSarifReport(parsed: Record<string, unknown>): boolean {
  return parsed.version === '2.1.0' && Array.isArray(parsed.runs);
}

function isSemgrepReport(parsed: Record<string, unknown>, fileName?: string): boolean {
  if (!Array.isArray(parsed.results)) {
    return false;
  }
  if (parsed.results.length > 0) {
    return parsed.results.every(
      (item) =>
        isRecord(item) && typeof item.check_id === 'string' && isRecord(item.extra),
    );
  }
  const hasSemgrepMetadata =
    Array.isArray(parsed.errors) &&
    (parsed.paths !== undefined || typeof parsed.version === 'string');
  const fileHint = typeof fileName === 'string' && /semgrep/i.test(fileName);
  return hasSemgrepMetadata || fileHint;
}

function parseSemgrepReport(parsed: SemgrepReport): ParsedReportSummary {
  const results = Array.isArray(parsed.results)
    ? (parsed.results as SemgrepResultItem[])
    : [];

  const findings: NormalizedFinding[] = [];

  for (const item of results) {
    if (!isRecord(item) || typeof item.check_id !== 'string' || !isRecord(item.extra)) {
      continue;
    }

    const ruleId = item.check_id;
    const message =
      typeof item.extra.message === 'string' && item.extra.message.trim().length > 0
        ? item.extra.message.trim()
        : undefined;
    const severity = mapSemgrepSeverity(item.extra.severity);

    const finding: NormalizedFinding = {
      tool: 'Semgrep',
      severity,
      title: message ?? ruleId,
      ruleId,
    };

    if (typeof item.path === 'string' && item.path.length > 0) {
      finding.filePath = item.path;
    }
    if (isRecord(item.start) && typeof item.start.line === 'number' && Number.isFinite(item.start.line)) {
      finding.line = item.start.line;
    }
    if (message) {
      finding.description = message;
    }

    findings.push(finding);
  }

  return {
    defectDojoScanType: 'Semgrep JSON Report',
    tool: 'Semgrep',
    counts: computeSeverityCounts(findings),
    findings,
  };
}

function isTrivyReport(parsed: Record<string, unknown>): boolean {
  if (!Array.isArray(parsed.Results)) {
    return false;
  }
  if (parsed.Results.length > 0) {
    return parsed.Results.some(
      (res) =>
        isRecord(res) &&
        (typeof res.Target === 'string' ||
          Array.isArray(res.Vulnerabilities) ||
          Array.isArray(res.Misconfigurations)),
    );
  }
  return typeof parsed.SchemaVersion === 'number';
}

function parseTrivyReport(parsed: TrivyReport): ParsedReportSummary {
  const results = Array.isArray(parsed.Results) ? (parsed.Results as TrivyResult[]) : [];
  const findings: NormalizedFinding[] = [];

  for (const result of results) {
    if (!isRecord(result)) {
      continue;
    }
    const target = typeof result.Target === 'string' ? result.Target : undefined;

    if (Array.isArray(result.Vulnerabilities)) {
      for (const rawVuln of result.Vulnerabilities) {
        if (!isRecord(rawVuln)) {
          continue;
        }
        const vuln = rawVuln as TrivyVulnerability;
        const vulnId =
          typeof vuln.VulnerabilityID === 'string' ? vuln.VulnerabilityID : undefined;
        const pkgName = typeof vuln.PkgName === 'string' ? vuln.PkgName : undefined;
        const rawTitle =
          typeof vuln.Title === 'string' && vuln.Title.trim().length > 0
            ? vuln.Title.trim()
            : undefined;
        const title =
          rawTitle ??
          (vulnId && pkgName ? `${vulnId} in ${pkgName}` : vulnId ?? 'Trivy Vulnerability');

        const finding: NormalizedFinding = {
          tool: 'Trivy',
          severity: mapTrivySeverity(vuln.Severity),
          title,
        };

        if (target) {
          finding.filePath = target;
        }
        if (vulnId) {
          finding.ruleId = vulnId;
        }
        if (typeof vuln.Description === 'string' && vuln.Description.trim().length > 0) {
          finding.description = vuln.Description.trim();
        }

        findings.push(finding);
      }
    }

    if (Array.isArray(result.Misconfigurations)) {
      for (const rawMisconf of result.Misconfigurations) {
        if (!isRecord(rawMisconf)) {
          continue;
        }
        const misconf = rawMisconf as TrivyMisconfiguration;
        const id = typeof misconf.ID === 'string' ? misconf.ID : undefined;
        const rawTitle =
          typeof misconf.Title === 'string' && misconf.Title.trim().length > 0
            ? misconf.Title.trim()
            : undefined;
        const title = rawTitle ?? id ?? 'Trivy Misconfiguration';

        const finding: NormalizedFinding = {
          tool: 'Trivy',
          severity: mapTrivySeverity(misconf.Severity),
          title,
        };

        if (target) {
          finding.filePath = target;
        }
        if (
          isRecord(misconf.CauseMetadata) &&
          typeof misconf.CauseMetadata.StartLine === 'number' &&
          Number.isFinite(misconf.CauseMetadata.StartLine)
        ) {
          finding.line = misconf.CauseMetadata.StartLine;
        }
        if (id) {
          finding.ruleId = id;
        }
        const desc =
          typeof misconf.Description === 'string' && misconf.Description.trim().length > 0
            ? misconf.Description.trim()
            : typeof misconf.Message === 'string' && misconf.Message.trim().length > 0
              ? misconf.Message.trim()
              : undefined;
        if (desc) {
          finding.description = desc;
        }

        findings.push(finding);
      }
    }
  }

  return {
    defectDojoScanType: 'Trivy Scan',
    tool: 'Trivy',
    counts: computeSeverityCounts(findings),
    findings,
  };
}

function isGitleaksReport(parsed: unknown[], fileName?: string): boolean {
  if (parsed.length === 0) {
    return typeof fileName === 'string' && /gitleaks/i.test(fileName);
  }
  return parsed.every(
    (item) =>
      isRecord(item) &&
      typeof item.RuleID === 'string' &&
      typeof item.File === 'string' &&
      typeof item.StartLine === 'number',
  );
}

function parseGitleaksReport(items: GitleaksItem[]): ParsedReportSummary {
  const findings: NormalizedFinding[] = [];

  for (const item of items) {
    if (
      !isRecord(item) ||
      typeof item.RuleID !== 'string' ||
      typeof item.File !== 'string' ||
      typeof item.StartLine !== 'number'
    ) {
      continue;
    }

    const ruleId = item.RuleID;
    const ruleDescription =
      typeof item.Description === 'string' && item.Description.trim().length > 0
        ? item.Description.trim()
        : undefined;

    // Never include raw `Secret` or `Match` values in title or description.
    const title = ruleDescription
      ? `${ruleDescription} (${ruleId})`
      : `Potential secret detected (${ruleId})`;

    const finding: NormalizedFinding = {
      tool: 'Gitleaks',
      severity: 'high',
      title,
      filePath: item.File,
      line: item.StartLine,
      ruleId,
      description: `Secret rule ${ruleId} matched in ${item.File} at line ${item.StartLine} (secret value redacted)`,
    };

    findings.push(finding);
  }

  return {
    defectDojoScanType: 'Gitleaks Scan',
    tool: 'Gitleaks',
    counts: computeSeverityCounts(findings),
    findings,
  };
}

export function parseReportAuto(
  rawContent: string,
  fileName?: string,
): ParsedReportSummary | null {
  try {
    if (typeof rawContent !== 'string' || rawContent.trim().length === 0) {
      return null;
    }

    const parsed: unknown = JSON.parse(rawContent);

    if (Array.isArray(parsed)) {
      if (isGitleaksReport(parsed, fileName)) {
        return parseGitleaksReport(parsed as GitleaksItem[]);
      }
      return null;
    }

    if (!isRecord(parsed)) {
      return null;
    }

    if (isSarifReport(parsed)) {
      return parseSarifObject(parsed as SarifLog);
    }

    if (isSemgrepReport(parsed, fileName)) {
      return parseSemgrepReport(parsed as SemgrepReport);
    }

    if (isTrivyReport(parsed)) {
      return parseTrivyReport(parsed as TrivyReport);
    }

    return null;
  } catch {
    return null;
  }
}
