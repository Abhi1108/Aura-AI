import { z } from 'zod';

export const AutomationIdParamSchema = z.object({
  id: z.coerce.number().int().positive(),
});

export const AgentKeyParamSchema = z.object({
  agentKey: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[a-z0-9_-]+$/i, 'Invalid agent key'),
});

export const AutomationStepSchema = z
  .object({
    type: z.string().trim().min(1).max(64).optional(),
    channel: z.string().trim().min(1).max(48).optional(),
    delay: z.string().trim().max(64).optional(),
    delayMinutes: z.coerce.number().int().min(0).max(43_200).optional(),
    delaySeconds: z.coerce.number().int().min(0).max(2_592_000).optional(),
    subject: z.string().trim().max(512).optional(),
    message: z.string().trim().max(10_000).optional(),
    template: z.string().trim().max(200).optional(),
  })
  .passthrough();

export const ListAutomationsQuerySchema = z.object({
  active: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});

export const CreateAutomationBodySchema = z.object({
  name: z.string().trim().min(1).max(180),
  trigger: z.string().trim().min(1).max(80).default('new_lead_meta_ad'),
  description: z.string().trim().max(2000).nullable().optional(),
  active: z.boolean().default(false),
  steps: z.array(AutomationStepSchema).max(50).default([]),
});

export const UpdateAutomationBodySchema = CreateAutomationBodySchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  { message: 'At least one field must be provided for update' },
);

export const TriggerAutomationBodySchema = z.object({
  entityType: z.string().trim().max(64).optional(),
  entityId: z.coerce.number().int().positive().optional(),
  context: z.record(z.string(), z.unknown()).default({}),
  delaySeconds: z.coerce.number().int().min(0).max(86_400).default(0),
});

export const ToggleAgentBodySchema = z.object({
  active: z.boolean().optional(),
  config: z.record(z.string(), z.unknown()).optional(),
});

export const ListAgentActivityQuerySchema = z.object({
  agentKey: z.string().trim().max(64).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export type AutomationStep = z.infer<typeof AutomationStepSchema>;
export type ListAutomationsQuery = z.infer<typeof ListAutomationsQuerySchema>;
export type CreateAutomationBody = z.infer<typeof CreateAutomationBodySchema>;
export type UpdateAutomationBody = z.infer<typeof UpdateAutomationBodySchema>;
export type TriggerAutomationBody = z.infer<typeof TriggerAutomationBodySchema>;
export type ToggleAgentBody = z.infer<typeof ToggleAgentBodySchema>;
export type ListAgentActivityQuery = z.infer<typeof ListAgentActivityQuerySchema>;
