import type { ApiSuccessResponse } from '@aura/shared';
import type { FastifyInstance } from 'fastify';
import { requireAuth, requireRole } from '../../middleware/auth';
import {
  AgentKeyParamSchema,
  AutomationIdParamSchema,
  CreateAutomationBodySchema,
  ListAgentActivityQuerySchema,
  ListAutomationsQuerySchema,
  ToggleAgentBodySchema,
  TriggerAutomationBodySchema,
  UpdateAutomationBodySchema,
} from './schema';
import {
  createAutomation,
  deleteAutomation,
  getAgentHubStatus,
  listAgentHubActivity,
  listAutomations,
  toggleAgentHubAgent,
  triggerAutomation,
  updateAutomation,
} from './service';

/**
 * Registers Automations and Agent Hub routes under /api/v1.
 * All endpoints require authentication and enforce tenant organization scoping.
 */
export async function registerAutomationRoutes(app: FastifyInstance): Promise<void> {
  await app.register(async (autoApp) => {
    autoApp.addHook('preHandler', requireAuth);

    // Automations
    autoApp.get('/automations', async (request) => {
      const query = ListAutomationsQuerySchema.parse(request.query);
      const rows = await listAutomations(autoApp.db, request.authUser!.organizationId, query);
      const response: ApiSuccessResponse<typeof rows> = { data: rows };
      return response;
    });

    autoApp.post('/automations', async (request, reply) => {
      const body = CreateAutomationBodySchema.parse(request.body);
      const created = await createAutomation(autoApp.db, request.authUser!.organizationId, body);
      const response: ApiSuccessResponse<typeof created> = { data: created };
      return reply.code(201).send(response);
    });

    autoApp.patch('/automations/:id', async (request) => {
      const { id } = AutomationIdParamSchema.parse(request.params);
      const body = UpdateAutomationBodySchema.parse(request.body);
      const updated = await updateAutomation(
        autoApp.db,
        request.authUser!.organizationId,
        id,
        body,
      );
      const response: ApiSuccessResponse<typeof updated> = { data: updated };
      return response;
    });

    autoApp.delete('/automations/:id', async (request) => {
      const { id } = AutomationIdParamSchema.parse(request.params);
      const result = await deleteAutomation(autoApp.db, request.authUser!.organizationId, id);
      const response: ApiSuccessResponse<typeof result> = { data: result };
      return response;
    });

    autoApp.post('/automations/:id/trigger', async (request, reply) => {
      const { id } = AutomationIdParamSchema.parse(request.params);
      const body = TriggerAutomationBodySchema.parse(request.body ?? {});
      const result = await triggerAutomation(autoApp.db, request.authUser!, id, body);
      const response: ApiSuccessResponse<typeof result> = { data: result };
      return reply.code(201).send(response);
    });

    // Agent Hub
    autoApp.get('/agent-hub/status', async (request) => {
      const statuses = await getAgentHubStatus(autoApp.db, request.authUser!.organizationId);
      const response: ApiSuccessResponse<typeof statuses> = { data: statuses };
      return response;
    });

    autoApp.post(
      '/agent-hub/:agentKey/toggle',
      { preHandler: [requireRole('admin', 'leader')] },
      async (request) => {
        const { agentKey } = AgentKeyParamSchema.parse(request.params);
        const body = ToggleAgentBodySchema.parse(request.body ?? {});
        const updated = await toggleAgentHubAgent(
          autoApp.db,
          request.authUser!,
          agentKey,
          body,
          request.ip,
        );
        const response: ApiSuccessResponse<typeof updated> = { data: updated };
        return response;
      },
    );

    autoApp.get('/agent-hub/activity', async (request) => {
      const query = ListAgentActivityQuerySchema.parse(request.query);
      const { items, total } = await listAgentHubActivity(
        autoApp.db,
        request.authUser!.organizationId,
        query,
      );
      const response: ApiSuccessResponse<typeof items> = {
        data: items,
        meta: { page: query.page, limit: query.limit, total },
      };
      return response;
    });
  });
}
