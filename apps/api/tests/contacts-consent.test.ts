import path from 'node:path';
import {
  and,
  appointments,
  branches,
  clinicVisits,
  closeDbPool,
  createDbConnection,
  eq,
  organizations,
  runMigrations,
  securityAuditLogs,
  users,
} from '@aura/db';
import cookie from '@fastify/cookie';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { AppEnv } from '../src/config/env';
import { hashPassword } from '../src/lib/password';
import { registerAuthRoutes } from '../src/modules/auth/router';
import { registerConsentRoutes } from '../src/modules/consent/router';
import { canContactChannel } from '../src/modules/consent/service';
import { registerContactsRoutes } from '../src/modules/contacts/router';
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

async function buildTestApp(): Promise<FastifyInstance> {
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
      await v1.register(registerConsentRoutes);
      await v1.register(registerContactsRoutes);
    },
    { prefix: '/api/v1' },
  );

  app.addHook('onClose', async () => {
    await closeDbPool(conn.pool);
  });

  await app.ready();
  return app;
}

describe('Contacts, Clinic Sub-resources & Consent/DND API (MySQL integration)', () => {
  let app: FastifyInstance;
  let orgId = 0;
  let otherOrgId = 0;
  let branchId = 0;
  let adminCookie = '';
  let execCookie = '';
  let otherOrgCookie = '';

  beforeAll(async () => {
    const conn = createDbConnection(TEST_DB_URL);
    const migrationsFolder = path.resolve(process.cwd(), '../../packages/db/drizzle');
    await runMigrations(conn.db, migrationsFolder);
    await closeDbPool(conn.pool);

    app = await buildTestApp();
  });

  beforeEach(async () => {
    await app.dbPool.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const table of [
      'security_audit_logs',
      'contact_consents',
      'contact_list_items',
      'contact_lists',
      'clinic_notes',
      'clinic_packages',
      'clinic_visits',
      'appointments',
      'contacts',
      'user_sessions',
      'users',
      'branches',
      'organizations',
    ]) {
      await app.dbPool.query(`TRUNCATE TABLE ${table}`);
    }
    await app.dbPool.query('SET FOREIGN_KEY_CHECKS = 1');

    const [orgInsert] = await app.db
      .insert(organizations)
      .values({ name: 'Aura Laser & Cosmetic Clinic', slug: 'aura-clinic' })
      .$returningId();
    orgId = orgInsert!.id;

    const [otherOrgInsert] = await app.db
      .insert(organizations)
      .values({ name: 'Other Clinic', slug: 'other-clinic' })
      .$returningId();
    otherOrgId = otherOrgInsert!.id;

    const [branchInsert] = await app.db
      .insert(branches)
      .values({ organizationId: orgId, name: 'Alkapuri', code: 'alkapuri', isDefault: true })
      .$returningId();
    branchId = branchInsert!.id;

    const passwordHash = await hashPassword('SecretPass!123');
    await app.db.insert(users).values([
      {
        organizationId: orgId,
        branchId,
        username: 'clinicadmin',
        email: 'admin@auralaser.co.in',
        firstName: 'Clinic',
        lastName: 'Admin',
        passwordHash,
        role: 'admin',
        isActive: true,
        isVerified: true,
      },
      {
        organizationId: orgId,
        branchId,
        username: 'clinicexec',
        email: 'exec@auralaser.co.in',
        firstName: 'Front',
        lastName: 'Desk',
        passwordHash,
        role: 'executive',
        isActive: true,
        isVerified: true,
      },
      {
        organizationId: otherOrgId,
        username: 'otheradmin',
        email: 'admin@otherclinic.co.in',
        firstName: 'Other',
        lastName: 'Admin',
        passwordHash,
        role: 'admin',
        isActive: true,
        isVerified: true,
      },
    ]);

    const adminLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: 'admin@auralaser.co.in', password: 'SecretPass!123' },
    });
    adminCookie = `aura_access=${extractCookies(adminLogin).aura_access}`;

    const execLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: 'exec@auralaser.co.in', password: 'SecretPass!123' },
    });
    execCookie = `aura_access=${extractCookies(execLogin).aura_access}`;

    const otherLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: 'admin@otherclinic.co.in', password: 'SecretPass!123' },
    });
    otherOrgCookie = `aura_access=${extractCookies(otherLogin).aura_access}`;
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  it('rejects unauthenticated requests with 401', async () => {
    const contactsRes = await app.inject({
      method: 'GET',
      url: '/api/v1/contacts',
      headers: { 'x-user-email': 'admin@auralaser.co.in' },
    });
    expect(contactsRes.statusCode).toBe(401);
    expect(contactsRes.json().error.code).toBe('UNAUTHENTICATED');

    const consentRes = await app.inject({
      method: 'GET',
      url: '/api/v1/consent?email=patient@example.com',
    });
    expect(consentRes.statusCode).toBe(401);
    expect(consentRes.json().error.code).toBe('UNAUTHENTICATED');
  });

  it('creates contacts with normalized E.164 phone, filters, bulk-updates, and manages lists', async () => {
    const createLead1 = await app.inject({
      method: 'POST',
      url: '/api/v1/contacts',
      headers: { cookie: execCookie },
      payload: {
        branchId,
        firstName: 'Ananya',
        lastName: 'Sharma',
        email: 'Ananya.Sharma@Example.com',
        phone: '98765 43210',
        concern: 'Laser Hair Reduction',
        pipelineStage: 'Lead In',
        source: 'instagram',
      },
    });
    expect(createLead1.statusCode).toBe(201);
    const lead1 = createLead1.json().data;
    expect(lead1.phoneE164).toBe('+919876543210');
    expect(lead1.email).toBe('ananya.sharma@example.com');
    expect(lead1.consent).toBeTruthy();
    expect(lead1.consent.emailOptIn).toBe(true);

    const createLead2 = await app.inject({
      method: 'POST',
      url: '/api/v1/contacts',
      headers: { cookie: execCookie },
      payload: {
        branchId,
        firstName: 'Rohan',
        lastName: 'Patel',
        email: 'rohan@example.com',
        phone: '+91 91234-56789',
        concern: 'HydraFacial',
        pipelineStage: 'Contacted',
        status: 'warm',
      },
    });
    expect(createLead2.statusCode).toBe(201);
    const lead2 = createLead2.json().data;
    expect(lead2.phoneE164).toBe('+919123456789');

    // Search & filter pagination
    const listRes = await app.inject({
      method: 'GET',
      url: '/api/v1/contacts?search=ananya&contactType=lead&page=1&limit=10',
      headers: { cookie: execCookie },
    });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json().data).toHaveLength(1);
    expect(listRes.json().meta.total).toBe(1);

    // Tenant isolation: other org cannot view lead1
    const crossTenantGet = await app.inject({
      method: 'GET',
      url: `/api/v1/contacts/${lead1.id}`,
      headers: { cookie: otherOrgCookie },
    });
    expect(crossTenantGet.statusCode).toBe(404);

    // Bulk update
    const bulkRes = await app.inject({
      method: 'POST',
      url: '/api/v1/contacts/bulk-update',
      headers: { cookie: execCookie },
      payload: {
        ids: [lead1.id, lead2.id],
        updates: { status: 'qualified', pipelineStage: 'Qualified' },
      },
    });
    expect(bulkRes.statusCode).toBe(200);
    expect(bulkRes.json().data.updatedCount).toBe(2);

    // Create contact list, add items, read, remove item, delete list
    const createListRes = await app.inject({
      method: 'POST',
      url: '/api/v1/contact-lists',
      headers: { cookie: execCookie },
      payload: {
        name: 'Laser Campaign Vadodara',
        description: 'High-intent laser leads',
        contactIds: [lead1.id],
      },
    });
    expect(createListRes.statusCode).toBe(201);
    const listId = createListRes.json().data.id as number;
    expect(createListRes.json().data.itemCount).toBe(1);

    const addItemRes = await app.inject({
      method: 'POST',
      url: `/api/v1/contact-lists/${listId}/items`,
      headers: { cookie: execCookie },
      payload: { contactIds: [lead1.id, lead2.id] },
    });
    expect(addItemRes.statusCode).toBe(201);
    expect(addItemRes.json().data.addedCount).toBe(1);
    expect(addItemRes.json().data.totalItems).toBe(2);

    const listsRes = await app.inject({
      method: 'GET',
      url: '/api/v1/contact-lists',
      headers: { cookie: execCookie },
    });
    expect(listsRes.statusCode).toBe(200);
    expect(listsRes.json().data).toHaveLength(1);
    expect(listsRes.json().data[0].itemCount).toBe(2);

    const detailListRes = await app.inject({
      method: 'GET',
      url: `/api/v1/contact-lists/${listId}`,
      headers: { cookie: execCookie },
    });
    expect(detailListRes.statusCode).toBe(200);
    expect(detailListRes.json().data.items).toHaveLength(2);

    const removeItemRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/contact-lists/${listId}/items/${lead2.id}`,
      headers: { cookie: execCookie },
    });
    expect(removeItemRes.statusCode).toBe(200);

    const deleteListRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/contact-lists/${listId}`,
      headers: { cookie: execCookie },
    });
    expect(deleteListRes.statusCode).toBe(200);

    // RBAC on DELETE /contacts/:id
    const execDeleteRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/contacts/${lead2.id}`,
      headers: { cookie: execCookie },
    });
    expect(execDeleteRes.statusCode).toBe(403);

    const adminDeleteRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/contacts/${lead2.id}`,
      headers: { cookie: adminCookie },
    });
    expect(adminDeleteRes.statusCode).toBe(200);

    const deleteAudits = await app.db
      .select()
      .from(securityAuditLogs)
      .where(
        and(
          eq(securityAuditLogs.organizationId, orgId),
          eq(securityAuditLogs.action, 'contact.deleted'),
        ),
      );
    expect(deleteAudits).toHaveLength(1);
  });

  it('converts lead to patient, records notes, redeems package sessions transactionally, and returns sub-resources', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/contacts',
      headers: { cookie: execCookie },
      payload: {
        branchId,
        firstName: 'Meera',
        lastName: 'Desai',
        email: 'meera@example.com',
        phone: '9988776655',
      },
    });
    expect(createRes.statusCode).toBe(201);
    const contactId = createRes.json().data.id as number;

    const convertRes = await app.inject({
      method: 'POST',
      url: `/api/v1/contacts/${contactId}/convert-to-patient`,
      headers: { cookie: execCookie },
      payload: { contactType: 'patient', pipelineStage: 'Consultation Done' },
    });
    expect(convertRes.statusCode).toBe(200);
    expect(convertRes.json().data.contactType).toBe('patient');
    expect(convertRes.json().data.pipelineStage).toBe('Consultation Done');

    const noteRes = await app.inject({
      method: 'POST',
      url: `/api/v1/contacts/${contactId}/notes`,
      headers: { cookie: execCookie },
      payload: {
        kind: 'clinical',
        title: 'Patch test passed',
        body: 'Fitzpatrick skin type III, safe for diode laser.',
      },
    });
    expect(noteRes.statusCode).toBe(201);

    const pkgRes = await app.inject({
      method: 'POST',
      url: `/api/v1/contacts/${contactId}/packages`,
      headers: { cookie: execCookie },
      payload: {
        name: 'Full Arms Laser (2 Sessions)',
        totalSessions: 2,
        amount: 12000,
        paidAmount: 12000,
      },
    });
    expect(pkgRes.statusCode).toBe(201);
    const pkgId = pkgRes.json().data.id as number;
    expect(pkgRes.json().data.status).toBe('active');

    // Use session 1 of 2
    const use1 = await app.inject({
      method: 'POST',
      url: `/api/v1/packages/${pkgId}/use`,
      headers: { cookie: execCookie },
      payload: { sessions: 1, note: 'Session 1 completed smoothly' },
    });
    expect(use1.statusCode).toBe(200);
    expect(use1.json().data.usedSessions).toBe(1);
    expect(use1.json().data.status).toBe('active');

    // Use session 2 of 2 -> marks package completed
    const use2 = await app.inject({
      method: 'POST',
      url: `/api/v1/packages/${pkgId}/use`,
      headers: { cookie: execCookie },
      payload: { sessions: 1 },
    });
    expect(use2.statusCode).toBe(200);
    expect(use2.json().data.usedSessions).toBe(2);
    expect(use2.json().data.status).toBe('completed');

    // Cannot redeem beyond totalSessions
    const useOver = await app.inject({
      method: 'POST',
      url: `/api/v1/packages/${pkgId}/use`,
      headers: { cookie: execCookie },
      payload: { sessions: 1 },
    });
    expect(useOver.statusCode).toBe(400);
    expect(useOver.json().error.code).toBe('PACKAGE_EXHAUSTED');

    // Seed appointment & clinic visit to verify full GET /contacts/:id sub-resources
    const [apptInsert] = await app.db
      .insert(appointments)
      .values({
        organizationId: orgId,
        branchId,
        contactId,
        patientName: 'Meera Desai',
        treatment: 'Full Arms Laser',
        startsAt: new Date('2026-12-15T10:00:00Z'),
        status: 'completed',
      })
      .$returningId();

    await app.db.insert(clinicVisits).values({
      organizationId: orgId,
      branchId,
      contactId,
      appointmentId: apptInsert!.id,
      patientName: 'Meera Desai',
      visitType: 'procedure',
      visitDate: new Date('2026-12-15T10:00:00Z'),
      outcome: 'Completed session 1',
    });

    const detailRes = await app.inject({
      method: 'GET',
      url: `/api/v1/contacts/${contactId}`,
      headers: { cookie: execCookie },
    });
    expect(detailRes.statusCode).toBe(200);
    const detail = detailRes.json().data;
    expect(detail.clinicNotes).toHaveLength(2);
    expect(detail.clinicPackages).toHaveLength(1);
    expect(detail.appointments).toHaveLength(1);
    expect(detail.clinicVisits).toHaveLength(1);
    expect(detail.consent).toBeTruthy();
  });

  it('enforces DND/opt-outs via canContactChannel and handles public one-click unsubscribe', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/contacts',
      headers: { cookie: execCookie },
      payload: {
        branchId,
        firstName: 'Kavya',
        lastName: 'Mehta',
        email: 'kavya.mehta@example.com',
        phone: '9825012345',
      },
    });
    expect(createRes.statusCode).toBe(201);
    const unsubToken = createRes.json().data.consent.unsubscribeToken as string;

    // Initially all channels are allowed
    expect(
      await canContactChannel(app.db, orgId, 'email', { email: 'kavya.mehta@example.com' }),
    ).toBe(true);
    expect(
      await canContactChannel(app.db, orgId, 'whatsapp', { phoneE164: '+919825012345' }),
    ).toBe(true);
    expect(
      await canContactChannel(app.db, orgId, 'voice', { phoneE164: '+919825012345' }),
    ).toBe(true);

    // Public GET unsubscribe shows sanitized preferences & clinic name without auth
    const publicGet = await app.inject({
      method: 'GET',
      url: `/api/v1/public/unsubscribe/${unsubToken}`,
    });
    expect(publicGet.statusCode).toBe(200);
    expect(publicGet.json().data.organizationName).toBe('Aura Laser & Cosmetic Clinic');
    expect(publicGet.json().data.maskedEmail).toBe('k***@example.com');
    expect(publicGet.json().data.emailOptIn).toBe(true);

    // Public one-click POST opts out email by default
    const publicUnsubEmail = await app.inject({
      method: 'POST',
      url: `/api/v1/public/unsubscribe/${unsubToken}`,
      payload: {},
    });
    expect(publicUnsubEmail.statusCode).toBe(200);
    expect(publicUnsubEmail.json().data.emailOptIn).toBe(false);
    expect(publicUnsubEmail.json().data.whatsappOptIn).toBe(true);

    expect(
      await canContactChannel(app.db, orgId, 'email', { email: 'kavya.mehta@example.com' }),
    ).toBe(false);
    expect(
      await canContactChannel(app.db, orgId, 'whatsapp', { phoneE164: '+919825012345' }),
    ).toBe(true);

    // Authenticated PATCH /consent sets DND=true and records security audit log
    const patchConsent = await app.inject({
      method: 'PATCH',
      url: '/api/v1/consent',
      headers: { cookie: adminCookie },
      payload: {
        phoneE164: '+919825012345',
        dnd: true,
      },
    });
    expect(patchConsent.statusCode).toBe(200);
    expect(patchConsent.json().data.dnd).toBe(true);

    // DND blocks every channel
    expect(
      await canContactChannel(app.db, orgId, 'whatsapp', { phoneE164: '+919825012345' }),
    ).toBe(false);
    expect(
      await canContactChannel(app.db, orgId, 'voice', { phoneE164: '+919825012345' }),
    ).toBe(false);

    // Authenticated GET /consent resolves record
    const getConsent = await app.inject({
      method: 'GET',
      url: '/api/v1/consent?email=kavya.mehta@example.com',
      headers: { cookie: execCookie },
    });
    expect(getConsent.statusCode).toBe(200);
    expect(getConsent.json().data.dnd).toBe(true);

    const consentAudits = await app.db
      .select()
      .from(securityAuditLogs)
      .where(
        and(
          eq(securityAuditLogs.organizationId, orgId),
          eq(securityAuditLogs.action, 'consent.updated'),
        ),
      );
    expect(consentAudits).toHaveLength(1);

    // Public POST with channel: 'all' opts out all channels
    const publicUnsubAll = await app.inject({
      method: 'POST',
      url: `/api/v1/public/unsubscribe/${unsubToken}`,
      payload: { channel: 'all' },
    });
    expect(publicUnsubAll.statusCode).toBe(200);
    expect(publicUnsubAll.json().data.emailOptIn).toBe(false);
    expect(publicUnsubAll.json().data.whatsappOptIn).toBe(false);
    expect(publicUnsubAll.json().data.voiceOptIn).toBe(false);
    expect(publicUnsubAll.json().data.dnd).toBe(true);
  });
});
