import type { AppRole } from '@aura/shared';
import type { FastifyReply } from 'fastify';
import { SignJWT, jwtVerify } from 'jose';
import type { AppEnv } from '../config/env';

export const ACCESS_COOKIE_NAME = 'aura_access';
export const REFRESH_COOKIE_NAME = 'aura_refresh';
export const ACCESS_TTL_SECONDS = 15 * 60;
export const REFRESH_TTL_SECONDS = 30 * 24 * 60 * 60;

export interface AccessTokenPayload {
  sub: string;
  orgId: number;
  role: AppRole;
}

export interface RefreshTokenPayload {
  sub: string;
  orgId: number;
  sid: number;
}

function encodeSecret(secret: string): Uint8Array {
  return new TextEncoder().encode(secret);
}

/** Signs a short-lived JWT access token bound to user, organization, and role. */
export async function signAccessToken(
  payload: AccessTokenPayload,
  secret: string,
): Promise<string> {
  return new SignJWT({ orgId: payload.orgId, role: payload.role })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setExpirationTime(`${ACCESS_TTL_SECONDS}s`)
    .sign(encodeSecret(secret));
}

/** Verifies an access JWT and returns normalized claims. */
export async function verifyAccessToken(
  token: string,
  secret: string,
): Promise<AccessTokenPayload> {
  const { payload } = await jwtVerify(token, encodeSecret(secret));
  if (!payload.sub || typeof payload.orgId !== 'number' || typeof payload.role !== 'string') {
    throw new Error('Malformed access token claims');
  }
  return {
    sub: payload.sub,
    orgId: payload.orgId,
    role: payload.role as AppRole,
  };
}

/** Signs a long-lived refresh JWT referencing a persisted session row. */
export async function signRefreshToken(
  payload: RefreshTokenPayload,
  secret: string,
): Promise<string> {
  return new SignJWT({ orgId: payload.orgId, sid: payload.sid })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setExpirationTime(`${REFRESH_TTL_SECONDS}s`)
    .sign(encodeSecret(secret));
}

/** Verifies a refresh JWT and returns session claims. */
export async function verifyRefreshToken(
  token: string,
  secret: string,
): Promise<RefreshTokenPayload> {
  const { payload } = await jwtVerify(token, encodeSecret(secret));
  if (!payload.sub || typeof payload.orgId !== 'number' || typeof payload.sid !== 'number') {
    throw new Error('Malformed refresh token claims');
  }
  return {
    sub: payload.sub,
    orgId: payload.orgId,
    sid: payload.sid,
  };
}

function resolveCookieSecure(env: AppEnv): boolean {
  if (env.COOKIE_SECURE === 'true') return true;
  if (env.COOKIE_SECURE === 'false') return false;
  return env.NODE_ENV === 'production';
}

/** Sets HTTP-only access and refresh session cookies on the Fastify reply. */
export function setAuthCookies(
  reply: FastifyReply,
  accessToken: string,
  refreshToken: string,
  env: AppEnv,
): void {
  const secure = resolveCookieSecure(env);
  reply.setCookie(ACCESS_COOKIE_NAME, accessToken, {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/',
    maxAge: ACCESS_TTL_SECONDS,
  });
  reply.setCookie(REFRESH_COOKIE_NAME, refreshToken, {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/api/v1/auth',
    maxAge: REFRESH_TTL_SECONDS,
  });
}

/** Clears both authentication cookies on logout or session failure. */
export function clearAuthCookies(reply: FastifyReply, env: AppEnv): void {
  const secure = resolveCookieSecure(env);
  reply.clearCookie(ACCESS_COOKIE_NAME, {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/',
  });
  reply.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/api/v1/auth',
  });
}
