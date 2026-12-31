import type { ApiSuccessResponse } from '@aura/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { clearAuthCookies, REFRESH_COOKIE_NAME, setAuthCookies } from '../../lib/jwt';
import { requireAuth } from '../../middleware/auth';
import { AppError } from '../../plugins/error-handler';
import { AcceptInviteSchema, LoginBodySchema, UpdateProfileSchema } from './schema';
import {
  acceptUserInvite,
  getCurrentProfile,
  loginWithPassword,
  logoutUserSession,
  refreshUserSession,
  updateCurrentProfile,
  type AuthUserDto,
} from './service';

function extractMeta(request: FastifyRequest) {
  return {
    ipAddress: request.ip,
    userAgent: typeof request.headers['user-agent'] === 'string'
      ? request.headers['user-agent']
      : undefined,
  };
}

/** Registers authentication and self-profile routes under /api/v1/auth. */
export async function registerAuthRoutes(app: FastifyInstance): Promise<void> {
  app.post(
    '/login',
    {
      config: {
        rateLimit: { max: 40, timeWindow: '1 minute' },
      },
    },
    async (request, reply) => {
      const body = LoginBodySchema.parse(request.body);
      const result = await loginWithPassword(app.db, app.env, body, extractMeta(request));
      setAuthCookies(reply, result.accessToken, result.refreshToken, app.env);

      const response: ApiSuccessResponse<{ user: AuthUserDto }> = {
        data: { user: result.user },
      };
      return response;
    },
  );

  app.post('/refresh', async (request, reply) => {
    const refreshToken = request.cookies?.[REFRESH_COOKIE_NAME];
    if (!refreshToken) {
      clearAuthCookies(reply, app.env);
      throw new AppError(401, 'MISSING_REFRESH_TOKEN', 'Refresh session cookie is missing');
    }

    try {
      const result = await refreshUserSession(app.db, app.env, refreshToken, extractMeta(request));
      setAuthCookies(reply, result.accessToken, result.refreshToken, app.env);
      const response: ApiSuccessResponse<{ user: AuthUserDto }> = {
        data: { user: result.user },
      };
      return response;
    } catch (err) {
      clearAuthCookies(reply, app.env);
      throw err;
    }
  });

  app.post('/logout', async (request, reply) => {
    const refreshToken = request.cookies?.[REFRESH_COOKIE_NAME];
    await logoutUserSession(
      app.db,
      app.env,
      refreshToken,
      request.authUser?.id ?? null,
      request.authUser?.organizationId ?? null,
      extractMeta(request),
    );
    clearAuthCookies(reply, app.env);

    const response: ApiSuccessResponse<{ loggedOut: true }> = {
      data: { loggedOut: true },
    };
    return response;
  });

  app.post('/accept-invite', async (request, reply) => {
    const body = AcceptInviteSchema.parse(request.body);
    const result = await acceptUserInvite(app.db, app.env, body, extractMeta(request));
    setAuthCookies(reply, result.accessToken, result.refreshToken, app.env);

    const response: ApiSuccessResponse<{ user: AuthUserDto }> = {
      data: { user: result.user },
    };
    return reply.code(201).send(response);
  });

  app.get('/me', { preHandler: [requireAuth] }, async (request) => {
    const actor = request.authUser!;
    const user = await getCurrentProfile(app.db, actor.id, actor.organizationId);
    const response: ApiSuccessResponse<{ user: AuthUserDto }> = {
      data: { user },
    };
    return response;
  });

  app.patch('/me', { preHandler: [requireAuth] }, async (request) => {
    const actor = request.authUser!;
    const body = UpdateProfileSchema.parse(request.body);
    const user = await updateCurrentProfile(app.db, actor.id, actor.organizationId, body);
    const response: ApiSuccessResponse<{ user: AuthUserDto }> = {
      data: { user },
    };
    return response;
  });
}
