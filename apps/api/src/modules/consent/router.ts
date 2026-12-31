import type { FastifyInstance } from 'fastify';
import { requireAuth } from '../../middleware/auth';
import {
  ConsentLookupQuerySchema,
  PublicUnsubscribeBodySchema,
  UnsubscribeTokenParamSchema,
  UpdateConsentBodySchema,
} from './schema';
import {
  getOrgConsent,
  getPublicUnsubscribePreferences,
  processPublicUnsubscribe,
  updateOrgConsent,
} from './service';

/** Registers public unsubscribe routes and authenticated tenant consent/DND routes under /api/v1. */
export async function registerConsentRoutes(app: FastifyInstance): Promise<void> {
  app.get('/public/unsubscribe/:token', async (request) => {
    const { token } = UnsubscribeTokenParamSchema.parse(request.params);
    const prefs = await getPublicUnsubscribePreferences(app.db, token);
    return { data: prefs };
  });

  app.post('/public/unsubscribe/:token', async (request) => {
    const { token } = UnsubscribeTokenParamSchema.parse(request.params);
    const body = PublicUnsubscribeBodySchema.parse(request.body ?? {});
    const updated = await processPublicUnsubscribe(app.db, token, body, request.ip);
    return { data: updated };
  });

  app.get('/consent', { preHandler: [requireAuth] }, async (request) => {
    const query = ConsentLookupQuerySchema.parse(request.query);
    const consent = await getOrgConsent(app.db, request.authUser!.organizationId, query);
    return { data: consent };
  });

  app.patch('/consent', { preHandler: [requireAuth] }, async (request) => {
    const body = UpdateConsentBodySchema.parse(request.body);
    const updated = await updateOrgConsent(app.db, request.authUser!, body, request.ip);
    return { data: updated };
  });
}
