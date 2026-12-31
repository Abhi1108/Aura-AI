import { pingDb, type DbPool } from '@aura/db';
import { BRAND, type ApiSuccessResponse } from '@aura/shared';
import type { FastifyInstance } from 'fastify';

export interface HealthRoutesOptions {
  pool: DbPool;
}

/** Registers liveness (/healthz) and database readiness (/readyz) endpoints. */
export async function registerHealthRoutes(
  app: FastifyInstance,
  options: HealthRoutesOptions,
): Promise<void> {
  app.get('/healthz', async () => {
    const payload: ApiSuccessResponse<{
      status: 'ok';
      service: string;
      uptimeSeconds: number;
    }> = {
      data: {
        status: 'ok',
        service: `${BRAND.appName} API`,
        uptimeSeconds: Math.round(process.uptime()),
      },
    };
    return payload;
  });

  app.get('/readyz', async (_request, reply) => {
    const dbReady = await pingDb(options.pool);
    if (!dbReady) {
      return reply.code(503).send({
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message: 'Database connection is not ready',
        },
      });
    }

    const payload: ApiSuccessResponse<{
      status: 'ready';
      database: 'connected';
    }> = {
      data: {
        status: 'ready',
        database: 'connected',
      },
    };
    return payload;
  });
}
