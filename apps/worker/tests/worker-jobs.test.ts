import path from 'node:path';
import {
  aiResponseCache,
  automationRuns,
  automations,
  bulkCampaigns,
  bulkContacts,
  closeDbPool,
  contactConsents,
  createDbConnection,
  emailReplyState,
  eq,
  organizations,
  runMigrations,
  userSessions,
  users,
  webhookEvents,
  workerJobs,
  type AuraDatabase,
  type DbPool,
} from '@aura/db';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDefaultJobHandlers, registerJobHandler } from '../src/jobs/handlers';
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
      'email_reply_state',
      'bulk_contacts',
      'bulk_campaigns',
      'contact_consents',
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
});
