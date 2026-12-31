import { PaginationQuerySchema } from '@aura/shared';
import { z } from 'zod';

export const DIALER_PROVIDERS = ['sarvam'] as const;
export const CALL_DIRECTIONS = ['outbound', 'inbound'] as const;

/** Numeric ID route parameter schema. */
export const IdParamSchema = z.object({
  id: z.coerce.number().int().positive(),
});

/** Query parameters for listing callable leads in the browser dialer. */
export const DialerLeadsQuerySchema = PaginationQuerySchema.extend({
  branchId: z.coerce.number().int().positive().optional(),
  search: z.string().trim().max(160).optional(),
});

export type DialerLeadsQuery = z.infer<typeof DialerLeadsQuerySchema>;

/** Request body for initiating an outbound call from the dialer. */
export const CreateDialerCallSchema = z
  .object({
    contactId: z.number().int().positive().optional(),
    toPhone: z.string().trim().min(5).max(40).optional(),
    fromPhone: z.string().trim().max(40).optional(),
    provider: z.enum(DIALER_PROVIDERS).default('sarvam'),
    branchId: z.number().int().positive().nullable().optional(),
    bookingType: z.string().trim().min(1).max(64).default('clinic_consultation'),
    leadName: z.string().trim().max(240).optional(),
    agentName: z.string().trim().max(120).optional(),
    companyName: z.string().trim().max(200).optional(),
    dispatch: z.boolean().default(true),
  })
  .refine((v) => Boolean(v.contactId || v.toPhone), {
    message: 'Either contactId or toPhone is required',
  });

export type CreateDialerCallBody = z.infer<typeof CreateDialerCallSchema>;

/** Request body for updating disposition, outcome, notes, or status on a call. */
export const UpdateDialerCallSchema = z.object({
  status: z.string().trim().min(1).max(48).optional(),
  outcome: z.string().trim().max(80).nullable().optional(),
  disposition: z.string().trim().max(80).nullable().optional(),
  sentiment: z.string().trim().max(48).nullable().optional(),
  notes: z.string().max(10_000).nullable().optional(),
  transcriptSummary: z.string().max(10_000).nullable().optional(),
  durationSecs: z.number().int().min(0).max(86_400).optional(),
  recordingUrl: z.string().trim().max(512).nullable().optional(),
  doNotCall: z.boolean().optional(),
});

export type UpdateDialerCallBody = z.infer<typeof UpdateDialerCallSchema>;

/** Query parameters for filtered, paginated call review history. */
export const CallReviewListQuerySchema = PaginationQuerySchema.extend({
  provider: z.enum(DIALER_PROVIDERS).optional(),
  direction: z.enum(CALL_DIRECTIONS).optional(),
  branchId: z.coerce.number().int().positive().optional(),
  status: z.string().trim().max(48).optional(),
  outcome: z.string().trim().max(80).optional(),
  search: z.string().trim().max(160).optional(),
});

export type CallReviewListQuery = z.infer<typeof CallReviewListQuerySchema>;

/** Request body for AI transcript analysis and summarization. */
export const TranscribeCallSchema = z.object({
  provider: z.enum(['gemini']).default('gemini'),
  model: z.string().trim().min(1).max(80).optional(),
  transcriptText: z.string().trim().max(50_000).optional(),
});

export type TranscribeCallBody = z.infer<typeof TranscribeCallSchema>;

/** Query parameters accepted on telephony webhooks. */
export const WebhookQuerySchema = z.object({
  secret: z.string().trim().max(255).optional(),
  orgId: z.coerce.number().int().positive().optional(),
  callUuid: z.string().trim().max(160).optional(),
  to: z.string().trim().max(40).optional(),
});

export type WebhookQuery = z.infer<typeof WebhookQuerySchema>;
