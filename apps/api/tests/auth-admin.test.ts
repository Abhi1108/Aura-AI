import path from 'node:path';
import {
  branches,
  closeDbPool,
  createDbConnection,
  organizations,
  orgQuotas,
  runMigrations,
  usageLedger,
  users,
} from '@aura/db';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import type { AppEnv } from '../src/config/env';
import { hashPassword } from '../src/lib/password';

const TEST_DB_URL =
  process.env.TEST_DATABASE_URL || 'mysql://aura_user:aura_dev_pass@127.0.0.1:3306/aura_test';

const TEST_ENV: AppEnv = {
  NODE_ENV: 'test',
  API_HOST: '127.0.0.1',
  API_PORT: 5002,
  LOG_LEVEL: 'silent',
  CORS_ORIGIN: 'http://localhost:3000',
  DATABASE_URL: TEST_DB_URL,
  JWT_ACCESS_SECRET: 'test-access-secret-must-be-at-least-32-chars',
  JWT_REFRESH_SECRET: 'test-refresh-secret-must-be-at-least-32-chars',
  ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
};

function extractCookies(res: { headers: Record<string, unknown> }): Record<string, string> {
  const raw = res.headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? [raw] : [];
  const map: Record<string, string> = {};
  for (const header of list) {
    const [pair] = String(header).split(';');
    if (!pair) continue;
    const idx = pair.indexOf('=');
    if (idx > 0) {
      map[pair.slice(0, idx).trim()] = pair.slice(idx + 1).trim();
    }
  }
  return map;
}

describe('Auth, RBAC, and Admin Panel API (MySQL integration)', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let orgId = 0;
  let adminId = 0;

  beforeAll(async () => {
    const conn = createDbConnection(TEST_DB_URL);
    const migrationsFolder = path.resolve(process.cwd(), '../../packages/db/drizzle');
    await runMigrations(conn.db, migrationsFolder);
    await closeDbPool(conn.pool);

    app = await buildApp({ env: TEST_ENV });
  });

  beforeEach(async () => {
    await app.dbPool.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const table of [
      'security_audit_logs',
      'usage_ledger',
      'ai_response_cache',
      'org_quotas',
      'user_invites',
      'user_sessions',
      'users',
      'branches',
      'organizations',
    ]) {
      await app.dbPool.query(`TRUNCATE TABLE ${table}`);
    }
    await app.dbPool.query('SET FOREIGN_KEY_CHECKS = 1');

    const [orgInsert] = await app.db
      .insert(organizations)
      .values({ name: 'Aura Clinic Test', slug: 'aura-test' })
      .$returningId();
    orgId = orgInsert!.id;

    const [branchInsert] = await app.db
      .insert(branches)
      .values({ organizationId: orgId, name: 'Alkapuri', code: 'alkapuri', isDefault: true })
      .$returningId();

    await app.db.insert(orgQuotas).values({ organizationId: orgId });

    const passwordHash = await hashPassword('AdminSecret!123');
    const [adminInsert] = await app.db
      .insert(users)
      .values({
        organizationId: orgId,
        branchId: branchInsert!.id,
        username: 'auraadmin',
        email: 'admin@auralaser.co.in',
        firstName: 'Aura',
        lastName: 'Admin',
        passwordHash,
        role: 'admin',
        isActive: true,
        isVerified: true,
      })
      .$returningId();
    adminId = adminInsert!.id;
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  it('rejects unauthenticated requests and x-user-email spoofing', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: {
        'x-user-email': 'admin@auralaser.co.in',
        cookie: 'aura_user_email=admin@auralaser.co.in',
      },
    });

    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe('UNAUTHENTICATED');
  });

  it('logs in, refreshes, updates own profile cleanly, and logs out', async () => {
    const badLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: 'admin@auralaser.co.in', password: 'wrong-password' },
    });
    expect(badLogin.statusCode).toBe(401);

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: 'auraadmin', password: 'AdminSecret!123' },
    });
    expect(loginRes.statusCode).toBe(200);
    expect(loginRes.json().data.user.email).toBe('admin@auralaser.co.in');

    const cookies = extractCookies(loginRes);
    expect(cookies.aura_access).toBeTruthy();
    expect(cookies.aura_refresh).toBeTruthy();

    const patchRes = await app.inject({
      method: 'PATCH',
      url: '/api/v1/auth/me',
      headers: { cookie: `aura_access=${cookies.aura_access}` },
      payload: { firstName: 'Dr. Aditya' },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json().data.user.firstName).toBe('Dr. Aditya');

    const refreshRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: { cookie: `aura_refresh=${cookies.aura_refresh}` },
    });
    expect(refreshRes.statusCode).toBe(200);
    const rotated = extractCookies(refreshRes);
    expect(rotated.aura_refresh).toBeTruthy();
    expect(rotated.aura_refresh).not.toBe(cookies.aura_refresh);

    // Reusing old refresh token must fail after rotation
    const replayRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: { cookie: `aura_refresh=${cookies.aura_refresh}` },
    });
    expect(replayRes.statusCode).toBe(401);

    const logoutRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: { cookie: `aura_refresh=${rotated.aura_refresh}` },
    });
    expect(logoutRes.statusCode).toBe(200);
  });

  it('enforces RBAC on admin endpoints and supports invites, branches, quotas, and audit logs', async () => {
    const adminLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: 'admin@auralaser.co.in', password: 'AdminSecret!123' },
    });
    const adminCookie = `aura_access=${extractCookies(adminLogin).aura_access}`;

    // Admin creates a second branch
    const branchRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/branches',
      headers: { cookie: adminCookie },
      payload: { name: 'Race Course', code: 'race_course', city: 'Vadodara' },
    });
    expect(branchRes.statusCode).toBe(201);
    const branchId = branchRes.json().data.id as number;

    // Admin invites an executive
    const inviteRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/invites',
      headers: { cookie: adminCookie },
      payload: {
        email: 'exec@auralaser.co.in',
        role: 'executive',
        branchId,
      },
    });
    expect(inviteRes.statusCode).toBe(201);
    const inviteToken = inviteRes.json().data.inviteToken as string;

    // Executive accepts invite
    const acceptRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/accept-invite',
      payload: {
        token: inviteToken,
        firstName: 'Ria',
        lastName: 'Desk',
        password: 'ExecPassword!123',
      },
    });
    expect(acceptRes.statusCode).toBe(201);
    const execCookie = `aura_access=${extractCookies(acceptRes).aura_access}`;

    // Executive can read branches, but is blocked from /admin/*
    const execBranches = await app.inject({
      method: 'GET',
      url: '/api/v1/branches',
      headers: { cookie: execCookie },
    });
    expect(execBranches.statusCode).toBe(200);
    expect(execBranches.json().data).toHaveLength(2);

    const execForbidden = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/users',
      headers: { cookie: execCookie },
    });
    expect(execForbidden.statusCode).toBe(403);

    // Admin cannot demote self (last active admin)
    const selfDemote = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/users/${adminId}`,
      headers: { cookie: adminCookie },
      payload: { role: 'executive' },
    });
    expect(selfDemote.statusCode).toBe(400);
    expect(selfDemote.json().error.code).toBe('SELF_DEMOTION_FORBIDDEN');

    // Admin updates quotas and reads usage + audit logs
    await app.db.insert(usageLedger).values({
      organizationId: orgId,
      userId: adminId,
      channel: 'chatbot',
      provider: 'gemini',
      model: 'gemini-2.5-flash',
      promptTokens: 1200,
      completionTokens: 300,
      totalTokens: 1500,
      voiceSeconds: 120,
      estimatedCostUsd: '0.002500',
    });

    const quotaUpdate = await app.inject({
      method: 'PUT',
      url: '/api/v1/admin/quotas',
      headers: { cookie: adminCookie },
      payload: { monthlyTokenLimit: 500_000, hardStopEnabled: true },
    });
    expect(quotaUpdate.statusCode).toBe(200);
    expect(quotaUpdate.json().data.hardStopEnabled).toBe(true);

    const usageRes = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/usage?days=30',
      headers: { cookie: adminCookie },
    });
    expect(usageRes.statusCode).toBe(200);
    expect(usageRes.json().data.summary.totalTokens).toBe(1500);
    expect(usageRes.json().data.summary.totalVoiceMinutes).toBe(2);

    const auditRes = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/audit-logs?page=1&limit=20',
      headers: { cookie: adminCookie },
    });
    expect(auditRes.statusCode).toBe(200);
    expect(auditRes.json().data.length).toBeGreaterThanOrEqual(4);
  });
});
