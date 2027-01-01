import path from 'node:path';
import {
  aiResponseCache,
  appointments,
  automationRuns,
  automations,
  bulkAttempts,
  bulkCampaigns,
  bulkContacts,
  calls,
  clinicSettings,
  closeDbPool,
  contactConsents,
  contacts,
  createDbConnection,
  emailReplies,
  emailReplyState,
  eq,
  metaConversations,
  metaMessages,
  organizationIntegrations,
  organizations,
  outreachEmails,
  runMigrations,
  userSessions,
  users,
  webhookEvents,
  whatsappConversations,
  whatsappMessages,
  workerJobs,
  type AuraDatabase,
  type DbPool,
} from '@aura/db';
import { encryptSecret } from '@aura/shared/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createDefaultJobHandlers,
  executeWorkerJob,
  registerJobHandler,
} from '../src/jobs/handlers';
import { claimNextJob, completeJob, enqueueJob, failJob } from '../src/jobs/worker-queue';
import { createWorkerLogger } from '../src/lib/logger';
import { processNextJob } from '../src/worker';

const TEST_DB_URL =
  process.env.TEST_DATABASE_URL || 'mysql://aura_user:aura_dev_pass@127.0.0.1:3306/aura_test';

describe('Aura Background Worker Jobs (MySQL integration)', () => {
  let db: AuraDatabase;
  let pool: DbPool;
  let orgId = 0;
  let userId = 0;
  const logger = createWorkerLogger({ NODE_ENV: 'test', LOG_LEVEL: 'silent' });

  beforeAll(async () => {
    const conn = createDbConnection(TEST_DB_URL);
    db = conn.db;
    pool = conn.pool;

    const migrationsFolder = path.resolve(process.cwd(), '../../packages/db/drizzle');
    await runMigrations(db, migrationsFolder);
  });

  beforeEach(async () => {
    await pool.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const table of [
      'worker_jobs',
      'automation_runs',
      'automations',
      'webhook_events',
      'email_replies',
      'email_reply_state',
      'outreach_emails',
      'whatsapp_messages',
      'whatsapp_conversations',
      'meta_messages',
      'meta_conversations',
      'appointments',
      'calls',
      'clinic_settings',
      'bulk_attempts',
      'bulk_contacts',
      'bulk_campaigns',
      'organization_integrations',
      'contact_consents',
      'contacts',
      'ai_response_cache',
      'user_sessions',
      'users',
      'organizations',
    ]) {
      await pool.query(`TRUNCATE TABLE ${table}`);
    }
    await pool.query('SET FOREIGN_KEY_CHECKS = 1');

    const [orgInsert] = await db
      .insert(organizations)
      .values({
        name: 'Aura Worker Test Clinic',
        slug: 'aura-worker-test',
      })
      .$returningId();
    orgId = orgInsert!.id;

    const [userInsert] = await db
      .insert(users)
      .values({
        organizationId: orgId,
        username: 'workeruser',
        email: 'worker@auralaser.co.in',
        firstName: 'Worker',
        lastName: 'Admin',
        role: 'admin',
        isActive: true,
        isVerified: true,
      })
      .$returningId();
    userId = userInsert!.id;
  });

  afterAll(async () => {
    await closeDbPool(pool);
  });

  it('claims due jobs atomically, executes handlers, and marks jobs completed', async () => {
    const futureRun = new Date(Date.now() + 60_000);
    await enqueueJob(db, {
      organizationId: orgId,
      queue: 'default',
      jobType: 'imap_email_sync',
      payload: { organizationId: orgId },
      runAt: futureRun,
    });

    // Future job is not claimed yet
    const noneClaimed = await claimNextJob(db, ['default']);
    expect(noneClaimed).toBeNull();

    // Due job on default queue IS claimed
    const dueJob = await enqueueJob(db, {
      organizationId: orgId,
      queue: 'default',
      jobType: 'imap_email_sync',
      payload: { organizationId: orgId },
    });

    const claimed = await claimNextJob(db, ['default']);
    expect(claimed?.id).toBe(dueJob.id);
    expect(claimed?.status).toBe('processing');
    expect(claimed?.attempts).toBe(1);
    expect(claimed?.lockedAt).toBeTruthy();

    // Already claimed job cannot be claimed a second time
    const secondClaim = await claimNextJob(db, ['default']);
    expect(secondClaim).toBeNull();

    const handlers = createDefaultJobHandlers();
    const handler = handlers.get('imap_email_sync')!;
    await handler(claimed!, { db, logger });
    await completeJob(db, claimed!.id);

    const [completedRow] = await db.select().from(workerJobs).where(eq(workerJobs.id, dueJob.id));
    expect(completedRow?.status).toBe('completed');
    expect(completedRow?.completedAt).toBeTruthy();

    const [replyState] = await db
      .select()
      .from(emailReplyState)
      .where(eq(emailReplyState.organizationId, orgId));
    expect(replyState?.lastPolledAt).toBeTruthy();
  });

  it('schedules retries with backoff on error and marks failed when maxAttempts exhausted', async () => {
    const job = await enqueueJob(db, {
      organizationId: orgId,
      queue: 'webhooks',
      jobType: 'flaky_task',
      payload: { sample: true },
      maxAttempts: 2,
    });

    const handlers = createDefaultJobHandlers();
    registerJobHandler(handlers, 'flaky_task', async () => {
      throw new Error('Upstream transient timeout');
    });

    // Attempt 1 -> fails -> rescheduled as pending with future runAt
    const outcome1 = await processNextJob(db, ['webhooks'], handlers, logger);
    expect(outcome1.claimed).toBe(true);
    expect(outcome1.status).toBe('pending');

    const [afterAttempt1] = await db.select().from(workerJobs).where(eq(workerJobs.id, job.id));
    expect(afterAttempt1?.status).toBe('pending');
    expect(afterAttempt1?.attempts).toBe(1);
    expect(afterAttempt1?.lastError).toContain('Upstream transient timeout');
    expect(afterAttempt1?.runAt.getTime()).toBeGreaterThan(Date.now());

    // Simulate attempt 2 reaching maxAttempts -> failJob marks failed
    const attempt2Claimed = { ...afterAttempt1!, status: 'processing' as const, attempts: 2 };
    const fail2 = await failJob(db, attempt2Claimed, new Error('Permanent failure'));
    expect(fail2.status).toBe('failed');
    expect(fail2.nextRunAt).toBeNull();

    const [afterAttempt2] = await db.select().from(workerJobs).where(eq(workerJobs.id, job.id));
    expect(afterAttempt2?.status).toBe('failed');
    expect(afterAttempt2?.attempts).toBe(2);
    expect(afterAttempt2?.lastError).toBe('Permanent failure');
  });

  it('executes multi-step automation_step, webhook_retry, and bulk_call_tick handlers', async () => {
    const handlers = createDefaultJobHandlers();

    // 1. Multi-step automation_step
    const [autoInsert] = await db
      .insert(automations)
      .values({
        organizationId: orgId,
        name: '2-Step Welcome',
        trigger: 'new_lead_meta_ad',
        active: true,
        steps: [
          { type: 'whatsapp', message: 'Hi!' },
          { type: 'email', subject: 'Welcome' },
        ],
      })
      .$returningId();

    const [runInsert] = await db
      .insert(automationRuns)
      .values({
        organizationId: orgId,
        automationId: autoInsert!.id,
        trigger: 'new_lead_meta_ad',
        stepIndex: 0,
        status: 'running',
        log: [],
      })
      .$returningId();

    await enqueueJob(db, {
      organizationId: orgId,
      queue: 'automations',
      jobType: 'automation_step',
      payload: {
        automationRunId: runInsert!.id,
        automationId: autoInsert!.id,
        organizationId: orgId,
        stepIndex: 0,
      },
    });

    const step1Outcome = await processNextJob(db, ['automations'], handlers, logger);
    expect(step1Outcome.status).toBe('completed');

    const step2Outcome = await processNextJob(db, ['automations'], handlers, logger);
    expect(step2Outcome.status).toBe('completed');

    const [finishedRun] = await db
      .select()
      .from(automationRuns)
      .where(eq(automationRuns.id, runInsert!.id));
    expect(finishedRun?.status).toBe('completed');
    expect(finishedRun?.stepIndex).toBe(2);
    expect(finishedRun?.log?.[0]).toMatchObject({
      event: 'step_executed',
      workflow: { engine: 'langgraph', provider: 'deterministic' },
    });

    // 2. webhook_retry
    const [whInsert] = await db
      .insert(webhookEvents)
      .values({
        organizationId: orgId,
        platform: 'whatsapp',
        eventType: 'message.status',
        signatureVerified: true,
        payload: { messageId: 'wamid.123' },
        status: 'failed',
        attempts: 1,
      })
      .$returningId();

    await enqueueJob(db, {
      organizationId: orgId,
      queue: 'webhooks',
      jobType: 'webhook_retry',
      payload: { webhookEventId: whInsert!.id },
    });

    const whOutcome = await processNextJob(db, ['webhooks'], handlers, logger);
    expect(whOutcome.status).toBe('completed');

    const [processedWh] = await db
      .select()
      .from(webhookEvents)
      .where(eq(webhookEvents.id, whInsert!.id));
    expect(processedWh?.status).toBe('processed');
    expect(processedWh?.attempts).toBe(2);

    // 3. bulk_call_tick respects DND
    await db.insert(contactConsents).values({
      organizationId: orgId,
      phoneE164: '+919876543211',
      emailOptIn: true,
      whatsappOptIn: true,
      voiceOptIn: true,
      dnd: true,
      unsubscribeToken: 'bulk-dnd-tok-1',
    });

    const [bcInsert] = await db
      .insert(bulkCampaigns)
      .values({
        organizationId: orgId,
        name: 'Reminder Calls',
        enabled: true,
        status: 'running',
        maxAttempts: 2,
      })
      .$returningId();

    const [bContactInsert] = await db
      .insert(bulkContacts)
      .values({
        organizationId: orgId,
        campaignId: bcInsert!.id,
        name: 'DND Patient',
        phoneE164: '+919876543211',
        phone10: '9876543211',
        status: 'pending',
      })
      .$returningId();

    await enqueueJob(db, {
      organizationId: orgId,
      queue: 'default',
      jobType: 'bulk_call_tick',
      payload: { campaignId: bcInsert!.id, organizationId: orgId },
    });

    const bulkOutcome = await processNextJob(db, ['default'], handlers, logger);
    expect(bulkOutcome.status).toBe('completed');

    const [skippedContact] = await db
      .select()
      .from(bulkContacts)
      .where(eq(bulkContacts.id, bContactInsert!.id));
    expect(skippedContact?.status).toBe('skipped_dnd');
  });

  it('cleans expired ai_response_cache and old user_sessions during retention_cleanup', async () => {
    const now = Date.now();
    const expiredAt = new Date(now - 3600_000);
    const futureAt = new Date(now + 3600_000);
    const oldRevokedAt = new Date(now - 45 * 86_400_000);

    await db.insert(aiResponseCache).values([
      {
        organizationId: orgId,
        cacheKey: 'expired-cache-key-1',
        provider: 'gemini',
        model: 'gemini-2.5-flash',
        responseText: 'Stale cached response',
        tokensSaved: 10,
        expiresAt: expiredAt,
      },
      {
        organizationId: orgId,
        cacheKey: 'valid-cache-key-2',
        provider: 'gemini',
        model: 'gemini-2.5-flash',
        responseText: 'Fresh cached response',
        tokensSaved: 20,
        expiresAt: futureAt,
      },
    ]);

    await db.insert(userSessions).values([
      {
        userId,
        organizationId: orgId,
        refreshTokenHash: 'expired-session-hash-1',
        expiresAt: expiredAt,
      },
      {
        userId,
        organizationId: orgId,
        refreshTokenHash: 'old-revoked-session-hash-2',
        expiresAt: futureAt,
        revokedAt: oldRevokedAt,
      },
      {
        userId,
        organizationId: orgId,
        refreshTokenHash: 'active-session-hash-3',
        expiresAt: futureAt,
      },
    ]);

    await enqueueJob(db, {
      queue: 'maintenance',
      jobType: 'retention_cleanup',
      payload: { sessionRetentionDays: 30 },
    });

    const handlers = createDefaultJobHandlers();
    const outcome = await processNextJob(db, ['maintenance'], handlers, logger);
    expect(outcome.claimed).toBe(true);
    expect(outcome.status).toBe('completed');

    const remainingCache = await db.select().from(aiResponseCache);
    expect(remainingCache).toHaveLength(1);
    expect(remainingCache[0]?.cacheKey).toBe('valid-cache-key-2');

    const remainingSessions = await db.select().from(userSessions);
    expect(remainingSessions).toHaveLength(1);
    expect(remainingSessions[0]?.refreshTokenHash).toBe('active-session-hash-3');
  });

  it('persists whatsapp/meta/cal webhooks, syncs IMAP replies, dispatches bulk calls, sends reminders, and purges old call recordings', async () => {
    const encryptionKey = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    const handlers = createDefaultJobHandlers();

    const [contactInsert] = await db
      .insert(contacts)
      .values({
        organizationId: orgId,
        firstName: 'Meera',
        lastName: 'Nair',
        email: 'meera@example.com',
        phone: '+919876540001',
        phoneE164: '+919876540001',
        whatsapp: '+919876540001',
      })
      .$returningId();

    await db.insert(contactConsents).values({
      organizationId: orgId,
      email: 'meera@example.com',
      phoneE164: '+919876540001',
      emailOptIn: true,
      whatsappOptIn: true,
      voiceOptIn: true,
      dnd: false,
      unsubscribeToken: 'unsub-meera-1',
    });

    // 1. whatsapp.webhook inbound STOP auto-opts out WhatsApp and stores message
    const [waWh] = await db
      .insert(webhookEvents)
      .values({
        organizationId: orgId,
        platform: 'whatsapp',
        eventType: 'messages',
        signatureVerified: true,
        payload: {
          entry: [
            {
              changes: [
                {
                  value: {
                    contacts: [{ wa_id: '919876540001', profile: { name: 'Meera Nair' } }],
                    messages: [
                      {
                        id: 'wamid.inbound.1',
                        from: '919876540001',
                        timestamp: '1767200000',
                        type: 'text',
                        text: { body: 'STOP' },
                      },
                    ],
                  },
                },
              ],
            },
          ],
        },
        status: 'pending',
      })
      .$returningId();

    const waJob = await enqueueJob(db, {
      organizationId: orgId,
      queue: 'webhooks',
      jobType: 'whatsapp.webhook',
      payload: { webhookEventId: waWh!.id, organizationId: orgId },
    });
    const claimedWa = await claimNextJob(db, ['webhooks']);
    expect(claimedWa?.id).toBe(waJob.id);
    await executeWorkerJob(claimedWa!, { db, logger }, handlers);
    await completeJob(db, claimedWa!.id);

    const waConvs = await db.select().from(whatsappConversations);
    expect(waConvs).toHaveLength(1);
    expect(waConvs[0]?.state).toBe('inbound');
    const waMsgs = await db.select().from(whatsappMessages);
    expect(waMsgs).toHaveLength(1);
    expect(waMsgs[0]?.body).toBe('STOP');
    const [updatedConsent] = await db
      .select()
      .from(contactConsents)
      .where(eq(contactConsents.phoneE164, '+919876540001'));
    expect(updatedConsent?.whatsappOptIn).toBe(false);

    // 2. cal.webhook creates appointment idempotently
    const [calWh] = await db
      .insert(webhookEvents)
      .values({
        organizationId: orgId,
        platform: 'cal',
        eventType: 'BOOKING_CREATED',
        signatureVerified: true,
        payload: {
          triggerEvent: 'BOOKING_CREATED',
          payload: {
            uid: 'cal-uid-xyz-1',
            startTime: new Date(Date.now() + 2 * 3600_000).toISOString(),
            attendees: [
              { name: 'Meera Nair', email: 'meera@example.com', phoneNumber: '+919876540001' },
            ],
          },
        },
        status: 'pending',
      })
      .$returningId();
    const calJob = await enqueueJob(db, {
      organizationId: orgId,
      queue: 'webhooks',
      jobType: 'cal.webhook',
      payload: { webhookEventId: calWh!.id, organizationId: orgId },
    });
    const claimedCal = await claimNextJob(db, ['webhooks']);
    expect(claimedCal?.id).toBe(calJob.id);
    await executeWorkerJob(claimedCal!, { db, logger }, handlers);
    await completeJob(db, claimedCal!.id);

    const calAppts = await db.select().from(appointments);
    expect(calAppts).toHaveLength(1);
    expect(calAppts[0]?.calUid).toBe('cal-uid-xyz-1');

    // 3. meta.webhook stores IG DM
    const [metaWh] = await db
      .insert(webhookEvents)
      .values({
        organizationId: orgId,
        platform: 'meta',
        eventType: 'messaging',
        signatureVerified: true,
        payload: {
          object: 'instagram',
          entry: [
            {
              messaging: [
                {
                  sender: { id: 'ig_sender_42' },
                  timestamp: 1767200000,
                  message: { mid: 'ig_mid_42', text: 'HydraFacial price?' },
                },
              ],
            },
          ],
        },
        status: 'pending',
      })
      .$returningId();
    const metaJob = await enqueueJob(db, {
      organizationId: orgId,
      queue: 'webhooks',
      jobType: 'meta.webhook',
      payload: { webhookEventId: metaWh!.id, organizationId: orgId },
    });
    const claimedMeta = await claimNextJob(db, ['webhooks']);
    expect(claimedMeta?.id).toBe(metaJob.id);
    await executeWorkerJob(claimedMeta!, { db, logger }, handlers);
    await completeJob(db, claimedMeta!.id);
    expect(await db.select().from(metaConversations)).toHaveLength(1);
    expect(await db.select().from(metaMessages)).toHaveLength(1);

    // 4. imap_email_sync imports replies via injectable fetcher & links to contact/outreach
    await db.insert(outreachEmails).values({
      organizationId: orgId,
      contactId: contactInsert!.id,
      userId,
      recipientEmail: 'meera@example.com',
      subject: 'Your skin consult',
      body: 'Hello!',
      status: 'sent',
    });
    await db.insert(organizationIntegrations).values([
      {
        organizationId: orgId,
        provider: 'smtp_imap',
        encryptedConfig: encryptSecret(
          JSON.stringify({
            smtpHost: 'smtp.example.com',
            smtpPort: 587,
            smtpUser: 'desk@auralaser.co.in',
            smtpPass: 'secret-smtp-pass',
            imapHost: 'imap.example.com',
            imapPort: 993,
            imapUser: 'desk@auralaser.co.in',
            imapPass: 'secret-imap-pass',
          }),
          encryptionKey,
        ),
        isEnabled: true,
      },
      {
        organizationId: orgId,
        provider: 'sarvam',
        encryptedConfig: encryptSecret(
          JSON.stringify({
            apiKey: 'sarvam-key-123',
            orgId: 'org_1',
            workspaceId: 'ws_1',
            appId: 'app_1',
            connectionId: 'conn_1',
            agentPhoneNumber: '+918065538555',
          }),
          encryptionKey,
        ),
        isEnabled: true,
      },
    ]);

    const imapJob = await enqueueJob(db, {
      organizationId: orgId,
      queue: 'default',
      jobType: 'imap_email_sync',
      payload: { organizationId: orgId },
    });
    const claimedImap = await claimNextJob(db, ['default']);
    expect(claimedImap?.id).toBe(imapJob.id);
    await executeWorkerJob(
      claimedImap!,
      {
        db,
        logger,
        encryptionKey,
        imapFetcher: async () => [
          {
            messageId: '<reply-meera-1@example.com>',
            fromEmail: 'meera@example.com',
            fromName: 'Meera Nair',
            subject: 'Re: Your skin consult',
            body: 'Tomorrow 4 PM works!',
            receivedAt: new Date(),
          },
        ],
      },
      handlers,
    );
    await completeJob(db, claimedImap!.id);
    const syncedReplies = await db.select().from(emailReplies);
    expect(syncedReplies).toHaveLength(1);
    expect(syncedReplies[0]?.contactId).toBe(contactInsert!.id);

    // 5. bulk_call_tick dispatches Sarvam call and records bulk_attempts
    const [camp] = await db
      .insert(bulkCampaigns)
      .values({
        organizationId: orgId,
        name: 'Active Sarvam Batch',
        enabled: true,
        status: 'running',
        maxAttempts: 2,
      })
      .$returningId();
    const [callableRow] = await db
      .insert(bulkContacts)
      .values({
        organizationId: orgId,
        campaignId: camp!.id,
        contactId: contactInsert!.id,
        name: 'Meera Nair',
        phoneE164: '+919876540001',
        phone10: '9876540001',
        status: 'pending',
      })
      .$returningId();

    const mockFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(JSON.stringify({ request_id: 'sarvam-req-99' }), { status: 200 }),
      );
    const bulkJob = await enqueueJob(db, {
      organizationId: orgId,
      queue: 'bulk_calling',
      jobType: 'bulk_call_tick',
      payload: { campaignId: camp!.id, organizationId: orgId },
    });
    const claimedBulk = await claimNextJob(db, ['bulk_calling']);
    expect(claimedBulk?.id).toBe(bulkJob.id);
    await executeWorkerJob(
      claimedBulk!,
      { db, logger, encryptionKey, fetchImpl: mockFetch },
      handlers,
    );
    await completeJob(db, claimedBulk!.id);

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [calledRow] = await db
      .select()
      .from(bulkContacts)
      .where(eq(bulkContacts.id, callableRow!.id));
    expect(calledRow?.status).toBe('calling');
    expect(calledRow?.lastRequestId).toBe('sarvam-req-99');
    expect(await db.select().from(bulkAttempts)).toHaveLength(1);

    // 6. appointment_reminder sends email reminder (since whatsappOptIn became false!)
    const mockSmtp = vi.fn().mockResolvedValue({
      ok: true,
      messageId: '<rem-1@aura.local>',
      accepted: ['meera@example.com'],
    });
    const remJob = await enqueueJob(db, {
      organizationId: orgId,
      queue: 'default',
      jobType: 'appointment_reminder',
      payload: { organizationId: orgId },
    });
    const claimedRem = await claimNextJob(db, ['default']);
    expect(claimedRem?.id).toBe(remJob.id);
    await executeWorkerJob(
      claimedRem!,
      { db, logger, encryptionKey, smtpSender: mockSmtp },
      handlers,
    );
    await completeJob(db, claimedRem!.id);
    expect(mockSmtp).toHaveBeenCalledTimes(1);
    const [remAppt] = await db.select().from(appointments);
    expect(remAppt?.reminderSentAt).toBeTruthy();

    // 7. retention_cleanup purges call recordings older than clinicSettings recordingRetentionDays
    await db.insert(clinicSettings).values({
      organizationId: orgId,
      clinicName: 'Aura Worker Test Clinic',
      consentConfig: { recordingRetentionDays: 30 },
    });
    const oldCallDate = new Date(Date.now() - 45 * 86_400_000);
    const [oldCall] = await db
      .insert(calls)
      .values({
        organizationId: orgId,
        provider: 'sarvam',
        toPhone: '+919876540001',
        status: 'completed',
        recordingUrl: 'https://cdn.example.com/rec-old.mp3',
        transcriptSummary: 'Old sensitive summary',
        startedAt: oldCallDate,
      })
      .$returningId();
    await enqueueJob(db, {
      queue: 'maintenance',
      jobType: 'retention_cleanup',
      payload: { sessionRetentionDays: 30 },
    });
    const retOutcome = await processNextJob(db, ['maintenance'], handlers, logger, encryptionKey);
    expect(retOutcome.status).toBe('completed');
    const [purgedCall] = await db.select().from(calls).where(eq(calls.id, oldCall!.id));
    expect(purgedCall?.recordingUrl).toBeNull();
    expect(purgedCall?.transcriptSummary).toBeNull();
    expect(purgedCall?.transcriptionStatus).toBe('purged');
  });
});
