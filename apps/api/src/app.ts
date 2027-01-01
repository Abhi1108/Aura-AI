import crypto from 'node:crypto';
import { closeDbPool, createDbConnection, type AuraDatabase, type DbPool } from '@aura/db';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import Fastify, { type FastifyInstance } from 'fastify';
import type { AppEnv } from './config/env';
import type { AiProviderExecutor } from '@aura/ai';
import { buildLoggerOptions } from './lib/logger';
import { registerAdminRoutes } from './modules/admin/router';
import { registerAuthRoutes } from './modules/auth/router';
import { registerAutomationRoutes } from './modules/automation/router';
import { registerBulkCallingRoutes } from './modules/bulk-calling/router';
import { registerClinicRoutes } from './modules/clinic/router';
import { registerConsentRoutes } from './modules/consent/router';
import { registerContactsRoutes } from './modules/contacts/router';
import { registerCrmRoutes } from './modules/crm/router';
import { registerDialerRoutes } from './modules/dialer/router';
import { registerInboxRoutes } from './modules/inbox/router';
import { registerVisibilityRoutes } from './modules/visibility/router';
import { registerWebhookRoutes } from './modules/webhooks/router';
import { registerErrorHandlers } from './plugins/error-handler';
import { registerHealthRoutes } from './routes/health';

declare module 'fastify' {
  interface FastifyInstance {
    db: AuraDatabase;
    dbPool: DbPool;
    env: AppEnv;
  }
}

export interface BuildAppOptions {
  env: AppEnv;
  dbConnection?: { db: AuraDatabase; pool: DbPool };
  aiCallProvider?: AiProviderExecutor;
  sarvamFetch?: typeof fetch;
}

/** Builds and configures the Fastify API application instance without binding a port. */
export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const { env } = options;
  const app = Fastify({
    trustProxy: true,
    logger: buildLoggerOptions(env),
    requestIdHeader: 'x-request-id',
    genReqId: (req) => {
      const incoming = req.headers['x-request-id'];
      return typeof incoming === 'string' && incoming.trim()
        ? incoming.trim()
        : crypto.randomUUID();
    },
  });

  const dbConnection = options.dbConnection ?? createDbConnection(env.DATABASE_URL);
  app.decorate('env', env);
  app.decorate('db', dbConnection.db);
  app.decorate('dbPool', dbConnection.pool);

  const allowedOrigins = env.CORS_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  const useHttpsHeaders = env.NODE_ENV === 'production' && env.COOKIE_SECURE !== 'false';

  await app.register(helmet, {
    crossOriginOpenerPolicy: useHttpsHeaders,
    originAgentCluster: useHttpsHeaders,
    contentSecurityPolicy:
      env.NODE_ENV === 'production'
        ? {
            directives: {
              ...(useHttpsHeaders ? {} : { upgradeInsecureRequests: null }),
            },
          }
        : false,
  });

  await app.register(cookie);

  await app.register(cors, {
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(new Error('Origin not allowed by CORS'), false);
    },
    credentials: true,
  });

  await app.register(rateLimit, {
    max: env.NODE_ENV === 'production' ? 300 : 1000,
    timeWindow: '1 minute',
  });

  await app.register(swagger, {
    openapi: {
      openapi: '3.0.3',
      info: {
        title: 'Aura AI Platform API',
        description: 'Modular REST & SSE API for Aura Clinic OS, CRM, Inbox, Dialer, and Admin',
        version: '1.0.0',
      },
      servers: [{ url: '/api/v1' }],
      components: {
        securitySchemes: {
          cookieAuth: {
            type: 'apiKey',
            in: 'cookie',
            name: 'aura_access_token',
          },
        },
      },
    },
  });

  await app.register(swaggerUi, {
    routePrefix: '/api/v1/docs',
    uiConfig: {
      docExpansion: 'list',
      deepLinking: false,
    },
  });

  registerErrorHandlers(app, env.NODE_ENV === 'production');

  await app.register(async (instance) => {
    await registerHealthRoutes(instance, { pool: dbConnection.pool });
  });

  await app.register(
    async (v1) => {
      await v1.register(registerAuthRoutes, { prefix: '/auth' });
      await v1.register(registerAdminRoutes);
      await v1.register(registerConsentRoutes);
      await v1.register(registerContactsRoutes);
      await v1.register(registerClinicRoutes);
      await v1.register(registerVisibilityRoutes, {
        aiCallProvider: options.aiCallProvider,
      });
      await v1.register(registerInboxRoutes);
      await v1.register(registerWebhookRoutes, { prefix: '/webhooks' });
      await v1.register(registerDialerRoutes, {
        aiCallProvider: options.aiCallProvider,
        sarvamFetch: options.sarvamFetch,
      });
      await v1.register(registerBulkCallingRoutes, { prefix: '/bulk-calling' });
      await v1.register(registerCrmRoutes, {
        aiCallProvider: options.aiCallProvider,
      });
      await v1.register(registerAutomationRoutes);
    },
    { prefix: '/api/v1' },
  );

  app.addHook('onClose', async () => {
    await closeDbPool(dbConnection.pool);
  });

  return app;
}
