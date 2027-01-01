import { PaginationQuerySchema } from '@aura/shared';
import { z } from 'zod';

/** Route parameter schema for numeric resource IDs. */
export const IdParamSchema = z.object({
  id: z.coerce.number().int().positive(),
});

/** Route parameter schema for public organization slug lookup. */
export const OrgSlugParamSchema = z.object({
  orgSlug: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(/^[a-z0-9-]+$/i, 'Invalid organization slug'),
});

/** Query parameters for the Clinic OS overview dashboard endpoint. */
export const OverviewQuerySchema = z.object({
  date: z.string().trim().max(40).optional(),
  branch: z.string().trim().max(120).optional(),
  branchId: z.coerce.number().int().positive().optional(),
});

export type OverviewQuery = z.infer<typeof OverviewQuerySchema>;

/** Query parameters for patient journey stage statistics. */
export const JourneyStatsQuerySchema = z.object({
  branch: z.string().trim().max(120).optional(),
  branchId: z.coerce.number().int().positive().optional(),
});

export type JourneyStatsQuery = z.infer<typeof JourneyStatsQuerySchema>;

/** Query parameters for listing appointments with filtering and pagination. */
export const ListAppointmentsQuerySchema = PaginationQuerySchema.extend({
  branch: z.string().trim().max(120).optional(),
  branchId: z.coerce.number().int().positive().optional(),
  status: z.string().trim().max(48).optional(),
  from: z.string().trim().max(40).optional(),
  to: z.string().trim().max(40).optional(),
  contactId: z.coerce.number().int().positive().optional(),
  search: z.string().trim().max(160).optional(),
});

export type ListAppointmentsQuery = z.infer<typeof ListAppointmentsQuerySchema>;

const OptionalEmailSchema = z
  .union([z.string().trim().email().max(255), z.literal(''), z.null()])
  .optional()
  .transform((val) => (val && val.length > 0 ? val : null));

const DecimalAmountSchema = z
  .union([z.number().min(0).max(99_999_999.99), z.string().trim().regex(/^\d+(\.\d{1,2})?$/)])
  .optional()
  .transform((val) => {
    if (val === undefined) return undefined;
    const num = typeof val === 'number' ? val : Number(val);
    return Number.isFinite(num) ? num.toFixed(2) : '0.00';
  });

/** Request body for creating a clinic appointment (optionally syncing to Cal.com). */
export const CreateAppointmentSchema = z.object({
  contactId: z.number().int().positive().nullable().optional(),
  branchId: z.number().int().positive().nullable().optional(),
  patientName: z.string().trim().min(1).max(240),
  phone: z.string().trim().max(40).nullable().optional(),
  email: OptionalEmailSchema,
  treatment: z.string().trim().max(200).nullable().optional(),
  branchName: z.string().trim().max(120).nullable().optional(),
  provider: z.string().trim().max(160).nullable().optional(),
  concern: z.string().trim().max(240).nullable().optional(),
  source: z.string().trim().max(80).nullable().optional(),
  startsAt: z.coerce.date(),
  durationMin: z.coerce.number().int().min(5).max(480).default(45),
  status: z.string().trim().min(1).max(48).default('booked'),
  notes: z.string().trim().max(5000).nullable().optional(),
  amount: DecimalAmountSchema.default('0.00'),
  syncToCal: z.boolean().default(false),
  calCategory: z.enum(['ria', 'misha']).optional(),
});

export type CreateAppointmentBody = z.infer<typeof CreateAppointmentSchema>;

/** Request body for updating, rescheduling, or cancelling an appointment. */
export const UpdateAppointmentSchema = z.object({
  contactId: z.number().int().positive().nullable().optional(),
  branchId: z.number().int().positive().nullable().optional(),
  patientName: z.string().trim().min(1).max(240).optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  email: OptionalEmailSchema,
  treatment: z.string().trim().max(200).nullable().optional(),
  branchName: z.string().trim().max(120).nullable().optional(),
  provider: z.string().trim().max(160).nullable().optional(),
  concern: z.string().trim().max(240).nullable().optional(),
  source: z.string().trim().max(80).nullable().optional(),
  startsAt: z.coerce.date().optional(),
  durationMin: z.coerce.number().int().min(5).max(480).optional(),
  status: z.string().trim().min(1).max(48).optional(),
  notes: z.string().trim().max(5000).nullable().optional(),
  amount: DecimalAmountSchema,
  cancellationReason: z.string().trim().max(500).optional(),
  syncCal: z.boolean().default(true),
});

export type UpdateAppointmentBody = z.infer<typeof UpdateAppointmentSchema>;

/** Request body for completing an appointment and recording a clinical visit atomically. */
export const CompleteAppointmentSchema = z.object({
  visitType: z.string().trim().min(1).max(64).default('consultation'),
  provider: z.string().trim().max(160).nullable().optional(),
  branchId: z.number().int().positive().nullable().optional(),
  branchName: z.string().trim().max(120).nullable().optional(),
  visitDate: z.coerce.date().optional(),
  notes: z.string().trim().max(5000).nullable().optional(),
  outcome: z.string().trim().max(160).nullable().optional(),
  nextSteps: z.string().trim().max(5000).nullable().optional(),
});

export type CompleteAppointmentBody = z.infer<typeof CompleteAppointmentSchema>;

/** Query parameters for listing clinical visits. */
export const ListVisitsQuerySchema = PaginationQuerySchema.extend({
  contactId: z.coerce.number().int().positive().optional(),
  branchId: z.coerce.number().int().positive().optional(),
  branch: z.string().trim().max(120).optional(),
  from: z.string().trim().max(40).optional(),
  to: z.string().trim().max(40).optional(),
});

export type ListVisitsQuery = z.infer<typeof ListVisitsQuerySchema>;

/** Request body for creating a standalone clinical visit record. */
export const CreateVisitSchema = z
  .object({
    contactId: z.number().int().positive().nullable().optional(),
    appointmentId: z.number().int().positive().nullable().optional(),
    branchId: z.number().int().positive().nullable().optional(),
    patientName: z.string().trim().max(240).nullable().optional(),
    phone: z.string().trim().max(40).nullable().optional(),
    branchName: z.string().trim().max(120).nullable().optional(),
    provider: z.string().trim().max(160).nullable().optional(),
    visitType: z.string().trim().min(1).max(64).default('consultation'),
    visitDate: z.coerce.date(),
    notes: z.string().trim().max(5000).nullable().optional(),
    outcome: z.string().trim().max(160).nullable().optional(),
    nextSteps: z.string().trim().max(5000).nullable().optional(),
  })
  .refine((data) => Boolean(data.contactId || (data.patientName && data.patientName.trim())), {
    message: 'Either contactId or patientName is required',
    path: ['patientName'],
  });

export type CreateVisitBody = z.infer<typeof CreateVisitSchema>;

/** Request body for updating an existing clinical visit. */
export const UpdateVisitSchema = z.object({
  contactId: z.number().int().positive().nullable().optional(),
  appointmentId: z.number().int().positive().nullable().optional(),
  branchId: z.number().int().positive().nullable().optional(),
  patientName: z.string().trim().min(1).max(240).optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  branchName: z.string().trim().max(120).nullable().optional(),
  provider: z.string().trim().max(160).nullable().optional(),
  visitType: z.string().trim().min(1).max(64).optional(),
  visitDate: z.coerce.date().optional(),
  notes: z.string().trim().max(5000).nullable().optional(),
  outcome: z.string().trim().max(160).nullable().optional(),
  nextSteps: z.string().trim().max(5000).nullable().optional(),
});

export type UpdateVisitBody = z.infer<typeof UpdateVisitSchema>;

/** Query parameters for listing clinic follow-up tasks. */
export const ListTasksQuerySchema = PaginationQuerySchema.extend({
  status: z.string().trim().max(32).optional(),
  priority: z.string().trim().max(32).optional(),
  branchId: z.coerce.number().int().positive().optional(),
  contactId: z.coerce.number().int().positive().optional(),
  assignedUserId: z.coerce.number().int().positive().optional(),
});

export type ListTasksQuery = z.infer<typeof ListTasksQuerySchema>;

/** Request body for creating a clinic follow-up task. */
export const CreateTaskSchema = z.object({
  branchId: z.number().int().positive().nullable().optional(),
  contactId: z.number().int().positive().nullable().optional(),
  assignedUserId: z.number().int().positive().nullable().optional(),
  title: z.string().trim().min(1).max(255),
  detail: z.string().trim().max(5000).nullable().optional(),
  priority: z.enum(['low', 'normal', 'high', 'urgent']).default('normal'),
  status: z.enum(['open', 'in_progress', 'completed', 'done', 'cancelled']).default('open'),
  dueAt: z.coerce.date().nullable().optional(),
  href: z.string().trim().max(255).nullable().optional(),
});

export type CreateTaskBody = z.infer<typeof CreateTaskSchema>;

/** Request body for updating a clinic task. */
export const UpdateTaskSchema = z.object({
  branchId: z.number().int().positive().nullable().optional(),
  contactId: z.number().int().positive().nullable().optional(),
  assignedUserId: z.number().int().positive().nullable().optional(),
  title: z.string().trim().min(1).max(255).optional(),
  detail: z.string().trim().max(5000).nullable().optional(),
  priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(),
  status: z.enum(['open', 'in_progress', 'completed', 'done', 'cancelled']).optional(),
  dueAt: z.coerce.date().nullable().optional(),
  href: z.string().trim().max(255).nullable().optional(),
});

export type UpdateTaskBody = z.infer<typeof UpdateTaskSchema>;

/** Query parameters for listing patient reviews. */
export const ListReviewsQuerySchema = PaginationQuerySchema.extend({
  status: z.string().trim().max(32).optional(),
  branchName: z.string().trim().max(120).optional(),
  minRating: z.coerce.number().int().min(1).max(5).optional(),
});

export type ListReviewsQuery = z.infer<typeof ListReviewsQuerySchema>;

/** Request body for recording a clinic review. */
export const CreateReviewSchema = z.object({
  contactId: z.number().int().positive().nullable().optional(),
  author: z.string().trim().min(1).max(160),
  rating: z.coerce.number().int().min(1).max(5).default(5),
  channel: z.string().trim().min(1).max(48).default('Google'),
  body: z.string().trim().min(1).max(5000),
  branchName: z.string().trim().max(120).nullable().optional(),
  sourceUrl: z.string().trim().max(512).nullable().optional(),
  externalId: z.string().trim().max(191).nullable().optional(),
});

export type CreateReviewBody = z.infer<typeof CreateReviewSchema>;

/** Request body for replying to a patient review. */
export const ReplyReviewSchema = z.object({
  reply: z.string().trim().min(1).max(5000),
});

export type ReplyReviewBody = z.infer<typeof ReplyReviewSchema>;

/** Request body for updating organization-wide clinic settings. */
export const UpdateClinicSettingsSchema = z.object({
  clinicName: z.string().trim().max(200).nullable().optional(),
  tagline: z.string().trim().max(512).nullable().optional(),
  contactInfo: z.string().trim().max(5000).nullable().optional(),
  website: z.string().trim().max(255).nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  branchesConfig: z.array(z.record(z.unknown())).optional(),
  treatments: z.array(z.unknown()).optional(),
  hours: z.record(z.unknown()).optional(),
  aiNotes: z.string().trim().max(10000).nullable().optional(),
  consentConfig: z.record(z.unknown()).optional(),
});

export type UpdateClinicSettingsBody = z.infer<typeof UpdateClinicSettingsSchema>;

/** Query parameters for dormant patient retention report. */
export const RetentionQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(730).default(90),
  branchId: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(500).default(200),
});

export type RetentionQuery = z.infer<typeof RetentionQuerySchema>;

/** Query parameters for clinic performance reports. */
export const ReportsQuerySchema = z.object({
  from: z.string().trim().max(40).optional(),
  to: z.string().trim().max(40).optional(),
  days: z.coerce.number().int().min(1).max(3650).optional(),
  branchId: z.coerce.number().int().positive().optional(),
});

export type ReportsQuery = z.infer<typeof ReportsQuerySchema>;

/** Request body for creating a pre-signed S3 upload URL for clinic assets. */
export const PresignMediaUploadSchema = z.object({
  folder: z.enum(['logos', 'recordings', 'brochures', 'attachments']).default('attachments'),
  filename: z.string().trim().min(1).max(160),
  contentType: z.string().trim().min(3).max(120),
});

export type PresignMediaUploadBody = z.infer<typeof PresignMediaUploadSchema>;
