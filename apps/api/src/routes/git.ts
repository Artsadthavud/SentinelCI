import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { credentials, decryptSecret, type Database } from '@scanner/db';
import { authenticate } from './auth.js';
import {
  listRemoteBranches,
  parseCredentialForGit,
  validateGitUrl,
} from '../services/git-sync.js';

const branchesQuerySchema = z.object({
  repoUrl: z.string().min(1).max(2048),
  credentialId: z
    .union([z.string().uuid(), z.literal('')])
    .optional(),
});

export async function registerGitRoutes(
  app: FastifyInstance,
  db: Database,
  masterEncryptionKey: string,
): Promise<void> {
  app.get(
    '/api/git/branches',
    { preHandler: authenticate },
    async (request, reply) => {
      const parsed = branchesQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Invalid input' });
      }

      try {
        validateGitUrl(parsed.data.repoUrl);
      } catch (err) {
        return reply.code(400).send({
          error: err instanceof Error ? err.message : 'Invalid Git URL',
        });
      }

      let gitCreds;
      if (parsed.data.credentialId) {
        const [cred] = await db
          .select()
          .from(credentials)
          .where(eq(credentials.id, parsed.data.credentialId))
          .limit(1);
        if (!cred) {
          return reply.code(400).send({ error: 'Selected credential not found' });
        }
        const decrypted = decryptSecret(cred.encryptedPayload, masterEncryptionKey);
        gitCreds = parseCredentialForGit(cred.type, decrypted);
      }

      try {
        const branches = await listRemoteBranches({
          gitUrl: parsed.data.repoUrl,
          credentials: gitCreds,
        });
        return reply.send({ branches });
      } catch (err) {
        return reply.code(502).send({
          error: err instanceof Error ? err.message : 'Failed to list branches',
        });
      }
    },
  );
}
