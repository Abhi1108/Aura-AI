import type { ApiSuccessResponse } from '@aura/shared';
import type { FastifyInstance } from 'fastify';
import { requireAuth } from '../../middleware/auth';
import { inboxEvents, type InboxMessageEvent } from './events';
import {
  GetThreadQuerySchema,
  InboxReplyBodySchema,
  ListInboxQuerySchema,
  ListMetaCommentsQuerySchema,
  ReplyMetaCommentBodySchema,
  SetMetaCommentVisibilityBodySchema,
} from './schema';
import {
  getInboxThread,
  listMetaComments,
  listUnifiedInbox,
  replyToOrgMetaComment,
  sendInboxReply,
  setOrgMetaCommentVisibility,
  type InboxServiceOptions,
} from './service';

const SSE_HEARTBEAT_MS = 25_000;

/** Optional plugin configuration for inbox routes (e.g. test fetch injection). */
export type InboxRoutesOptions = InboxServiceOptions;

/**
 * Registers Omnichannel Inbox & SSE stream routes under /api/v1/inbox.
 * All endpoints require authentication and enforce strict organizationId scoping.
 */
export async function registerInboxRoutes(
  app: FastifyInstance,
  options: InboxRoutesOptions = {},
): Promise<void> {
  await app.register(
    async (inboxApp) => {
      inboxApp.addHook('preHandler', requireAuth);

      inboxApp.get('/', async (request) => {
        const query = ListInboxQuerySchema.parse(request.query);
        const result = await listUnifiedInbox(
          inboxApp.db,
          request.authUser!.organizationId,
          query,
        );
        return {
          data: result.items,
          meta: {
            page: query.page,
            limit: query.limit,
            total: result.total,
          },
        };
      });

      inboxApp.get('/thread', async (request) => {
        const query = GetThreadQuerySchema.parse(request.query);
        const thread = await getInboxThread(
          inboxApp.db,
          request.authUser!.organizationId,
          query,
        );
        const response: ApiSuccessResponse<typeof thread> = { data: thread };
        return response;
      });

      inboxApp.post('/reply', async (request, reply) => {
        const body = InboxReplyBodySchema.parse(request.body);
        const result = await sendInboxReply(
          inboxApp.db,
          request.authUser!,
          body,
          inboxApp.env.ENCRYPTION_KEY,
          options,
        );
        const response: ApiSuccessResponse<typeof result> = { data: result };
        return reply.code(201).send(response);
      });

      inboxApp.get('/stream', async (request, reply) => {
        const organizationId = request.authUser!.organizationId;
        reply.hijack();

        const existingHeaders: Record<string, string | string[] | number> = {};
        for (const [key, value] of Object.entries(reply.getHeaders())) {
          if (value !== undefined) {
            existingHeaders[key] = value as string | string[] | number;
          }
        }

        reply.raw.writeHead(200, {
          ...existingHeaders,
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        });

        reply.raw.write(
          `event: connected\ndata: ${JSON.stringify({ organizationId, connectedAt: new Date().toISOString() })}\n\n`,
        );

        let closed = false;
        const onMessage = (event: InboxMessageEvent) => {
          if (closed || event.organizationId !== organizationId) return;
          reply.raw.write(`event: message\ndata: ${JSON.stringify(event)}\n\n`);
        };

        const heartbeat = setInterval(() => {
          if (closed) return;
          reply.raw.write(': keepalive\n\n');
        }, SSE_HEARTBEAT_MS);
        heartbeat.unref();

        const cleanup = () => {
          if (closed) return;
          closed = true;
          clearInterval(heartbeat);
          inboxEvents.offMessage(onMessage);
          if (!reply.raw.writableEnded) {
            reply.raw.end();
          }
        };

        inboxEvents.onMessage(onMessage);
        request.raw.on('close', cleanup);
        reply.raw.on('close', cleanup);
      });

      inboxApp.get('/meta/comments', async (request) => {
        const query = ListMetaCommentsQuerySchema.parse(request.query);
        const result = await listMetaComments(
          inboxApp.db,
          request.authUser!.organizationId,
          query,
        );
        return {
          data: result.items,
          meta: {
            page: query.page,
            limit: query.limit,
            total: result.total,
          },
        };
      });

      inboxApp.post('/meta/comments/reply', async (request) => {
        const body = ReplyMetaCommentBodySchema.parse(request.body);
        const updated = await replyToOrgMetaComment(
          inboxApp.db,
          request.authUser!,
          body,
          inboxApp.env.ENCRYPTION_KEY,
          options,
        );
        const response: ApiSuccessResponse<typeof updated> = { data: updated };
        return response;
      });

      inboxApp.post('/meta/comments/visibility', async (request) => {
        const body = SetMetaCommentVisibilityBodySchema.parse(request.body);
        const updated = await setOrgMetaCommentVisibility(
          inboxApp.db,
          request.authUser!,
          body,
          inboxApp.env.ENCRYPTION_KEY,
          options,
        );
        const response: ApiSuccessResponse<typeof updated> = { data: updated };
        return response;
      });
    },
    { prefix: '/inbox' },
  );
}
