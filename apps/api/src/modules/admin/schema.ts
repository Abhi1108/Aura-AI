import { PaginationQuerySchema, ROLES } from '@aura/shared';
import { z } from 'zod';

/** Admin request body for creating a user directly inside the organization. */
export const CreateAdminUserSchema = z.object({
  email: z.string().trim().email().max(255),
  username: z.string().trim().min(3).max(80).optional(),
  firstName: z.string().trim().min(1).max(120),
  lastName: z.string().trim().max(120).default(''),
  phone: z.string().trim().max(40).optional(),
  password: z.string().min(8).max(256),
  role: z.enum(ROLES).default('executive'),
  branchId: z.number().int().positive().nullable().optional(),
});

export type CreateAdminUserBody = z.infer<typeof CreateAdminUserSchema>;

/** Admin request body for updating a team member's role, branch, or active status. */
export const UpdateAdminUserSchema = z.object({
  firstName: z.string().trim().min(1).max(120).optional(),
  lastName: z.string().trim().max(120).optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  role: z.enum(ROLES).optional(),
  branchId: z.number().int().positive().nullable().optional(),
  isActive: z.boolean().optional(),
});

export type UpdateAdminUserBody = z.infer<typeof UpdateAdminUserSchema>;

/** Admin request body for resetting a user's password. */
export const ResetUserPasswordSchema = z.object({
  newPassword: z.string().min(8).max(256),
});

/** Admin request body for inviting a new team member. */
export const CreateInviteSchema = z.object({
  email: z.string().trim().email().max(255),
  firstName: z.string().trim().max(120).default(''),
  lastName: z.string().trim().max(120).default(''),
  role: z.enum(ROLES).default('executive'),
  branchId: z.number().int().positive().nullable().optional(),
  expiresInDays: z.number().int().min(1).max(30).default(7),
});

export type CreateInviteBody = z.infer<typeof CreateInviteSchema>;

/** Admin request body for creating a clinic branch. */
export const CreateBranchSchema = z.object({
  name: z.string().trim().min(1).max(160),
  code: z.string().trim().min(2).max(64).regex(/^[a-z0-9_-]+$/i),
  city: z.string().trim().max(120).optional(),
  address: z.string().trim().max(512).optional(),
  phone: z.string().trim().max(40).optional(),
  isDefault: z.boolean().default(false),
});

export type CreateBranchBody = z.infer<typeof CreateBranchSchema>;

/** Admin request body for updating a clinic branch. */
export const UpdateBranchSchema = z.object({
  name: z.string().trim().min(1).max(160).optional(),
  city: z.string().trim().max(120).nullable().optional(),
  address: z.string().trim().max(512).nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  isDefault: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

export type UpdateBranchBody = z.infer<typeof UpdateBranchSchema>;

/** Admin request body for updating monthly AI & messaging quotas. */
export const UpdateOrgQuotasSchema = z.object({
  monthlyTokenLimit: z.number().int().min(10_000).max(500_000_000).optional(),
  monthlyVoiceMinuteLimit: z.number().int().min(0).max(1_000_000).optional(),
  monthlyMessageLimit: z.number().int().min(0).max(10_000_000).optional(),
  softAlertPercent: z.number().int().min(10).max(99).optional(),
  hardStopEnabled: z.boolean().optional(),
});

export type UpdateOrgQuotasBody = z.infer<typeof UpdateOrgQuotasSchema>;

/** Query parameters for token/usage analytics endpoint. */
export const UsageQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(365).default(30),
});

/** Query parameters for security audit log listing. */
export const AuditLogQuerySchema = PaginationQuerySchema.extend({
  action: z.string().trim().max(120).optional(),
});

/** Route param schema for numeric IDs. */
export const IdParamSchema = z.object({
  id: z.coerce.number().int().positive(),
});
