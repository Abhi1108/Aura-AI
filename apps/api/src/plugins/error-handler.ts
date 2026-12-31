import { AiGatewayError } from '@aura/ai';
import type { FastifyError, FastifyInstance } from 'fastify';
import type { ApiErrorResponse } from '@aura/shared';
import { ZodError } from 'zod';

/** Base application error carrying HTTP status and machine-readable error code. */
export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

/** Registers centralized error and 404 handlers matching the standard API error envelope. */
export function registerErrorHandlers(app: FastifyInstance, isProduction: boolean): void {
  app.setNotFoundHandler(async (request, reply) => {
    const body: ApiErrorResponse = {
      error: {
        code: 'NOT_FOUND',
        message: `Route ${request.method} ${request.url} not found`,
      },
    };
    return reply.code(404).send(body);
  });

  app.setErrorHandler((error: FastifyError | AppError | ZodError, request, reply) => {
    if (error instanceof ZodError) {
      const body: ApiErrorResponse = {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Request validation failed',
          details: error.issues.map((issue) => ({
            field: issue.path.join('.'),
            message: issue.message,
          })),
        },
      };
      return reply.code(400).send(body);
    }

    if (error instanceof AppError || error instanceof AiGatewayError) {
      const body: ApiErrorResponse = {
        error: {
          code: error.code,
          message: error.message,
        },
      };
      return reply.code(error.statusCode).send(body);
    }

    const statusCode = error.statusCode ?? 500;
    request.log.error({ err: error }, 'Unhandled request error');

    const body: ApiErrorResponse = {
      error: {
        code: error.code ?? 'INTERNAL_ERROR',
        message:
          statusCode >= 500 && isProduction
            ? 'Internal server error'
            : error.message || 'Internal server error',
      },
    };
    return reply.code(statusCode).send(body);
  });
}
