import { z } from 'zod';

/** Query parameters sent by Meta / WhatsApp during webhook subscription handshake. */
export const MetaVerifyQuerySchema = z.object({
  'hub.mode': z.string().optional(),
  'hub.verify_token': z.string().optional(),
  'hub.challenge': z.string().optional(),
  orgId: z.coerce.number().int().positive().optional(),
});

export type MetaVerifyQuery = z.infer<typeof MetaVerifyQuerySchema>;

/** Optional query parameters supported on inbound webhook POST endpoints. */
export const WebhookInboundQuerySchema = z.object({
  orgId: z.coerce.number().int().positive().optional(),
});

export type WebhookInboundQuery = z.infer<typeof WebhookInboundQuerySchema>;

/** Supported inbound webhook platforms. */
export type WebhookPlatform = 'whatsapp' | 'meta' | 'cal';
