import { pathToFileURL } from 'node:url';
import { closeDbPool, createDbConnection, type AuraDatabase } from '@aura/db';
import type { Logger } from 'pino';
import { loadWorkerEnv, parseWorkerQueues, type WorkerEnv } from './config/env';
import {
  createDefaultJobHandlers,
  executeWorkerJob,
  type JobHandlerRegistry,
} from './jobs/handlers';
import { claimNextJob, completeJob, enqueueJob, failJob } from './jobs/worker-queue';
import { createWorkerLogger } from './lib/logger';

export interface ProcessJobOutcome {
  claimed: boolean;
  jobId?: number;
  jobType?: string;
  status?: 'completed' | 'pending' | 'failed';
}

/**
 * Claims and executes at most one due job from the configured queues, completing
 * or rescheduling it with exponential backoff on error.
 */
export async function processNextJob(
  db: AuraDatabase,
  queues: string[],
  handlers: JobHandlerRegistry,
  logger: Logger,
  encryptionKey?: string,
): Promise<ProcessJobOutcome> {
  const job = await claimNextJob(db, queues);
  if (!job) {
    return { claimed: false };
  }

  try {
    await executeWorkerJob(job, { db, logger, encryptionKey }, handlers);
    await completeJob(db, job.id);
    logger.info({ jobId: job.id, jobType: job.jobType, queue: job.queue }, 'Worker job completed');
    return { claimed: true, jobId: job.id, jobType: job.jobType, status: 'completed' };
  } catch (err) {
    const failed = await failJob(db, job, err);
    logger.error(
      {
        jobId: job.id,
        jobType: job.jobType,
        attempts: failed.attempts,
        nextStatus: failed.status,
        nextRunAt: failed.nextRunAt?.toISOString() ?? null,
        err,
      },
      'Worker job execution failed',
    );
    return { claimed: true, jobId: job.id, jobType: job.jobType, status: failed.status };
  }
}

export interface WorkerLoopController {
  start: () => void;
  stop: (signal?: string) => Promise<void>;
}

/** Creates a controllable worker poll loop with graceful shutdown and retention ticks. */
export function createWorkerRunner(options: {
  db: AuraDatabase;
  env: WorkerEnv;
  logger: Logger;
  handlers?: JobHandlerRegistry;
  onShutdown?: () => Promise<void>;
}): WorkerLoopController {
  const { db, env, logger } = options;
  const queues = parseWorkerQueues(env.WORKER_QUEUES);
  const handlers = options.handlers ?? createDefaultJobHandlers();

  let running = false;
  let stopping = false;
  let timer: NodeJS.Timeout | null = null;
  let lastRetentionEnqueuedAt = 0;
  let lastImapEnqueuedAt = 0;
  let lastReminderEnqueuedAt = 0;
  const inFlight = new Set<Promise<void>>();
  let stopPromise: Promise<void> | null = null;

  async function maybeEnqueuePeriodicJobs(): Promise<void> {
    const now = Date.now();
    const maintenanceQueue = queues.includes('maintenance')
      ? 'maintenance'
      : (queues[0] ?? 'default');
    const defaultQueue = queues.includes('default') ? 'default' : (queues[0] ?? 'default');

    if (now - lastRetentionEnqueuedAt >= env.RETENTION_INTERVAL_MS) {
      lastRetentionEnqueuedAt = now;
      await enqueueJob(db, {
        queue: maintenanceQueue,
        jobType: 'retention_cleanup',
        payload: { sessionRetentionDays: 30, recordingRetentionDays: 180 },
      }).catch((err) => logger.warn({ err }, 'Failed to enqueue scheduled retention_cleanup job'));
    }

    if (now - lastImapEnqueuedAt >= env.IMAP_SYNC_INTERVAL_MS) {
      lastImapEnqueuedAt = now;
      await enqueueJob(db, {
        queue: defaultQueue,
        jobType: 'imap_email_sync',
        payload: {},
      }).catch((err) => logger.warn({ err }, 'Failed to enqueue scheduled imap_email_sync job'));
    }

    if (now - lastReminderEnqueuedAt >= env.REMINDER_INTERVAL_MS) {
      lastReminderEnqueuedAt = now;
      await enqueueJob(db, {
        queue: defaultQueue,
        jobType: 'appointment_reminder',
        payload: {},
      }).catch((err) =>
        logger.warn({ err }, 'Failed to enqueue scheduled appointment_reminder job'),
      );
    }
  }

  async function tick(): Promise<void> {
    if (!running || stopping) return;

    await maybeEnqueuePeriodicJobs();

    const slots = Math.max(1, env.WORKER_CONCURRENCY - inFlight.size);
    const batch: Promise<void>[] = [];

    for (let i = 0; i < slots; i += 1) {
      const task = processNextJob(db, queues, handlers, logger, env.ENCRYPTION_KEY)
        .then(() => undefined)
        .catch((err) => {
          logger.error({ err }, 'Unexpected error in worker poll slot');
        })
        .finally(() => {
          inFlight.delete(task);
        });
      inFlight.add(task);
      batch.push(task);
    }

    await Promise.all(batch);

    if (running && !stopping) {
      timer = setTimeout(() => {
        void tick();
      }, env.WORKER_POLL_INTERVAL_MS);
      timer.unref();
    }
  }

  return {
    start() {
      if (running) return;
      running = true;
      stopping = false;
      logger.info(
        {
          queues,
          pollIntervalMs: env.WORKER_POLL_INTERVAL_MS,
          concurrency: env.WORKER_CONCURRENCY,
        },
        'Aura background worker started',
      );
      void tick();
    },

    async stop(signal?: string) {
      if (stopPromise) return stopPromise;
      stopPromise = (async () => {
        stopping = true;
        running = false;
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        logger.info({ signal, inFlightCount: inFlight.size }, 'Stopping Aura background worker');
        if (inFlight.size > 0) {
          await Promise.allSettled(Array.from(inFlight));
        }
        if (options.onShutdown) {
          await options.onShutdown();
        }
        logger.info('Aura background worker stopped cleanly');
      })();
      return stopPromise;
    },
  };
}

async function main(): Promise<void> {
  const env = loadWorkerEnv();
  const logger = createWorkerLogger(env);
  const { db, pool } = createDbConnection(env.DATABASE_URL);

  const runner = createWorkerRunner({
    db,
    env,
    logger,
    onShutdown: async () => {
      await closeDbPool(pool);
    },
  });

  const handleSignal = (signal: string) => {
    void runner.stop(signal).then(
      () => process.exit(0),
      (err) => {
        logger.error({ err }, 'Error during worker shutdown');
        process.exit(1);
      },
    );
  };

  process.on('SIGINT', () => handleSignal('SIGINT'));
  process.on('SIGTERM', () => handleSignal('SIGTERM'));

  runner.start();
}

const isDirectEntrypoint =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectEntrypoint) {
  void main();
}
