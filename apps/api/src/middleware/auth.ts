import { and, eq, users } from '@aura/db';
import { hasRequiredRole, normalizeRole, type AppRole } from '@aura/shared';
import type { FastifyRequest, preHandlerHookHandler } from 'fastify';
import { ACCESS_COOKIE_NAME, verifyAccessToken } from '../lib/jwt';
import { AppError } from '../plugins/error-handler';

export interface AuthActor {
  id: number;
  organizationId: number;
  branchId: number | null;
  email: string;
  username: string | null;
  firstName: string;
  lastName: string;
  role: AppRole;
}

declare module 'fastify' {
  interface FastifyRequest {
    authUser?: AuthActor;
  }
}

function extractAccessToken(request: FastifyRequest): string | null {
  const cookieToken = request.cookies?.[ACCESS_COOKIE_NAME];
  if (cookieToken) return cookieToken;

  const authHeader = request.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  return null;
}

/**
 * Verifies a signed JWT access token and loads the active tenant-scoped user.
 * Rejects unauthenticated or deactivated accounts without any fallback user lookup.
 */
export const requireAuth: preHandlerHookHandler = async (request) => {
  const token = extractAccessToken(request);
  if (!token) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Authentication is required');
  }

  let claims;
  try {
    claims = await verifyAccessToken(token, request.server.env.JWT_ACCESS_SECRET);
  } catch {
    throw new AppError(401, 'INVALID_TOKEN', 'Session token is invalid or expired');
  }

  const userId = Number(claims.sub);
  if (!Number.isInteger(userId) || userId <= 0) {
    throw new AppError(401, 'INVALID_TOKEN', 'Invalid user subject in token');
  }

  const [user] = await request.server.db
    .select({
      id: users.id,
      organizationId: users.organizationId,
      branchId: users.branchId,
      email: users.email,
      username: users.username,
      firstName: users.firstName,
      lastName: users.lastName,
      role: users.role,
      isActive: users.isActive,
    })
    .from(users)
    .where(and(eq(users.id, userId), eq(users.organizationId, claims.orgId)))
    .limit(1);

  if (!user || !user.isActive) {
    throw new AppError(401, 'ACCOUNT_INACTIVE', 'Account is inactive or unavailable');
  }

  request.authUser = {
    id: user.id,
    organizationId: user.organizationId,
    branchId: user.branchId,
    email: user.email,
    username: user.username,
    firstName: user.firstName,
    lastName: user.lastName,
    role: normalizeRole(user.role),
  };
};

/** Returns a preHandler ensuring the authenticated user holds one of the allowed roles. */
export function requireRole(...allowedRoles: AppRole[]): preHandlerHookHandler {
  return async (request) => {
    if (!request.authUser) {
      throw new AppError(401, 'UNAUTHENTICATED', 'Authentication is required');
    }
    if (!hasRequiredRole(request.authUser.role, allowedRoles)) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to perform this action');
    }
  };
}
