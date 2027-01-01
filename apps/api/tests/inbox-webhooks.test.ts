import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import {
  and,
  branches,
  closeDbPool,
  contactConsents,
  contacts,
  createDbConnection,
  emailReplies,
  eq,
  metaComments,
  metaConversations,
  metaMessages,
  organizationIntegrations,
  organizations,
  outreachEmails,
  runMigrations,
  usageLedger,
  users,
  webhookEvents,
  whatsappConversations,
  whatsappMessages,
  workerJobs,
} from '@aura/db';
import cookie from '@fastify/cookie';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SmtpSender } from '@aura/shared/server';
import type { AppEnv } from '../src/config/env';
import { verifyMetaHmacSignature } from '../src/integrations/whatsapp/client';
import { encryptSecret } from '../src/lib/crypto';
import { hashPassword } from '../src/lib/password';
import { registerAuthRoutes } from '../src/modules/auth/router';
import { registerConsentRoutes } from '../src/modules/consent/router';
import { inboxEvents, type InboxMessageEvent } from '../src/modules/inbox/events';
import { registerInboxRoutes } from '../src/modules/inbox/router';
import { registerWebhookRoutes } from '../src/modules/webhooks/router';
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

function signMetaPayload(rawBody: string | Buffer, secret: string): string {
  const digest = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  return `sha256=${digest}`;
}

function signCalPayload(rawBody: string | Buffer, secret: string): string {
  return crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
}

describe('Omnichannel Inbox, SSE, Meta/WhatsApp Adapters & Webhooks (MySQL integration)', () => {
  let app: FastifyInstance;
  let orgId = 0;
  let otherOrgId = 0;
  let branchId = 0;
  let adminCookie = '';
  let otherOrgCookie = '';
  const mockFetch = vi.fn<typeof fetch>();
  const mockSmtp = vi.fn<SmtpSender>();

  beforeAll(async () => {
    const conn = createDbConnection(TEST_DB_URL);
    const migrationsFolder = path.resolve(process.cwd(), '../../packages/db/drizzle');
    await runMigrations(conn.db, migrationsFolder);
    await closeDbPool(conn.pool);

    app = Fastify({ logger: false });
    const dbConn = createDbConnection(TEST_DB_URL);
    app.decorate('env', TEST_ENV);
    app.decorate('db', dbConn.db);
    app.decorate('dbPool', dbConn.pool);

    await app.register(cookie);
    registerErrorHandlers(app, false);

    await app.register(
      async (v1) => {
        await v1.register(registerAuthRoutes, { prefix: '/auth' });
        await v1.register(registerConsentRoutes);
        await v1.register(registerInboxRoutes, {
          fetchImpl: mockFetch,
          smtpSender: mockSmtp,
        });
        await v1.register(registerWebhookRoutes, { prefix: '/webhooks' });
      },
      { prefix: '/api/v1' },
    );

    app.addHook('onClose', async () => {
      await closeDbPool(dbConn.pool);
    });

    await app.ready();
  });

  beforeEach(async () => {
    mockFetch.mockReset();
    mockSmtp.mockReset();

    await app.dbPool.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const table of [
      'worker_jobs',
      'webhook_events',
      'usage_ledger',
      'touchpoints',
      'email_replies',
      'outreach_emails',
      'meta_comments',
      'meta_messages',
      'meta_conversations',
      'whatsapp_messages',
      'whatsapp_conversations',
      'organization_integrations',
      'contact_consents',
      'contacts',
      'security_audit_logs',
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
        username: 'inboxadmin',
        email: 'admin@auralaser.co.in',
        firstName: 'Clinic',
        lastName: 'Admin',
        passwordHash,
        role: 'admin',
        isActive: true,
        isVerified: true,
      },
      {
        organizationId: otherOrgId,
        username: 'otheradmin',
        email: 'other@clinic.example.com',
        firstName: 'Other',
        lastName: 'Admin',
        passwordHash,
        role: 'admin',
        isActive: true,
        isVerified: true,
      },
    ]);

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: 'admin@auralaser.co.in', password: 'SecretPass!123' },
    });
    expect(loginRes.statusCode).toBe(200);
    adminCookie = `aura_access=${extractCookies(loginRes).aura_access}`;

    const otherRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: 'other@clinic.example.com', password: 'SecretPass!123' },
    });
    expect(otherRes.statusCode).toBe(200);
    otherOrgCookie = `aura_access=${extractCookies(otherRes).aura_access}`;
  });

  afterAll(async () => {
    await app.close();
  });

  it('verifies Meta HMAC-SHA256 signatures safely using timingSafeEqual', () => {
    const secret = 'super-secret-meta-app-key';
    const rawPayload = Buffer.from('{"object":"whatsapp_business_account","entry":[]}', 'utf8');
    const validHeader = signMetaPayload(rawPayload, secret);

    expect(verifyMetaHmacSignature(rawPayload, validHeader, secret)).toBe(true);
    expect(verifyMetaHmacSignature(rawPayload, validHeader, 'wrong-secret')).toBe(false);
    expect(verifyMetaHmacSignature(Buffer.from('{"tampered":true}'), validHeader, secret)).toBe(
      false,
    );
    expect(verifyMetaHmacSignature(rawPayload, 'sha256=deadbeef', secret)).toBe(false);
    expect(verifyMetaHmacSignature(rawPayload, 'invalid-prefix', secret)).toBe(false);
    expect(verifyMetaHmacSignature(rawPayload, undefined, secret)).toBe(false);
  });

  it('verifies webhook challenges and rejects invalid HMAC (401) while persisting valid webhooks (200)', async () => {
    const waSecret = 'wa-app-secret-12345';
    const waVerifyToken = 'aura-wa-verify-token';
    const metaSecret = 'meta-app-secret-67890';
    const calSecret = 'cal-webhook-secret-xyz';

    await app.db.insert(organizationIntegrations).values([
      {
        organizationId: orgId,
        provider: 'whatsapp',
        encryptedConfig: encryptSecret(
          JSON.stringify({
            phoneNumberId: '100200300400',
            accessToken: 'wa-test-token',
            appSecret: waSecret,
            webhookVerifyToken: waVerifyToken,
          }),
          TEST_ENV.ENCRYPTION_KEY,
        ),
        isEnabled: true,
      },
      {
        organizationId: orgId,
        provider: 'meta',
        encryptedConfig: encryptSecret(
          JSON.stringify({
            pageId: '9988776655',
            pageAccessToken: 'meta-test-token',
            appSecret: metaSecret,
            webhookVerifyToken: 'aura-meta-verify',
          }),
          TEST_ENV.ENCRYPTION_KEY,
        ),
        isEnabled: true,
      },
      {
        organizationId: orgId,
        provider: 'cal',
        encryptedConfig: encryptSecret(
          JSON.stringify({
            apiKey: 'cal-api-key',
            webhookSecret: calSecret,
          }),
          TEST_ENV.ENCRYPTION_KEY,
        ),
        isEnabled: true,
      },
    ]);

    // 1. GET hub.challenge verification
    const verifyOk = await app.inject({
      method: 'GET',
      url: `/api/v1/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=${waVerifyToken}&hub.challenge=challenge_ok_99&orgId=${orgId}`,
    });
    expect(verifyOk.statusCode).toBe(200);
    expect(verifyOk.body).toBe('challenge_ok_99');

    const verifyBad = await app.inject({
      method: 'GET',
      url: `/api/v1/webhooks/meta?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=abc&orgId=${orgId}`,
    });
    expect(verifyBad.statusCode).toBe(403);

    // 2. POST /webhooks/whatsapp with bad signature -> 401
    const waBodyStr = JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [
        {
          id: 'waba_1',
          changes: [
            {
              value: {
                metadata: { phone_number_id: '100200300400' },
                messages: [
                  {
                    id: 'wamid.inbound.1',
                    from: '919876543210',
                    type: 'text',
                    text: { body: 'Hi, I want to book laser hair removal' },
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    const badWaRes = await app.inject({
      method: 'POST',
      url: '/api/v1/webhooks/whatsapp',
      headers: {
        'content-type': 'application/json',
        'x-hub-signature-256': 'sha256=' + '0'.repeat(64),
      },
      payload: waBodyStr,
    });
    expect(badWaRes.statusCode).toBe(401);

    // 3. POST /webhooks/whatsapp with valid signature -> 200 + webhook_events + worker_jobs + inboxEvents
    const emitted: InboxMessageEvent[] = [];
    const listener = (ev: InboxMessageEvent) => emitted.push(ev);
    inboxEvents.onMessage(listener);

    const goodWaRes = await app.inject({
      method: 'POST',
      url: '/api/v1/webhooks/whatsapp',
      headers: {
        'content-type': 'application/json',
        'x-hub-signature-256': signMetaPayload(waBodyStr, waSecret),
      },
      payload: waBodyStr,
    });
    inboxEvents.offMessage(listener);

    expect(goodWaRes.statusCode).toBe(200);
    const waJson = goodWaRes.json();
    expect(waJson.data.received).toBe(true);
    expect(waJson.data.signatureVerified).toBe(true);
    expect(waJson.data.organizationId).toBe(orgId);

    expect(emitted).toHaveLength(1);
    expect(emitted[0]).toMatchObject({
      organizationId: orgId,
      channel: 'whatsapp',
      direction: 'inbound',
      preview: 'Hi, I want to book laser hair removal',
    });

    const eventsInDb = await app.db.select().from(webhookEvents);
    expect(eventsInDb).toHaveLength(1);
    expect(eventsInDb[0]).toMatchObject({
      organizationId: orgId,
      platform: 'whatsapp',
      eventType: 'messages',
      signatureVerified: true,
      status: 'pending',
    });

    const jobsInDb = await app.db.select().from(workerJobs);
    expect(jobsInDb).toHaveLength(1);
    expect(jobsInDb[0]).toMatchObject({
      organizationId: orgId,
      queue: 'webhooks',
      jobType: 'whatsapp.webhook',
      status: 'pending',
    });

    // 4. POST /webhooks/cal with bad & valid x-cal-signature-256
    const calBodyStr = JSON.stringify({
      triggerEvent: 'BOOKING_CREATED',
      payload: { uid: 'cal_uid_123' },
    });

    const badCalRes = await app.inject({
      method: 'POST',
      url: `/api/v1/webhooks/cal?orgId=${orgId}`,
      headers: {
        'content-type': 'application/json',
        'x-cal-signature-256': 'f'.repeat(64),
      },
      payload: calBodyStr,
    });
    expect(badCalRes.statusCode).toBe(401);

    const goodCalRes = await app.inject({
      method: 'POST',
      url: `/api/v1/webhooks/cal?orgId=${orgId}`,
      headers: {
        'content-type': 'application/json',
        'x-cal-signature-256': signCalPayload(calBodyStr, calSecret),
      },
      payload: calBodyStr,
    });
    expect(goodCalRes.statusCode).toBe(200);
    expect(goodCalRes.json().data.signatureVerified).toBe(true);
  });

  it('lists unified inbox, loads threads with tenant isolation, and enforces canContactChannel DND/opt-out on reply', async () => {
    const unauthRes = await app.inject({ method: 'GET', url: '/api/v1/inbox' });
    expect(unauthRes.statusCode).toBe(401);

    // Seed contacts
    const [optedInContact] = await app.db
      .insert(contacts)
      .values({
        organizationId: orgId,
        branchId,
        firstName: 'Meera',
        lastName: 'Patel',
        email: 'meera@example.com',
        phone: '+919876543210',
        phoneE164: '+919876543210',
      })
      .$returningId();

    const [dndContact] = await app.db
      .insert(contacts)
      .values({
        organizationId: orgId,
        branchId,
        firstName: 'Rohan',
        lastName: 'Desai',
        email: 'rohan@example.com',
        phone: '+919898989898',
        phoneE164: '+919898989898',
      })
      .$returningId();

    await app.db.insert(contactConsents).values([
      {
        organizationId: orgId,
        email: 'meera@example.com',
        phoneE164: '+919876543210',
        emailOptIn: true,
        whatsappOptIn: true,
        voiceOptIn: true,
        dnd: false,
        unsubscribeToken: 'unsub-meera-1',
      },
      {
        organizationId: orgId,
        email: 'rohan@example.com',
        phoneE164: '+919898989898',
        emailOptIn: false,
        whatsappOptIn: true,
        voiceOptIn: true,
        dnd: true,
        unsubscribeToken: 'unsub-rohan-1',
      },
    ]);

    // Seed conversations across WhatsApp, Meta IG, Email, and another organization
    const [waConvOptedIn] = await app.db
      .insert(whatsappConversations)
      .values({
        organizationId: orgId,
        contactId: optedInContact!.id,
        phone: '+919876543210',
        waPhoneNumber: '+919876543210',
        lastMessage: 'Interested in HydraFacial',
        lastMessageAt: new Date(Date.now() - 1000),
        unreadCount: 1,
      })
      .$returningId();

    const [waConvDnd] = await app.db
      .insert(whatsappConversations)
      .values({
        organizationId: orgId,
        contactId: dndContact!.id,
        phone: '+919898989898',
        waPhoneNumber: '+919898989898',
        lastMessage: 'Please stop messaging',
        lastMessageAt: new Date(Date.now() - 5000),
      })
      .$returningId();

    await app.db.insert(whatsappMessages).values({
      organizationId: orgId,
      conversationId: waConvOptedIn!.id,
      contactId: optedInContact!.id,
      phone: '+919876543210',
      direction: 'inbound',
      body: 'Interested in HydraFacial',
      status: 'delivered',
    });

    const [igConv] = await app.db
      .insert(metaConversations)
      .values({
        organizationId: orgId,
        channel: 'instagram',
        externalId: 'igsid_555',
        senderName: 'Ananya IG',
        senderUsername: 'ananya_glow',
        lastMessage: 'DM price please?',
        lastMessageAt: new Date(Date.now() - 2000),
        windowExpiresAt: new Date(Date.now() + 3600_000),
      })
      .$returningId();

    await app.db.insert(metaMessages).values({
      organizationId: orgId,
      conversationId: igConv!.id,
      direction: 'inbound',
      channel: 'instagram',
      externalId: 'mid_ig_1',
      content: 'DM price please?',
      status: 'delivered',
    });

    const [emailRow] = await app.db
      .insert(emailReplies)
      .values({
        organizationId: orgId,
        contactId: optedInContact!.id,
        fromEmail: 'meera@example.com',
        fromName: 'Meera Patel',
        subject: 'Consultation inquiry',
        body: 'Can I book for Saturday?',
        messageId: '<msg-1@example.com>',
        receivedAt: new Date(Date.now() - 3000),
      })
      .$returningId();

    const [otherOrgWaConv] = await app.db
      .insert(whatsappConversations)
      .values({
        organizationId: otherOrgId,
        phone: '+919111111111',
        waPhoneNumber: '+919111111111',
        lastMessage: 'Secret other org message',
      })
      .$returningId();

    // 1. Unified inbox list scoped strictly by organizationId
    const listRes = await app.inject({
      method: 'GET',
      url: '/api/v1/inbox?limit=10',
      headers: { cookie: adminCookie },
    });
    expect(listRes.statusCode).toBe(200);
    const listJson = listRes.json();
    expect(listJson.meta.total).toBe(4);
    expect(listJson.data).toHaveLength(4);
    expect(
      listJson.data.some((item: { lastMessage: string }) => item.lastMessage.includes('Secret other')),
    ).toBe(false);

    // Filter by channel
    const igListRes = await app.inject({
      method: 'GET',
      url: '/api/v1/inbox?channel=instagram',
      headers: { cookie: adminCookie },
    });
    expect(igListRes.statusCode).toBe(200);
    expect(igListRes.json().data).toHaveLength(1);
    expect(igListRes.json().data[0].channel).toBe('instagram');

    // 2. Thread lookup & cross-org isolation
    const threadRes = await app.inject({
      method: 'GET',
      url: `/api/v1/inbox/thread?type=whatsapp&id=${waConvOptedIn!.id}`,
      headers: { cookie: adminCookie },
    });
    expect(threadRes.statusCode).toBe(200);
    expect(threadRes.json().data.messages).toHaveLength(1);
    expect(threadRes.json().data.messages[0].body).toBe('Interested in HydraFacial');

    const crossOrgThread = await app.inject({
      method: 'GET',
      url: `/api/v1/inbox/thread?type=whatsapp&id=${otherOrgWaConv!.id}`,
      headers: { cookie: adminCookie },
    });
    expect(crossOrgThread.statusCode).toBe(404);

    // 3. Reply blocked when DND = true -> 403
    const dndWaReply = await app.inject({
      method: 'POST',
      url: '/api/v1/inbox/reply',
      headers: { cookie: adminCookie },
      payload: {
        type: 'whatsapp',
        conversationId: waConvDnd!.id,
        message: 'Checking in again!',
      },
    });
    expect(dndWaReply.statusCode).toBe(403);
    expect(dndWaReply.json().error.code).toBe('CONSENT_BLOCKED');

    const dndEmailReply = await app.inject({
      method: 'POST',
      url: '/api/v1/inbox/reply',
      headers: { cookie: adminCookie },
      payload: {
        type: 'email',
        contactId: dndContact!.id,
        message: 'Email follow-up',
      },
    });
    expect(dndEmailReply.statusCode).toBe(403);
    expect(dndEmailReply.json().error.code).toBe('CONSENT_BLOCKED');

    // 4. Reply succeeds when opted-in (and uses WhatsApp adapter when configured)
    await app.db.insert(organizationIntegrations).values({
      organizationId: orgId,
      provider: 'whatsapp',
      encryptedConfig: encryptSecret(
        JSON.stringify({
          phoneNumberId: '100200300400',
          accessToken: 'live-wa-token',
        }),
        TEST_ENV.ENCRYPTION_KEY,
      ),
      isEnabled: true,
    });

    mockFetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ messages: [{ id: 'wamid.outbound.777' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const waReplyRes = await app.inject({
      method: 'POST',
      url: '/api/v1/inbox/reply',
      headers: { cookie: adminCookie },
      payload: {
        type: 'whatsapp',
        conversationId: waConvOptedIn!.id,
        message: 'Yes! HydraFacial slots are open tomorrow at 11 AM.',
      },
    });
    expect(waReplyRes.statusCode).toBe(201);
    expect(waReplyRes.json().data).toMatchObject({
      channel: 'whatsapp',
      conversationId: waConvOptedIn!.id,
      status: 'sent',
      externalId: 'wamid.outbound.777',
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);

    // Email reply succeeds when opted-in
    const emailReplyRes = await app.inject({
      method: 'POST',
      url: '/api/v1/inbox/reply',
      headers: { cookie: adminCookie },
      payload: {
        type: 'email',
        conversationId: emailRow!.id,
        message: 'Saturday at 3 PM works for Dr. Aditya Shah.',
      },
    });
    expect(emailReplyRes.statusCode).toBe(201);
    expect(emailReplyRes.json().data.channel).toBe('email');

    const ledgerEntries = await app.db
      .select()
      .from(usageLedger)
      .where(eq(usageLedger.organizationId, orgId));
    expect(ledgerEntries).toHaveLength(2);

    const outboundEmails = await app.db
      .select()
      .from(outreachEmails)
      .where(eq(outreachEmails.organizationId, orgId));
    expect(outboundEmails).toHaveLength(1);

    const waMsgs = await app.db
      .select()
      .from(whatsappMessages)
      .where(
        and(
          eq(whatsappMessages.organizationId, orgId),
          eq(whatsappMessages.conversationId, waConvOptedIn!.id),
        ),
      );
    expect(waMsgs).toHaveLength(2);

    // 5. Meta comments endpoints
    await app.db.insert(metaComments).values({
      organizationId: orgId,
      channel: 'instagram',
      externalId: 'ig_comment_999',
      senderName: 'Priya',
      text: 'How much does laser toning cost?',
    });

    const commentsRes = await app.inject({
      method: 'GET',
      url: '/api/v1/inbox/meta/comments?channel=instagram',
      headers: { cookie: adminCookie },
    });
    expect(commentsRes.statusCode).toBe(200);
    expect(commentsRes.json().data).toHaveLength(1);

    const commentReplyRes = await app.inject({
      method: 'POST',
      url: '/api/v1/inbox/meta/comments/reply',
      headers: { cookie: adminCookie },
      payload: {
        commentId: 'ig_comment_999',
        message: 'Sent you the details via DM!',
      },
    });
    expect(commentReplyRes.statusCode).toBe(200);
    expect(commentReplyRes.json().data.status).toBe('replied');

    const commentVisRes = await app.inject({
      method: 'POST',
      url: '/api/v1/inbox/meta/comments/visibility',
      headers: { cookie: adminCookie },
      payload: {
        commentId: 'ig_comment_999',
        hidden: true,
      },
    });
    expect(commentVisRes.statusCode).toBe(200);
    expect(commentVisRes.json().data.hidden).toBe(true);

    // Other org cannot see orgId's comments
    const otherCommentsRes = await app.inject({
      method: 'GET',
      url: '/api/v1/inbox/meta/comments',
      headers: { cookie: otherOrgCookie },
    });
    expect(otherCommentsRes.statusCode).toBe(200);
    expect(otherCommentsRes.json().data).toHaveLength(0);
  });

  it('streams organization-scoped SSE events on GET /api/v1/inbox/stream and cleans up on disconnect', async () => {
    const address = await app.listen({ port: 0, host: '127.0.0.1' });
    const url = new URL('/api/v1/inbox/stream', address);

    const receivedChunks: string[] = [];

    await new Promise<void>((resolve, reject) => {
      const req = http.request(
        url,
        {
          method: 'GET',
          headers: { cookie: adminCookie },
        },
        (res) => {
          expect(res.statusCode).toBe(200);
          expect(res.headers['content-type']).toContain('text/event-stream');

          res.on('data', (chunk: Buffer) => {
            const text = chunk.toString('utf8');
            receivedChunks.push(text);
            const joined = receivedChunks.join('');

            if (joined.includes('event: connected') && !joined.includes('org-one-msg')) {
              // Emit event for another org (should be filtered out) and for our org
              inboxEvents.emitMessage({
                organizationId: otherOrgId,
                channel: 'whatsapp',
                conversationId: 99,
                direction: 'inbound',
                preview: 'other-org-secret',
                timestamp: new Date().toISOString(),
              });
              inboxEvents.emitMessage({
                organizationId: orgId,
                channel: 'whatsapp',
                conversationId: 42,
                direction: 'inbound',
                preview: 'org-one-msg',
                timestamp: new Date().toISOString(),
              });
            }

            if (joined.includes('org-one-msg')) {
              req.destroy();
              resolve();
            }
          });
        },
      );

      req.on('error', (err) => {
        if ((err as NodeJS.ErrnoException).code !== 'ECONNRESET') {
          reject(err);
        }
      });

      req.end();
    });

    const fullStream = receivedChunks.join('');
    expect(fullStream).toContain('event: connected');
    expect(fullStream).toContain('org-one-msg');
    expect(fullStream).not.toContain('other-org-secret');
  });

  it('delivers inbox email replies via encrypted SMTP integration when configured', async () => {
    await app.db.insert(organizationIntegrations).values({
      organizationId: orgId,
      provider: 'smtp',
      encryptedConfig: encryptSecret(
        JSON.stringify({
          smtpHost: 'smtp.example.com',
          smtpPort: 587,
          smtpUser: 'care@auralaser.co.in',
          smtpPass: 'smtp-app-pass',
        }),
        TEST_ENV.ENCRYPTION_KEY,
      ),
      isEnabled: true,
    });

    mockSmtp.mockResolvedValueOnce({
      ok: true,
      messageId: '<smtp-msg-900@auralaser.co.in>',
      accepted: ['patient@example.com'],
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/inbox/reply',
      headers: { cookie: adminCookie },
      payload: {
        type: 'email',
        to: 'patient@example.com',
        subject: 'Follow-up schedule',
        message: 'Your consultation is confirmed for Monday.',
      },
    });

    expect(res.statusCode).toBe(201);
    expect(mockSmtp).toHaveBeenCalledTimes(1);
    expect(res.json().data.status).toBe('sent');
    expect(res.json().data.externalId).toBe('<smtp-msg-900@auralaser.co.in>');
  });
});
