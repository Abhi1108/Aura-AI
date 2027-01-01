import type { ApiSuccessResponse } from '@aura/shared';
import type { FastifyInstance } from 'fastify';
import { createPresignedS3Upload, resolveS3Config } from '../../integrations/s3/client';
import { requireAuth, requireRole } from '../../middleware/auth';
import { AppError } from '../../plugins/error-handler';
import {
  CompleteAppointmentSchema,
  CreateAppointmentSchema,
  CreateReviewSchema,
  CreateTaskSchema,
  CreateVisitSchema,
  IdParamSchema,
  JourneyStatsQuerySchema,
  ListAppointmentsQuerySchema,
  ListReviewsQuerySchema,
  ListTasksQuerySchema,
  ListVisitsQuerySchema,
  OrgSlugParamSchema,
  OverviewQuerySchema,
  PresignMediaUploadSchema,
  ReplyReviewSchema,
  ReportsQuerySchema,
  RetentionQuerySchema,
  UpdateAppointmentSchema,
  UpdateClinicSettingsSchema,
  UpdateTaskSchema,
  UpdateVisitSchema,
} from './schema';
import {
  completeAppointment,
  createAppointment,
  createReview,
  createTask,
  createVisit,
  deleteAppointment,
  deleteVisit,
  getClinicOverview,
  getClinicReports,
  getClinicSettings,
  getJourneyStats,
  getPublicBookingConfig,
  getRetentionCandidates,
  listAppointments,
  listReviews,
  listTasks,
  listVisits,
  replyToReview,
  updateAppointment,
  updateClinicSettings,
  updateTask,
  updateVisit,
} from './service';

/** Registers Clinic OS routes (/api/v1/clinic/*) and public booking config (/api/v1/public/booking-config/:orgSlug). */
export async function registerClinicRoutes(app: FastifyInstance): Promise<void> {
  app.get('/public/booking-config/:orgSlug', async (request) => {
    const { orgSlug } = OrgSlugParamSchema.parse(request.params);
    const config = await getPublicBookingConfig(app.db, orgSlug);
    const response: ApiSuccessResponse<typeof config> = { data: config };
    return response;
  });

  await app.register(
    async (clinicApp) => {
      clinicApp.addHook('preHandler', requireAuth);

    clinicApp.get('/overview', async (request) => {
      const query = OverviewQuerySchema.parse(request.query);
      const overview = await getClinicOverview(
        clinicApp.db,
        request.authUser!.organizationId,
        query,
      );
      return { data: overview };
    });

    clinicApp.get('/journey-stats', async (request) => {
      const query = JourneyStatsQuerySchema.parse(request.query);
      const stats = await getJourneyStats(clinicApp.db, request.authUser!.organizationId, query);
      return { data: stats };
    });

    clinicApp.get('/appointments', async (request) => {
      const query = ListAppointmentsQuerySchema.parse(request.query);
      const result = await listAppointments(clinicApp.db, request.authUser!.organizationId, query);
      return {
        data: result.items,
        meta: { page: query.page, limit: query.limit, total: result.total },
      };
    });

    clinicApp.post('/appointments', async (request, reply) => {
      const body = CreateAppointmentSchema.parse(request.body);
      const { appointment, calMeta } = await createAppointment(
        clinicApp.db,
        request.authUser!,
        body,
        clinicApp.env.ENCRYPTION_KEY,
        request.ip,
      );
      return reply.code(201).send({ data: appointment, meta: calMeta });
    });

    clinicApp.patch('/appointments/:id', async (request) => {
      const { id } = IdParamSchema.parse(request.params);
      const body = UpdateAppointmentSchema.parse(request.body);
      const { appointment, calMeta } = await updateAppointment(
        clinicApp.db,
        request.authUser!,
        id,
        body,
        clinicApp.env.ENCRYPTION_KEY,
        request.ip,
      );
      return { data: appointment, meta: calMeta };
    });

    clinicApp.delete('/appointments/:id', async (request) => {
      const { id } = IdParamSchema.parse(request.params);
      await deleteAppointment(clinicApp.db, request.authUser!, id, request.ip);
      return { data: { deleted: true, id } };
    });

    clinicApp.post('/appointments/:id/complete', async (request) => {
      const { id } = IdParamSchema.parse(request.params);
      const body = CompleteAppointmentSchema.parse(request.body ?? {});
      const result = await completeAppointment(
        clinicApp.db,
        request.authUser!,
        id,
        body,
        request.ip,
      );
      return { data: result };
    });

    clinicApp.get('/visits', async (request) => {
      const query = ListVisitsQuerySchema.parse(request.query);
      const result = await listVisits(clinicApp.db, request.authUser!.organizationId, query);
      return {
        data: result.items,
        meta: { page: query.page, limit: query.limit, total: result.total },
      };
    });

    clinicApp.post('/visits', async (request, reply) => {
      const body = CreateVisitSchema.parse(request.body);
      const visit = await createVisit(clinicApp.db, request.authUser!, body, request.ip);
      return reply.code(201).send({ data: visit });
    });

    clinicApp.patch('/visits/:id', async (request) => {
      const { id } = IdParamSchema.parse(request.params);
      const body = UpdateVisitSchema.parse(request.body);
      const visit = await updateVisit(clinicApp.db, request.authUser!, id, body, request.ip);
      return { data: visit };
    });

    clinicApp.delete('/visits/:id', async (request) => {
      const { id } = IdParamSchema.parse(request.params);
      await deleteVisit(clinicApp.db, request.authUser!, id, request.ip);
      return { data: { deleted: true, id } };
    });

    clinicApp.get('/tasks', async (request) => {
      const query = ListTasksQuerySchema.parse(request.query);
      const result = await listTasks(clinicApp.db, request.authUser!.organizationId, query);
      return {
        data: result.items,
        meta: { page: query.page, limit: query.limit, total: result.total },
      };
    });

    clinicApp.post('/tasks', async (request, reply) => {
      const body = CreateTaskSchema.parse(request.body);
      const task = await createTask(clinicApp.db, request.authUser!, body, request.ip);
      return reply.code(201).send({ data: task });
    });

    clinicApp.patch('/tasks/:id', async (request) => {
      const { id } = IdParamSchema.parse(request.params);
      const body = UpdateTaskSchema.parse(request.body);
      const task = await updateTask(clinicApp.db, request.authUser!, id, body, request.ip);
      return { data: task };
    });

    clinicApp.get('/reviews', async (request) => {
      const query = ListReviewsQuerySchema.parse(request.query);
      const result = await listReviews(clinicApp.db, request.authUser!.organizationId, query);
      return {
        data: result.items,
        meta: { page: query.page, limit: query.limit, total: result.total },
      };
    });

    clinicApp.post('/reviews', async (request, reply) => {
      const body = CreateReviewSchema.parse(request.body);
      const review = await createReview(clinicApp.db, request.authUser!, body, request.ip);
      return reply.code(201).send({ data: review });
    });

    clinicApp.patch(
      '/reviews/:id/reply',
      { preHandler: [requireRole('admin', 'leader')] },
      async (request) => {
        const { id } = IdParamSchema.parse(request.params);
        const body = ReplyReviewSchema.parse(request.body);
        const review = await replyToReview(
          clinicApp.db,
          request.authUser!,
          id,
          body.reply,
          request.ip,
        );
        return { data: review };
      },
    );

    clinicApp.get('/settings', async (request) => {
      const settings = await getClinicSettings(clinicApp.db, request.authUser!.organizationId);
      return { data: settings };
    });

    clinicApp.put(
      '/settings',
      { preHandler: [requireRole('admin')] },
      async (request) => {
        const body = UpdateClinicSettingsSchema.parse(request.body);
        const settings = await updateClinicSettings(
          clinicApp.db,
          request.authUser!,
          body,
          request.ip,
        );
        return { data: settings };
      },
    );

    clinicApp.get('/retention', async (request) => {
      const query = RetentionQuerySchema.parse(request.query);
      const result = await getRetentionCandidates(
        clinicApp.db,
        request.authUser!.organizationId,
        query,
      );
      return { data: result };
    });

    clinicApp.get('/reports', async (request) => {
      const query = ReportsQuerySchema.parse(request.query);
      const result = await getClinicReports(
        clinicApp.db,
        request.authUser!.organizationId,
        query,
      );
      return { data: result };
    });

    clinicApp.post('/media/presign', async (request) => {
      const s3Config = resolveS3Config();
      if (!s3Config) {
        throw new AppError(
          503,
          'S3_NOT_CONFIGURED',
          'AWS S3 storage is not configured (set AWS_S3_BUCKET and AWS_REGION)',
        );
      }
      const body = PresignMediaUploadSchema.parse(request.body);
      const presigned = await createPresignedS3Upload(s3Config, {
        organizationId: request.authUser!.organizationId,
        folder: body.folder,
        filename: body.filename,
        contentType: body.contentType,
      });
      return { data: presigned };
    });
    },
    { prefix: '/clinic' },
  );
}
