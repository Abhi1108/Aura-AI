import { executeAutomationStepGraph } from '@aura/ai';
import {
  aiResponseCache,
  and,
  automationRuns,
  automations,
  calls,
  clinicSettings,
  eq,
  inArray,
  lt,
  or,
  organizationIntegrations,
  userSessions,
  webhookEvents,
  type AuraDatabase,
  type WorkerJob,
} from '@aura/db';
import type { SmtpSender } from '@aura/shared/server';
import type { Logger } from 'pino';
import { syncOrgImapReplies, type ImapMessageFetcher } from './imap-sync';
import {
  dispatchAutomationStepAction,
  runAppointmentReminders,
  runBulkCallTick,
} from './outbound-dispatch';
import { processPersistedWebhookEvent } from './webhook-processor';
import { enqueueJob } from './worker-queue';

export interface WorkerJobContext {
  db: AuraDatabase;
  logger: Logger;
  encryptionKey?: string;
  fetchImpl?: typeof fetch;
  smtpSender?: SmtpSender;
  imapFetcher?: ImapMessageFetcher;
}

export type JobHandler = (job: WorkerJob, ctx: WorkerJobContext) => Promise<void>;
export type JobHandlerRegistry = Map<string, JobHandler>;

const DEFAULT_SESSION_RETENTION_DAYS = 30;
const DEFAULT_RECORDING_RETENTION_DAYS = 180;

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
 * Processes or retries persisted inbound webhook events (`webhook_events`),
 * persisting domain messages/bookings idempotently or dead-lettering after retries.
 */
export async function handleWebhookEventJob(job: WorkerJob, ctx: WorkerJobContext): Promise<void> {
  const webhookEventId = readPositiveNumber(job.payload.webhookEventId);
  if (!webhookEventId) {
    throw new Error('webhook job payload requires a valid webhookEventId');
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
    ctx.logger.warn({ jobId: job.id, webhookEventId }, 'Webhook event not found; skipping');
    return;
  }

  await processPersistedWebhookEvent(ctx.db, event, ctx.logger);
}

/**
 * Executes the current step of an `automation_runs` instance via LangGraph, dispatches
 * live channel actions when configured, and enqueues the next step when present.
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

  const runContext = {
    ...(run.context ?? {}),
    entityType: run.entityType ?? null,
    entityId: run.entityId ?? null,
    automationName: automation.name,
  };

  const graphOutcome = await executeAutomationStepGraph({
    db: ctx.db,
    organizationId: run.organizationId,
    automationId: automation.id,
    automationRunId: run.id,
    stepIndex: currentStepIndex,
    step: stepRecord,
    context: runContext,
  });

  const dispatchOutcome = await dispatchAutomationStepAction(ctx.db, {
    organizationId: run.organizationId,
    entityType: run.entityType ?? null,
    entityId: run.entityId ?? null,
    actionType: graphOutcome.actionType,
    step: stepRecord,
    context: runContext,
    aiGeneratedText: graphOutcome.aiGeneratedText,
    deps: {
      encryptionKey: ctx.encryptionKey,
      fetchImpl: ctx.fetchImpl,
      smtpSender: ctx.smtpSender,
      logger: ctx.logger,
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
      delivery: dispatchOutcome,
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
 * Syncs IMAP email replies for an organization (or all enabled IMAP integrations)
 * and advances `email_reply_state.last_polled_at`.
 */
export async function handleImapEmailSync(job: WorkerJob, ctx: WorkerJobContext): Promise<void> {
  const payloadOrgId = readPositiveNumber(job.payload.organizationId);
  const orgId = payloadOrgId ?? job.organizationId;

  if (orgId) {
    await syncOrgImapReplies(ctx.db, orgId, {
      encryptionKey: ctx.encryptionKey,
      fetcher: ctx.imapFetcher,
      logger: ctx.logger,
    });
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

  const uniqueOrgIds = Array.from(new Set(integrations.map((row) => row.organizationId)));
  for (const id of uniqueOrgIds) {
    await syncOrgImapReplies(ctx.db, id, {
      encryptionKey: ctx.encryptionKey,
      fetcher: ctx.imapFetcher,
      logger: ctx.logger,
    });
  }
}

/** Advances active bulk-calling campaigns with Sarvam AI dispatch and DND enforcement. */
export async function handleBulkCallTick(job: WorkerJob, ctx: WorkerJobContext): Promise<void> {
  await runBulkCallTick(ctx.db, job, {
    encryptionKey: ctx.encryptionKey,
    fetchImpl: ctx.fetchImpl,
    smtpSender: ctx.smtpSender,
    logger: ctx.logger,
  });
}

/** Sends scheduled appointment reminders within the 24-hour window. */
export async function handleAppointmentReminder(
  job: WorkerJob,
  ctx: WorkerJobContext,
): Promise<void> {
  const orgId = readPositiveNumber(job.payload.organizationId) ?? job.organizationId ?? null;
  const result = await runAppointmentReminders(ctx.db, orgId, {
    encryptionKey: ctx.encryptionKey,
    fetchImpl: ctx.fetchImpl,
    smtpSender: ctx.smtpSender,
    logger: ctx.logger,
  });
  ctx.logger.info({ jobId: job.id, ...result }, 'Appointment reminder sweep completed');
}

/**
 * Purges expired `ai_response_cache`, expired/old-revoked `user_sessions`, and
 * expired call recordings/transcripts according to organization retention settings.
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

  const defaultRecordingDays =
    readPositiveNumber(job.payload.recordingRetentionDays) ?? DEFAULT_RECORDING_RETENTION_DAYS;

  const settingsRows = await ctx.db
    .select({
      organizationId: clinicSettings.organizationId,
      consentConfig: clinicSettings.consentConfig,
    })
    .from(clinicSettings);

  for (const row of settingsRows) {
    const rawDays = (row.consentConfig as Record<string, unknown> | null)?.recordingRetentionDays;
    const orgDays = readPositiveNumber(rawDays) ?? defaultRecordingDays;
    const cutoff = new Date(now.getTime() - orgDays * 86_400_000);
    await ctx.db
      .update(calls)
      .set({
        recordingUrl: null,
        transcript: null,
        transcriptSummary: null,
        transcriptionStatus: 'purged',
      })
      .where(and(eq(calls.organizationId, row.organizationId), lt(calls.startedAt, cutoff)));
  }

  ctx.logger.info({ jobId: job.id, retentionDays }, 'Retention cleanup completed');
}

/** Creates the default pluggable registry of worker job handlers. */
export function createDefaultJobHandlers(): JobHandlerRegistry {
  const registry: JobHandlerRegistry = new Map();
  registry.set('webhook_retry', handleWebhookEventJob);
  registry.set('whatsapp.webhook', handleWebhookEventJob);
  registry.set('meta.webhook', handleWebhookEventJob);
  registry.set('cal.webhook', handleWebhookEventJob);
  registry.set('automation_step', handleAutomationStep);
  registry.set('imap_email_sync', handleImapEmailSync);
  registry.set('bulk_call_tick', handleBulkCallTick);
  registry.set('appointment_reminder', handleAppointmentReminder);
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
