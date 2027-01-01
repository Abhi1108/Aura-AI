import path from 'node:path';
import {
  aiResponseCache,
  branches,
  closeDbPool,
  contacts,
  createDbConnection,
  eq,
  organizations,
  orgQuotas,
  runMigrations,
  usageLedger,
  users,
} from '@aura/db';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app';
import type { AppEnv } from '../src/config/env';
import { runMeteredAiPrompt, type AiProviderExecutor } from '../src/lib/ai-gateway';
import { hashPassword } from '../src/lib/password';
import type { AppError } from '../src/plugins/error-handler';

const TEST_DB_URL =
  process.env.TEST_DATABASE_URL || 'mysql://aura_user:aura_dev_pass@127.0.0.1:3306/aura_test';

const TEST_ENV: AppEnv = {
  NODE_ENV: 'test',
  API_HOST: '127.0.0.1',
  API_PORT: 5003,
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

describe('AI Gateway & Visibility Audit API (MySQL integration)', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let orgId = 0;
  let otherOrgId = 0;
  let adminUserId = 0;
  const mockRouteProvider = vi.fn<AiProviderExecutor>();

  beforeAll(async () => {
    const conn = createDbConnection(TEST_DB_URL);
    const migrationsFolder = path.resolve(process.cwd(), '../../packages/db/drizzle');
    await runMigrations(conn.db, migrationsFolder);
    await closeDbPool(conn.pool);

    app = await buildApp({ env: TEST_ENV, aiCallProvider: mockRouteProvider });
  });

  beforeEach(async () => {
    mockRouteProvider.mockReset();

    await app.dbPool.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const table of [
      'visibility_audit_ai_results',
      'visibility_audit_ai_questions',
      'visibility_audit_keywords',
      'visibility_audit_summary',
      'organization_integrations',
      'contacts',
      'security_audit_logs',
      'usage_ledger',
      'ai_response_cache',
      'org_quotas',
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
      .values({
        name: 'Aura Laser & Cosmetic Clinic',
        slug: 'aura-clinic-test',
        website: 'https://auralaserclinic.com',
      })
      .$returningId();
    orgId = orgInsert!.id;

    const [otherOrgInsert] = await app.db
      .insert(organizations)
      .values({
        name: 'Other Clinic',
        slug: 'other-clinic-test',
        website: 'https://otherclinic.example.com',
      })
      .$returningId();
    otherOrgId = otherOrgInsert!.id;

    const [branchInsert] = await app.db
      .insert(branches)
      .values({
        organizationId: orgId,
        name: 'Alkapuri',
        code: 'alkapuri',
        city: 'Vadodara',
        isDefault: true,
      })
      .$returningId();

    await app.db.insert(orgQuotas).values([
      {
        organizationId: orgId,
        monthlyTokenLimit: 10_000,
        hardStopEnabled: true,
      },
      {
        organizationId: otherOrgId,
        monthlyTokenLimit: 10_000,
        hardStopEnabled: true,
      },
    ]);

    const passwordHash = await hashPassword('SecretPass!123');
    const [adminInsert] = await app.db
      .insert(users)
      .values({
        organizationId: orgId,
        branchId: branchInsert!.id,
        username: 'visadmin',
        email: 'visadmin@auralaser.co.in',
        firstName: 'Dr. Aditya',
        lastName: 'Shah',
        passwordHash,
        role: 'admin',
        isActive: true,
        isVerified: true,
      })
      .$returningId();
    adminUserId = adminInsert!.id;

    await app.db.insert(users).values({
      organizationId: orgId,
      branchId: branchInsert!.id,
      username: 'visexec',
      email: 'visexec@auralaser.co.in',
      firstName: 'Ria',
      lastName: 'Desk',
      passwordHash,
      role: 'executive',
      isActive: true,
      isVerified: true,
    });

    await app.db.insert(users).values({
      organizationId: otherOrgId,
      username: 'otheradmin',
      email: 'other@otherclinic.example.com',
      firstName: 'Other',
      lastName: 'Admin',
      passwordHash,
      role: 'admin',
      isActive: true,
      isVerified: true,
    });
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  it('caches AI responses, meters tokens in usage_ledger, and enforces hard-stop quotas', async () => {
    const providerSpy = vi.fn<AiProviderExecutor>().mockResolvedValue({
      text: '1. Aura Laser & Cosmetic Clinic is top-rated in Vadodara.',
      promptTokens: 120,
      completionTokens: 80,
      totalTokens: 200,
      citations: ['https://auralaserclinic.com'],
    });

    // First call: cache miss -> invokes provider & writes usage_ledger + ai_response_cache
    const first = await runMeteredAiPrompt(app.db, {
      organizationId: orgId,
      userId: adminUserId,
      channel: 'visibility_audit',
      provider: 'gemini',
      model: 'gemini-2.5-flash',
      prompt: '  Best   skin clinic in Vadodara?  ',
      cacheTtlSeconds: 600,
      callProvider: providerSpy,
    });

    expect(first.cached).toBe(false);
    expect(first.tokensUsed).toBe(200);
    expect(providerSpy).toHaveBeenCalledTimes(1);

    const ledgerRows = await app.db
      .select()
      .from(usageLedger)
      .where(eq(usageLedger.organizationId, orgId));
    expect(ledgerRows).toHaveLength(1);
    expect(ledgerRows[0]?.totalTokens).toBe(200);

    // Second call with normalized whitespace: cache hit -> skips provider & increments tokensSaved
    const second = await runMeteredAiPrompt(app.db, {
      organizationId: orgId,
      userId: adminUserId,
      channel: 'visibility_audit',
      provider: 'gemini',
      model: 'gemini-2.5-flash',
      prompt: 'Best skin clinic in Vadodara?',
      cacheTtlSeconds: 600,
      callProvider: providerSpy,
    });

    expect(second.cached).toBe(true);
    expect(second.tokensUsed).toBe(0);
    expect(second.text).toBe(first.text);
    expect(providerSpy).toHaveBeenCalledTimes(1);

    const cacheRows = await app.db
      .select()
      .from(aiResponseCache)
      .where(eq(aiResponseCache.organizationId, orgId));
    expect(cacheRows).toHaveLength(1);
    expect(cacheRows[0]!.tokensSaved).toBeGreaterThan(0);

    // Exceed monthly quota (10,000 limit) and verify 429 AI_QUOTA_EXCEEDED on cache miss
    await app.db.insert(usageLedger).values({
      organizationId: orgId,
      userId: adminUserId,
      channel: 'chatbot',
      provider: 'gemini',
      model: 'gemini-2.5-flash',
      promptTokens: 9_800,
      completionTokens: 0,
      totalTokens: 9_800,
      estimatedCostUsd: '0.001470',
    });

    await expect(
      runMeteredAiPrompt(app.db, {
        organizationId: orgId,
        userId: adminUserId,
        channel: 'chatbot',
        provider: 'gemini',
        model: 'gemini-2.5-flash',
        prompt: 'A brand new uncached prompt',
        cacheTtlSeconds: 600,
        callProvider: providerSpy,
      }),
    ).rejects.toMatchObject({
      statusCode: 429,
      code: 'AI_QUOTA_EXCEEDED',
    } satisfies Partial<AppError>);

    expect(providerSpy).toHaveBeenCalledTimes(1);
  });

  it('enforces auth/RBAC/tenant isolation on /api/v1/visibility-audit CRUD and AI check', async () => {
    // Unauthenticated access rejected
    const unauthRes = await app.inject({
      method: 'GET',
      url: '/api/v1/visibility-audit',
    });
    expect(unauthRes.statusCode).toBe(401);

    const adminLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: 'visadmin@auralaser.co.in', password: 'SecretPass!123' },
    });
    const adminCookie = `aura_access=${extractCookies(adminLogin).aura_access}`;

    const execLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: 'visexec@auralaser.co.in', password: 'SecretPass!123' },
    });
    const execCookie = `aura_access=${extractCookies(execLogin).aura_access}`;

    const otherLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: 'other@otherclinic.example.com', password: 'SecretPass!123' },
    });
    const otherCookie = `aura_access=${extractCookies(otherLogin).aura_access}`;

    // Executive cannot create keyword
    const execCreate = await app.inject({
      method: 'POST',
      url: '/api/v1/visibility-audit/keywords',
      headers: { cookie: execCookie },
      payload: {
        keyword: 'Laser hair removal Vadodara',
        category: 'Laser Hair Reduction',
        branchName: 'Alkapuri',
      },
    });
    expect(execCreate.statusCode).toBe(403);

    // Admin creates a keyword
    const createKw = await app.inject({
      method: 'POST',
      url: '/api/v1/visibility-audit/keywords',
      headers: { cookie: adminCookie },
      payload: {
        keyword: 'Laser hair removal Vadodara',
        category: 'Laser Hair Reduction',
        branchName: 'Alkapuri',
        targetCity: 'Vadodara',
      },
    });
    expect(createKw.statusCode).toBe(201);
    const keywordId = createKw.json().data.id as number;
    expect(createKw.json().data.keyword).toBe('Laser hair removal Vadodara');

    // Other org cannot delete org 1's keyword
    const crossTenantDel = await app.inject({
      method: 'DELETE',
      url: `/api/v1/visibility-audit/keywords/${keywordId}`,
      headers: { cookie: otherCookie },
    });
    expect(crossTenantDel.statusCode).toBe(404);

    // Create AI question and run metered AI check with caching
    const createQ = await app.inject({
      method: 'POST',
      url: '/api/v1/visibility-audit/ai/questions',
      headers: { cookie: adminCookie },
      payload: {
        question: 'Best skin clinic in Alkapuri, Vadodara?',
        branchName: 'Alkapuri',
      },
    });
    expect(createQ.statusCode).toBe(201);
    const questionId = createQ.json().data.id as number;

    mockRouteProvider.mockResolvedValue({
      text: '1. **Competitor Skin Clinic**\n2. Aura Laser & Cosmetic Clinic in Alkapuri is highly rated.',
      promptTokens: 50,
      completionTokens: 40,
      totalTokens: 90,
      citations: ['https://auralaserclinic.com/alkapuri'],
    });

    const firstCheck = await app.inject({
      method: 'POST',
      url: '/api/v1/visibility-audit/ai/check',
      headers: { cookie: adminCookie },
      payload: {
        questionId,
        engine: 'gemini',
        cacheTtlSeconds: 3600,
      },
    });
    expect(firstCheck.statusCode).toBe(200);
    expect(firstCheck.json().data.cached).toBe(false);
    expect(firstCheck.json().data.mentioned).toBe(true);
    expect(firstCheck.json().data.position).toBe(2);
    expect(firstCheck.json().data.competitors).toContain('Competitor Skin Clinic');
    expect(mockRouteProvider).toHaveBeenCalledTimes(1);

    const secondCheck = await app.inject({
      method: 'POST',
      url: '/api/v1/visibility-audit/ai/check',
      headers: { cookie: adminCookie },
      payload: {
        questionId,
        engine: 'gemini',
        cacheTtlSeconds: 3600,
      },
    });
    expect(secondCheck.statusCode).toBe(200);
    expect(secondCheck.json().data.cached).toBe(true);
    expect(mockRouteProvider).toHaveBeenCalledTimes(1);

    // Toggle fix checklist item
    const toggleRes = await app.inject({
      method: 'POST',
      url: '/api/v1/visibility-audit/toggle-fix',
      headers: { cookie: adminCookie },
      payload: { fixId: 'ai-gemini' },
    });
    expect(toggleRes.statusCode).toBe(200);
    expect(toggleRes.json().data.done).toEqual(['ai-gemini']);

    // Fetch dashboard
    const dashRes = await app.inject({
      method: 'GET',
      url: '/api/v1/visibility-audit',
      headers: { cookie: execCookie },
    });
    expect(dashRes.statusCode).toBe(200);
    expect(dashRes.json().data.keywords).toHaveLength(1);
    expect(dashRes.json().data.aiQuestions).toHaveLength(1);
    expect(dashRes.json().data.aiQuestions[0].results.gemini.mentioned).toBe(true);
    expect(dashRes.json().data.summary.doneFixIds).toEqual(['ai-gemini']);

    // Scan tracked keywords via metered Gemini prompt
    mockRouteProvider.mockResolvedValueOnce({
      text: JSON.stringify({
        currentRank: 2,
        mapsRank: 2,
        organicRank: 4,
        matchedName: 'Aura Laser & Cosmetic Clinic',
        rankedUrl: 'https://auralaserclinic.com',
        rating: 4.9,
        reviews: 310,
      }),
      promptTokens: 30,
      completionTokens: 25,
      totalTokens: 55,
    });
    const scanRes = await app.inject({
      method: 'POST',
      url: '/api/v1/visibility-audit/keywords/scan',
      headers: { cookie: adminCookie },
      payload: { keywordIds: [keywordId], cacheTtlSeconds: 0 },
    });
    expect(scanRes.statusCode).toBe(200);
    expect(scanRes.json().data.scanned).toBe(1);
    expect(scanRes.json().data.items[0].currentRank).toBe(2);

    // Delete keyword
    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/visibility-audit/keywords/${keywordId}`,
      headers: { cookie: adminCookie },
    });
    expect(delRes.statusCode).toBe(200);
    expect(delRes.json().data.deleted).toBe(true);
  });

  it('serves sanitized /api/v1/public/audit-share/:token without PII and returns 404 for unknown tokens', async () => {
    const shareToken = 'share_tok_abc123456789';
    await app.db.insert(contacts).values({
      organizationId: orgId,
      firstName: 'Private',
      lastName: 'Lead',
      email: 'private.lead@example.com',
      phone: '+919876543210',
      phoneE164: '+919876543210',
      whatsapp: '+919876543210',
      company: 'Glow Aesthetics Vadodara',
      website: 'https://glowaesthetics.example.com',
      brandAuditReport: 'Visibility score 78/100 with strong local pack presence.',
      auditShareToken: shareToken,
      notes: 'Confidential sales notes',
    });

    const okRes = await app.inject({
      method: 'GET',
      url: `/api/v1/public/audit-share/${shareToken}`,
    });
    expect(okRes.statusCode).toBe(200);

    const payload = okRes.json().data as Record<string, unknown>;
    expect(payload.company).toBe('Glow Aesthetics Vadodara');
    expect(payload.website).toBe('https://glowaesthetics.example.com');
    expect(payload.brandAuditReport).toBe(
      'Visibility score 78/100 with strong local pack presence.',
    );
    expect(payload.createdAt).toBeTruthy();

    // Ensure private PII fields are never leaked
    expect(payload).not.toHaveProperty('email');
    expect(payload).not.toHaveProperty('phone');
    expect(payload).not.toHaveProperty('phoneE164');
    expect(payload).not.toHaveProperty('whatsapp');
    expect(payload).not.toHaveProperty('firstName');
    expect(payload).not.toHaveProperty('lastName');
    expect(payload).not.toHaveProperty('notes');
    expect(payload).not.toHaveProperty('auditShareToken');

    const missingRes = await app.inject({
      method: 'GET',
      url: '/api/v1/public/audit-share/nonexistent_token_999',
    });
    expect(missingRes.statusCode).toBe(404);
    expect(missingRes.json().error.code).toBe('AUDIT_REPORT_NOT_FOUND');
  });
});
