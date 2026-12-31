import { z } from 'zod';

/** Route param schema for public unsubscribe tokens. */
export const UnsubscribeTokenParamSchema = z.object({
  token: z.string().trim().min(8).max(96),
});

/** Request body for public one-click or preference-based unsubscribe. */
export const PublicUnsubscribeBodySchema = z
  .object({
    channel: z.enum(['email', 'whatsapp', 'voice', 'all']).optional(),
    emailOptIn: z.boolean().optional(),
    whatsappOptIn: z.boolean().optional(),
    voiceOptIn: z.boolean().optional(),
    dnd: z.boolean().optional(),
  })
  .optional()
  .default({});

export type PublicUnsubscribeBody = z.infer<typeof PublicUnsubscribeBodySchema>;

/** Query parameters for looking up a consent record inside an organization. */
export const ConsentLookupQuerySchema = z
  .object({
    email: z.string().trim().email().max(255).optional(),
    phoneE164: z.string().trim().min(5).max(40).optional(),
    phone: z.string().trim().min(5).max(40).optional(),
  })
  .refine((v) => Boolean(v.email || v.phoneE164 || v.phone), {
    message: 'Provide at least email or phoneE164',
  });

export type ConsentLookupQuery = z.infer<typeof ConsentLookupQuerySchema>;

/** Authenticated request body for updating channel opt-ins or global DND. */
export const UpdateConsentBodySchema = z
  .object({
    contactId: z.number().int().positive().optional(),
    email: z.string().trim().email().max(255).optional(),
    phoneE164: z.string().trim().min(5).max(40).optional(),
    phone: z.string().trim().min(5).max(40).optional(),
    emailOptIn: z.boolean().optional(),
    whatsappOptIn: z.boolean().optional(),
    voiceOptIn: z.boolean().optional(),
    dnd: z.boolean().optional(),
    source: z.string().trim().min(1).max(64).optional(),
  })
  .refine((v) => Boolean(v.contactId || v.email || v.phoneE164 || v.phone), {
    message: 'Provide contactId, email, or phoneE164',
  })
  .refine(
    (v) =>
      v.emailOptIn !== undefined ||
      v.whatsappOptIn !== undefined ||
      v.voiceOptIn !== undefined ||
      v.dnd !== undefined,
    {
      message: 'Provide at least one consent preference field to update',
    },
  );

export type UpdateConsentBody = z.infer<typeof UpdateConsentBodySchema>;
