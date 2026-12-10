import { describe, expect, it } from 'vitest';
import { selectLatestCompletedScanPerProject } from './dashboard-summary.js';

type Row = {
  id: string;
  projectId: string | null;
  status: string;
  createdAt: Date;
};

function row(id: string, projectId: string | null, status: string, minute: number): Row {
  return {
    id,
    projectId,
    status,
    createdAt: new Date(Date.UTC(2026, 11, 11, 0, minute)),
  };
}

describe('selectLatestCompletedScanPerProject', () => {
  it('returns the newest completed scan per project, ignoring older runs', () => {
    const rows = [
      row('old', 'p1', 'completed', 1),
      row('new', 'p1', 'completed', 5),
      row('other', 'p2', 'completed', 3),
    ];

    const result = selectLatestCompletedScanPerProject(rows);

    expect(result.get('p1')?.id).toBe('new');
    expect(result.get('p2')?.id).toBe('other');
    expect(result.size).toBe(2);
  });

  it('skips newer scans that are not completed (running, queued, failed)', () => {
    const rows = [
      row('done', 'p1', 'completed', 1),
      row('running', 'p1', 'running', 4),
      row('failed', 'p1', 'failed', 5),
      row('queued', 'p1', 'queued', 6),
    ];

    expect(selectLatestCompletedScanPerProject(rows).get('p1')?.id).toBe('done');
  });

  it('omits projects that have no completed scan at all', () => {
    const rows = [row('failed', 'p1', 'failed', 1), row('running', 'p2', 'running', 2)];

    const result = selectLatestCompletedScanPerProject(rows);

    expect(result.has('p1')).toBe(false);
    expect(result.has('p2')).toBe(false);
    expect(result.size).toBe(0);
  });

  it('ignores scans that are not linked to a project', () => {
    const rows = [row('orphan', null, 'completed', 9), row('linked', 'p1', 'completed', 1)];

    const result = selectLatestCompletedScanPerProject(rows);

    expect(result.size).toBe(1);
    expect(result.get('p1')?.id).toBe('linked');
  });

  it('does not depend on the input order', () => {
    const rows = [
      row('new', 'p1', 'completed', 5),
      row('old', 'p1', 'completed', 1),
    ];

    expect(selectLatestCompletedScanPerProject(rows).get('p1')?.id).toBe('new');
  });

  it('returns an empty map for an empty list', () => {
    expect(selectLatestCompletedScanPerProject([]).size).toBe(0);
  });
});
