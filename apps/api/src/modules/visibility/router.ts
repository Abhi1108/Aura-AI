import type { ApiSuccessResponse } from '@aura/shared';
import type { FastifyInstance } from 'fastify';
import type { AiProviderExecutor } from '../../lib/ai-gateway';
import { requireAuth, requireRole } from '../../middleware/auth';
import {
  AiCheckBodySchema,
  AuditShareTokenParamSchema,
  CreateAiQuestionSchema,
  CreateKeywordSchema,
  KeywordIdParamSchema,
  ScanKeywordsBodySchema,
  ToggleFixBodySchema,
} from './schema';
import {
  deleteVisibilityKeyword,
  getPublicAuditShareReport,
  getVisibilityAuditDashboard,
  runVisibilityAiCheck,
  scanVisibilityKeywords,
  toggleVisibilityFix,
  upsertVisibilityAiQuestion,
  upsertVisibilityKeyword,
} from './service';

/** Optional plugin configuration for injecting a custom AI executor (e.g., in tests). */
export interface VisibilityRoutesOptions {
  aiCallProvider?: AiProviderExecutor;
}

/**
 * Registers Visibility Audit routes under /api/v1/visibility-audit (authenticated)
 * and the unauthenticated public share endpoint at /api/v1/public/audit-share/:token.
 */
export async function registerVisibilityRoutes(
  app: FastifyInstance,
  options: VisibilityRoutesOptions = {},
): Promise<void> {
  await app.register(
    async (visApp) => {
      visApp.addHook('preHandler', requireAuth);

      visApp.get('/', async (request) => {
        const dashboard = await getVisibilityAuditDashboard(
          visApp.db,
          request.authUser!.organizationId,
        );
        const response: ApiSuccessResponse<typeof dashboard> = { data: dashboard };
        return response;
      });

      visApp.post(
        '/keywords',
        { preHandler: [requireRole('admin', 'leader')] },
        async (request, reply) => {
          const body = CreateKeywordSchema.parse(request.body);
          const keyword = await upsertVisibilityKeyword(
            visApp.db,
            request.authUser!.organizationId,
            body,
          );
          const response: ApiSuccessResponse<typeof keyword> = { data: keyword };
          return reply.code(201).send(response);
        },
      );

      visApp.post(
        '/keywords/scan',
        { preHandler: [requireRole('admin', 'leader')] },
        async (request) => {
          const body = ScanKeywordsBodySchema.parse(request.body ?? {});
          const result = await scanVisibilityKeywords(visApp.db, {
            organizationId: request.authUser!.organizationId,
            userId: request.authUser!.id,
            input: body,
            encryptionKey: visApp.env.ENCRYPTION_KEY,
            callProvider: options.aiCallProvider,
          });
          const response: ApiSuccessResponse<typeof result> = { data: result };
          return response;
        },
      );

      visApp.delete(
        '/keywords/:id',
        { preHandler: [requireRole('admin', 'leader')] },
        async (request) => {
          const { id } = KeywordIdParamSchema.parse(request.params);
          const result = await deleteVisibilityKeyword(
            visApp.db,
            request.authUser!.organizationId,
            id,
          );
          const response: ApiSuccessResponse<typeof result> = { data: result };
          return response;
        },
      );

      visApp.post('/ai/questions', async (request, reply) => {
        const body = CreateAiQuestionSchema.parse(request.body);
        const question = await upsertVisibilityAiQuestion(
          visApp.db,
          request.authUser!.organizationId,
          body,
        );
        const response: ApiSuccessResponse<typeof question> = { data: question };
        return reply.code(201).send(response);
      });

      visApp.post('/ai/check', async (request) => {
        const body = AiCheckBodySchema.parse(request.body);
        const result = await runVisibilityAiCheck(visApp.db, {
          organizationId: request.authUser!.organizationId,
          userId: request.authUser!.id,
          input: body,
          encryptionKey: visApp.env.ENCRYPTION_KEY,
          callProvider: options.aiCallProvider,
        });
        const response: ApiSuccessResponse<typeof result> = { data: result };
        return response;
      });

      visApp.post('/toggle-fix', async (request) => {
        const body = ToggleFixBodySchema.parse(request.body);
        const result = await toggleVisibilityFix(
          visApp.db,
          request.authUser!.organizationId,
          body.fixId,
        );
        const response: ApiSuccessResponse<typeof result> = { data: result };
        return response;
      });
    },
    { prefix: '/visibility-audit' },
  );

  app.get('/public/audit-share/:token', async (request) => {
    const { token } = AuditShareTokenParamSchema.parse(request.params);
    const report = await getPublicAuditShareReport(app.db, token);
    const response: ApiSuccessResponse<typeof report> = { data: report };
    return response;
  });
}
