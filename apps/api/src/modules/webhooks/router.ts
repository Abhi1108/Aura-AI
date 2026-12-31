import type { FastifyInstance, FastifyRequest } from 'fastify';
import { AppError } from '../../plugins/error-handler';
import { MetaVerifyQuerySchema, WebhookInboundQuerySchema } from './schema';
import {
  processInboundWebhook,
  verifyMetaWebhookChallenge,
  type WebhookServiceOptions,
} from './service';

declare module 'fastify' {
  interface FastifyRequest {
    rawBody?: Buffer;
  }
}

/** Optional configuration for webhook routes (e.g. secret overrides in tests). */
export type WebhookRoutesOptions = WebhookServiceOptions;

function readHeader(request: FastifyRequest, headerName: string): string | undefined {
  const raw = request.headers[headerName.toLowerCase()];
  if (Array.isArray(raw)) return raw[0];
  return typeof raw === 'string' ? raw : undefined;
}

function normalizePayloadRecord(body: unknown): Record<string, unknown> {
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    return body as Record<string, unknown>;
  }
  if (Array.isArray(body)) {
    return { entries: body };
  }
  return {};
}

/**
 * Registers verified inbound webhook routes under /api/v1/webhooks.
 * Uses a plugin-scoped raw-body JSON parser so rawBytes are preserved ONLY inside /webhooks.
 */
export async function registerWebhookRoutes(
  app: FastifyInstance,
  options: WebhookRoutesOptions = {},
): Promise<void> {
  app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (request, body, done) => {
    const buf = Buffer.isBuffer(body) ? body : Buffer.from(body);
    request.rawBody = buf;
    if (buf.length === 0) {
      done(null, {});
      return;
    }
    try {
      const parsed = JSON.parse(buf.toString('utf8')) as unknown;
      done(null, parsed);
    } catch {
      done(new AppError(400, 'INVALID_JSON', 'Invalid JSON webhook payload'), undefined);
    }
  });

  app.get('/whatsapp', async (request, reply) => {
    const query = MetaVerifyQuerySchema.parse(request.query);
    const challenge = await verifyMetaWebhookChallenge(
      app.db,
      'whatsapp',
      query,
      app.env.ENCRYPTION_KEY,
    );
    return reply.code(200).type('text/plain').send(challenge);
  });

  app.get('/meta', async (request, reply) => {
    const query = MetaVerifyQuerySchema.parse(request.query);
    const challenge = await verifyMetaWebhookChallenge(
      app.db,
      'meta',
      query,
      app.env.ENCRYPTION_KEY,
    );
    return reply.code(200).type('text/plain').send(challenge);
  });

  app.post('/whatsapp', async (request, reply) => {
    const query = WebhookInboundQuerySchema.parse(request.query);
    const payload = normalizePayloadRecord(request.body);
    const rawBody = request.rawBody ?? Buffer.from(JSON.stringify(payload));
    const signatureHeader =
      readHeader(request, 'x-hub-signature-256') ?? readHeader(request, 'x-hub-signature');

    const result = await processInboundWebhook(app.db, {
      platform: 'whatsapp',
      rawBody,
      payload,
      signatureHeader,
      orgIdHint: query.orgId,
      encryptionKey: app.env.ENCRYPTION_KEY,
      options,
    });

    return reply.code(200).send({ data: result });
  });

  app.post('/meta', async (request, reply) => {
    const query = WebhookInboundQuerySchema.parse(request.query);
    const payload = normalizePayloadRecord(request.body);
    const rawBody = request.rawBody ?? Buffer.from(JSON.stringify(payload));
    const signatureHeader =
      readHeader(request, 'x-hub-signature-256') ?? readHeader(request, 'x-hub-signature');

    const result = await processInboundWebhook(app.db, {
      platform: 'meta',
      rawBody,
      payload,
      signatureHeader,
      orgIdHint: query.orgId,
      encryptionKey: app.env.ENCRYPTION_KEY,
      options,
    });

    return reply.code(200).send({ data: result });
  });

  app.post('/cal', async (request, reply) => {
    const query = WebhookInboundQuerySchema.parse(request.query);
    const payload = normalizePayloadRecord(request.body);
    const rawBody = request.rawBody ?? Buffer.from(JSON.stringify(payload));
    const signatureHeader = readHeader(request, 'x-cal-signature-256');

    const result = await processInboundWebhook(app.db, {
      platform: 'cal',
      rawBody,
      payload,
      signatureHeader,
      orgIdHint: query.orgId,
      encryptionKey: app.env.ENCRYPTION_KEY,
      options,
    });

    return reply.code(200).send({ data: result });
  });
}
