import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { systemPolicies, type Database } from '@scanner/db';
import { requireAdmin } from './auth.js';

const DEFAULT_POLICY_KEY = 'default';

const updatePolicySchema = z.object({
  imageAllowlist: z.array(z.string().min(1)).optional(),
  egressAllowlist: z.array(z.string().min(1)).optional(),
  resourceLimits: z
    .object({
      cpuLimit: z.number().positive().optional(),
      memoryMb: z.number().int().positive().optional(),
      timeoutSeconds: z.number().int().positive().optional(),
      maxConcurrentScans: z.number().int().positive().optional(),
    })
    .optional(),
  defectdojoConfig: z
    .object({
      url: z.string().url().optional(),
      productName: z.string().min(1).optional(),
      credentialId: z.string().uuid().optional(),
      enabled: z.boolean().optional(),
    })
    .optional(),
});

export async function registerSettingsRoutes(
  app: FastifyInstance,
  db: Database,
): Promise<void> {
  app.get(
    '/api/settings/policy',
    { preHandler: requireAdmin },
    async (_request, reply) => {
      const [policy] = await db
        .select()
        .from(systemPolicies)
        .where(eq(systemPolicies.key, DEFAULT_POLICY_KEY))
        .limit(1);

      if (!policy) {
        return reply.send({
          policy: {
            key: DEFAULT_POLICY_KEY,
            imageAllowlist: [],
            egressAllowlist: [],
            resourceLimits: {},
            defectdojoConfig: {},
          },
        });
      }

      return reply.send({ policy });
    },
  );

  app.put(
    '/api/settings/policy',
    { preHandler: requireAdmin },
    async (request, reply) => {
      const parsed = updatePolicySchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: 'Invalid policy input', details: parsed.error.flatten() });
      }

      const [existing] = await db
        .select()
        .from(systemPolicies)
        .where(eq(systemPolicies.key, DEFAULT_POLICY_KEY))
        .limit(1);

      const nextValues = {
        imageAllowlist: parsed.data.imageAllowlist ?? existing?.imageAllowlist ?? [],
        egressAllowlist: parsed.data.egressAllowlist ?? existing?.egressAllowlist ?? [],
        resourceLimits: parsed.data.resourceLimits ?? existing?.resourceLimits ?? {},
        defectdojoConfig:
          parsed.data.defectdojoConfig ?? existing?.defectdojoConfig ?? {},
        updatedAt: new Date(),
      };

      if (existing) {
        const [updated] = await db
          .update(systemPolicies)
          .set(nextValues)
          .where(eq(systemPolicies.key, DEFAULT_POLICY_KEY))
          .returning();
        return reply.send({ policy: updated });
      }

      const [created] = await db
        .insert(systemPolicies)
        .values({
          key: DEFAULT_POLICY_KEY,
          ...nextValues,
        })
        .returning();

      return reply.send({ policy: created });
    },
  );
}
