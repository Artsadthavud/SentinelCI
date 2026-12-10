import type { FastifyInstance } from 'fastify';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import {
  credentials,
  extractProjectNameFromUrl,
  normalizeRepoUrl,
  projects,
  repoUrlMatchKey,
  scans,
  templates,
  type Database,
} from '@scanner/db';
import { authenticate } from './auth.js';
import { validateGitUrl } from '../services/git-sync.js';
import { ensureProjectForRepo, findProjectByRepoUrl } from '../services/project-resolver.js';
import { selectLatestCompletedScanPerProject } from '../services/dashboard-summary.js';

const idParamSchema = z.object({
  id: z.string().uuid(),
});

const createProjectSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  repoUrl: z.string().min(1),
  defaultBranch: z.string().trim().min(1).max(120).default('main'),
  defaultTemplateId: z.string().uuid().optional().nullable(),
  defaultCredentialId: z.string().uuid().optional().nullable(),
});

const updateProjectSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  repoUrl: z.string().min(1).optional(),
  defaultBranch: z.string().trim().min(1).max(120).optional(),
  defaultTemplateId: z.string().uuid().optional().nullable(),
  defaultCredentialId: z.string().uuid().optional().nullable(),
});

/**
 * Group any existing unlinked scans for a user into Projects by repository URL.
 */
async function backfillUserScansToProjects(db: Database, userId: string): Promise<void> {
  const unlinkedScans = await db
    .select({
      id: scans.id,
      repoUrl: scans.repoUrl,
      branch: scans.branch,
      credentialId: scans.credentialId,
    })
    .from(scans)
    .where(and(eq(scans.createdBy, userId), isNull(scans.projectId)))
    .orderBy(desc(scans.createdAt));

  for (const scan of unlinkedScans) {
    try {
      const project = await ensureProjectForRepo(db, userId, {
        repoUrl: scan.repoUrl,
        branch: scan.branch,
        credentialId: scan.credentialId ?? null,
      });
      await db.update(scans).set({ projectId: project.id }).where(eq(scans.id, scan.id));
    } catch {
      // Skip malformed historical URLs; they stay unlinked.
    }
  }
}

export async function registerProjectRoutes(
  app: FastifyInstance,
  db: Database,
): Promise<void> {
  app.get(
    '/api/projects',
    { preHandler: authenticate },
    async (request, reply) => {
      await backfillUserScansToProjects(db, request.user.id);

      const [userProjects, userScans, allTemplates, allCredentials] = await Promise.all([
        db
          .select()
          .from(projects)
          .where(eq(projects.createdBy, request.user.id))
          .orderBy(desc(projects.updatedAt)),
        db
          .select({
            id: scans.id,
            projectId: scans.projectId,
            branch: scans.branch,
            status: scans.status,
            summaryCountsJson: scans.summaryCountsJson,
            createdAt: scans.createdAt,
          })
          .from(scans)
          .where(eq(scans.createdBy, request.user.id))
          .orderBy(desc(scans.createdAt)),
        db.select({ id: templates.id, name: templates.name }).from(templates),
        db.select({ id: credentials.id, name: credentials.name }).from(credentials),
      ]);

      const templateNameById = new Map(allTemplates.map((t) => [t.id, t.name]));
      const credentialNameById = new Map(allCredentials.map((c) => [c.id, c.name]));

      const scansByProject = new Map<string, typeof userScans>();
      for (const s of userScans) {
        if (!s.projectId) continue;
        const list = scansByProject.get(s.projectId) ?? [];
        list.push(s);
        scansByProject.set(s.projectId, list);
      }

      const latestCompletedByProject = selectLatestCompletedScanPerProject(userScans);

      const enriched = userProjects.map((project) => {
        const projectScans = scansByProject.get(project.id) ?? [];
        const latestScan = projectScans[0] ?? null;
        return {
          ...project,
          defaultTemplateName: project.defaultTemplateId
            ? (templateNameById.get(project.defaultTemplateId) ?? null)
            : null,
          defaultCredentialName: project.defaultCredentialId
            ? (credentialNameById.get(project.defaultCredentialId) ?? null)
            : null,
          scanCount: projectScans.length,
          latestScan,
          latestCompletedScan: latestCompletedByProject.get(project.id) ?? null,
        };
      });

      return reply.send({ projects: enriched });
    },
  );

  app.get(
    '/api/projects/:id',
    { preHandler: authenticate },
    async (request, reply) => {
      const params = idParamSchema.safeParse(request.params);
      if (!params.success) {
        return reply.code(400).send({ error: 'Invalid project ID' });
      }

      const [project] = await db
        .select()
        .from(projects)
        .where(and(eq(projects.id, params.data.id), eq(projects.createdBy, request.user.id)))
        .limit(1);

      if (!project) {
        return reply.code(404).send({ error: 'Project not found' });
      }

      const [projectScans, defaultTemplate, defaultCredential] = await Promise.all([
        db
          .select()
          .from(scans)
          .where(eq(scans.projectId, project.id))
          .orderBy(desc(scans.createdAt))
          .limit(100),
        project.defaultTemplateId
          ? db
              .select({ id: templates.id, name: templates.name })
              .from(templates)
              .where(eq(templates.id, project.defaultTemplateId))
              .limit(1)
          : Promise.resolve([]),
        project.defaultCredentialId
          ? db
              .select({ id: credentials.id, name: credentials.name })
              .from(credentials)
              .where(eq(credentials.id, project.defaultCredentialId))
              .limit(1)
          : Promise.resolve([]),
      ]);

      return reply.send({
        project: {
          ...project,
          defaultTemplateName: defaultTemplate[0]?.name ?? null,
          defaultCredentialName: defaultCredential[0]?.name ?? null,
          scanCount: projectScans.length,
          latestScan: projectScans[0] ?? null,
        },
        scans: projectScans,
      });
    },
  );

  app.post(
    '/api/projects',
    { preHandler: authenticate },
    async (request, reply) => {
      const parsed = createProjectSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: 'Invalid input', details: parsed.error.flatten() });
      }

      let normalizedUrl: string;
      try {
        const safeUrl = validateGitUrl(parsed.data.repoUrl);
        normalizedUrl = normalizeRepoUrl(safeUrl);
      } catch (err) {
        return reply.code(400).send({
          error: err instanceof Error ? err.message : 'Invalid Git URL',
        });
      }

      const existing = await findProjectByRepoUrl(db, request.user.id, normalizedUrl);
      if (existing) {
        return reply.code(409).send({
          error: 'A project with this repository URL already exists',
        });
      }

      if (parsed.data.defaultTemplateId) {
        const [tmpl] = await db
          .select({ id: templates.id })
          .from(templates)
          .where(eq(templates.id, parsed.data.defaultTemplateId))
          .limit(1);
        if (!tmpl) {
          return reply.code(400).send({ error: 'Selected template not found' });
        }
      }

      if (parsed.data.defaultCredentialId) {
        const [cred] = await db
          .select({ id: credentials.id })
          .from(credentials)
          .where(eq(credentials.id, parsed.data.defaultCredentialId))
          .limit(1);
        if (!cred) {
          return reply.code(400).send({ error: 'Selected credential not found' });
        }
      }

      const name = parsed.data.name || extractProjectNameFromUrl(normalizedUrl);

      const [created] = await db
        .insert(projects)
        .values({
          name,
          repoUrl: normalizedUrl,
          defaultBranch: parsed.data.defaultBranch,
          defaultTemplateId: parsed.data.defaultTemplateId ?? null,
          defaultCredentialId: parsed.data.defaultCredentialId ?? null,
          createdBy: request.user.id,
        })
        .returning();

      // Link any existing unlinked scans for this user with the same repository
      const unlinkedScans = await db
        .select({ id: scans.id, repoUrl: scans.repoUrl })
        .from(scans)
        .where(and(eq(scans.createdBy, request.user.id), isNull(scans.projectId)));

      const targetKey = repoUrlMatchKey(normalizedUrl);
      for (const s of unlinkedScans) {
        try {
          if (repoUrlMatchKey(s.repoUrl) === targetKey) {
            await db.update(scans).set({ projectId: created.id }).where(eq(scans.id, s.id));
          }
        } catch {
          // ignore malformed historical URLs
        }
      }

      return reply.code(201).send({ project: created });
    },
  );

  app.patch(
    '/api/projects/:id',
    { preHandler: authenticate },
    async (request, reply) => {
      const params = idParamSchema.safeParse(request.params);
      if (!params.success) {
        return reply.code(400).send({ error: 'Invalid project ID' });
      }

      const parsed = updateProjectSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: 'Invalid input', details: parsed.error.flatten() });
      }

      const [existing] = await db
        .select()
        .from(projects)
        .where(and(eq(projects.id, params.data.id), eq(projects.createdBy, request.user.id)))
        .limit(1);

      if (!existing) {
        return reply.code(404).send({ error: 'Project not found' });
      }

      let nextRepoUrl = existing.repoUrl;
      if (parsed.data.repoUrl !== undefined) {
        try {
          const safeUrl = validateGitUrl(parsed.data.repoUrl);
          nextRepoUrl = normalizeRepoUrl(safeUrl);
        } catch (err) {
          return reply.code(400).send({
            error: err instanceof Error ? err.message : 'Invalid Git URL',
          });
        }

        const dup = await findProjectByRepoUrl(
          db,
          request.user.id,
          nextRepoUrl,
          existing.id,
        );
        if (dup) {
          return reply.code(409).send({
            error: 'Another project with this repository URL already exists',
          });
        }
      }

      if (parsed.data.defaultTemplateId) {
        const [tmpl] = await db
          .select({ id: templates.id })
          .from(templates)
          .where(eq(templates.id, parsed.data.defaultTemplateId))
          .limit(1);
        if (!tmpl) {
          return reply.code(400).send({ error: 'Selected template not found' });
        }
      }

      if (parsed.data.defaultCredentialId) {
        const [cred] = await db
          .select({ id: credentials.id })
          .from(credentials)
          .where(eq(credentials.id, parsed.data.defaultCredentialId))
          .limit(1);
        if (!cred) {
          return reply.code(400).send({ error: 'Selected credential not found' });
        }
      }

      const [updated] = await db
        .update(projects)
        .set({
          name: parsed.data.name ?? existing.name,
          repoUrl: nextRepoUrl,
          defaultBranch: parsed.data.defaultBranch ?? existing.defaultBranch,
          defaultTemplateId:
            parsed.data.defaultTemplateId !== undefined
              ? parsed.data.defaultTemplateId
              : existing.defaultTemplateId,
          defaultCredentialId:
            parsed.data.defaultCredentialId !== undefined
              ? parsed.data.defaultCredentialId
              : existing.defaultCredentialId,
          updatedAt: new Date(),
        })
        .where(eq(projects.id, existing.id))
        .returning();

      return reply.send({ project: updated });
    },
  );

  app.delete(
    '/api/projects/:id',
    { preHandler: authenticate },
    async (request, reply) => {
      const params = idParamSchema.safeParse(request.params);
      if (!params.success) {
        return reply.code(400).send({ error: 'Invalid project ID' });
      }

      const [existing] = await db
        .select({ id: projects.id })
        .from(projects)
        .where(and(eq(projects.id, params.data.id), eq(projects.createdBy, request.user.id)))
        .limit(1);

      if (!existing) {
        return reply.code(404).send({ error: 'Project not found' });
      }

      await db.delete(projects).where(eq(projects.id, existing.id));
      return reply.code(204).send();
    },
  );
}
