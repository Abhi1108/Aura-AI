import { executeAutomationStepGraph } from '@aura/ai';
import {
  aiResponseCache,
  and,
  asc,
  automationRuns,
  automations,
  bulkCampaigns,
  bulkContacts,
  contactConsents,
  emailReplyState,
  eq,
  inArray,
  isNull,
  lt,
  lte,
  or,
  organizationIntegrations,
  userSessions,
  webhookEvents,
  type AuraDatabase,
  type WorkerJob,
} from '@aura/db';
import type { Logger } from 'pino';
import { enqueueJob } from './worker-queue';

export interface WorkerJobContext {
  db: AuraDatabase;
  logger: Logger;
}

export type JobHandler = (job: WorkerJob, ctx: WorkerJobContext) => Promise<void>;
export type JobHandlerRegistry = Map<string, JobHandler>;

const MAX_WEBHOOK_ATTEMPTS = 5;
const DEFAULT_SESSION_RETENTION_DAYS = 30;

function readPositiveNumber(value: unknown): number | null {
  const num = typeof value === 'number' ? value : Number(value);
  return Number.isInteger(num) && num > 0 ? num : null;
}

function readStepDelayMs(step: Record<string, unknown> | undefined): number {
  if (!step) return 0;
  const delaySeconds = readPositiveNumber(step.delaySeconds);
  if (delaySeconds) return delaySeconds * 1000;
  const delayMinutes = readPositiveNumber(step.delayMinutes);
  if (delayMinutes) return delayMinutes * 60_000;
  return 0;
}

/**
 * Retries persisted inbound webhook events (`webhook_events`) with dead-lettering
 * after maximum retry attempts.
 */
export async function handleWebhookRetry(job: WorkerJob, ctx: WorkerJobContext): Promise<void> {
  const webhookEventId = readPositiveNumber(job.payload.webhookEventId);
  if (!webhookEventId) {
    throw new Error('webhook_retry payload requires a valid webhookEventId');
  }

  const filters = [eq(webhookEvents.id, webhookEventId)];
  if (job.organizationId) {
    filters.push(eq(webhookEvents.organizationId, job.organizationId));
  }

  const [event] = await ctx.db
    .select()
    .from(webhookEvents)
    .where(and(...filters))
    .limit(1);

  if (!event) {
    ctx.logger.warn({ jobId: job.id, webhookEventId }, 'Webhook event not found; skipping retry');
    return;
  }

  if (event.status === 'processed' || event.status === 'dead_letter') {
    return;
  }

  if (event.attempts >= MAX_WEBHOOK_ATTEMPTS) {
    await ctx.db
      .update(webhookEvents)
      .set({
        status: 'dead_letter',
        lastError: event.lastError ?? 'Maximum webhook retry attempts exceeded',
      })
      .where(eq(webhookEvents.id, event.id));
    return;
  }

  if (!event.signatureVerified) {
    await ctx.db
      .update(webhookEvents)
      .set({
        status: 'dead_letter',
        attempts: event.attempts + 1,
        lastError: 'Webhook signature not verified',
      })
      .where(eq(webhookEvents.id, event.id));
    return;
  }

  await ctx.db
    .update(webhookEvents)
    .set({
      status: 'processed',
      attempts: event.attempts + 1,
      processedAt: new Date(),
      lastError: null,
    })
    .where(eq(webhookEvents.id, event.id));

  ctx.logger.info(
    { jobId: job.id, webhookEventId: event.id, platform: event.platform },
    'Webhook event processed on retry',
  );
}

/**
 * Executes the current step of an `automation_runs` instance and enqueues the next
 * `automation_step` job when additional steps remain.
 */
export async function handleAutomationStep(job: WorkerJob, ctx: WorkerJobContext): Promise<void> {
  const automationRunId = readPositiveNumber(job.payload.automationRunId);
  if (!automationRunId) {
    throw new Error('automation_step payload requires a valid automationRunId');
  }

  const runFilters = [eq(automationRuns.id, automationRunId)];
  if (job.organizationId) {
    runFilters.push(eq(automationRuns.organizationId, job.organizationId));
  }

  const [run] = await ctx.db
    .select()
    .from(automationRuns)
    .where(and(...runFilters))
    .limit(1);

  if (!run || run.status !== 'running') {
    return;
  }

  const [automation] = await ctx.db
    .select()
    .from(automations)
    .where(
      and(
        eq(automations.id, run.automationId),
        eq(automations.organizationId, run.organizationId),
      ),
    )
    .limit(1);

  if (!automation) {
    await ctx.db
      .update(automationRuns)
      .set({ status: 'failed' })
      .where(eq(automationRuns.id, run.id));
    return;
  }

  const steps = Array.isArray(automation.steps) ? automation.steps : [];
  const requestedStep = readPositiveNumber(job.payload.stepIndex);
  const currentStepIndex = requestedStep !== null ? requestedStep : run.stepIndex;
  const existingLog = Array.isArray(run.log) ? run.log : [];
  const now = new Date();

  if (currentStepIndex >= steps.length) {
    await ctx.db
      .update(automationRuns)
      .set({
        status: 'completed',
        log: [
          ...existingLog,
          { event: 'completed', stepIndex: currentStepIndex, at: now.toISOString() },
        ],
      })
      .where(eq(automationRuns.id, run.id));
    return;
  }

  const stepValue = steps[currentStepIndex];
  const stepRecord =
    typeof stepValue === 'object' && stepValue !== null
      ? (stepValue as Record<string, unknown>)
      : { raw: stepValue };

  const graphOutcome = await executeAutomationStepGraph({
    db: ctx.db,
    organizationId: run.organizationId,
    automationId: automation.id,
    automationRunId: run.id,
    stepIndex: currentStepIndex,
    step: stepRecord,
    context: {
      ...(run.context ?? {}),
      entityType: run.entityType ?? null,
      entityId: run.entityId ?? null,
      automationName: automation.name,
    },
  });

  const updatedLog = [
    ...existingLog,
    {
      event: 'step_executed',
      stepIndex: currentStepIndex,
      step: stepRecord,
      workflow: graphOutcome.metadata,
      actionType: graphOutcome.actionType,
      summary: graphOutcome.summary,
      aiGeneratedText: graphOutcome.aiGeneratedText,
      tokensUsed: graphOutcome.tokensUsed,
      at: now.toISOString(),
    },
  ];

  const nextStepIndex = currentStepIndex + 1;
  if (nextStepIndex < steps.length) {
    const nextStepRaw = steps[nextStepIndex];
    const nextStep =
      typeof nextStepRaw === 'object' && nextStepRaw !== null
        ? (nextStepRaw as Record<string, unknown>)
        : undefined;
    const delayMs = readStepDelayMs(nextStep);
    const nextRunAt = new Date(now.getTime() + delayMs);

    await ctx.db
      .update(automationRuns)
      .set({
        stepIndex: nextStepIndex,
        runAfter: nextRunAt,
        log: updatedLog,
      })
      .where(eq(automationRuns.id, run.id));

    await enqueueJob(ctx.db, {
      organizationId: run.organizationId,
      queue: job.queue,
      jobType: 'automation_step',
      payload: {
        automationRunId: run.id,
        automationId: automation.id,
        organizationId: run.organizationId,
        stepIndex: nextStepIndex,
      },
      runAt: nextRunAt,
    });
    return;
  }

  await ctx.db
    .update(automationRuns)
    .set({
      stepIndex: nextStepIndex,
      status: 'completed',
      log: [...updatedLog, { event: 'completed', at: now.toISOString() }],
    })
    .where(eq(automationRuns.id, run.id));
}

/**
 * Polls IMAP reply cursor state for an organization (or all enabled IMAP integrations)
 * and updates `email_reply_state.last_polled_at`.
 */
export async function handleImapEmailSync(job: WorkerJob, ctx: WorkerJobContext): Promise<void> {
  const payloadOrgId = readPositiveNumber(job.payload.organizationId);
  const orgId = payloadOrgId ?? job.organizationId;
  const now = new Date();

  if (orgId) {
    const [integration] = await ctx.db
      .select({ id: organizationIntegrations.id })
      .from(organizationIntegrations)
      .where(
        and(
          eq(organizationIntegrations.organizationId, orgId),
          inArray(organizationIntegrations.provider, ['imap', 'smtp_imap']),
          eq(organizationIntegrations.isEnabled, true),
        ),
      )
      .limit(1);

    await ctx.db
      .insert(emailReplyState)
      .values({ organizationId: orgId, lastPolledAt: now })
      .onDuplicateKeyUpdate({ set: { lastPolledAt: now } });

    ctx.logger.info(
      { jobId: job.id, organizationId: orgId, configured: Boolean(integration) },
      'IMAP email sync cursor updated',
    );
    return;
  }

  const integrations = await ctx.db
    .select({ organizationId: organizationIntegrations.organizationId })
    .from(organizationIntegrations)
    .where(
      and(
        inArray(organizationIntegrations.provider, ['imap', 'smtp_imap']),
        eq(organizationIntegrations.isEnabled, true),
      ),
    );

  for (const row of integrations) {
    await ctx.db
      .insert(emailReplyState)
      .values({ organizationId: row.organizationId, lastPolledAt: now })
      .onDuplicateKeyUpdate({ set: { lastPolledAt: now } });
  }
}

/**
 * Advances active bulk-calling campaigns by checking voice consent/DND for due contacts
 * and marking completed campaigns when no pending contacts remain.
 */
export async function handleBulkCallTick(job: WorkerJob, ctx: WorkerJobContext): Promise<void> {
  const campaignId = readPositiveNumber(job.payload.campaignId);
  const orgId = readPositiveNumber(job.payload.organizationId) ?? job.organizationId;

  const filters = [
    eq(bulkCampaigns.enabled, true),
    inArray(bulkCampaigns.status, ['running', 'active', 'queued']),
  ];
  if (campaignId) filters.push(eq(bulkCampaigns.id, campaignId));
  if (orgId) filters.push(eq(bulkCampaigns.organizationId, orgId));

  const activeCampaigns = await ctx.db
    .select()
    .from(bulkCampaigns)
    .where(and(...filters))
    .orderBy(asc(bulkCampaigns.id))
    .limit(10);

  const now = new Date();
  for (const campaign of activeCampaigns) {
    const dueContacts = await ctx.db
      .select()
      .from(bulkContacts)
      .where(
        and(
          eq(bulkContacts.campaignId, campaign.id),
          eq(bulkContacts.organizationId, campaign.organizationId),
          eq(bulkContacts.status, 'pending'),
          or(isNull(bulkContacts.nextAttemptAt), lte(bulkContacts.nextAttemptAt, now)),
        ),
      )
      .orderBy(asc(bulkContacts.id))
      .limit(5);

    if (dueContacts.length === 0) {
      const [remainingPending] = await ctx.db
        .select({ id: bulkContacts.id })
        .from(bulkContacts)
        .where(
          and(
            eq(bulkContacts.campaignId, campaign.id),
            eq(bulkContacts.organizationId, campaign.organizationId),
            eq(bulkContacts.status, 'pending'),
          ),
        )
        .limit(1);

      if (!remainingPending) {
        await ctx.db
          .update(bulkCampaigns)
          .set({ status: 'completed', finishedAt: now })
          .where(eq(bulkCampaigns.id, campaign.id));
      }
      continue;
    }

    for (const contact of dueContacts) {
      const consentFilters = [];
      if (contact.phoneE164) {
        consentFilters.push(eq(contactConsents.phoneE164, contact.phoneE164));
      }
      if (contact.email) {
        consentFilters.push(eq(contactConsents.email, contact.email.trim().toLowerCase()));
      }

      let blockedByConsent = false;
      if (consentFilters.length > 0) {
        const identifierFilter =
          consentFilters.length === 1 ? consentFilters[0]! : or(...consentFilters)!;
        const consents = await ctx.db
          .select({ dnd: contactConsents.dnd, voiceOptIn: contactConsents.voiceOptIn })
          .from(contactConsents)
          .where(and(eq(contactConsents.organizationId, campaign.organizationId), identifierFilter));

        blockedByConsent = consents.some((c) => c.dnd || !c.voiceOptIn);
      }

      if (blockedByConsent) {
        await ctx.db
          .update(bulkContacts)
          .set({ status: 'skipped_dnd', lastAttemptAt: now })
          .where(eq(bulkContacts.id, contact.id));
        continue;
      }

      const nextAttempts = contact.attempts + 1;
      const exhausted = nextAttempts >= campaign.maxAttempts;
      await ctx.db
        .update(bulkContacts)
        .set({
          attempts: nextAttempts,
          lastAttemptAt: now,
          status: exhausted ? 'queued_exhausted' : 'pending',
          nextAttemptAt: exhausted
            ? null
            : new Date(now.getTime() + campaign.retryDelayMin * 60_000),
        })
        .where(eq(bulkContacts.id, contact.id));
    }
  }
}

/**
 * Removes expired `ai_response_cache` rows and expired/old-revoked `user_sessions` rows.
 */
export async function handleRetentionCleanup(job: WorkerJob, ctx: WorkerJobContext): Promise<void> {
  const now = new Date();
  const retentionDays =
    readPositiveNumber(job.payload.sessionRetentionDays) ?? DEFAULT_SESSION_RETENTION_DAYS;
  const revokedCutoff = new Date(now.getTime() - retentionDays * 86_400_000);

  await ctx.db.delete(aiResponseCache).where(lt(aiResponseCache.expiresAt, now));

  await ctx.db
    .delete(userSessions)
    .where(or(lt(userSessions.expiresAt, now), lt(userSessions.revokedAt, revokedCutoff)));

  ctx.logger.info({ jobId: job.id, retentionDays }, 'Retention cleanup completed');
}

/** Creates the default pluggable registry of worker job handlers. */
export function createDefaultJobHandlers(): JobHandlerRegistry {
  const registry: JobHandlerRegistry = new Map();
  registry.set('webhook_retry', handleWebhookRetry);
  registry.set('automation_step', handleAutomationStep);
  registry.set('imap_email_sync', handleImapEmailSync);
  registry.set('bulk_call_tick', handleBulkCallTick);
  registry.set('retention_cleanup', handleRetentionCleanup);
  return registry;
}

/** Registers or overrides a handler for a specific job type. */
export function registerJobHandler(
  registry: JobHandlerRegistry,
  jobType: string,
  handler: JobHandler,
): void {
  registry.set(jobType, handler);
}

/** Dispatches a claimed `WorkerJob` to its registered handler. */
export async function executeWorkerJob(
  job: WorkerJob,
  ctx: WorkerJobContext,
  registry: JobHandlerRegistry,
): Promise<void> {
  const handler = registry.get(job.jobType);
  if (!handler) {
    throw new Error(`No handler registered for jobType "${job.jobType}"`);
  }
  await handler(job, ctx);
}
