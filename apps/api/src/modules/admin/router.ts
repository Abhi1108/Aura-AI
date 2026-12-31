import type { ApiSuccessResponse } from '@aura/shared';
import type { FastifyInstance } from 'fastify';
import { requireAuth, requireRole } from '../../middleware/auth';
import {
  AuditLogQuerySchema,
  CreateAdminUserSchema,
  CreateBranchSchema,
  CreateInviteSchema,
  IdParamSchema,
  ResetUserPasswordSchema,
  UpdateAdminUserSchema,
  UpdateBranchSchema,
  UpdateOrgQuotasSchema,
  UsageQuerySchema,
} from './schema';
import {
  createOrgBranch,
  createOrgInvite,
  createOrgUser,
  listOrgAuditLogs,
  listOrgBranches,
  listOrgUsers,
  listPendingInvites,
  getOrgUsageAndQuotas,
  resetOrgUserPassword,
  updateOrgBranch,
  updateOrgQuotas,
  updateOrgUser,
} from './service';

/** Registers branch read route for authenticated users and full Admin Panel routes under /api/v1/admin. */
export async function registerAdminRoutes(app: FastifyInstance): Promise<void> {
  app.get('/branches', { preHandler: [requireAuth] }, async (request) => {
    const branchesList = await listOrgBranches(app.db, request.authUser!.organizationId);
    const response: ApiSuccessResponse<typeof branchesList> = { data: branchesList };
    return response;
  });

  await app.register(
    async (adminApp) => {
      adminApp.addHook('preHandler', requireAuth);
      adminApp.addHook('preHandler', requireRole('admin'));

      adminApp.get('/users', async (request) => {
        const list = await listOrgUsers(adminApp.db, request.authUser!.organizationId);
        return { data: list };
      });

      adminApp.post('/users', async (request, reply) => {
        const body = CreateAdminUserSchema.parse(request.body);
        const created = await createOrgUser(adminApp.db, request.authUser!, body, request.ip);
        return reply.code(201).send({ data: created });
      });

      adminApp.patch('/users/:id', async (request) => {
        const { id } = IdParamSchema.parse(request.params);
        const body = UpdateAdminUserSchema.parse(request.body);
        const updated = await updateOrgUser(adminApp.db, request.authUser!, id, body, request.ip);
        return { data: updated };
      });

      adminApp.post('/users/:id/reset-password', async (request) => {
        const { id } = IdParamSchema.parse(request.params);
        const body = ResetUserPasswordSchema.parse(request.body);
        await resetOrgUserPassword(
          adminApp.db,
          request.authUser!,
          id,
          body.newPassword,
          request.ip,
        );
        return { data: { reset: true } };
      });

      adminApp.get('/invites', async (request) => {
        const list = await listPendingInvites(adminApp.db, request.authUser!.organizationId);
        return { data: list };
      });

      adminApp.post('/invites', async (request, reply) => {
        const body = CreateInviteSchema.parse(request.body);
        const invite = await createOrgInvite(adminApp.db, request.authUser!, body, request.ip);
        return reply.code(201).send({ data: invite });
      });

      adminApp.post('/branches', async (request, reply) => {
        const body = CreateBranchSchema.parse(request.body);
        const branch = await createOrgBranch(adminApp.db, request.authUser!, body, request.ip);
        return reply.code(201).send({ data: branch });
      });

      adminApp.patch('/branches/:id', async (request) => {
        const { id } = IdParamSchema.parse(request.params);
        const body = UpdateBranchSchema.parse(request.body);
        const branch = await updateOrgBranch(adminApp.db, request.authUser!, id, body, request.ip);
        return { data: branch };
      });

      adminApp.get('/usage', async (request) => {
        const { days } = UsageQuerySchema.parse(request.query);
        const summary = await getOrgUsageAndQuotas(
          adminApp.db,
          request.authUser!.organizationId,
          days,
        );
        return { data: summary };
      });

      adminApp.put('/quotas', async (request) => {
        const body = UpdateOrgQuotasSchema.parse(request.body);
        const quotas = await updateOrgQuotas(adminApp.db, request.authUser!, body, request.ip);
        return { data: quotas };
      });

      adminApp.get('/audit-logs', async (request) => {
        const { page, limit, action } = AuditLogQuerySchema.parse(request.query);
        const result = await listOrgAuditLogs(
          adminApp.db,
          request.authUser!.organizationId,
          page,
          limit,
          action,
        );
        return {
          data: result.items,
          meta: { page, limit, total: result.total },
        };
      });
    },
    { prefix: '/admin' },
  );
}
