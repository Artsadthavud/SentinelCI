import { mkdtemp, rm, stat, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makeWorkspaceWritable } from './workspace-permissions.js';

// POSIX permission bits are not supported on Windows (chmod only toggles read-only),
// so these assertions only run on Linux, which is where the worker container executes.
describe.skipIf(process.platform === 'win32')('makeWorkspaceWritable', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ws-perm-test-'));
    await chmod(dir, 0o700);
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('grants write access to the workspace root so non-root job images (e.g. sonar-scanner uid 1000) can write .scannerwork and .sonar', async () => {
    await makeWorkspaceWritable(dir);

    const info = await stat(dir);
    expect(info.mode & 0o777).toBe(0o777);
  });

  it('is idempotent when called twice', async () => {
    await makeWorkspaceWritable(dir);
    await makeWorkspaceWritable(dir);

    const info = await stat(dir);
    expect(info.mode & 0o777).toBe(0o777);
  });
});
