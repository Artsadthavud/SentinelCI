import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';

export interface DefectDojoClientConfig {
  url: string;
  apiToken: string;
  productName?: string;
}

export interface DefectDojoImportParams {
  repoUrl: string;
  scanId: string;
  filePath: string;
  scanType: string;
  branch?: string;
  commitSha?: string;
}

export interface DefectDojoImportResult {
  engagementUrl: string;
}

function deriveProductName(repoUrl: string): string {
  try {
    const parsed = new URL(repoUrl);
    const cleaned = parsed.pathname
      .replace(/^\/+/, '')
      .replace(/\.git$/i, '')
      .trim();
    return cleaned || parsed.hostname;
  } catch {
    return 'gitlab-ci-scanner';
  }
}

interface DefectDojoImportResponse {
  engagement_id?: number;
  engagement?: number;
}

export async function importToDefectDojo(
  config: DefectDojoClientConfig,
  params: DefectDojoImportParams,
): Promise<DefectDojoImportResult> {
  const baseUrl = config.url.trim().replace(/\/+$/, '');
  if (!baseUrl) {
    throw new Error('DefectDojo URL is required');
  }
  if (!config.apiToken) {
    throw new Error('DefectDojo API token is required');
  }

  const fileBuffer = await readFile(params.filePath);
  const fileName = basename(params.filePath);

  const formData = new FormData();
  formData.append(
    'file',
    new Blob([fileBuffer], { type: 'application/json' }),
    fileName,
  );
  formData.append('scan_type', params.scanType);
  formData.append(
    'product_name',
    config.productName?.trim() || deriveProductName(params.repoUrl),
  );
  formData.append('engagement_name', `scan-${params.scanId}`);
  formData.append('auto_create_context', 'true');
  formData.append('active', 'true');
  formData.append('verified', 'false');
  formData.append('close_old_findings', 'false');
  formData.append('minimum_severity', 'Info');
  formData.append('source_code_management_uri', params.repoUrl);

  if (params.branch) {
    formData.append('branch_tag', params.branch);
  }
  if (params.commitSha) {
    formData.append('commit_hash', params.commitSha);
  }

  const response = await fetch(`${baseUrl}/api/v2/import-scan/`, {
    method: 'POST',
    headers: {
      Authorization: `Token ${config.apiToken}`,
      Accept: 'application/json',
    },
    body: formData,
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => '');
    const snippet = errorText.slice(0, 300);
    throw new Error(
      `DefectDojo import failed (${response.status} ${response.statusText}): ${snippet}`,
    );
  }

  const payload = (await response
    .json()
    .catch(() => ({}))) as DefectDojoImportResponse;
  const engagementId = payload.engagement_id ?? payload.engagement;
  const engagementUrl =
    typeof engagementId === 'number' && Number.isFinite(engagementId)
      ? `${baseUrl}/engagement/${engagementId}`
      : `${baseUrl}/engagement`;

  return { engagementUrl };
}
