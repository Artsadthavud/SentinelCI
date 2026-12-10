export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info';

export interface NormalizedFinding {
  tool: string;
  severity: Severity;
  title: string;
  filePath?: string;
  line?: number;
  ruleId?: string;
  description?: string;
}

export interface SeverityCounts {
  critical: number;
  high: number;
  medium: number;
  low: number;
  info: number;
  total: number;
}

export interface ParsedReportSummary {
  defectDojoScanType: string;
  tool: string;
  counts: SeverityCounts;
  findings: NormalizedFinding[];
}

export function computeSeverityCounts(findings: NormalizedFinding[]): SeverityCounts {
  const counts: SeverityCounts = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    info: 0,
    total: findings.length,
  };

  for (const finding of findings) {
    counts[finding.severity] += 1;
  }

  return counts;
}
