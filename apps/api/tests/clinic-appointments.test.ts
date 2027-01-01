import path from 'node:path';
import {
  appointments,
  branches,
  clinicPackages,
  clinicReviews,
  clinicTasks,
  clinicVisits,
  closeDbPool,
  contacts,
  createDbConnection,
  organizations,
  orgQuotas,
  runMigrations,
  users,
} from '@aura/db';
import cookie from '@fastify/cookie';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { AppEnv } from '../src/config/env';
import {
  cancelCalBooking,
  createCalBooking,
  fetchCalBookings,
  rescheduleCalBooking,
} from '../src/integrations/cal/client';
import {
  isSkinnonestBooking,
  isValidBranch,
  normalizeBranch,
  resolveBookingFields,
} from '../src/integrations/cal/metadata';
import { hashPassword } from '../src/lib/password';
import { registerAuthRoutes } from '../src/modules/auth/router';
import { registerClinicRoutes } from '../src/modules/clinic/router';
import { registerErrorHandlers } from '../src/plugins/error-handler';

const TEST_DB_URL =
  process.env.TEST_DATABASE_URL || 'mysql://aura_user:aura_dev_pass@127.0.0.1:3306/aura_test';

const TEST_ENV: AppEnv = {
  NODE_ENV: 'test',
  API_HOST: '127.0.0.1',
  API_PORT: 5003,
  LOG_LEVEL: 'silent',
  CORS_ORIGIN: 'http://localhost:3000',
  DATABASE_URL: TEST_DB_URL,
  JWT_ACCESS_SECRET: 'test-access-secret-must-be-at-least-32-chars',
  JWT_REFRESH_SECRET: 'test-refresh-secret-must-be-at-least-32-chars',
  ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
};

function extractCookies(res: { headers: Record<string, unknown> }): Record<string, string> {
  const raw = res.headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? [raw] : [];
  const map: Record<string, string> = {};
  for (const header of list) {
    const [pair] = String(header).split(';');
    if (!pair) continue;
    const idx = pair.indexOf('=');
    if (idx > 0) {
      map[pair.slice(0, idx).trim()] = pair.slice(idx + 1).trim();
    }
  }
  return map;
}

async function createClinicTestApp(): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  const conn = createDbConnection(TEST_DB_URL);
  app.decorate('env', TEST_ENV);
  app.decorate('db', conn.db);
  app.decorate('dbPool', conn.pool);

  await app.register(cookie);
  registerErrorHandlers(app, false);

  await app.register(
    async (v1) => {
      await v1.register(registerAuthRoutes, { prefix: '/auth' });
      await v1.register(registerClinicRoutes);
    },
    { prefix: '/api/v1' },
  );

  app.addHook('onClose', async () => {
    await closeDbPool(conn.pool);
  });

  return app;
}

describe('Cal.com booking metadata & client adapter (unit)', () => {
  it('normalizes branch names and validates canonical branches', () => {
    expect(normalizeBranch('Alkapuri Main Clinic')).toBe('Alkapuri');
    expect(normalizeBranch('waghodia road')).toBe('Waghodia');
    expect(normalizeBranch('Manjalpur')).toBe('Manjalpur');
    expect(normalizeBranch('Vasna Bhayli')).toBe('Vasna');
    expect(normalizeBranch('Unknown Branch')).toBe('');

    expect(isValidBranch('alkapuri')).toBe(true);
    expect(isValidBranch('VASNA')).toBe(true);
    expect(isValidBranch('mumbai')).toBe(false);
  });

  it('detects Skinnonest bookings and resolves fields from metadata and notes', () => {
    const skinnonest = resolveBookingFields({
      eventType: { slug: 'skinnonest' },
      title: 'Skinnonest Partnership Call',
      notes: 'Branch: Waghodia | With: Vishw | Service: Bridal Kit',
      createdAt: '2026-01-15T10:00:00.000Z',
    });

    expect(isSkinnonestBooking({ eventType: { slug: 'skinnonest' } })).toBe(true);
    expect(skinnonest.branch).toBe('Waghodia');
    expect(skinnonest.provider).toBe('Vishw');
    expect(skinnonest.concern).toBe('Bridal Kit');
    expect(skinnonest.source).toBe('Online Booking');
    expect(skinnonest.metadata.coordinator).toBe('Misha');
    expect(skinnonest.bookingCreatedAt?.toISOString()).toBe('2026-01-15T10:00:00.000Z');

    const aiProposal = resolveBookingFields({
      metadata: {
        channel: 'ai_voice_agent',
        booking_type: 'proposal_call',
        branch: 'manjalpur',
        provider: 'Dr. Aditya Shah',
        concern: 'Laser Hair Removal',
        interaction_id: 'conv_999',
      },
    });
    expect(aiProposal.branch).toBe('Manjalpur');
    expect(aiProposal.provider).toBe('Dr. Aditya Shah');
    expect(aiProposal.concern).toBe('Laser Hair Removal');
    expect(aiProposal.source).toBe('AI Call · Proposal');
    expect(aiProposal.interactionId).toBe('conv_999');

    const legacyNotes = resolveBookingFields({
      notes: 'Proposal call requested via AI voice agent | Branch: Vasna',
    });
    expect(legacyNotes.source).toBe('AI Call · Proposal');
    expect(legacyNotes.branch).toBe('Vasna');
  });

  it('requires explicit apiKey and calls Cal.com v2 endpoints cleanly', async () => {
    const missingKey = await fetchCalBookings('');
    expect(missingKey.ok).toBe(false);

    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const headers = init?.headers as Record<string, string>;
      expect(headers.Authorization).toBe('Bearer cal_test_key_123');
      expect(headers['cal-api-version']).toBe('2024-08-13');

      if (url.endsWith('/bookings') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            data: { id: 101, uid: 'uid_abc123', status: 'accepted' },
          }),
          { status: 201 },
        );
      }
      if (url.endsWith('/bookings/uid_abc123/reschedule')) {
        return new Response(
          JSON.stringify({
            data: { id: 101, uid: 'uid_abc123', status: 'rescheduled' },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/bookings/uid_abc123/cancel')) {
        return new Response(
          JSON.stringify({
            data: { id: 101, uid: 'uid_abc123', status: 'cancelled' },
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ data: [{ id: 101, uid: 'uid_abc123' }] }), {
        status: 200,
      });
    };

    const created = await createCalBooking(
      {
        apiKey: 'cal_test_key_123',
        patientName: 'Priya Patel',
        phone: '9876543210',
        startsAt: '2026-06-15T10:00:00.000Z',
        treatment: 'HydraFacial',
        branch: 'Alkapuri',
      },
      mockFetch,
    );
    expect(created.ok).toBe(true);
    if (created.ok) {
      expect(created.phoneNumber).toBe('+919876543210');
      expect(created.data.uid).toBe('uid_abc123');
    }

    const rescheduled = await rescheduleCalBooking(
      'cal_test_key_123',
      'uid_abc123',
      '2026-06-16T11:00:00.000Z',
      mockFetch,
    );
    expect(rescheduled.ok).toBe(true);

    const cancelled = await cancelCalBooking(
      'cal_test_key_123',
      'uid_abc123',
      'Patient requested',
      mockFetch,
    );
    expect(cancelled.ok).toBe(true);

    const listed = await fetchCalBookings('cal_test_key_123', { take: 10 }, mockFetch);
    expect(listed.ok).toBe(true);
    if (listed.ok) {
      expect(listed.data).toHaveLength(1);
    }
  });
});

describe('Clinic OS API (MySQL integration)', () => {
  let app: FastifyInstance;
  let orgAId = 0;
  let orgBId = 0;
  let branchAId = 0;
  let adminCookie = '';
  let leaderCookie = '';
  let execCookie = '';
  let otherOrgCookie = '';
  let contactAId = 0;
  let dormantContactId = 0;

  beforeAll(async () => {
    const conn = createDbConnection(TEST_DB_URL);
    const migrationsFolder = path.resolve(process.cwd(), '../../packages/db/drizzle');
    await runMigrations(conn.db, migrationsFolder);
    await closeDbPool(conn.pool);

    app = await createClinicTestApp();
  });

  beforeEach(async () => {
    await app.dbPool.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const table of [
      'security_audit_logs',
      'organization_integrations',
      'clinic_settings',
      'clinic_reviews',
      'clinic_packages',
      'clinic_tasks',
      'clinic_notes',
      'clinic_visits',
      'appointments',
      'calls',
      'contacts',
      'org_quotas',
      'user_sessions',
      'users',
      'branches',
      'organizations',
    ]) {
      await app.dbPool.query(`TRUNCATE TABLE ${table}`);
    }
    await app.dbPool.query('SET FOREIGN_KEY_CHECKS = 1');

    const [orgA] = await app.db
      .insert(organizations)
      .values({ name: 'Aura Clinic Alpha', slug: 'aura-alpha' })
      .$returningId();
    orgAId = orgA!.id;

    const [orgB] = await app.db
      .insert(organizations)
      .values({ name: 'Aura Clinic Beta', slug: 'aura-beta' })
      .$returningId();
    orgBId = orgB!.id;

    const [branchA] = await app.db
      .insert(branches)
      .values({ organizationId: orgAId, name: 'Alkapuri', code: 'alkapuri', isDefault: true })
      .$returningId();
    branchAId = branchA!.id;

    await app.db.insert(orgQuotas).values([{ organizationId: orgAId }, { organizationId: orgBId }]);

    const passwordHash = await hashPassword('ClinicPass!123');
    await app.db.insert(users).values([
      {
        organizationId: orgAId,
        branchId: branchAId,
        username: 'admin_a',
        email: 'admin@alpha.aura.test',
        firstName: 'Aditya',
        lastName: 'Admin',
        passwordHash,
        role: 'admin',
        isActive: true,
        isVerified: true,
      },
      {
        organizationId: orgAId,
        branchId: branchAId,
        username: 'leader_a',
        email: 'leader@alpha.aura.test',
        firstName: 'Ria',
        lastName: 'Leader',
        passwordHash,
        role: 'leader',
        isActive: true,
        isVerified: true,
      },
      {
        organizationId: orgAId,
        branchId: branchAId,
        username: 'exec_a',
        email: 'exec@alpha.aura.test',
        firstName: 'Misha',
        lastName: 'Exec',
        passwordHash,
        role: 'executive',
        isActive: true,
        isVerified: true,
      },
      {
        organizationId: orgBId,
        username: 'admin_b',
        email: 'admin@beta.aura.test',
        firstName: 'Beta',
        lastName: 'Admin',
        passwordHash,
        role: 'admin',
        isActive: true,
        isVerified: true,
      },
    ]);

    const [c1] = await app.db
      .insert(contacts)
      .values({
        organizationId: orgAId,
        branchId: branchAId,
        contactType: 'patient',
        firstName: 'Ananya',
        lastName: 'Shah',
        phone: '+919876500001',
        email: 'ananya@example.com',
        pipelineStage: 'Consultation',
      })
      .$returningId();
    contactAId = c1!.id;

    const [c2] = await app.db
      .insert(contacts)
      .values({
        organizationId: orgAId,
        branchId: branchAId,
        contactType: 'patient',
        firstName: 'Rohan',
        lastName: 'Mehta',
        phone: '+919876500002',
        email: 'rohan@example.com',
        pipelineStage: 'Active Patient',
      })
      .$returningId();
    dormantContactId = c2!.id;

    const login = async (identifier: string): Promise<string> => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { identifier, password: 'ClinicPass!123' },
      });
      expect(res.statusCode).toBe(200);
      return `aura_access=${extractCookies(res).aura_access}`;
    };

    adminCookie = await login('admin@alpha.aura.test');
    leaderCookie = await login('leader@alpha.aura.test');
    execCookie = await login('exec@alpha.aura.test');
    otherOrgCookie = await login('admin@beta.aura.test');
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  it('requires authentication on clinic routes and serves public booking config safely', async () => {
    const unauth = await app.inject({ method: 'GET', url: '/api/v1/clinic/overview' });
    expect(unauth.statusCode).toBe(401);

    const publicRes = await app.inject({
      method: 'GET',
      url: '/api/v1/public/booking-config/aura-alpha',
    });
    expect(publicRes.statusCode).toBe(200);
    expect(publicRes.json().data.organization.slug).toBe('aura-alpha');
    expect(publicRes.json().data.branches).toHaveLength(1);
  });

  it('creates, updates, completes (with atomic clinic_visits creation), and enforces tenant isolation on appointments', async () => {
    const startsAt = new Date().toISOString();
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/clinic/appointments',
      headers: { cookie: execCookie },
      payload: {
        contactId: contactAId,
        branchId: branchAId,
        patientName: 'Ananya Shah',
        phone: '+919876500001',
        email: 'ananya@example.com',
        treatment: 'Laser Toning',
        branchName: 'Alkapuri Main Clinic',
        provider: 'Dr. Aditya Shah',
        startsAt,
        durationMin: 45,
        amount: 3500,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const appt = createRes.json().data;
    expect(appt.id).toBeTypeOf('number');
    expect(appt.branchName).toBe('Alkapuri');
    expect(appt.status).toBe('booked');

    // Cross-tenant isolation check
    const crossUpdate = await app.inject({
      method: 'PATCH',
      url: `/api/v1/clinic/appointments/${appt.id}`,
      headers: { cookie: otherOrgCookie },
      payload: { status: 'cancelled' },
    });
    expect(crossUpdate.statusCode).toBe(404);

    // Reschedule update
    const rescheduledTime = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    const updateRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/clinic/appointments/${appt.id}`,
      headers: { cookie: execCookie },
      payload: { startsAt: rescheduledTime, status: 'rescheduled', notes: 'Moved by 2h' },
    });
    expect(updateRes.statusCode).toBe(200);
    expect(updateRes.json().data.status).toBe('rescheduled');

    // Complete appointment inside transaction -> updates appointment & creates clinic_visits row
    const completeRes = await app.inject({
      method: 'POST',
      url: `/api/v1/clinic/appointments/${appt.id}/complete`,
      headers: { cookie: execCookie },
      payload: {
        visitType: 'procedure',
        outcome: 'completed_successfully',
        nextSteps: 'Follow-up in 4 weeks',
        notes: 'Session 1 done',
      },
    });
    expect(completeRes.statusCode).toBe(200);
    expect(completeRes.json().data.appointment.status).toBe('completed');
    expect(completeRes.json().data.visit.appointmentId).toBe(appt.id);
    expect(completeRes.json().data.visit.visitType).toBe('procedure');

    // Verify persisted visit via GET /visits
    const visitsList = await app.inject({
      method: 'GET',
      url: `/api/v1/clinic/visits?contactId=${contactAId}`,
      headers: { cookie: execCookie },
    });
    expect(visitsList.statusCode).toBe(200);
    expect(visitsList.json().data).toHaveLength(1);
    expect(visitsList.json().data[0].outcome).toBe('completed_successfully');

    // Delete a separate appointment
    const secondAppt = await app.inject({
      method: 'POST',
      url: '/api/v1/clinic/appointments',
      headers: { cookie: execCookie },
      payload: {
        patientName: 'Walk-in Guest',
        startsAt: new Date().toISOString(),
      },
    });
    const secondId = secondAppt.json().data.id as number;
    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/clinic/appointments/${secondId}`,
      headers: { cookie: adminCookie },
    });
    expect(delRes.statusCode).toBe(200);
    expect(delRes.json().data.deleted).toBe(true);
  });

  it('supports tasks CRUD and review reply RBAC', async () => {
    const taskCreate = await app.inject({
      method: 'POST',
      url: '/api/v1/clinic/tasks',
      headers: { cookie: execCookie },
      payload: {
        contactId: contactAId,
        branchId: branchAId,
        title: 'Confirm post-care skin check',
        priority: 'high',
      },
    });
    expect(taskCreate.statusCode).toBe(201);
    const taskId = taskCreate.json().data.id as number;

    const tasksList = await app.inject({
      method: 'GET',
      url: '/api/v1/clinic/tasks?status=open',
      headers: { cookie: execCookie },
    });
    expect(tasksList.statusCode).toBe(200);
    expect(tasksList.json().data).toHaveLength(1);

    const taskPatch = await app.inject({
      method: 'PATCH',
      url: `/api/v1/clinic/tasks/${taskId}`,
      headers: { cookie: execCookie },
      payload: { status: 'completed' },
    });
    expect(taskPatch.statusCode).toBe(200);
    expect(taskPatch.json().data.status).toBe('completed');

    // Reviews + reply RBAC (executive blocked, leader/admin allowed)
    const reviewCreate = await app.inject({
      method: 'POST',
      url: '/api/v1/clinic/reviews',
      headers: { cookie: execCookie },
      payload: {
        contactId: contactAId,
        author: 'Ananya Shah',
        rating: 5,
        body: 'Excellent laser consultation and care!',
        branchName: 'Alkapuri',
      },
    });
    expect(reviewCreate.statusCode).toBe(201);
    const reviewId = reviewCreate.json().data.id as number;

    const execReply = await app.inject({
      method: 'PATCH',
      url: `/api/v1/clinic/reviews/${reviewId}/reply`,
      headers: { cookie: execCookie },
      payload: { reply: 'Thank you!' },
    });
    expect(execReply.statusCode).toBe(403);

    const leaderReply = await app.inject({
      method: 'PATCH',
      url: `/api/v1/clinic/reviews/${reviewId}/reply`,
      headers: { cookie: leaderCookie },
      payload: { reply: 'Thank you so much for visiting Aura Clinic!' },
    });
    expect(leaderReply.statusCode).toBe(200);
    expect(leaderReply.json().data.status).toBe('replied');
  });

  it('enforces admin-only RBAC on clinic settings PUT while allowing authenticated GET', async () => {
    const getBefore = await app.inject({
      method: 'GET',
      url: '/api/v1/clinic/settings',
      headers: { cookie: execCookie },
    });
    expect(getBefore.statusCode).toBe(200);
    expect(getBefore.json().data.clinicName).toBe('Aura Clinic Alpha');

    const execPut = await app.inject({
      method: 'PUT',
      url: '/api/v1/clinic/settings',
      headers: { cookie: execCookie },
      payload: { clinicName: 'Unauthorized Rename' },
    });
    expect(execPut.statusCode).toBe(403);

    const leaderPut = await app.inject({
      method: 'PUT',
      url: '/api/v1/clinic/settings',
      headers: { cookie: leaderCookie },
      payload: { clinicName: 'Unauthorized Rename' },
    });
    expect(leaderPut.statusCode).toBe(403);

    const adminPut = await app.inject({
      method: 'PUT',
      url: '/api/v1/clinic/settings',
      headers: { cookie: adminCookie },
      payload: {
        clinicName: 'Aura Laser & Cosmetic Clinic',
        tagline: 'Evidence-based dermatology & laser care',
        treatments: [{ name: 'HydraFacial', price: 4000 }],
        hours: { monFri: '10:00-19:00' },
        aiNotes: 'Offer Alkapuri first',
      },
    });
    expect(adminPut.statusCode).toBe(200);
    expect(adminPut.json().data.clinicName).toBe('Aura Laser & Cosmetic Clinic');

    const getAfter = await app.inject({
      method: 'GET',
      url: '/api/v1/clinic/settings',
      headers: { cookie: execCookie },
    });
    expect(getAfter.statusCode).toBe(200);
    expect(getAfter.json().data.aiNotes).toBe('Offer Alkapuri first');
  });

  it('returns accurate overview, journey-stats, retention, and reports aggregates', async () => {
    const now = new Date();
    const oldDate = new Date(Date.now() - 120 * 24 * 60 * 60 * 1000);

    // Recent visit for contactA, old visit for dormantContact
    await app.db.insert(clinicVisits).values([
      {
        organizationId: orgAId,
        branchId: branchAId,
        contactId: contactAId,
        patientName: 'Ananya Shah',
        branchName: 'Alkapuri',
        visitType: 'consultation',
        visitDate: now,
      },
      {
        organizationId: orgAId,
        branchId: branchAId,
        contactId: dormantContactId,
        patientName: 'Rohan Mehta',
        branchName: 'Alkapuri',
        visitType: 'consultation',
        visitDate: oldDate,
      },
    ]);

    await app.db.insert(appointments).values({
      organizationId: orgAId,
      branchId: branchAId,
      contactId: contactAId,
      patientName: 'Ananya Shah',
      branchName: 'Alkapuri',
      treatment: 'Botox',
      startsAt: now,
      status: 'booked',
      amount: '5000.00',
    });

    await app.db.insert(clinicTasks).values({
      organizationId: orgAId,
      branchId: branchAId,
      contactId: contactAId,
      title: 'High priority follow-up',
      priority: 'high',
      status: 'open',
    });

    await app.db.insert(clinicPackages).values({
      organizationId: orgAId,
      contactId: contactAId,
      name: '6-Session Laser Package',
      totalSessions: 6,
      usedSessions: 1,
      amount: '24000.00',
      paidAmount: '12000.00',
    });

    await app.db.insert(clinicReviews).values({
      organizationId: orgAId,
      contactId: contactAId,
      author: 'Ananya Shah',
      rating: 5,
      body: 'Great experience',
    });

    const overviewRes = await app.inject({
      method: 'GET',
      url: '/api/v1/clinic/overview?branch=Alkapuri',
      headers: { cookie: execCookie },
    });
    expect(overviewRes.statusCode).toBe(200);
    const overview = overviewRes.json().data;
    expect(overview.kpis.patients).toBe(2);
    expect(overview.kpis.appointmentsToday).toBe(1);
    expect(overview.kpis.openTasks).toBe(1);
    expect(overview.kpis.revenueSold).toBe(24000);
    expect(overview.kpis.revenueCollected).toBe(12000);
    expect(overview.attention.length).toBeGreaterThanOrEqual(1);

    const journeyRes = await app.inject({
      method: 'GET',
      url: '/api/v1/clinic/journey-stats',
      headers: { cookie: execCookie },
    });
    expect(journeyRes.statusCode).toBe(200);
    expect(journeyRes.json().data.total).toBe(2);

    const retentionRes = await app.inject({
      method: 'GET',
      url: '/api/v1/clinic/retention?days=90',
      headers: { cookie: execCookie },
    });
    expect(retentionRes.statusCode).toBe(200);
    const dormantPatients = retentionRes.json().data.patients as Array<{ id: number }>;
    expect(dormantPatients.map((p) => p.id)).toEqual([dormantContactId]);

    const reportsRes = await app.inject({
      method: 'GET',
      url: '/api/v1/clinic/reports?days=30',
      headers: { cookie: execCookie },
    });
    expect(reportsRes.statusCode).toBe(200);
    const reports = reportsRes.json().data;
    expect(reports.appointments.total).toBe(1);
    expect(reports.visits.total).toBe(1);
    expect(reports.packages.revenueSold).toBe(24000);
    expect(reports.reviews.averageRating).toBe(5);

    const prevBucket = process.env.AWS_S3_BUCKET;
    delete process.env.AWS_S3_BUCKET;
    const presignRes = await app.inject({
      method: 'POST',
      url: '/api/v1/clinic/media/presign',
      headers: { cookie: execCookie },
      payload: { folder: 'logos', filename: 'aura-logo.png', contentType: 'image/png' },
    });
    if (prevBucket !== undefined) process.env.AWS_S3_BUCKET = prevBucket;
    expect(presignRes.statusCode).toBe(503);
    expect(presignRes.json().error.code).toBe('S3_NOT_CONFIGURED');
  });
});
