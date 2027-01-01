import path from 'node:path';
import {
  agentActivity,
  agentSettings,
  aiResponseCache,
  and,
  automationRuns,
  branches,
  closeDbPool,
  contactConsents,
  contacts,
  clinicSettings,
  createDbConnection,
  eq,
  organizations,
  orgQuotas,
  outreachEmails,
  runMigrations,
  salesBrainChats,
  securityAuditLogs,
  touchpoints,
  usageLedger,
  users,
  workerJobs,
} from '@aura/db';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppEnv } from '../src/config/env';
import type { AiProviderExecutor } from '../src/lib/ai-gateway';
import { hashPassword } from '../src/lib/password';
import { registerAuthRoutes } from '../src/modules/auth/router';
import { registerAutomationRoutes } from '../src/modules/automation/router';
import { registerCrmRoutes } from '../src/modules/crm/router';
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

describe('CRM, Outreach, Playbooks, Public Chatbot & Automations API (MySQL integration)', () => {
  let app: FastifyInstance;
  let orgId = 0;
  let otherOrgId = 0;
  const orgSlug = 'aura-clinic-crm';
  let adminCookie = '';
  let execCookie = '';
  let otherOrgCookie = '';
  const mockAiProvider = vi.fn<AiProviderExecutor>();

  async function loginAs(identifier: string): Promise<string> {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier, password: 'SecretPass!123' },
    });
    expect(res.statusCode).toBe(200);
    const cookies = extractCookies(res);
    return `aura_access=${cookies.aura_access}`;
  }

  beforeAll(async () => {
    const conn = createDbConnection(TEST_DB_URL);
    const migrationsFolder = path.resolve(process.cwd(), '../../packages/db/drizzle');
    await runMigrations(conn.db, migrationsFolder);
    await closeDbPool(conn.pool);

    app = Fastify({ logger: false });
    const appConn = createDbConnection(TEST_DB_URL);
    app.decorate('env', TEST_ENV);
    app.decorate('db', appConn.db);
    app.decorate('dbPool', appConn.pool);

    await app.register(cookie);
    await app.register(rateLimit, { max: 120, timeWindow: '1 minute' });
    registerErrorHandlers(app, false);

    await app.register(
      async (v1) => {
        await v1.register(registerAuthRoutes, { prefix: '/auth' });
        await v1.register(registerCrmRoutes, { aiCallProvider: mockAiProvider });
        await v1.register(registerAutomationRoutes);
      },
      { prefix: '/api/v1' },
    );

    app.addHook('onClose', async () => {
      await closeDbPool(appConn.pool);
    });

    await app.ready();
  });

  beforeEach(async () => {
    mockAiProvider.mockReset();

    await app.dbPool.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const table of [
      'worker_jobs',
      'automation_runs',
      'automations',
      'agent_activity',
      'agent_settings',
      'sales_brain_chats',
      'touchpoints',
      'proposals',
      'outreach_emails',
      'campaigns',
      'icps',
      'organization_integrations',
      'clinic_playbooks',
      'clinic_settings',
      'contact_consents',
      'contacts',
      'security_audit_logs',
      'usage_ledger',
      'ai_response_cache',
      'org_quotas',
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
      .values({
        name: 'Aura Laser & Cosmetic Clinic',
        slug: orgSlug,
        website: 'https://auralaserclinic.com',
      })
      .$returningId();
    orgId = orgInsert!.id;

    const [otherOrgInsert] = await app.db
      .insert(organizations)
      .values({
        name: 'Other Aesthetics Clinic',
        slug: 'other-aesthetics',
      })
      .$returningId();
    otherOrgId = otherOrgInsert!.id;

    const [branchInsert] = await app.db
      .insert(branches)
      .values({
        organizationId: orgId,
        name: 'Alkapuri',
        code: 'alkapuri',
        city: 'Vadodara',
        isDefault: true,
      })
      .$returningId();

    await app.db.insert(clinicSettings).values({
      organizationId: orgId,
      clinicName: 'Aura Laser & Cosmetic Clinic',
      tagline: 'Dermatology & Laser Aesthetics',
      phone: '+91 9876543210',
      treatments: ['Laser Hair Reduction', 'HydraFacial', 'Pigmentation Peel'],
      hours: { monSat: '10:00 AM - 7:30 PM' },
    });

    await app.db.insert(orgQuotas).values({
      organizationId: orgId,
      monthlyTokenLimit: 50_000,
      hardStopEnabled: true,
    });

    const passwordHash = await hashPassword('SecretPass!123');
    await app.db.insert(users).values([
      {
        organizationId: orgId,
        branchId: branchInsert!.id,
        username: 'crmadmin',
        email: 'crmadmin@auralaser.co.in',
        firstName: 'Dr. Aditya',
        lastName: 'Shah',
        passwordHash,
        role: 'admin',
        isActive: true,
        isVerified: true,
      },
      {
        organizationId: orgId,
        branchId: branchInsert!.id,
        username: 'crmexec',
        email: 'crmexec@auralaser.co.in',
        firstName: 'Ria',
        lastName: 'Desk',
        passwordHash,
        role: 'executive',
        isActive: true,
        isVerified: true,
      },
      {
        organizationId: otherOrgId,
        username: 'othercrm',
        email: 'other@otheraesthetics.example.com',
        firstName: 'Other',
        lastName: 'Owner',
        passwordHash,
        role: 'admin',
        isActive: true,
        isVerified: true,
      },
    ]);

    adminCookie = await loginAs('crmadmin@auralaser.co.in');
    execCookie = await loginAs('crmexec@auralaser.co.in');
    otherOrgCookie = await loginAs('other@otheraesthetics.example.com');
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  it('supports CRUD for ICPs, Campaigns, Proposals, and Playbooks with tenant isolation', async () => {
    // ICP CRUD
    const createIcpRes = await app.inject({
      method: 'POST',
      url: '/api/v1/icps',
      headers: { cookie: adminCookie },
      payload: {
        name: 'Vadodara Brides-to-be',
        companySize: 'Individual',
        roles: ['Bride', 'Family'],
        industries: ['Aesthetics'],
        markets: ['Vadodara'],
      },
    });
    expect(createIcpRes.statusCode).toBe(201);
    const icpId = createIcpRes.json().data.id as number;

    const listIcpRes = await app.inject({
      method: 'GET',
      url: '/api/v1/icps',
      headers: { cookie: adminCookie },
    });
    expect(listIcpRes.statusCode).toBe(200);
    expect(listIcpRes.json().data).toHaveLength(1);

    // Cross-tenant isolation check
    const crossPatchIcp = await app.inject({
      method: 'PATCH',
      url: `/api/v1/icps/${icpId}`,
      headers: { cookie: otherOrgCookie },
      payload: { name: 'Hijacked' },
    });
    expect(crossPatchIcp.statusCode).toBe(404);

    const patchIcpRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/icps/${icpId}`,
      headers: { cookie: adminCookie },
      payload: { active: false },
    });
    expect(patchIcpRes.statusCode).toBe(200);
    expect(patchIcpRes.json().data.active).toBe(false);

    const delIcpRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/icps/${icpId}`,
      headers: { cookie: adminCookie },
    });
    expect(delIcpRes.statusCode).toBe(200);
    expect(delIcpRes.json().data.deleted).toBe(true);

    // Campaign CRUD
    const createCampRes = await app.inject({
      method: 'POST',
      url: '/api/v1/campaigns',
      headers: { cookie: adminCookie },
      payload: { name: 'Laser Hair Spring', channel: 'email', icpName: 'Vadodara Brides-to-be' },
    });
    expect(createCampRes.statusCode).toBe(201);
    const campId = createCampRes.json().data.id as number;

    const patchCampRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/campaigns/${campId}`,
      headers: { cookie: adminCookie },
      payload: { status: 'Paused', contactedCount: 25 },
    });
    expect(patchCampRes.statusCode).toBe(200);
    expect(patchCampRes.json().data.status).toBe('Paused');
    expect(patchCampRes.json().data.contactedCount).toBe(25);

    const listCampRes = await app.inject({
      method: 'GET',
      url: '/api/v1/campaigns',
      headers: { cookie: adminCookie },
    });
    expect(listCampRes.statusCode).toBe(200);
    expect(listCampRes.json().data).toHaveLength(1);

    // Playbook CRUD
    const createPbRes = await app.inject({
      method: 'POST',
      url: '/api/v1/playbooks',
      headers: { cookie: adminCookie },
      payload: {
        title: 'HydraFacial First Call Script',
        channel: 'call',
        stage: 'Lead In',
        body: 'Warmly greet the patient and ask about skin goals.',
      },
    });
    expect(createPbRes.statusCode).toBe(201);
    const playbookId = createPbRes.json().data.id as number;

    const patchPbRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/playbooks/${playbookId}`,
      headers: { cookie: adminCookie },
      payload: { stage: 'Qualified' },
    });
    expect(patchPbRes.statusCode).toBe(200);
    expect(patchPbRes.json().data.stage).toBe('Qualified');

    const listPbRes = await app.inject({
      method: 'GET',
      url: '/api/v1/playbooks?channel=call',
      headers: { cookie: adminCookie },
    });
    expect(listPbRes.statusCode).toBe(200);
    expect(listPbRes.json().data).toHaveLength(1);

    const delPbRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/playbooks/${playbookId}`,
      headers: { cookie: adminCookie },
    });
    expect(delPbRes.statusCode).toBe(200);

    // Proposal CRUD
    const [contactInsert] = await app.db
      .insert(contacts)
      .values({
        organizationId: orgId,
        firstName: 'Meera',
        lastName: 'Patel',
        email: 'meera@example.com',
      })
      .$returningId();

    const createPropRes = await app.inject({
      method: 'POST',
      url: '/api/v1/proposals',
      headers: { cookie: adminCookie },
      payload: {
        contactId: contactInsert!.id,
        title: '6-Session Laser Package',
        investment: 24000,
        roiEstimate: 30000,
        services: ['Laser Hair Reduction'],
      },
    });
    expect(createPropRes.statusCode).toBe(201);
    const propId = createPropRes.json().data.id as number;

    const patchPropRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/proposals/${propId}`,
      headers: { cookie: adminCookie },
      payload: { status: 'Sent' },
    });
    expect(patchPropRes.statusCode).toBe(200);
    expect(patchPropRes.json().data.status).toBe('Sent');
  });

  it('enforces emailOptIn and DND on outreach send, attaches unsubscribeToken, and meters AI compose & sales brain', async () => {
    const [contactInsert] = await app.db
      .insert(contacts)
      .values({
        organizationId: orgId,
        firstName: 'Ananya',
        lastName: 'Desai',
        email: 'ananya@example.com',
        phoneE164: '+919876500001',
        concern: 'Laser Hair Reduction',
      })
      .$returningId();
    const contactId = contactInsert!.id;

    // 1. Blocked when emailOptIn = false
    await app.db.insert(contactConsents).values({
      organizationId: orgId,
      email: 'ananya@example.com',
      phoneE164: '+919876500001',
      emailOptIn: false,
      whatsappOptIn: true,
      voiceOptIn: true,
      dnd: false,
      unsubscribeToken: 'unsub-tok-opted-out-1',
      source: 'test',
    });

    const blockedOptOutRes = await app.inject({
      method: 'POST',
      url: '/api/v1/outreach/send',
      headers: { cookie: adminCookie },
      payload: {
        contactId,
        subject: 'Your laser consultation',
        body: 'Hi Ananya, we would love to welcome you.',
      },
    });
    expect(blockedOptOutRes.statusCode).toBe(403);
    expect(blockedOptOutRes.json().error.code).toBe('CONSENT_OPTED_OUT');

    // 2. Blocked when dnd = true (even if emailOptIn = true)
    await app.db
      .update(contactConsents)
      .set({ emailOptIn: true, dnd: true })
      .where(and(eq(contactConsents.organizationId, orgId), eq(contactConsents.email, 'ananya@example.com')));

    const blockedDndRes = await app.inject({
      method: 'POST',
      url: '/api/v1/outreach/send',
      headers: { cookie: adminCookie },
      payload: {
        contactId,
        subject: 'Your laser consultation',
        body: 'Hi Ananya, we would love to welcome you.',
      },
    });
    expect(blockedDndRes.statusCode).toBe(403);
    expect(blockedDndRes.json().error.code).toBe('CONSENT_OPTED_OUT');

    // 3. Allowed when emailOptIn = true and dnd = false -> injects unsubscribeToken + records touchpoint
    await app.db
      .update(contactConsents)
      .set({ emailOptIn: true, dnd: false })
      .where(and(eq(contactConsents.organizationId, orgId), eq(contactConsents.email, 'ananya@example.com')));

    mockAiProvider.mockResolvedValueOnce({
      text: 'Subject: Radiant Skin Awaits at Aura\n\nHi Ananya,\nBook your consultation this week!',
      promptTokens: 50,
      completionTokens: 25,
      totalTokens: 75,
    });

    const composeRes = await app.inject({
      method: 'POST',
      url: '/api/v1/outreach/compose',
      headers: { cookie: adminCookie },
      payload: {
        contactId,
        goal: 'Invite for consultation',
        saveDraft: true,
      },
    });
    expect(composeRes.statusCode).toBe(200);
    const composed = composeRes.json().data;
    expect(composed.subject).toBe('Radiant Skin Awaits at Aura');
    expect(composed.draft?.status).toBe('draft');

    const sendRes = await app.inject({
      method: 'POST',
      url: '/api/v1/outreach/send',
      headers: { cookie: adminCookie },
      payload: {
        contactId,
        draftId: composed.draft.id,
        subject: composed.subject,
        body: composed.body,
      },
    });
    expect(sendRes.statusCode).toBe(201);
    const sendData = sendRes.json().data;
    expect(sendData.unsubscribeToken).toBe('unsub-tok-opted-out-1');
    expect(sendData.email.status).toBe('sent');
    expect(sendData.email.body).toContain('unsub-tok-opted-out-1');
    expect(sendData.touchpoint).toBeTruthy();
    expect(sendData.touchpoint.channel).toBe('email');

    const [tpRow] = await app.db
      .select()
      .from(touchpoints)
      .where(eq(touchpoints.contactId, contactId));
    expect(tpRow?.subject).toBe('Radiant Skin Awaits at Aura');

    const listEmailsRes = await app.inject({
      method: 'GET',
      url: '/api/v1/outreach/emails',
      headers: { cookie: adminCookie },
    });
    expect(listEmailsRes.statusCode).toBe(200);
    expect(listEmailsRes.json().data).toHaveLength(1);

    const delEmailRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/outreach/emails/${sendData.email.id}`,
      headers: { cookie: adminCookie },
    });
    expect(delEmailRes.statusCode).toBe(200);
    const remainingEmails = await app.db
      .select()
      .from(outreachEmails)
      .where(eq(outreachEmails.organizationId, orgId));
    expect(remainingEmails).toHaveLength(0);

    // 4. Sales Brain chat + history
    mockAiProvider.mockResolvedValueOnce({
      text: 'Recommend starting with a complimentary skin assessment and 6-session package.',
      promptTokens: 60,
      completionTokens: 20,
      totalTokens: 80,
    });

    const chatRes = await app.inject({
      method: 'POST',
      url: `/api/v1/sales-brain/${contactId}/chat`,
      headers: { cookie: adminCookie },
      payload: { message: 'How should I pitch laser hair reduction?' },
    });
    expect(chatRes.statusCode).toBe(200);
    expect(chatRes.json().data.assistantMessage.content).toContain('skin assessment');

    const historyRes = await app.inject({
      method: 'GET',
      url: `/api/v1/sales-brain/${contactId}/history`,
      headers: { cookie: adminCookie },
    });
    expect(historyRes.statusCode).toBe(200);
    expect(historyRes.json().data).toHaveLength(2);

    const storedChats = await app.db
      .select()
      .from(salesBrainChats)
      .where(eq(salesBrainChats.contactId, contactId));
    expect(storedChats).toHaveLength(2);
  });

  it('serves metered and cached FAQ responses on public chatbot and captures lead consent', async () => {
    mockAiProvider.mockResolvedValueOnce({
      text: 'Laser Hair Reduction starts at INR 3,500 per session at our Alkapuri clinic.',
      promptTokens: 45,
      completionTokens: 18,
      totalTokens: 63,
    });

    const firstRes = await app.inject({
      method: 'POST',
      url: `/api/v1/public/chatbot/${orgSlug}`,
      payload: {
        message: 'What are your laser hair removal prices?',
        lead: {
          name: 'Kavya Mehta',
          email: 'kavya.mehta@example.com',
          phone: '9876543219',
          concern: 'Laser Hair Reduction',
        },
      },
    });
    expect(firstRes.statusCode).toBe(200);
    const firstData = firstRes.json().data;
    expect(firstData.cached).toBe(false);
    expect(firstData.tokensUsed).toBe(63);
    expect(firstData.leadCaptured).toBe(true);
    expect(firstData.contactId).toBeGreaterThan(0);
    expect(mockAiProvider).toHaveBeenCalledTimes(1);

    // Verify contact & consent created
    const [leadRow] = await app.db
      .select()
      .from(contacts)
      .where(and(eq(contacts.organizationId, orgId), eq(contacts.email, 'kavya.mehta@example.com')));
    expect(leadRow?.source).toBe('public_chatbot');
    expect(leadRow?.phoneE164).toBe('+919876543219');

    const [consentRow] = await app.db
      .select()
      .from(contactConsents)
      .where(
        and(eq(contactConsents.organizationId, orgId), eq(contactConsents.email, 'kavya.mehta@example.com')),
      );
    expect(consentRow?.unsubscribeToken).toBeTruthy();

    // Second normalized identical FAQ hits ai_response_cache
    const secondRes = await app.inject({
      method: 'POST',
      url: `/api/v1/public/chatbot/${orgSlug}`,
      payload: {
        message: '  What are your   laser hair removal prices? ',
      },
    });
    expect(secondRes.statusCode).toBe(200);
    const secondData = secondRes.json().data;
    expect(secondData.cached).toBe(true);
    expect(secondData.tokensUsed).toBe(0);
    expect(secondData.reply).toBe(firstData.reply);
    expect(mockAiProvider).toHaveBeenCalledTimes(1);

    const cacheRows = await app.db
      .select()
      .from(aiResponseCache)
      .where(eq(aiResponseCache.organizationId, orgId));
    expect(cacheRows).toHaveLength(1);
    expect(cacheRows[0]?.tokensSaved).toBeGreaterThan(0);

    const ledgerRows = await app.db
      .select()
      .from(usageLedger)
      .where(eq(usageLedger.organizationId, orgId));
    expect(ledgerRows).toHaveLength(1);
    expect(ledgerRows[0]?.channel).toBe('public_chatbot');
  });

  it('creates automation runs and worker_jobs on trigger and enforces RBAC on Agent Hub toggles', async () => {
    const createAutoRes = await app.inject({
      method: 'POST',
      url: '/api/v1/automations',
      headers: { cookie: adminCookie },
      payload: {
        name: 'New Meta Lead Welcome',
        trigger: 'new_lead_meta_ad',
        active: true,
        steps: [
          { type: 'whatsapp', message: 'Welcome to Aura!' },
          { type: 'email', delayMinutes: 60, subject: 'Consultation details' },
        ],
      },
    });
    expect(createAutoRes.statusCode).toBe(201);
    const automationId = createAutoRes.json().data.id as number;

    const triggerRes = await app.inject({
      method: 'POST',
      url: `/api/v1/automations/${automationId}/trigger`,
      headers: { cookie: adminCookie },
      payload: {
        entityType: 'contact',
        entityId: 42,
        context: { firstName: 'Riya' },
      },
    });
    expect(triggerRes.statusCode).toBe(201);
    const { run, job } = triggerRes.json().data;
    expect(run.status).toBe('running');
    expect(job.jobType).toBe('automation_step');
    expect(job.status).toBe('pending');
    expect(job.payload.automationRunId).toBe(run.id);

    const [dbRun] = await app.db
      .select()
      .from(automationRuns)
      .where(eq(automationRuns.id, run.id));
    expect(dbRun?.automationId).toBe(automationId);

    const [dbJob] = await app.db.select().from(workerJobs).where(eq(workerJobs.id, job.id));
    expect(dbJob?.jobType).toBe('automation_step');
    expect(dbJob?.organizationId).toBe(orgId);

    // Agent Hub status
    const statusRes = await app.inject({
      method: 'GET',
      url: '/api/v1/agent-hub/status',
      headers: { cookie: execCookie },
    });
    expect(statusRes.statusCode).toBe(200);
    expect(statusRes.json().data.length).toBeGreaterThanOrEqual(6);

    // Executive cannot toggle agent
    const forbiddenToggle = await app.inject({
      method: 'POST',
      url: '/api/v1/agent-hub/sales/toggle',
      headers: { cookie: execCookie },
      payload: { active: false },
    });
    expect(forbiddenToggle.statusCode).toBe(403);

    // Admin can toggle agent
    const adminToggle = await app.inject({
      method: 'POST',
      url: '/api/v1/agent-hub/sales/toggle',
      headers: { cookie: adminCookie },
      payload: { active: false, config: { dailyCap: 30 } },
    });
    expect(adminToggle.statusCode).toBe(200);
    expect(adminToggle.json().data.active).toBe(false);
    expect(adminToggle.json().data.config.dailyCap).toBe(30);

    const [storedSetting] = await app.db
      .select()
      .from(agentSettings)
      .where(and(eq(agentSettings.organizationId, orgId), eq(agentSettings.agentKey, 'sales')));
    expect(storedSetting?.config.active).toBe(false);

    const activityRes = await app.inject({
      method: 'GET',
      url: '/api/v1/agent-hub/activity?agentKey=sales',
      headers: { cookie: adminCookie },
    });
    expect(activityRes.statusCode).toBe(200);
    expect(activityRes.json().data).toHaveLength(1);
    expect(activityRes.json().data[0].event).toBe('agent.disabled');

    const [dbActivity] = await app.db
      .select()
      .from(agentActivity)
      .where(eq(agentActivity.organizationId, orgId));
    expect(dbActivity?.agentKey).toBe('sales');

    const [audit] = await app.db
      .select()
      .from(securityAuditLogs)
      .where(and(eq(securityAuditLogs.organizationId, orgId), eq(securityAuditLogs.action, 'agent_hub.toggled')));
    expect(audit).toBeTruthy();
  });
});
