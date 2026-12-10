import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { extractSafeArtifacts } from './artifacts.js';

const SONAR_REPORT = {
  projectKey: 'my-app',
  issues: [
    {
      key: 'AY1',
      rule: 'typescript:S3649',
      severity: 'BLOCKER',
      component: 'my-app:src/db/query.ts',
      line: 42,
      message: 'Change this code to not construct SQL queries directly.',
      type: 'VULNERABILITY',
    },
  ],
  hotspots: [],
};

describe('extractSafeArtifacts — SonarQube to DefectDojo Generic Findings', () => {
  let root: string;
  let workspace: string;
  let dest: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'artifacts-test-'));
    workspace = join(root, 'workspace');
    dest = join(root, 'artifacts');
    await mkdir(workspace, { recursive: true });
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('writes a Generic Findings file next to the report and queues it for DefectDojo', async () => {
    await writeFile(join(workspace, 'sonarqube-issues.json'), JSON.stringify(SONAR_REPORT));

    const result = await extractSafeArtifacts(workspace, ['sonarqube-issues.json'], dest);

    expect(result.dojoItems).toEqual([
      {
        filePath: join(dest, 'sonarqube-issues.dojo-generic.json'),
        relativePath: 'sonarqube-issues.dojo-generic.json',
        scanType: 'Generic Findings Import',
        tool: 'SonarQube',
      },
    ]);

    const generic = JSON.parse(
      await readFile(join(dest, 'sonarqube-issues.dojo-generic.json'), 'utf8'),
    ) as { findings: Array<{ unique_id_from_tool: string; severity: string }> };
    expect(generic.findings).toHaveLength(1);
    expect(generic.findings[0]).toMatchObject({
      unique_id_from_tool: 'AY1',
      severity: 'Critical',
    });

    // The original SonarQube export is still kept as an artifact for download.
    expect(await readFile(join(dest, 'sonarqube-issues.json'), 'utf8')).toContain('AY1');
  });

  it('keeps the Generic file in the same folder as a nested report', async () => {
    await mkdir(join(workspace, 'reports'), { recursive: true });
    await writeFile(
      join(workspace, 'reports', 'sonarqube-issues.json'),
      JSON.stringify(SONAR_REPORT),
    );

    const result = await extractSafeArtifacts(workspace, ['reports/sonarqube-issues.json'], dest);

    expect(result.dojoItems).toHaveLength(1);
    expect(result.dojoItems[0]?.relativePath).toBe('reports/sonarqube-issues.dojo-generic.json');
    expect(result.dojoItems[0]?.filePath).toBe(
      join(dest, 'reports', 'sonarqube-issues.dojo-generic.json'),
    );
  });

  it('does not queue a Generic file for an empty SonarQube report', async () => {
    await writeFile(
      join(workspace, 'sonarqube-issues.json'),
      JSON.stringify({ projectKey: 'clean', issues: [], hotspots: [] }),
    );

    const result = await extractSafeArtifacts(workspace, ['sonarqube-issues.json'], dest);

    expect(result.dojoItems).toEqual([]);
  });
});
