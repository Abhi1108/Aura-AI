import type { ApiSuccessResponse } from '@aura/shared';
import type { FastifyInstance } from 'fastify';
import { requireAuth, requireRole } from '../../middleware/auth';
import {
  CampaignIdParamSchema,
  ContactAttemptsParamSchema,
  CreateBulkCampaignSchema,
  ListBulkCampaignsQuerySchema,
  ListBulkContactsQuerySchema,
  ToggleBulkCampaignSchema,
  UpdateBulkCampaignSettingsSchema,
} from './schema';
import {
  createBulkCampaign,
  deleteBulkCampaign,
  getBulkCampaignDetail,
  listBulkCampaignContacts,
  listBulkCampaigns,
  listBulkContactAttempts,
  toggleBulkCampaign,
  updateBulkCampaignSettings,
} from './service';

/**
 * Registers Bulk Calling campaign routes under /api/v1/bulk-calling.
 * All routes require authentication; toggle, settings, and delete require admin or leader role.
 */
export async function registerBulkCallingRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', requireAuth);

  app.get('/', async (request) => {
    const query = ListBulkCampaignsQuerySchema.parse(request.query);
    const result = await listBulkCampaigns(app.db, request.authUser!.organizationId, query);
    return {
      data: result.items,
      meta: {
        page: query.page,
        limit: query.limit,
        total: result.total,
      },
    };
  });

  app.post('/', async (request, reply) => {
    const body = CreateBulkCampaignSchema.parse(request.body);
    const created = await createBulkCampaign(app.db, request.authUser!, body, request.ip);
    const response: ApiSuccessResponse<typeof created> = { data: created };
    return reply.code(201).send(response);
  });

  app.get('/:id', async (request) => {
    const { id } = CampaignIdParamSchema.parse(request.params);
    const detail = await getBulkCampaignDetail(app.db, request.authUser!.organizationId, id);
    const response: ApiSuccessResponse<typeof detail> = { data: detail };
    return response;
  });

  app.get('/:id/contacts', async (request) => {
    const { id } = CampaignIdParamSchema.parse(request.params);
    const query = ListBulkContactsQuerySchema.parse(request.query);
    const result = await listBulkCampaignContacts(
      app.db,
      request.authUser!.organizationId,
      id,
      query,
    );
    return {
      data: result.items,
      meta: {
        page: query.page,
        limit: query.limit,
        total: result.total,
      },
    };
  });

  app.get('/:id/contacts/:contactId/attempts', async (request) => {
    const { id, contactId } = ContactAttemptsParamSchema.parse(request.params);
    const attempts = await listBulkContactAttempts(
      app.db,
      request.authUser!.organizationId,
      id,
      contactId,
    );
    const response: ApiSuccessResponse<typeof attempts> = { data: attempts };
    return response;
  });

  app.post(
    '/:id/toggle',
    { preHandler: [requireRole('admin', 'leader')] },
    async (request) => {
      const { id } = CampaignIdParamSchema.parse(request.params);
      const body = ToggleBulkCampaignSchema.parse(request.body);
      const result = await toggleBulkCampaign(
        app.db,
        request.authUser!,
        id,
        body.enabled,
        request.ip,
      );
      const response: ApiSuccessResponse<typeof result> = { data: result };
      return response;
    },
  );

  app.patch(
    '/:id/settings',
    { preHandler: [requireRole('admin', 'leader')] },
    async (request) => {
      const { id } = CampaignIdParamSchema.parse(request.params);
      const body = UpdateBulkCampaignSettingsSchema.parse(request.body);
      const updated = await updateBulkCampaignSettings(
        app.db,
        request.authUser!,
        id,
        body,
        request.ip,
      );
      const response: ApiSuccessResponse<typeof updated> = { data: updated };
      return response;
    },
  );

  app.delete(
    '/:id',
    { preHandler: [requireRole('admin', 'leader')] },
    async (request) => {
      const { id } = CampaignIdParamSchema.parse(request.params);
      const result = await deleteBulkCampaign(app.db, request.authUser!, id, request.ip);
      const response: ApiSuccessResponse<typeof result> = { data: result };
      return response;
    },
  );
}
