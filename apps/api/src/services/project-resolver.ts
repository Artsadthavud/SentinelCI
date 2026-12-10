import { and, eq, ne, sql } from 'drizzle-orm';
import {
  extractProjectNameFromUrl,
  normalizeRepoUrl,
  projects,
  repoUrlMatchKey,
  type Database,
} from '@scanner/db';

export type ProjectRow = typeof projects.$inferSelect;

/**
 * Find a project owned by the user whose repository matches the given URL
 * (case-insensitive, ignoring .git / trailing slash differences).
 */
export async function findProjectByRepoUrl(
  db: Database,
  userId: string,
  rawUrl: string,
  excludeId?: string,
): Promise<ProjectRow | null> {
  const key = repoUrlMatchKey(rawUrl);
  const conditions = [
    eq(projects.createdBy, userId),
    sql`lower(${projects.repoUrl}) = ${key}`,
  ];
  if (excludeId) {
    conditions.push(ne(projects.id, excludeId));
  }
  const [row] = await db
    .select()
    .from(projects)
    .where(and(...conditions))
    .limit(1);
  return row ?? null;
}

/**
 * Return the user's project for this repository, creating one when it does not exist yet.
 * New projects take the scan's branch and credential as defaults; no template is attached
 * because scans may use per-run YAML overrides.
 */
export async function ensureProjectForRepo(
  db: Database,
  userId: string,
  input: { repoUrl: string; branch: string; credentialId: string | null },
): Promise<ProjectRow> {
  const existing = await findProjectByRepoUrl(db, userId, input.repoUrl);
  if (existing) {
    return existing;
  }

  const [inserted] = await db
    .insert(projects)
    .values({
      name: extractProjectNameFromUrl(input.repoUrl),
      repoUrl: normalizeRepoUrl(input.repoUrl),
      defaultBranch: input.branch || 'main',
      defaultCredentialId: input.credentialId,
      createdBy: userId,
    })
    .onConflictDoNothing()
    .returning();

  if (inserted) {
    return inserted;
  }

  // Concurrent request created the same project first; fetch it.
  const raced = await findProjectByRepoUrl(db, userId, input.repoUrl);
  if (!raced) {
    throw new Error('Failed to resolve project for repository');
  }
  return raced;
}
