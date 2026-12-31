import {
  and,
  asc,
  eq,
  inArray,
  lte,
  workerJobs,
  type AuraDatabase,
  type WorkerJob,
} from '@aura/db';

export interface EnqueueJobInput {
  organizationId?: number | null;
  queue?: string;
  jobType: string;
  payload: Record<string, unknown>;
  maxAttempts?: number;
  runAt?: Date;
}

export interface FailJobResult {
  status: 'pending' | 'failed';
  attempts: number;
  nextRunAt: Date | null;
  errorMessage: string;
}

const MAX_ERROR_LENGTH = 2000;
const BASE_RETRY_SECONDS = 10;
const MAX_RETRY_SECONDS = 3600;

function formatErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return raw.slice(0, MAX_ERROR_LENGTH);
}

/** Computes exponential backoff in milliseconds for a given attempt number. */
export function computeRetryBackoffMs(attempts: number): number {
  const exponent = Math.max(0, attempts - 1);
  const seconds = Math.min(MAX_RETRY_SECONDS, BASE_RETRY_SECONDS * Math.pow(2, exponent));
  return seconds * 1000;
}

function floorToSecond(date: Date): Date {
  return new Date(Math.floor(date.getTime() / 1000) * 1000);
}

/** Inserts a new background job into `worker_jobs`. */
export async function enqueueJob(
  db: AuraDatabase,
  input: EnqueueJobInput,
): Promise<WorkerJob> {
  const runAt = floorToSecond(input.runAt ?? new Date());
  const [inserted] = await db
    .insert(workerJobs)
    .values({
      organizationId: input.organizationId ?? null,
      queue: input.queue ?? 'default',
      jobType: input.jobType,
      payload: input.payload,
      status: 'pending',
      attempts: 0,
      maxAttempts: input.maxAttempts ?? 3,
      runAt,
    })
    .$returningId();

  const [created] = await db
    .select()
    .from(workerJobs)
    .where(eq(workerJobs.id, inserted!.id))
    .limit(1);

  return created!;
}

/**
 * Atomically claims the next due pending job from `worker_jobs` using
 * MySQL 8.0 `FOR UPDATE SKIP LOCKED` inside a transaction.
 */
export async function claimNextJob(
  db: AuraDatabase,
  queues: string[],
): Promise<WorkerJob | null> {
  if (queues.length === 0) {
    return null;
  }

  return db.transaction(async (tx) => {
    const now = new Date();
    const [job] = await tx
      .select()
      .from(workerJobs)
      .where(
        and(
          inArray(workerJobs.queue, queues),
          eq(workerJobs.status, 'pending'),
          lte(workerJobs.runAt, now),
        ),
      )
      .orderBy(asc(workerJobs.runAt), asc(workerJobs.id))
      .limit(1)
      .for('update', { skipLocked: true });

    if (!job) {
      return null;
    }

    const nextAttempts = job.attempts + 1;
    await tx
      .update(workerJobs)
      .set({
        status: 'processing',
        attempts: nextAttempts,
        lockedAt: now,
      })
      .where(eq(workerJobs.id, job.id));

    return {
      ...job,
      status: 'processing',
      attempts: nextAttempts,
      lockedAt: now,
    };
  });
}

/** Marks a claimed job as completed and clears any lock/error state. */
export async function completeJob(db: AuraDatabase, jobId: number): Promise<void> {
  await db
    .update(workerJobs)
    .set({
      status: 'completed',
      completedAt: new Date(),
      lockedAt: null,
      lastError: null,
    })
    .where(eq(workerJobs.id, jobId));
}

/**
 * Handles a job execution failure: reschedules with exponential backoff if attempts
 * remain below `maxAttempts`, or marks the job permanently `failed`.
 */
export async function failJob(
  db: AuraDatabase,
  job: WorkerJob,
  error: unknown,
): Promise<FailJobResult> {
  const attempts = Math.max(1, job.attempts);
  const errorMessage = formatErrorMessage(error);

  if (attempts < job.maxAttempts) {
    const nextRunAt = new Date(Date.now() + computeRetryBackoffMs(attempts));
    await db
      .update(workerJobs)
      .set({
        status: 'pending',
        attempts,
        runAt: nextRunAt,
        lockedAt: null,
        lastError: errorMessage,
      })
      .where(eq(workerJobs.id, job.id));

    return {
      status: 'pending',
      attempts,
      nextRunAt,
      errorMessage,
    };
  }

  await db
    .update(workerJobs)
    .set({
      status: 'failed',
      attempts,
      lockedAt: null,
      lastError: errorMessage,
    })
    .where(eq(workerJobs.id, job.id));

  return {
    status: 'failed',
    attempts,
    nextRunAt: null,
    errorMessage,
  };
}
