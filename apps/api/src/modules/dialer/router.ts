import type { AiProviderExecutor } from '@aura/ai';
import type { ApiSuccessResponse } from '@aura/shared';
import type { FastifyInstance } from 'fastify';
import { requireAuth } from '../../middleware/auth';
import {
  CallReviewListQuerySchema,
  CreateDialerCallSchema,
  DialerLeadsQuerySchema,
  IdParamSchema,
  TranscribeCallSchema,
  UpdateDialerCallSchema,
  WebhookQuerySchema,
} from './schema';
import {
  getCallReviewDetail,
  handleSarvamWebhook,
  initiateDialerCall,
  listCallReview,
  listDialerLeads,
  transcribeAndAnalyzeCall,
  updateDialerCall,
} from './service';

/** Optional dependencies injected into dialer routes (e.g., mocked AI/voice clients in tests). */
export interface DialerRoutesOptions {
  aiCallProvider?: AiProviderExecutor;
  sarvamFetch?: typeof fetch;
}

function asPayloadRecord(body: unknown): Record<string, unknown> {
  if (typeof body === 'object' && body !== null && !Array.isArray(body)) {
    return body as Record<string, unknown>;
  }
  return {};
}

/**
 * Registers Browser Dialer, Call Review, and Sarvam Webhook routes under /api/v1.
 */
export async function registerDialerRoutes(
  app: FastifyInstance,
  options: DialerRoutesOptions = {},
): Promise<void> {
  await app.register(async (authedApp) => {
    authedApp.addHook('preHandler', requireAuth);

    authedApp.get('/dialer/leads', async (request) => {
      const query = DialerLeadsQuerySchema.parse(request.query);
      const result = await listDialerLeads(authedApp.db, request.authUser!.organizationId, query);
      return {
        data: result.items,
        meta: {
          page: query.page,
          limit: query.limit,
          total: result.total,
        },
      };
    });

    authedApp.post('/dialer/call', async (request, reply) => {
      const body = CreateDialerCallSchema.parse(request.body);
      const result = await initiateDialerCall(authedApp.db, request.authUser!, body, {
        encryptionKey: authedApp.env.ENCRYPTION_KEY,
        sarvamFetch: options.sarvamFetch,
        ipAddress: request.ip,
      });
      return reply.code(201).send({
        data: result.call,
        meta: {
          dispatched: result.dispatched,
          externalId: result.externalId,
          dispatchError: result.dispatchError,
        },
      });
    });

    authedApp.patch('/dialer/call/:id', async (request) => {
      const { id } = IdParamSchema.parse(request.params);
      const body = UpdateDialerCallSchema.parse(request.body);
      const updated = await updateDialerCall(
        authedApp.db,
        request.authUser!,
        id,
        body,
        request.ip,
      );
      const response: ApiSuccessResponse<typeof updated> = { data: updated };
      return response;
    });

    authedApp.get('/call-review', async (request) => {
      const query = CallReviewListQuerySchema.parse(request.query);
      const result = await listCallReview(authedApp.db, request.authUser!.organizationId, query);
      return {
        data: result.items,
        meta: {
          page: query.page,
          limit: query.limit,
          total: result.total,
        },
      };
    });

    authedApp.get('/call-review/:id', async (request) => {
      const { id } = IdParamSchema.parse(request.params);
      const call = await getCallReviewDetail(authedApp.db, request.authUser!.organizationId, id);
      const response: ApiSuccessResponse<typeof call> = { data: call };
      return response;
    });

    authedApp.post('/call-review/:id/transcribe', async (request) => {
      const { id } = IdParamSchema.parse(request.params);
      const body = TranscribeCallSchema.parse(request.body ?? {});
      const result = await transcribeAndAnalyzeCall(authedApp.db, request.authUser!, id, body, {
        encryptionKey: authedApp.env.ENCRYPTION_KEY,
        aiCallProvider: options.aiCallProvider,
      });
      const response: ApiSuccessResponse<typeof result> = { data: result };
      return response;
    });
  });

  app.post('/dialer/webhooks/sarvam', async (request) => {
    const query = WebhookQuerySchema.parse(request.query);
    const payload = asPayloadRecord(request.body);
    const headerSecretRaw =
      request.headers['x-sarvam-secret'] ?? request.headers['x-webhook-secret'];
    const headerSecret =
      typeof headerSecretRaw === 'string'
        ? headerSecretRaw
        : Array.isArray(headerSecretRaw)
          ? headerSecretRaw[0]
          : undefined;

    const result = await handleSarvamWebhook(app.db, {
      payload,
      query,
      headerSecret,
      encryptionKey: app.env.ENCRYPTION_KEY,
    });
    return { data: result };
  });
}
