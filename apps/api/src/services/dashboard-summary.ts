export interface LatestCandidateScan {
  id: string;
  projectId: string | null;
  status: string;
  createdAt: Date;
}

/**
 * Picks, for each project, the most recent scan whose status is `completed`.
 * Older runs and newer runs that did not complete (running/queued/failed) are ignored,
 * so re-scanning a project replaces its contribution instead of adding to it.
 * Scans without a project are skipped.
 */
export function selectLatestCompletedScanPerProject<T extends LatestCandidateScan>(
  rows: readonly T[],
): Map<string, T> {
  const result = new Map<string, T>();
  for (const row of rows) {
    if (!row.projectId || row.status !== 'completed') continue;
    const current = result.get(row.projectId);
    if (!current || row.createdAt.getTime() > current.createdAt.getTime()) {
      result.set(row.projectId, row);
    }
  }
  return result;
}
