import { PaginationQuerySchema } from '@aura/shared';
import { z } from 'zod';

/** Numeric campaign ID route parameter schema. */
export const CampaignIdParamSchema = z.object({
  id: z.coerce.number().int().positive(),
});

/** Route parameters for retrieving call attempts of a bulk contact within a campaign. */
export const ContactAttemptsParamSchema = z.object({
  id: z.coerce.number().int().positive(),
  contactId: z.coerce.number().int().positive(),
});

/** Query parameters for paginated bulk campaign listing. */
export const ListBulkCampaignsQuerySchema = PaginationQuerySchema.extend({
  status: z.string().trim().max(48).optional(),
});

export type ListBulkCampaignsQuery = z.infer<typeof ListBulkCampaignsQuerySchema>;

/** Query parameters for paginated bulk campaign contacts listing. */
export const ListBulkContactsQuerySchema = PaginationQuerySchema.extend({
  status: z.string().trim().max(48).optional(),
});

export type ListBulkContactsQuery = z.infer<typeof ListBulkContactsQuerySchema>;

/** Individual target contact payload for creating a bulk calling campaign. */
export const BulkTargetContactSchema = z.object({
  contactId: z.number().int().positive().optional(),
  name: z.string().trim().max(240).optional(),
  company: z.string().trim().max(200).optional(),
  phone: z.string().trim().max(40).optional(),
  email: z.string().trim().email().max(255).optional().or(z.literal('')),
  extraJson: z.record(z.unknown()).optional(),
});

export type BulkTargetContactInput = z.infer<typeof BulkTargetContactSchema>;

/** Request body for creating a bulk calling campaign with target contacts. */
export const CreateBulkCampaignSchema = z.object({
  name: z.string().trim().min(1).max(200),
  maxAttempts: z.number().int().min(1).max(5).default(2),
  retryDelayMin: z.number().int().min(1).max(1440).default(30),
  gapSeconds: z.number().int().min(1).max(3600).default(20),
  sarvamSettings: z.record(z.unknown()).optional(),
  contacts: z.array(BulkTargetContactSchema).min(1).max(500),
});

export type CreateBulkCampaignBody = z.infer<typeof CreateBulkCampaignSchema>;

/** Request body for starting or pausing a bulk calling campaign. */
export const ToggleBulkCampaignSchema = z.object({
  enabled: z.boolean(),
});

export type ToggleBulkCampaignBody = z.infer<typeof ToggleBulkCampaignSchema>;

/** Request body for updating bulk campaign schedule/retry settings. */
export const UpdateBulkCampaignSettingsSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  maxAttempts: z.number().int().min(1).max(5).optional(),
  retryDelayMin: z.number().int().min(1).max(1440).optional(),
  gapSeconds: z.number().int().min(1).max(3600).optional(),
  sarvamSettings: z.record(z.unknown()).optional(),
});

export type UpdateBulkCampaignSettingsBody = z.infer<typeof UpdateBulkCampaignSettingsSchema>;
