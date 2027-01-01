import type { AuraDatabase, DbPool } from '@aura/db';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app';
import type { AppEnv } from '../src/config/env';

const TEST_ENV: AppEnv = {
  NODE_ENV: 'test',
  API_HOST: '127.0.0.1',
  API_PORT: 5001,
  LOG_LEVEL: 'silent',
  CORS_ORIGIN: 'http://localhost:3000',
  DATABASE_URL: 'mysql://aura_user:aura_dev_pass@127.0.0.1:3306/aura_test',
  JWT_ACCESS_SECRET: 'test-access-secret-must-be-at-least-32-chars',
  JWT_REFRESH_SECRET: 'test-refresh-secret-must-be-at-least-32-chars',
  ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
};

function createMockDb(shouldPingSucceed = true): { db: AuraDatabase; pool: DbPool } {
  const pool = {
    query: shouldPingSucceed
      ? vi.fn().mockResolvedValue([[{ 1: 1 }], []])
      : vi.fn().mockRejectedValue(new Error('Connection refused')),
    end: vi.fn().mockResolvedValue(undefined),
  } as unknown as DbPool;

  return {
    db: {} as AuraDatabase,
    pool,
  };
}

describe('Health & Error Envelope Routes', () => {
  let activeApp: Awaited<ReturnType<typeof buildApp>> | null = null;

  afterEach(async () => {
    if (activeApp) {
      await activeApp.close();
      activeApp = null;
    }
  });

  it('returns 200 on GET /healthz with security headers', async () => {
    activeApp = await buildApp({ env: TEST_ENV, dbConnection: createMockDb(true) });
    const res = await activeApp.inject({ method: 'GET', url: '/healthz' });

    expect(res.statusCode).toBe(200);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.json()).toMatchObject({
      data: {
        status: 'ok',
        service: 'Aura AI API',
      },
    });
  });

  it('returns 200 on GET /readyz when MySQL responds', async () => {
    activeApp = await buildApp({ env: TEST_ENV, dbConnection: createMockDb(true) });
    const res = await activeApp.inject({ method: 'GET', url: '/readyz' });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      data: {
        status: 'ready',
        database: 'connected',
      },
    });
  });

  it('returns 503 on GET /readyz when MySQL is unreachable', async () => {
    activeApp = await buildApp({ env: TEST_ENV, dbConnection: createMockDb(false) });
    const res = await activeApp.inject({ method: 'GET', url: '/readyz' });

    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({
      error: {
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database connection is not ready',
      },
    });
  });

  it('returns standardized 404 error envelope for unknown routes', async () => {
    activeApp = await buildApp({ env: TEST_ENV, dbConnection: createMockDb(true) });
    const res = await activeApp.inject({ method: 'GET', url: '/api/v1/does-not-exist' });

    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: 'Route GET /api/v1/does-not-exist not found',
      },
    });
  });

  it('serves OpenAPI 3 specification on GET /api/v1/docs/json', async () => {
    activeApp = await buildApp({ env: TEST_ENV, dbConnection: createMockDb(true) });
    const res = await activeApp.inject({ method: 'GET', url: '/api/v1/docs/json' });

    expect(res.statusCode).toBe(200);
    const spec = res.json() as { openapi?: string; info?: { title?: string } };
    expect(spec.openapi).toBe('3.0.3');
    expect(spec.info?.title).toBe('Aura AI Platform API');
  });

  it('serves /api/v1/docs without upgrade-insecure-requests when COOKIE_SECURE=false in production', async () => {
    activeApp = await buildApp({
      env: { ...TEST_ENV, NODE_ENV: 'production', COOKIE_SECURE: 'false' },
      dbConnection: createMockDb(true),
    });
    const res = await activeApp.inject({ method: 'GET', url: '/api/v1/docs' });

    expect(res.statusCode).toBe(200);
    const csp = String(res.headers['content-security-policy'] ?? '');
    expect(csp).not.toContain('upgrade-insecure-requests');
    expect(res.headers['cross-origin-opener-policy']).toBeUndefined();
  });
});
