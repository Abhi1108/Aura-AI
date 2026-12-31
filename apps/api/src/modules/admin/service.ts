import {
  aiResponseCache,
  and,
  asc,
  branches,
  count,
  desc,
  eq,
  gte,
  isNull,
  orgQuotas,
  securityAuditLogs,
  sql,
  usageLedger,
  userInvites,
  userSessions,
  users,
  type AuraDatabase,
} from '@aura/db';
import { normalizeRole, type AppRole } from '@aura/shared';
import { recordSecurityAudit } from '../../lib/audit';
import { generateOpaqueToken, sha256Hex } from '../../lib/crypto';
import { hashPassword } from '../../lib/password';
import type { AuthActor } from '../../middleware/auth';
import { AppError } from '../../plugins/error-handler';
import type {
  CreateAdminUserBody,
  CreateBranchBody,
  CreateInviteBody,
  UpdateAdminUserBody,
  UpdateBranchBody,
  UpdateOrgQuotasBody,
} from './schema';

export interface AdminUserDto {
  id: number;
  organizationId: number;
  branchId: number | null;
  username: string | null;
  email: string;
  phone: string | null;
  firstName: string;
  lastName: string;
  role: AppRole;
  isActive: boolean;
  isVerified: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
}

function sanitizeUser(row: typeof users.$inferSelect): AdminUserDto {
  return {
    id: row.id,
    organizationId: row.organizationId,
    branchId: row.branchId,
    username: row.username,
    email: row.email,
    phone: row.phone,
    firstName: row.firstName,
    lastName: row.lastName,
    role: normalizeRole(row.role),
    isActive: row.isActive,
    isVerified: row.isVerified,
    lastLoginAt: row.lastLoginAt,
    createdAt: row.createdAt,
  };
}

async function assertBranchInOrg(
  db: AuraDatabase,
  organizationId: number,
  branchId: number | null | undefined,
): Promise<void> {
  if (branchId === null || branchId === undefined) return;
  const [branch] = await db
    .select({ id: branches.id })
    .from(branches)
    .where(and(eq(branches.id, branchId), eq(branches.organizationId, organizationId)))
    .limit(1);
  if (!branch) {
    throw new AppError(400, 'INVALID_BRANCH', 'Branch does not belong to this organization');
  }
}

async function countActiveAdmins(db: AuraDatabase, organizationId: number): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(users)
    .where(
      and(
        eq(users.organizationId, organizationId),
        eq(users.role, 'admin'),
        eq(users.isActive, true),
      ),
    );
  return row?.total ?? 0;
}

/** Lists all users inside the actor's organization without exposing password hashes. */
export async function listOrgUsers(
  db: AuraDatabase,
  organizationId: number,
): Promise<AdminUserDto[]> {
  const rows = await db
    .select()
    .from(users)
    .where(eq(users.organizationId, organizationId))
    .orderBy(asc(users.id));
  return rows.map(sanitizeUser);
}

/** Creates a new active user inside the organization and records an audit event. */
export async function createOrgUser(
  db: AuraDatabase,
  actor: AuthActor,
  input: CreateAdminUserBody,
  ipAddress?: string,
): Promise<AdminUserDto> {
  await assertBranchInOrg(db, actor.organizationId, input.branchId);
  const email = input.email.toLowerCase();
  const username = input.username?.toLowerCase() ?? null;

  const [existing] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  if (existing) {
    throw new AppError(409, 'EMAIL_EXISTS', 'A user with this email already exists');
  }

  const passwordHash = await hashPassword(input.password);
  const [inserted] = await db
    .insert(users)
    .values({
      organizationId: actor.organizationId,
      branchId: input.branchId ?? null,
      username,
      email,
      phone: input.phone ?? null,
      firstName: input.firstName,
      lastName: input.lastName,
      passwordHash,
      role: input.role,
      isActive: true,
      isVerified: true,
      onboardingCompleted: true,
    })
    .$returningId();

  if (!inserted?.id) {
    throw new AppError(500, 'USER_CREATE_FAILED', 'Failed to create user');
  }

  await recordSecurityAudit(db, {
    organizationId: actor.organizationId,
    actorUserId: actor.id,
    action: 'admin.user_created',
    resourceType: 'user',
    resourceId: inserted.id,
    ipAddress,
    metadata: { role: input.role, branchId: input.branchId ?? null },
  });

  const [created] = await db.select().from(users).where(eq(users.id, inserted.id)).limit(1);
  if (!created) throw new AppError(500, 'USER_LOOKUP_FAILED', 'Unable to load created user');
  return sanitizeUser(created);
}

/** Updates a user's profile, role, branch, or activation state with safety guards. */
export async function updateOrgUser(
  db: AuraDatabase,
  actor: AuthActor,
  targetUserId: number,
  input: UpdateAdminUserBody,
  ipAddress?: string,
): Promise<AdminUserDto> {
  await assertBranchInOrg(db, actor.organizationId, input.branchId);

  const [target] = await db
    .select()
    .from(users)
    .where(and(eq(users.id, targetUserId), eq(users.organizationId, actor.organizationId)))
    .limit(1);

  if (!target) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
  }

  if (target.id === actor.id) {
    if (input.role && input.role !== 'admin') {
      throw new AppError(400, 'SELF_DEMOTION_FORBIDDEN', 'You cannot remove your own admin role');
    }
    if (input.isActive === false) {
      throw new AppError(400, 'SELF_DISABLE_FORBIDDEN', 'You cannot deactivate your own account');
    }
  }

  const removingAdminCapacity =
    target.role === 'admin' &&
    target.isActive &&
    ((input.role !== undefined && input.role !== 'admin') || input.isActive === false);

  if (removingAdminCapacity) {
    const adminCount = await countActiveAdmins(db, actor.organizationId);
    if (adminCount <= 1) {
      throw new AppError(400, 'LAST_ADMIN_REQUIRED', 'At least one active admin must remain');
    }
  }

  const updateValues: Partial<typeof users.$inferInsert> = {};
  if (input.firstName !== undefined) updateValues.firstName = input.firstName;
  if (input.lastName !== undefined) updateValues.lastName = input.lastName;
  if (input.phone !== undefined) updateValues.phone = input.phone;
  if (input.role !== undefined) updateValues.role = input.role;
  if (input.branchId !== undefined) updateValues.branchId = input.branchId;
  if (input.isActive !== undefined) updateValues.isActive = input.isActive;

  if (Object.keys(updateValues).length > 0) {
    await db
      .update(users)
      .set(updateValues)
      .where(and(eq(users.id, targetUserId), eq(users.organizationId, actor.organizationId)));
  }

  if (input.isActive === false) {
    await db
      .update(userSessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(userSessions.userId, targetUserId), isNull(userSessions.revokedAt)));
  }

  await recordSecurityAudit(db, {
    organizationId: actor.organizationId,
    actorUserId: actor.id,
    action: 'admin.user_updated',
    resourceType: 'user',
    resourceId: targetUserId,
    ipAddress,
    metadata: {
      roleChangedTo: input.role,
      isActiveChangedTo: input.isActive,
      branchId: input.branchId,
    },
  });

  const [updated] = await db.select().from(users).where(eq(users.id, targetUserId)).limit(1);
  if (!updated) throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
  return sanitizeUser(updated);
}

/** Resets a user's password and revokes all their active sessions. */
export async function resetOrgUserPassword(
  db: AuraDatabase,
  actor: AuthActor,
  targetUserId: number,
  newPassword: string,
  ipAddress?: string,
): Promise<void> {
  const [target] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.id, targetUserId), eq(users.organizationId, actor.organizationId)))
    .limit(1);

  if (!target) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
  }

  const passwordHash = await hashPassword(newPassword);
  const now = new Date();

  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({ passwordHash })
      .where(and(eq(users.id, targetUserId), eq(users.organizationId, actor.organizationId)));

    await tx
      .update(userSessions)
      .set({ revokedAt: now })
      .where(and(eq(userSessions.userId, targetUserId), isNull(userSessions.revokedAt)));
  });

  await recordSecurityAudit(db, {
    organizationId: actor.organizationId,
    actorUserId: actor.id,
    action: 'admin.password_reset',
    resourceType: 'user',
    resourceId: targetUserId,
    ipAddress,
  });
}

/** Lists pending (unaccepted) team invitations for the organization. */
export async function listPendingInvites(db: AuraDatabase, organizationId: number) {
  return db
    .select({
      id: userInvites.id,
      email: userInvites.email,
      firstName: userInvites.firstName,
      lastName: userInvites.lastName,
      role: userInvites.role,
      branchId: userInvites.branchId,
      expiresAt: userInvites.expiresAt,
      createdAt: userInvites.createdAt,
    })
    .from(userInvites)
    .where(and(eq(userInvites.organizationId, organizationId), isNull(userInvites.acceptedAt)))
    .orderBy(desc(userInvites.createdAt));
}

/** Creates a single-use invite token (returned once) stored only as a SHA-256 hash. */
export async function createOrgInvite(
  db: AuraDatabase,
  actor: AuthActor,
  input: CreateInviteBody,
  ipAddress?: string,
) {
  await assertBranchInOrg(db, actor.organizationId, input.branchId);
  const email = input.email.toLowerCase();

  const [existing] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  if (existing) {
    throw new AppError(409, 'USER_EXISTS', 'A user with this email already exists');
  }

  const rawToken = generateOpaqueToken(32);
  const tokenHash = sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + input.expiresInDays * 24 * 60 * 60 * 1000);

  const [inserted] = await db
    .insert(userInvites)
    .values({
      organizationId: actor.organizationId,
      branchId: input.branchId ?? null,
      email,
      firstName: input.firstName,
      lastName: input.lastName,
      role: input.role,
      tokenHash,
      invitedByUserId: actor.id,
      expiresAt,
    })
    .$returningId();

  await recordSecurityAudit(db, {
    organizationId: actor.organizationId,
    actorUserId: actor.id,
    action: 'admin.invite_created',
    resourceType: 'user_invite',
    resourceId: inserted?.id,
    ipAddress,
    metadata: { role: input.role },
  });

  return {
    id: inserted?.id,
    email,
    role: input.role,
    branchId: input.branchId ?? null,
    expiresAt,
    inviteToken: rawToken,
  };
}

/** Lists all branches belonging to the organization. */
export async function listOrgBranches(db: AuraDatabase, organizationId: number) {
  return db
    .select()
    .from(branches)
    .where(eq(branches.organizationId, organizationId))
    .orderBy(desc(branches.isDefault), asc(branches.name));
}

/** Creates a new branch under the organization. */
export async function createOrgBranch(
  db: AuraDatabase,
  actor: AuthActor,
  input: CreateBranchBody,
  ipAddress?: string,
) {
  const code = input.code.toLowerCase();
  const [existing] = await db
    .select({ id: branches.id })
    .from(branches)
    .where(and(eq(branches.organizationId, actor.organizationId), eq(branches.code, code)))
    .limit(1);

  if (existing) {
    throw new AppError(409, 'BRANCH_CODE_EXISTS', 'Branch code already exists');
  }

  const branchId = await db.transaction(async (tx) => {
    if (input.isDefault) {
      await tx
        .update(branches)
        .set({ isDefault: false })
        .where(eq(branches.organizationId, actor.organizationId));
    }
    const [inserted] = await tx
      .insert(branches)
      .values({
        organizationId: actor.organizationId,
        name: input.name,
        code,
        city: input.city ?? null,
        address: input.address ?? null,
        phone: input.phone ?? null,
        isDefault: input.isDefault,
        isActive: true,
      })
      .$returningId();
    return inserted?.id;
  });

  if (!branchId) throw new AppError(500, 'BRANCH_CREATE_FAILED', 'Failed to create branch');

  await recordSecurityAudit(db, {
    organizationId: actor.organizationId,
    actorUserId: actor.id,
    action: 'admin.branch_created',
    resourceType: 'branch',
    resourceId: branchId,
    ipAddress,
    metadata: { code },
  });

  const [created] = await db.select().from(branches).where(eq(branches.id, branchId)).limit(1);
  return created;
}

/** Updates an existing organization branch. */
export async function updateOrgBranch(
  db: AuraDatabase,
  actor: AuthActor,
  branchId: number,
  input: UpdateBranchBody,
  ipAddress?: string,
) {
  const [existing] = await db
    .select()
    .from(branches)
    .where(and(eq(branches.id, branchId), eq(branches.organizationId, actor.organizationId)))
    .limit(1);

  if (!existing) {
    throw new AppError(404, 'BRANCH_NOT_FOUND', 'Branch not found');
  }

  await db.transaction(async (tx) => {
    if (input.isDefault) {
      await tx
        .update(branches)
        .set({ isDefault: false })
        .where(eq(branches.organizationId, actor.organizationId));
    }
    const patch: Partial<typeof branches.$inferInsert> = {};
    if (input.name !== undefined) patch.name = input.name;
    if (input.city !== undefined) patch.city = input.city;
    if (input.address !== undefined) patch.address = input.address;
    if (input.phone !== undefined) patch.phone = input.phone;
    if (input.isDefault !== undefined) patch.isDefault = input.isDefault;
    if (input.isActive !== undefined) patch.isActive = input.isActive;

    if (Object.keys(patch).length > 0) {
      await tx
        .update(branches)
        .set(patch)
        .where(and(eq(branches.id, branchId), eq(branches.organizationId, actor.organizationId)));
    }
  });

  await recordSecurityAudit(db, {
    organizationId: actor.organizationId,
    actorUserId: actor.id,
    action: 'admin.branch_updated',
    resourceType: 'branch',
    resourceId: branchId,
    ipAddress,
  });

  const [updated] = await db.select().from(branches).where(eq(branches.id, branchId)).limit(1);
  return updated;
}

/** Aggregates AI token, voice minute, cache savings, and quota telemetry for the org. */
export async function getOrgUsageAndQuotas(
  db: AuraDatabase,
  organizationId: number,
  days: number,
) {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

  const [quota] = await db
    .select()
    .from(orgQuotas)
    .where(eq(orgQuotas.organizationId, organizationId))
    .limit(1);

  const [totals] = await db
    .select({
      totalTokens: sql<number>`COALESCE(SUM(${usageLedger.totalTokens}), 0)`,
      promptTokens: sql<number>`COALESCE(SUM(${usageLedger.promptTokens}), 0)`,
      completionTokens: sql<number>`COALESCE(SUM(${usageLedger.completionTokens}), 0)`,
      totalVoiceSeconds: sql<number>`COALESCE(SUM(${usageLedger.voiceSeconds}), 0)`,
      totalCostUsd: sql<string>`COALESCE(SUM(${usageLedger.estimatedCostUsd}), 0)`,
      totalRequests: count(),
    })
    .from(usageLedger)
    .where(and(eq(usageLedger.organizationId, organizationId), gte(usageLedger.createdAt, since)));

  const byProvider = await db
    .select({
      provider: usageLedger.provider,
      channel: usageLedger.channel,
      totalTokens: sql<number>`COALESCE(SUM(${usageLedger.totalTokens}), 0)`,
      voiceSeconds: sql<number>`COALESCE(SUM(${usageLedger.voiceSeconds}), 0)`,
      estimatedCostUsd: sql<string>`COALESCE(SUM(${usageLedger.estimatedCostUsd}), 0)`,
      requests: count(),
    })
    .from(usageLedger)
    .where(and(eq(usageLedger.organizationId, organizationId), gte(usageLedger.createdAt, since)))
    .groupBy(usageLedger.provider, usageLedger.channel);

  const byUser = await db
    .select({
      userId: usageLedger.userId,
      firstName: users.firstName,
      lastName: users.lastName,
      email: users.email,
      totalTokens: sql<number>`COALESCE(SUM(${usageLedger.totalTokens}), 0)`,
      voiceSeconds: sql<number>`COALESCE(SUM(${usageLedger.voiceSeconds}), 0)`,
      requests: count(),
    })
    .from(usageLedger)
    .leftJoin(users, eq(usageLedger.userId, users.id))
    .where(and(eq(usageLedger.organizationId, organizationId), gte(usageLedger.createdAt, since)))
    .groupBy(usageLedger.userId, users.firstName, users.lastName, users.email);

  const [cacheStats] = await db
    .select({
      cachedEntries: count(),
      tokensSaved: sql<number>`COALESCE(SUM(${aiResponseCache.tokensSaved}), 0)`,
    })
    .from(aiResponseCache)
    .where(eq(aiResponseCache.organizationId, organizationId));

  return {
    windowDays: days,
    quotas: quota ?? {
      monthlyTokenLimit: 2_000_000,
      monthlyVoiceMinuteLimit: 1000,
      monthlyMessageLimit: 10_000,
      softAlertPercent: 80,
      hardStopEnabled: false,
    },
    summary: {
      totalTokens: Number(totals?.totalTokens ?? 0),
      promptTokens: Number(totals?.promptTokens ?? 0),
      completionTokens: Number(totals?.completionTokens ?? 0),
      totalVoiceMinutes: Math.round(Number(totals?.totalVoiceSeconds ?? 0) / 60),
      estimatedCostUsd: Number(totals?.totalCostUsd ?? 0),
      totalRequests: Number(totals?.totalRequests ?? 0),
      tokensSavedByCache: Number(cacheStats?.tokensSaved ?? 0),
      cachedEntries: Number(cacheStats?.cachedEntries ?? 0),
    },
    byProvider: byProvider.map((row) => ({
      ...row,
      totalTokens: Number(row.totalTokens),
      voiceSeconds: Number(row.voiceSeconds),
      estimatedCostUsd: Number(row.estimatedCostUsd),
    })),
    byUser: byUser.map((row) => ({
      ...row,
      totalTokens: Number(row.totalTokens),
      voiceSeconds: Number(row.voiceSeconds),
    })),
  };
}

/** Updates monthly AI, voice, and messaging quota thresholds for the organization. */
export async function updateOrgQuotas(
  db: AuraDatabase,
  actor: AuthActor,
  input: UpdateOrgQuotasBody,
  ipAddress?: string,
) {
  const [existing] = await db
    .select({ id: orgQuotas.id })
    .from(orgQuotas)
    .where(eq(orgQuotas.organizationId, actor.organizationId))
    .limit(1);

  if (!existing) {
    await db.insert(orgQuotas).values({
      organizationId: actor.organizationId,
      monthlyTokenLimit: input.monthlyTokenLimit ?? 2_000_000,
      monthlyVoiceMinuteLimit: input.monthlyVoiceMinuteLimit ?? 1000,
      monthlyMessageLimit: input.monthlyMessageLimit ?? 10_000,
      softAlertPercent: input.softAlertPercent ?? 80,
      hardStopEnabled: input.hardStopEnabled ?? false,
    });
  } else {
    const patch: Partial<typeof orgQuotas.$inferInsert> = {};
    if (input.monthlyTokenLimit !== undefined) patch.monthlyTokenLimit = input.monthlyTokenLimit;
    if (input.monthlyVoiceMinuteLimit !== undefined) {
      patch.monthlyVoiceMinuteLimit = input.monthlyVoiceMinuteLimit;
    }
    if (input.monthlyMessageLimit !== undefined) {
      patch.monthlyMessageLimit = input.monthlyMessageLimit;
    }
    if (input.softAlertPercent !== undefined) patch.softAlertPercent = input.softAlertPercent;
    if (input.hardStopEnabled !== undefined) patch.hardStopEnabled = input.hardStopEnabled;

    if (Object.keys(patch).length > 0) {
      await db
        .update(orgQuotas)
        .set(patch)
        .where(eq(orgQuotas.organizationId, actor.organizationId));
    }
  }

  await recordSecurityAudit(db, {
    organizationId: actor.organizationId,
    actorUserId: actor.id,
    action: 'admin.quotas_updated',
    resourceType: 'org_quotas',
    resourceId: actor.organizationId,
    ipAddress,
    metadata: { ...input },
  });

  const [updated] = await db
    .select()
    .from(orgQuotas)
    .where(eq(orgQuotas.organizationId, actor.organizationId))
    .limit(1);
  return updated;
}

/** Lists paginated security audit log entries scoped to the organization. */
export async function listOrgAuditLogs(
  db: AuraDatabase,
  organizationId: number,
  page: number,
  limit: number,
  actionFilter?: string,
) {
  const offset = (page - 1) * limit;
  const condition = actionFilter
    ? and(
        eq(securityAuditLogs.organizationId, organizationId),
        eq(securityAuditLogs.action, actionFilter),
      )
    : eq(securityAuditLogs.organizationId, organizationId);

  const [totalRow] = await db
    .select({ total: count() })
    .from(securityAuditLogs)
    .where(condition);

  const rows = await db
    .select({
      id: securityAuditLogs.id,
      action: securityAuditLogs.action,
      resourceType: securityAuditLogs.resourceType,
      resourceId: securityAuditLogs.resourceId,
      ipAddress: securityAuditLogs.ipAddress,
      metadata: securityAuditLogs.metadata,
      createdAt: securityAuditLogs.createdAt,
      actorEmail: users.email,
      actorFirstName: users.firstName,
      actorLastName: users.lastName,
    })
    .from(securityAuditLogs)
    .leftJoin(users, eq(securityAuditLogs.actorUserId, users.id))
    .where(condition)
    .orderBy(desc(securityAuditLogs.createdAt))
    .limit(limit)
    .offset(offset);

  return {
    items: rows,
    total: Number(totalRow?.total ?? 0),
  };
}
