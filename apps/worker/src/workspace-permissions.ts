import { chmod } from 'node:fs/promises';

/**
 * `mkdtemp` creates the scan workspace as root with mode 0700. Some official scanner images
 * (e.g. `sonarsource/sonar-scanner-cli`) run as a non-root user (uid 1000), so they cannot create
 * `.scannerwork` / `.sonar` inside the workspace. Job containers already run with write access
 * to this same bind-mounted directory, so granting write on the workspace root does not widen
 * the container hardening (CapDrop ALL, no-new-privileges, ReadonlyRootfs remain unchanged).
 */
export async function makeWorkspaceWritable(workspaceDir: string): Promise<void> {
  await chmod(workspaceDir, 0o777);
}
