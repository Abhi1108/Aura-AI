import path from 'node:path';
import {
  and,
  branches,
  bulkAttempts,
  bulkContacts,
  closeDbPool,
  contactConsents,
  contacts,
  createDbConnection,
  eq,
  organizationIntegrations,
  organizations,
  runMigrations,
  usageLedger,
  users,
  workerJobs,
} from '@aura/db';
import cookie from '@fastify/cookie';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppEnv } from '../src/config/env';
import {
  buildSarvamAgentVars,
  normalizeSarvamWebhookPayload,
  type AiProviderExecutor,
} from '@aura/ai';
import { encryptSecret } from '../src/lib/crypto';
import { hashPassword } from '../src/lib/password';
import {
  cleanEnglishName,
  isCallingHours,
  normalizePhone,
  transliterateIndic,
} from '../src/lib/phone-utils';
import { registerAuthRoutes } from '../src/modules/auth/router';
import { registerBulkCallingRoutes } from '../src/modules/bulk-calling/router';
import { registerConsentRoutes } from '../src/modules/consent/router';
import { registerDialerRoutes } from '../src/modules/dialer/router';
import { registerErrorHandlers } from '../src/plugins/error-handler';

const TEST_DB_URL =
  process.env.TEST_DATABASE_URL || 'mysql://aura_user:aura_dev_pass@127.0.0.1:3306/aura_test';

const TEST_ENV: AppEnv = {
  NODE_ENV: 'test',
  API_HOST: '127.0.0.1',
  API_PORT: 5004,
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

describe('Phone Utils, Sarvam Adapter & Dialer/Bulk Unit Tests', () => {
  it('normalizes Indian phone numbers to E.164 and local 10-digit formats', () => {
    expect(normalizePhone('9876543210')).toEqual({ e164: '+919876543210', local: '9876543210' });
    expect(normalizePhone('098765 43210')).toEqual({
      e164: '+919876543210',
      local: '9876543210',
    });
    expect(normalizePhone('+91 98765-43210')).toEqual({
      e164: '+919876543210',
      local: '9876543210',
    });
    expect(normalizePhone('12345')).toBeNull();
    expect(normalizePhone(null)).toBeNull();
  });

  it('evaluates Asia/Kolkata calling hours accurately', () => {
    // 14:30 IST = 09:00 UTC
    const inside = new Date('2026-05-01T09:00:00Z');
    // 21:30 IST = 16:00 UTC
    const outside = new Date('2026-05-01T16:00:00Z');

    expect(isCallingHours({ now: inside, start: '10:00', end: '19:00' })).toBe(true);
    expect(isCallingHours({ now: outside, start: '10:00', end: '19:00' })).toBe(false);
  });

  it('transliterates Indic scripts and cleans messy patient display names', () => {
    expect(transliterateIndic('માનસી')).toBe('Mansi');
    expect(transliterateIndic('રાજેશ')).toBe('rajesh');
    expect(cleanEnglishName('✨ PriyaPatel1234 🌸')).toBe('Priya Patel');
    expect(cleanEnglishName('માનસી પટેલ')).toBe('Mansi Patel');
    expect(cleanEnglishName('9876543210', 'Patient')).toBe('Patient');
  });

  it('builds sanitized Sarvam agent variables', () => {
    const vars = buildSarvamAgentVars({
      name: '  "Priya Patel"  ',
      phone: '+91 98765 43210',
      email: 'PRIYA@Example.COM',
      city: 'Vadodara',
    });
    expect(vars).toEqual({
      userName: 'Priya Patel',
      userPhone: '9876543210',
      userEmail: 'priya@example.com',
      userCity: 'Vadodara',
    });
  });

  it('normalizes Sarvam webhook payloads across booked and DND outcomes', () => {
    const booked = normalizeSarvamWebhookPayload({
      interaction_id: '20261213/int-1',
      attempt_id: 'att-1',
      connectivity_status: 'connected',
      duration_in_seconds: 85,
      user_phone_number: '+919876543210',
      final_agent_variables: {
        call_disposition: 'booked',
        confirmed_slot: 'Tomorrow 4:00 PM',
        call_summary: 'Booked Laser Consultation.',
        sentiment: 'Positive',
      },
    });
    expect(booked.callStatus).toBe('completed');
    expect(booked.outcome).toBe('booked');
    expect(booked.confirmedSlot).toBe('Tomorrow 4:00 PM');
    expect(booked.durationSecs).toBe(85);

    const dnd = normalizeSarvamWebhookPayload({
      interaction_id: '20261213/int-2',
      connectivity_status: 'connected',
      final_agent_variables: {
        do_not_call: 'yes',
      },
    });
    expect(dnd.outcome).toBe('do_not_call');
  });
});

describe('Dialer, Call Review, Webhooks & Bulk Calling API (MySQL integration)', () => {
  let app: FastifyInstance;
  let orgId = 0;
  let otherOrgId = 0;
  let branchId = 0;
  let adminCookie = '';
  let leaderCookie = '';
  let execCookie = '';
  let otherOrgCookie = '';

  const mockAiProvider = vi.fn<AiProviderExecutor>();
  const mockSarvamFetch = vi.fn<typeof fetch>();

  beforeAll(async () => {
    const conn = createDbConnection(TEST_DB_URL);
    const migrationsFolder = path.resolve(process.cwd(), '../../packages/db/drizzle');
    await runMigrations(conn.db, migrationsFolder);

    app = Fastify({ logger: false });
    app.decorate('env', TEST_ENV);
    app.decorate('db', conn.db);
    app.decorate('dbPool', conn.pool);

    await app.register(cookie);
    registerErrorHandlers(app, false);

    await app.register(
      async (v1) => {
        await v1.register(registerAuthRoutes, { prefix: '/auth' });
        await v1.register(registerConsentRoutes);
        await v1.register(registerDialerRoutes, {
          aiCallProvider: mockAiProvider,
          sarvamFetch: mockSarvamFetch,
        });
        await v1.register(registerBulkCallingRoutes, { prefix: '/bulk-calling' });
      },
      { prefix: '/api/v1' },
    );

    app.addHook('onClose', async () => {
      await closeDbPool(conn.pool);
    });

    await app.ready();
  });

  beforeEach(async () => {
    mockAiProvider.mockReset();
    mockSarvamFetch.mockReset();

    await app.dbPool.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const table of [
      'webhook_events',
      'bulk_attempts',
      'bulk_contacts',
      'bulk_campaigns',
      'calls',
      'worker_jobs',
      'usage_ledger',
      'ai_response_cache',
      'org_quotas',
      'organization_integrations',
      'security_audit_logs',
      'contact_consents',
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
      .values({ name: 'Aura Laser & Cosmetic Clinic', slug: 'aura-clinic-dialer' })
      .$returningId();
    orgId = orgInsert!.id;

    const [otherOrgInsert] = await app.db
      .insert(organizations)
      .values({ name: 'Other Clinic', slug: 'other-clinic-dialer' })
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
        username: 'dialeradmin',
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
        username: 'dialerleader',
        email: 'leader@auralaser.co.in',
        firstName: 'Clinic',
        lastName: 'Leader',
        passwordHash,
        role: 'leader',
        isActive: true,
        isVerified: true,
      },
      {
        organizationId: orgId,
        branchId,
        username: 'dialerexec',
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

    const login = async (email: string): Promise<string> => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { identifier: email, password: 'SecretPass!123' },
      });
      return `aura_access=${extractCookies(res).aura_access}`;
    };

    adminCookie = await login('admin@auralaser.co.in');
    leaderCookie = await login('leader@auralaser.co.in');
    execCookie = await login('exec@auralaser.co.in');
    otherOrgCookie = await login('admin@otherclinic.co.in');
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  it('blocks DND contacts on POST /dialer/call (403), allows opted-in contacts, updates disposition, and summarizes via metered AI', async () => {
    const [callableLead] = await app.db
      .insert(contacts)
      .values({
        organizationId: orgId,
        branchId,
        firstName: 'Meera',
        lastName: 'Desai',
        phone: '9876500001',
        phoneE164: '+919876500001',
        email: 'meera@example.com',
        doNotCall: false,
      })
      .$returningId();

    const [dndLead] = await app.db
      .insert(contacts)
      .values({
        organizationId: orgId,
        branchId,
        firstName: 'Rohan',
        lastName: 'Mehta',
        phone: '9876500002',
        phoneE164: '+919876500002',
        email: 'rohan@example.com',
        doNotCall: true,
      })
      .$returningId();

    const [optedOutConsentLead] = await app.db
      .insert(contacts)
      .values({
        organizationId: orgId,
        branchId,
        firstName: 'Kiran',
        lastName: 'Shah',
        phone: '9876500003',
        phoneE164: '+919876500003',
        email: 'kiran@example.com',
        doNotCall: false,
      })
      .$returningId();

    await app.db.insert(contactConsents).values({
      organizationId: orgId,
      phoneE164: '+919876500003',
      email: 'kiran@example.com',
      voiceOptIn: false,
      dnd: false,
      unsubscribeToken: 'tok-kiran-optout',
    });

    const leadsRes = await app.inject({
      method: 'GET',
      url: '/api/v1/dialer/leads',
      headers: { cookie: execCookie },
    });
    expect(leadsRes.statusCode).toBe(200);
    const leads = leadsRes.json().data as Array<{ id: number }>;
    expect(leads.map((l) => l.id)).toEqual([callableLead!.id]);

    const blockedDndRes = await app.inject({
      method: 'POST',
      url: '/api/v1/dialer/call',
      headers: { cookie: execCookie },
      payload: { contactId: dndLead!.id, provider: 'sarvam' },
    });
    expect(blockedDndRes.statusCode).toBe(403);
    expect(blockedDndRes.json().error.code).toBe('DND_BLOCKED');

    const blockedOptOutRes = await app.inject({
      method: 'POST',
      url: '/api/v1/dialer/call',
      headers: { cookie: execCookie },
      payload: { contactId: optedOutConsentLead!.id, provider: 'sarvam' },
    });
    expect(blockedOptOutRes.statusCode).toBe(403);

    const allowedRes = await app.inject({
      method: 'POST',
      url: '/api/v1/dialer/call',
      headers: { cookie: execCookie },
      payload: { contactId: callableLead!.id, provider: 'sarvam' },
    });
    expect(allowedRes.statusCode).toBe(201);
    const createdCall = allowedRes.json().data;
    expect(createdCall.toPhone).toBe('+919876500001');
    expect(createdCall.status).toBe('in-progress');

    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/dialer/call/${createdCall.id}`,
      headers: { cookie: execCookie },
      payload: {
        status: 'completed',
        outcome: 'callback_requested',
        sentiment: 'Positive',
        notes: 'Patient asked to call back tomorrow at 4 PM.',
        durationSecs: 62,
      },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json().data.outcome).toBe('callback_requested');

    const reviewListRes = await app.inject({
      method: 'GET',
      url: `/api/v1/call-review?provider=sarvam&direction=outbound&branchId=${branchId}&search=Meera`,
      headers: { cookie: execCookie },
    });
    expect(reviewListRes.statusCode).toBe(200);
    expect(reviewListRes.json().data).toHaveLength(1);
    expect(reviewListRes.json().meta.total).toBe(1);

    const otherOrgDetailRes = await app.inject({
      method: 'GET',
      url: `/api/v1/call-review/${createdCall.id}`,
      headers: { cookie: otherOrgCookie },
    });
    expect(otherOrgDetailRes.statusCode).toBe(404);

    mockAiProvider.mockResolvedValueOnce({
      text: JSON.stringify({
        summary: 'Patient interested in HydraFacial; requested callback tomorrow at 4 PM.',
        sentiment: 'Positive',
        outcome: 'callback_requested',
      }),
      promptTokens: 120,
      completionTokens: 35,
      totalTokens: 155,
    });

    const transcribeRes = await app.inject({
      method: 'POST',
      url: `/api/v1/call-review/${createdCall.id}/transcribe`,
      headers: { cookie: adminCookie },
      payload: {
        provider: 'gemini',
        transcriptText: 'Agent: Hello Meera. Patient: Please call me tomorrow at 4 PM for HydraFacial.',
      },
    });
    expect(transcribeRes.statusCode).toBe(200);
    const transcribeBody = transcribeRes.json().data;
    expect(transcribeBody.call.transcriptionStatus).toBe('completed');
    expect(transcribeBody.analysis.summary).toContain('HydraFacial');
    expect(transcribeBody.analysis.tokensUsed).toBe(155);

    const ledgerRows = await app.db
      .select()
      .from(usageLedger)
      .where(and(eq(usageLedger.organizationId, orgId), eq(usageLedger.channel, 'voice_review')));
    expect(ledgerRows).toHaveLength(1);
    expect(ledgerRows[0]!.totalTokens).toBe(155);
  });

  it('verifies Sarvam webhooks, updates calls & bulk_attempts, and logs voiceSeconds', async () => {
    const sarvamSecret = 'sarvam-hook-secret-xyz';
    await app.db.insert(organizationIntegrations).values({
      organizationId: orgId,
      provider: 'sarvam',
      encryptedConfig: encryptSecret(
        JSON.stringify({ webhookSecret: sarvamSecret }),
        TEST_ENV.ENCRYPTION_KEY,
      ),
      isEnabled: true,
    });

    const campRes = await app.inject({
      method: 'POST',
      url: '/api/v1/bulk-calling',
      headers: { cookie: adminCookie },
      payload: {
        name: 'Sarvam Webhook Camp',
        contacts: [{ name: 'Neha Rao', phone: '9876511111' }],
      },
    });
    expect(campRes.statusCode).toBe(201);
    const campId = campRes.json().data.campaign.id as number;

    const [bulkContact] = await app.db
      .select()
      .from(bulkContacts)
      .where(eq(bulkContacts.campaignId, campId))
      .limit(1);

    const [attemptInsert] = await app.db
      .insert(bulkAttempts)
      .values({
        organizationId: orgId,
        contactRowId: bulkContact!.id,
        campaignId: campId,
        attemptNo: 1,
        requestId: 'req-sarvam-1',
      })
      .$returningId();

    const badWebhookRes = await app.inject({
      method: 'POST',
      url: `/api/v1/dialer/webhooks/sarvam?orgId=${orgId}&secret=wrong`,
      payload: {
        attempt_id: 'req-sarvam-1',
        interaction_id: '20261213/int-99',
        duration_in_seconds: 90,
      },
    });
    expect(badWebhookRes.statusCode).toBe(401);

    const okSarvamRes = await app.inject({
      method: 'POST',
      url: `/api/v1/dialer/webhooks/sarvam?orgId=${orgId}&secret=${sarvamSecret}`,
      payload: {
        campaign_id: String(campId),
        attempt_id: 'req-sarvam-1',
        interaction_id: '20261213/int-99',
        connectivity_status: 'connected',
        duration_in_seconds: 95,
        user_phone_number: '+919876511111',
        final_agent_variables: {
          call_disposition: 'booked',
          confirmed_slot: 'Friday 5 PM',
          call_summary: 'Confirmed laser appointment for Friday 5 PM.',
          sentiment: 'Positive',
        },
      },
    });
    expect(okSarvamRes.statusCode).toBe(200);
    expect(okSarvamRes.json().data.voiceSecondsLogged).toBe(95);

    const [updatedAttempt] = await app.db
      .select()
      .from(bulkAttempts)
      .where(eq(bulkAttempts.id, attemptInsert!.id))
      .limit(1);
    expect(updatedAttempt!.outcome).toBe('booked');
    expect(updatedAttempt!.durationSec).toBe(95);

    const [updatedBulkContact] = await app.db
      .select()
      .from(bulkContacts)
      .where(eq(bulkContacts.id, bulkContact!.id))
      .limit(1);
    expect(updatedBulkContact!.status).toBe('booked');
    expect(updatedBulkContact!.bookedDatetimeText).toBe('Friday 5 PM');

    const voiceUsage = await app.db
      .select()
      .from(usageLedger)
      .where(and(eq(usageLedger.organizationId, orgId), eq(usageLedger.channel, 'voice')));
    const totalVoiceSecs = voiceUsage.reduce((acc, row) => acc + row.voiceSeconds, 0);
    expect(totalVoiceSecs).toBe(95);
  });

  it('filters DND/opted-out contacts into skipped_dnd on POST /bulk-calling and enforces RBAC', async () => {
    await app.db.insert(contacts).values({
      organizationId: orgId,
      firstName: 'Blocked',
      lastName: 'Lead',
      phone: '9876522221',
      phoneE164: '+919876522221',
      doNotCall: true,
    });

    await app.db.insert(contactConsents).values({
      organizationId: orgId,
      phoneE164: '+919876522222',
      voiceOptIn: false,
      dnd: false,
      unsubscribeToken: 'tok-voice-optout',
    });

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/bulk-calling',
      headers: { cookie: execCookie },
      payload: {
        name: 'Winter Skin Camp',
        contacts: [
          { name: 'DNC Contact', phone: '9876522221' },
          { name: 'Opted Out Contact', phone: '9876522222' },
          { name: 'Callable Contact', phone: '9876522223' },
        ],
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json().data;
    expect(created.skippedDndCount).toBe(2);
    expect(created.callableCount).toBe(1);

    const campaignId = created.campaign.id as number;
    const contactsRes = await app.inject({
      method: 'GET',
      url: `/api/v1/bulk-calling/${campaignId}/contacts`,
      headers: { cookie: execCookie },
    });
    expect(contactsRes.statusCode).toBe(200);
    const enrolled = contactsRes.json().data as Array<{
      id: number;
      phone10: string;
      status: string;
    }>;
    expect(enrolled.find((c) => c.phone10 === '9876522221')?.status).toBe('skipped_dnd');
    expect(enrolled.find((c) => c.phone10 === '9876522222')?.status).toBe('skipped_dnd');
    expect(enrolled.find((c) => c.phone10 === '9876522223')?.status).toBe('pending');

    const execToggle = await app.inject({
      method: 'POST',
      url: `/api/v1/bulk-calling/${campaignId}/toggle`,
      headers: { cookie: execCookie },
      payload: { enabled: true },
    });
    expect(execToggle.statusCode).toBe(403);

    const execSettings = await app.inject({
      method: 'PATCH',
      url: `/api/v1/bulk-calling/${campaignId}/settings`,
      headers: { cookie: execCookie },
      payload: { gapSeconds: 30 },
    });
    expect(execSettings.statusCode).toBe(403);

    const execDelete = await app.inject({
      method: 'DELETE',
      url: `/api/v1/bulk-calling/${campaignId}`,
      headers: { cookie: execCookie },
    });
    expect(execDelete.statusCode).toBe(403);

    const leaderToggle = await app.inject({
      method: 'POST',
      url: `/api/v1/bulk-calling/${campaignId}/toggle`,
      headers: { cookie: leaderCookie },
      payload: { enabled: true },
    });
    expect(leaderToggle.statusCode).toBe(200);
    expect(leaderToggle.json().data.campaign.status).toBe('running');
    expect(leaderToggle.json().data.jobId).toBeGreaterThan(0);

    const jobs = await app.db
      .select()
      .from(workerJobs)
      .where(eq(workerJobs.organizationId, orgId));
    expect(jobs).toHaveLength(1);
    expect(jobs[0]!.jobType).toBe('bulk_campaign_tick');

    const adminSettings = await app.inject({
      method: 'PATCH',
      url: `/api/v1/bulk-calling/${campaignId}/settings`,
      headers: { cookie: adminCookie },
      payload: { gapSeconds: 45 },
    });
    expect(adminSettings.statusCode).toBe(200);
    expect(adminSettings.json().data.gapSeconds).toBe(45);

    const callableRow = enrolled.find((c) => c.phone10 === '9876522223')!;
    const attemptsRes = await app.inject({
      method: 'GET',
      url: `/api/v1/bulk-calling/${campaignId}/contacts/${callableRow.id}/attempts`,
      headers: { cookie: execCookie },
    });
    expect(attemptsRes.statusCode).toBe(200);
    expect(attemptsRes.json().data).toEqual([]);

    const adminDelete = await app.inject({
      method: 'DELETE',
      url: `/api/v1/bulk-calling/${campaignId}`,
      headers: { cookie: adminCookie },
    });
    expect(adminDelete.statusCode).toBe(200);
    expect(adminDelete.json().data.deleted).toBe(true);
  });
});
