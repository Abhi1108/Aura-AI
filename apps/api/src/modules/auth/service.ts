import {
  and,
  branches,
  eq,
  gt,
  isNull,
  or,
  organizations,
  userInvites,
  userSessions,
  users,
  type AuraDatabase,
} from '@aura/db';
import { normalizeRole, type AppRole } from '@aura/shared';
import type { AppEnv } from '../../config/env';
import { recordSecurityAudit } from '../../lib/audit';
import { generateOpaqueToken, sha256Hex } from '../../lib/crypto';
import {
  REFRESH_TTL_SECONDS,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from '../../lib/jwt';
import { hashPassword, verifyPassword } from '../../lib/password';
import { AppError } from '../../plugins/error-handler';
import type { AcceptInviteBody, LoginBody, UpdateProfileBody } from './schema';

export interface RequestMeta {
  ipAddress?: string;
  userAgent?: string;
}

export interface AuthUserDto {
  id: number;
  organizationId: number;
  organizationName: string;
  branchId: number | null;
  username: string | null;
  email: string;
  phone: string | null;
  firstName: string;
  lastName: string;
  role: AppRole;
  isActive: boolean;
  isVerified: boolean;
  onboardingCompleted: boolean;
}

export interface AuthSessionResult {
  user: AuthUserDto;
  accessToken: string;
  refreshToken: string;
}

async function issueSessionTokens(
  db: AuraDatabase,
  env: AppEnv,
  user: {
    id: number;
    organizationId: number;
    role: string;
  },
  meta: RequestMeta,
): Promise<{ accessToken: string; refreshToken: string }> {
  const role = normalizeRole(user.role);
  const rawOpaque = generateOpaqueToken(32);
  const refreshTokenHash = sha256Hex(rawOpaque);
  const expiresAt = new Date(Date.now() + REFRESH_TTL_SECONDS * 1000);

  const [session] = await db
    .insert(userSessions)
    .values({
      userId: user.id,
      organizationId: user.organizationId,
      refreshTokenHash,
      ipAddress: meta.ipAddress ?? null,
      userAgent: meta.userAgent ?? null,
      expiresAt,
    })
    .$returningId();

  if (!session?.id) {
    throw new AppError(500, 'SESSION_CREATE_FAILED', 'Unable to create session');
  }

  const [accessToken, refreshToken] = await Promise.all([
    signAccessToken(
      { sub: String(user.id), orgId: user.organizationId, role },
      env.JWT_ACCESS_SECRET,
    ),
    signRefreshToken(
      { sub: String(user.id), orgId: user.organizationId, sid: session.id },
      env.JWT_REFRESH_SECRET,
    ),
  ]);

  return { accessToken, refreshToken };
}

function toAuthUserDto(
  row: {
    id: number;
    organizationId: number;
    branchId: number | null;
    username: string | null;
    email: string;
    phone: string | null;
    firstName: string;
    lastName: string;
    role: string;
    isActive: boolean;
    isVerified: boolean;
    onboardingCompleted: boolean;
  },
  organizationName: string,
): AuthUserDto {
  return {
    id: row.id,
    organizationId: row.organizationId,
    organizationName,
    branchId: row.branchId,
    username: row.username,
    email: row.email,
    phone: row.phone,
    firstName: row.firstName,
    lastName: row.lastName,
    role: normalizeRole(row.role),
    isActive: row.isActive,
    isVerified: row.isVerified,
    onboardingCompleted: row.onboardingCompleted,
  };
}

/** Authenticates a user by email or username and issues signed session tokens. */
export async function loginWithPassword(
  db: AuraDatabase,
  env: AppEnv,
  input: LoginBody,
  meta: RequestMeta,
): Promise<AuthSessionResult> {
  const normalized = input.identifier.trim().toLowerCase();

  const [found] = await db
    .select({
      user: users,
      orgName: organizations.name,
      orgActive: organizations.isActive,
    })
    .from(users)
    .innerJoin(organizations, eq(users.organizationId, organizations.id))
    .where(or(eq(users.email, normalized), eq(users.username, normalized)))
    .limit(1);

  if (!found || !(await verifyPassword(input.password, found.user.passwordHash))) {
    await recordSecurityAudit(db, {
      organizationId: found?.user.organizationId ?? null,
      actorUserId: found?.user.id ?? null,
      action: 'auth.login_failed',
      resourceType: 'user',
      resourceId: found?.user.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email/username or password');
  }

  if (!found.user.isActive || !found.orgActive) {
    throw new AppError(403, 'ACCOUNT_DISABLED', 'This account or organization is inactive');
  }

  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, found.user.id));

  const tokens = await issueSessionTokens(db, env, found.user, meta);
  await recordSecurityAudit(db, {
    organizationId: found.user.organizationId,
    actorUserId: found.user.id,
    action: 'auth.login_success',
    resourceType: 'user',
    resourceId: found.user.id,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return {
    user: toAuthUserDto(found.user, found.orgName),
    ...tokens,
  };
}

/** Rotates a valid refresh token session and returns fresh access + refresh JWTs. */
export async function refreshUserSession(
  db: AuraDatabase,
  env: AppEnv,
  rawRefreshToken: string,
  meta: RequestMeta,
): Promise<AuthSessionResult> {
  let claims;
  try {
    claims = await verifyRefreshToken(rawRefreshToken, env.JWT_REFRESH_SECRET);
  } catch {
    throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Refresh session is invalid or expired');
  }

  const userId = Number(claims.sub);
  const now = new Date();

  const [session] = await db
    .select()
    .from(userSessions)
    .where(
      and(
        eq(userSessions.id, claims.sid),
        eq(userSessions.userId, userId),
        eq(userSessions.organizationId, claims.orgId),
        isNull(userSessions.revokedAt),
        gt(userSessions.expiresAt, now),
      ),
    )
    .limit(1);

  if (!session) {
    throw new AppError(401, 'SESSION_REVOKED', 'Session has been revoked or expired');
  }

  const [found] = await db
    .select({
      user: users,
      orgName: organizations.name,
      orgActive: organizations.isActive,
    })
    .from(users)
    .innerJoin(organizations, eq(users.organizationId, organizations.id))
    .where(and(eq(users.id, userId), eq(users.organizationId, claims.orgId)))
    .limit(1);

  if (!found || !found.user.isActive || !found.orgActive) {
    throw new AppError(401, 'ACCOUNT_INACTIVE', 'Account is inactive');
  }

  await db.update(userSessions).set({ revokedAt: now }).where(eq(userSessions.id, session.id));
  const tokens = await issueSessionTokens(db, env, found.user, meta);

  return {
    user: toAuthUserDto(found.user, found.orgName),
    ...tokens,
  };
}

/** Revokes the caller's refresh session if present. */
export async function logoutUserSession(
  db: AuraDatabase,
  env: AppEnv,
  rawRefreshToken: string | undefined,
  actorId: number | null,
  orgId: number | null,
  meta: RequestMeta,
): Promise<void> {
  if (rawRefreshToken) {
    try {
      const claims = await verifyRefreshToken(rawRefreshToken, env.JWT_REFRESH_SECRET);
      await db
        .update(userSessions)
        .set({ revokedAt: new Date() })
        .where(and(eq(userSessions.id, claims.sid), eq(userSessions.userId, Number(claims.sub))));
    } catch {
      // Token may already be expired; cookies are still cleared by the router.
    }
  }

  if (actorId) {
    await recordSecurityAudit(db, {
      organizationId: orgId,
      actorUserId: actorId,
      action: 'auth.logout',
      resourceType: 'user',
      resourceId: actorId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
  }
}

/** Returns the authenticated user's profile and active organization details. */
export async function getCurrentProfile(
  db: AuraDatabase,
  userId: number,
  organizationId: number,
): Promise<AuthUserDto> {
  const [found] = await db
    .select({
      user: users,
      orgName: organizations.name,
    })
    .from(users)
    .innerJoin(organizations, eq(users.organizationId, organizations.id))
    .where(and(eq(users.id, userId), eq(users.organizationId, organizationId)))
    .limit(1);

  if (!found) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User profile not found');
  }
  return toAuthUserDto(found.user, found.orgName);
}

/** Updates only the authenticated user's own profile fields within their tenant. */
export async function updateCurrentProfile(
  db: AuraDatabase,
  userId: number,
  organizationId: number,
  input: UpdateProfileBody,
): Promise<AuthUserDto> {
  const updateValues: Partial<typeof users.$inferInsert> = {};
  if (input.firstName !== undefined) updateValues.firstName = input.firstName;
  if (input.lastName !== undefined) updateValues.lastName = input.lastName;
  if (input.phone !== undefined) updateValues.phone = input.phone;
  if (input.onboardingCompleted !== undefined) {
    updateValues.onboardingCompleted = input.onboardingCompleted;
  }

  if (Object.keys(updateValues).length > 0) {
    await db
      .update(users)
      .set(updateValues)
      .where(and(eq(users.id, userId), eq(users.organizationId, organizationId)));
  }

  return getCurrentProfile(db, userId, organizationId);
}

/** Accepts a single-use team invite token, creates the user, and opens a session. */
export async function acceptUserInvite(
  db: AuraDatabase,
  env: AppEnv,
  input: AcceptInviteBody,
  meta: RequestMeta,
): Promise<AuthSessionResult> {
  const tokenHash = sha256Hex(input.token);
  const now = new Date();

  const [invite] = await db
    .select()
    .from(userInvites)
    .where(
      and(
        eq(userInvites.tokenHash, tokenHash),
        isNull(userInvites.acceptedAt),
        gt(userInvites.expiresAt, now),
      ),
    )
    .limit(1);

  if (!invite) {
    throw new AppError(400, 'INVALID_INVITE', 'Invite link is invalid or has expired');
  }

  const passwordHash = await hashPassword(input.password);
  const normalizedEmail = invite.email.toLowerCase();

  const createdUserId = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    if (existing) {
      throw new AppError(409, 'USER_EXISTS', 'An account with this email already exists');
    }

    let branchId = invite.branchId;
    if (!branchId) {
      const [defaultBranch] = await tx
        .select({ id: branches.id })
        .from(branches)
        .where(eq(branches.organizationId, invite.organizationId))
        .limit(1);
      branchId = defaultBranch?.id ?? null;
    }

    const [inserted] = await tx
      .insert(users)
      .values({
        organizationId: invite.organizationId,
        branchId,
        email: normalizedEmail,
        firstName: input.firstName,
        lastName: input.lastName,
        phone: input.phone ?? null,
        passwordHash,
        role: invite.role,
        isActive: true,
        isVerified: true,
        onboardingCompleted: true,
      })
      .$returningId();

    if (!inserted?.id) {
      throw new AppError(500, 'USER_CREATE_FAILED', 'Failed to create invited user');
    }

    await tx
      .update(userInvites)
      .set({ acceptedAt: now })
      .where(eq(userInvites.id, invite.id));

    return inserted.id;
  });

  const [found] = await db
    .select({
      user: users,
      orgName: organizations.name,
    })
    .from(users)
    .innerJoin(organizations, eq(users.organizationId, organizations.id))
    .where(eq(users.id, createdUserId))
    .limit(1);

  if (!found) {
    throw new AppError(500, 'USER_LOOKUP_FAILED', 'Unable to load created user');
  }

  const tokens = await issueSessionTokens(db, env, found.user, meta);
  await recordSecurityAudit(db, {
    organizationId: found.user.organizationId,
    actorUserId: found.user.id,
    action: 'auth.invite_accepted',
    resourceType: 'user_invite',
    resourceId: invite.id,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return {
    user: toAuthUserDto(found.user, found.orgName),
    ...tokens,
  };
}
