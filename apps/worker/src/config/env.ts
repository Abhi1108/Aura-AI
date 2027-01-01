import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

const WorkerEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: z.string().url().startsWith('mysql://'),
  WORKER_POLL_INTERVAL_MS: z.coerce.number().int().min(100).max(60_000).default(2000),
  WORKER_QUEUES: z
    .string()
    .min(1)
    .default('default,automations,webhooks,bulk_calling,maintenance'),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(20).default(2),
  RETENTION_INTERVAL_MS: z.coerce.number().int().min(10_000).max(86_400_000).default(300_000),
  IMAP_SYNC_INTERVAL_MS: z.coerce.number().int().min(10_000).max(3_600_000).default(120_000),
  REMINDER_INTERVAL_MS: z.coerce.number().int().min(10_000).max(3_600_000).default(300_000),
  ENCRYPTION_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, 'Must be a 64-char hex AES-256 key')
    .optional(),
});

export type WorkerEnv = z.infer<typeof WorkerEnvSchema>;

/** Parses comma-separated worker queue names into a deduplicated string array. */
export function parseWorkerQueues(rawQueues: string): string[] {
  return Array.from(
    new Set(
      rawQueues
        .split(',')
        .map((q) => q.trim())
        .filter(Boolean),
    ),
  );
}

/** Loads and validates worker environment variables; throws immediately if invalid. */
export function loadWorkerEnv(rawEnv: NodeJS.ProcessEnv = process.env): WorkerEnv {
  if (rawEnv === process.env) {
    dotenv.config({ path: path.resolve(process.cwd(), '../../.env.v2') });
    dotenv.config({ path: path.resolve(process.cwd(), '.env.v2') });
    dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });
    dotenv.config({ path: path.resolve(process.cwd(), '.env') });
  }

  const parsed = WorkerEnvSchema.safeParse(rawEnv);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid worker environment configuration: ${details}`);
  }

  return parsed.data;
}
