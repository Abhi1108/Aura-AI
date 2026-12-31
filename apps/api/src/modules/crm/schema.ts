import { z } from 'zod';

export const IdParamSchema = z.object({
  id: z.coerce.number().int().positive(),
});

export const ContactIdParamSchema = z.object({
  contactId: z.coerce.number().int().positive(),
});

export const OrgSlugParamSchema = z.object({
  orgSlug: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(/^[a-z0-9-]+$/i, 'Invalid organization slug'),
});

export const CreateIcpBodySchema = z.object({
  name: z.string().trim().min(1).max(160),
  companySize: z.string().trim().max(80).nullable().optional(),
  roles: z.array(z.string().trim().min(1).max(100)).max(50).optional(),
  industries: z.array(z.string().trim().min(1).max(100)).max(50).optional(),
  markets: z.array(z.string().trim().min(1).max(100)).max(50).optional(),
  filters: z.record(z.string(), z.unknown()).optional(),
  active: z.boolean().default(true),
});

export const UpdateIcpBodySchema = CreateIcpBodySchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  { message: 'At least one field must be provided for update' },
);

export const CreateCampaignBodySchema = z.object({
  name: z.string().trim().min(1).max(180),
  channel: z.string().trim().min(1).max(48).default('email'),
  icpName: z.string().trim().max(160).nullable().optional(),
  status: z.string().trim().min(1).max(48).default('Active'),
  contactedCount: z.coerce.number().int().min(0).default(0),
  responseRate: z.string().trim().max(24).default('0%'),
  config: z.record(z.string(), z.unknown()).optional(),
});

export const UpdateCampaignBodySchema = CreateCampaignBodySchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  { message: 'At least one field must be provided for update' },
);

export const ListOutreachEmailsQuerySchema = z.object({
  status: z.string().trim().max(48).optional(),
  contactId: z.coerce.number().int().positive().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const ComposeOutreachBodySchema = z.object({
  contactId: z.coerce.number().int().positive().optional(),
  toName: z.string().trim().max(160).optional(),
  recipientEmail: z.string().trim().email().max(255).optional(),
  company: z.string().trim().max(160).optional(),
  topic: z.string().trim().max(500).optional(),
  goal: z.string().trim().max(500).optional(),
  tone: z.string().trim().max(80).default('warm, concise, consultative'),
  treatment: z.string().trim().max(200).optional(),
  instructions: z.string().trim().max(1500).optional(),
  provider: z.enum(['gemini']).default('gemini'),
  model: z.string().trim().min(1).max(80).default('gemini-2.5-flash'),
  saveDraft: z.boolean().default(false),
});

export const SendOutreachBodySchema = z.object({
  contactId: z.coerce.number().int().positive().optional(),
  draftId: z.coerce.number().int().positive().optional(),
  recipientEmail: z.string().trim().email().max(255).optional(),
  toName: z.string().trim().max(160).optional(),
  company: z.string().trim().max(160).optional(),
  subject: z.string().trim().min(1).max(512),
  body: z.string().trim().min(1).max(20_000),
});

export const ListProposalsQuerySchema = z.object({
  contactId: z.coerce.number().int().positive().optional(),
});

export const CreateProposalBodySchema = z.object({
  contactId: z.coerce.number().int().positive(),
  title: z.string().trim().min(1).max(255),
  investment: z.coerce.number().int().min(0).default(0),
  roiEstimate: z.coerce.number().int().min(0).default(0),
  services: z.array(z.string().trim().min(1).max(160)).max(50).optional(),
  body: z.string().trim().max(20_000).nullable().optional(),
  status: z.string().trim().min(1).max(48).default('Draft'),
});

export const UpdateProposalBodySchema = z
  .object({
    title: z.string().trim().min(1).max(255).optional(),
    investment: z.coerce.number().int().min(0).optional(),
    roiEstimate: z.coerce.number().int().min(0).optional(),
    services: z.array(z.string().trim().min(1).max(160)).max(50).optional(),
    body: z.string().trim().max(20_000).nullable().optional(),
    status: z.string().trim().min(1).max(48).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'At least one field must be provided for update',
  });

export const ListPlaybooksQuerySchema = z.object({
  channel: z.string().trim().max(48).optional(),
  active: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});

export const CreatePlaybookBodySchema = z.object({
  title: z.string().trim().min(1).max(200),
  channel: z.string().trim().min(1).max(48).default('call'),
  stage: z.string().trim().max(80).nullable().optional(),
  body: z.string().trim().max(20_000).nullable().optional(),
  active: z.boolean().default(true),
});

export const UpdatePlaybookBodySchema = CreatePlaybookBodySchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  { message: 'At least one field must be provided for update' },
);

export const SalesBrainChatBodySchema = z.object({
  message: z.string().trim().min(1).max(4000),
  provider: z.enum(['gemini']).default('gemini'),
  model: z.string().trim().min(1).max(80).default('gemini-2.5-flash'),
});

export const PublicChatbotLeadSchema = z.object({
  name: z.string().trim().max(200).optional(),
  firstName: z.string().trim().max(120).optional(),
  lastName: z.string().trim().max(120).optional(),
  email: z.string().trim().email().max(255).optional(),
  phone: z.string().trim().max(40).optional(),
  concern: z.string().trim().max(200).optional(),
});

export const PublicChatbotBodySchema = z.object({
  message: z.string().trim().min(1).max(2000),
  provider: z.enum(['gemini']).default('gemini'),
  model: z.string().trim().min(1).max(80).default('gemini-2.5-flash'),
  lead: PublicChatbotLeadSchema.optional(),
  name: z.string().trim().max(200).optional(),
  email: z.string().trim().email().max(255).optional(),
  phone: z.string().trim().max(40).optional(),
  concern: z.string().trim().max(200).optional(),
});

export type CreateIcpBody = z.infer<typeof CreateIcpBodySchema>;
export type UpdateIcpBody = z.infer<typeof UpdateIcpBodySchema>;
export type CreateCampaignBody = z.infer<typeof CreateCampaignBodySchema>;
export type UpdateCampaignBody = z.infer<typeof UpdateCampaignBodySchema>;
export type ListOutreachEmailsQuery = z.infer<typeof ListOutreachEmailsQuerySchema>;
export type ComposeOutreachBody = z.infer<typeof ComposeOutreachBodySchema>;
export type SendOutreachBody = z.infer<typeof SendOutreachBodySchema>;
export type ListProposalsQuery = z.infer<typeof ListProposalsQuerySchema>;
export type CreateProposalBody = z.infer<typeof CreateProposalBodySchema>;
export type UpdateProposalBody = z.infer<typeof UpdateProposalBodySchema>;
export type ListPlaybooksQuery = z.infer<typeof ListPlaybooksQuerySchema>;
export type CreatePlaybookBody = z.infer<typeof CreatePlaybookBodySchema>;
export type UpdatePlaybookBody = z.infer<typeof UpdatePlaybookBodySchema>;
export type SalesBrainChatBody = z.infer<typeof SalesBrainChatBodySchema>;
export type PublicChatbotBody = z.infer<typeof PublicChatbotBodySchema>;
