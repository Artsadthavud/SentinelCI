import type { FastifyInstance } from 'fastify';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { credentials, encryptSecret, type Database } from '@scanner/db';
import { authenticate } from './auth.js';

const createCredentialSchema = z.object({
  name: z.string().min(1).max(120),
  type: z.enum(['git_pat', 'git_ssh', 'scanner_secret']),
  payload: z.union([z.string().min(1), z.record(z.unknown())]),
});

const idParamSchema = z.object({
  id: z.string().uuid(),
});

export async function registerCredentialRoutes(
  app: FastifyInstance,
  db: Database,
  masterEncryptionKey: string,
): Promise<void> {
  app.get(
    '/api/credentials',
    { preHandler: authenticate },
    async (_request, reply) => {
      const rows = await db
        .select({
          id: credentials.id,
          name: credentials.name,
          type: credentials.type,
          createdBy: credentials.createdBy,
          createdAt: credentials.createdAt,
        })
        .from(credentials)
        .orderBy(desc(credentials.createdAt));

      return reply.send({ credentials: rows });
    },
  );

  app.post(
    '/api/credentials',
    { preHandler: authenticate },
    async (request, reply) => {
      const parsed = createCredentialSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: 'Invalid input', details: parsed.error.flatten() });
      }

      const plaintext =
        typeof parsed.data.payload === 'string'
          ? parsed.data.payload
          : JSON.stringify(parsed.data.payload);

      const encryptedPayload = encryptSecret(plaintext, masterEncryptionKey);

      const [created] = await db
        .insert(credentials)
        .values({
          name: parsed.data.name.trim(),
          type: parsed.data.type,
          encryptedPayload,
          createdBy: request.user.id,
        })
        .returning({
          id: credentials.id,
          name: credentials.name,
          type: credentials.type,
          createdBy: credentials.createdBy,
          createdAt: credentials.createdAt,
        });

      return reply.code(201).send({ credential: created });
    },
  );

  app.delete(
    '/api/credentials/:id',
    { preHandler: authenticate },
    async (request, reply) => {
      const params = idParamSchema.safeParse(request.params);
      if (!params.success) {
        return reply.code(400).send({ error: 'Invalid credential ID' });
      }

      const deleted = await db
        .delete(credentials)
        .where(eq(credentials.id, params.data.id))
        .returning({ id: credentials.id });

      if (deleted.length === 0) {
        return reply.code(404).send({ error: 'Credential not found' });
      }

      return reply.code(204).send();
    },
  );
}
