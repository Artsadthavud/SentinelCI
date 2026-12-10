import {
  computeSeverityCounts,
  type NormalizedFinding,
  type ParsedReportSummary,
  type Severity,
} from './types.js';

interface SarifMessage {
  text?: string;
  markdown?: string;
}

interface SarifRegion {
  startLine?: number;
}

interface SarifArtifactLocation {
  uri?: string;
}

interface SarifPhysicalLocation {
  artifactLocation?: SarifArtifactLocation;
  region?: SarifRegion;
}

interface SarifLocation {
  physicalLocation?: SarifPhysicalLocation;
}

interface SarifRule {
  id?: string;
  shortDescription?: SarifMessage;
  fullDescription?: SarifMessage;
  defaultConfiguration?: {
    level?: string;
  };
  properties?: Record<string, unknown>;
}

interface SarifResult {
  ruleId?: string;
  level?: string;
  message?: SarifMessage;
  locations?: SarifLocation[];
  properties?: Record<string, unknown>;
}

interface SarifRun {
  tool?: {
    driver?: {
      name?: string;
      rules?: SarifRule[];
    };
  };
  results?: SarifResult[];
}

export interface SarifLog {
  version?: string;
  runs?: SarifRun[];
}

function parseSecuritySeverity(props?: Record<string, unknown>): number | null {
  if (!props || typeof props !== 'object') {
    return null;
  }
  const raw = props['security-severity'];
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw;
  }
  if (typeof raw === 'string' && raw.trim() !== '') {
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return null;
}

function mapSarifSeverity(result: SarifResult, rule?: SarifRule): Severity {
  const secSeverity =
    parseSecuritySeverity(result.properties) ?? parseSecuritySeverity(rule?.properties);

  if (secSeverity !== null) {
    if (secSeverity >= 9.0) return 'critical';
    if (secSeverity >= 7.0) return 'high';
    if (secSeverity >= 4.0) return 'medium';
    if (secSeverity > 0) return 'low';
    return 'info';
  }

  const level = (result.level ?? rule?.defaultConfiguration?.level ?? '').toLowerCase();
  switch (level) {
    case 'error':
      return 'high';
    case 'warning':
      return 'medium';
    case 'note':
      return 'low';
    case 'none':
      return 'info';
    default:
      return 'info';
  }
}

export function parseSarifObject(sarif: SarifLog): ParsedReportSummary {
  if (!sarif || typeof sarif !== 'object' || !Array.isArray(sarif.runs)) {
    throw new Error('Invalid SARIF 2.1.0 document: missing "runs" array');
  }

  const findings: NormalizedFinding[] = [];
  let primaryTool = 'SARIF';

  for (const run of sarif.runs) {
    const driverName = run?.tool?.driver?.name?.trim() || 'SARIF';
    if (primaryTool === 'SARIF' && driverName !== 'SARIF') {
      primaryTool = driverName;
    }

    const ruleMap = new Map<string, SarifRule>();
    if (Array.isArray(run?.tool?.driver?.rules)) {
      for (const rule of run.tool.driver.rules) {
        if (rule && typeof rule.id === 'string') {
          ruleMap.set(rule.id, rule);
        }
      }
    }

    if (!Array.isArray(run?.results)) {
      continue;
    }

    for (const result of run.results) {
      if (!result || typeof result !== 'object') {
        continue;
      }

      const ruleId = typeof result.ruleId === 'string' ? result.ruleId : undefined;
      const rule = ruleId ? ruleMap.get(ruleId) : undefined;
      const severity = mapSarifSeverity(result, rule);

      const messageText = result.message?.text?.trim();
      const shortDesc = rule?.shortDescription?.text?.trim();
      const fullDesc = rule?.fullDescription?.text?.trim();

      const title = messageText || shortDesc || ruleId || 'SARIF Finding';
      const description =
        fullDesc && fullDesc !== title
          ? fullDesc
          : shortDesc && shortDesc !== title
            ? shortDesc
            : undefined;

      const physicalLocation = result.locations?.[0]?.physicalLocation;
      const filePath = physicalLocation?.artifactLocation?.uri;
      const startLine = physicalLocation?.region?.startLine;

      const finding: NormalizedFinding = {
        tool: driverName,
        severity,
        title,
      };

      if (typeof filePath === 'string' && filePath.length > 0) {
        finding.filePath = filePath;
      }
      if (typeof startLine === 'number' && Number.isFinite(startLine)) {
        finding.line = startLine;
      }
      if (ruleId) {
        finding.ruleId = ruleId;
      }
      if (description) {
        finding.description = description;
      }

      findings.push(finding);
    }
  }

  return {
    defectDojoScanType: 'SARIF',
    tool: primaryTool,
    counts: computeSeverityCounts(findings),
    findings,
  };
}

export function parseSarifSummary(rawJson: string): ParsedReportSummary {
  const parsed: unknown = JSON.parse(rawJson);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Invalid SARIF 2.1.0 document: root must be a JSON object');
  }
  return parseSarifObject(parsed as SarifLog);
}
