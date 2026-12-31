import { PaginationQuerySchema } from '@aura/shared';
import { z } from 'zod';

export const CONTACT_TYPES = ['lead', 'patient', 'both'] as const;
export const PACKAGE_STATUSES = ['active', 'completed', 'cancelled'] as const;

const MoneySchema = z.union([
  z.number().min(0).max(999_999_999.99),
  z
    .string()
    .trim()
    .regex(/^\d+(\.\d{1,2})?$/, 'Must be a valid non-negative monetary amount'),
]);

/** Numeric route parameter schema for single-resource endpoints. */
export const IdParamSchema = z.object({
  id: z.coerce.number().int().positive(),
});

/** Route parameter schema for contact list item removal. */
export const ContactListItemParamSchema = z.object({
  id: z.coerce.number().int().positive(),
  contactId: z.coerce.number().int().positive(),
});

/** Query parameters for filtered and paginated contact listing. */
export const ListContactsQuerySchema = PaginationQuerySchema.extend({
  contactType: z.enum(CONTACT_TYPES).optional(),
  branchId: z.coerce.number().int().positive().optional(),
  pipelineStage: z.string().trim().max(80).optional(),
  status: z.string().trim().max(64).optional(),
  search: z.string().trim().max(160).optional(),
});

export type ListContactsQuery = z.infer<typeof ListContactsQuerySchema>;

/** Request body for creating a lead or patient contact. */
export const CreateContactSchema = z
  .object({
    branchId: z.number().int().positive().nullable().optional(),
    assignedUserId: z.number().int().positive().nullable().optional(),
    contactType: z.enum(CONTACT_TYPES).default('lead'),
    firstName: z.string().trim().max(120).default(''),
    lastName: z.string().trim().max(120).default(''),
    nameOriginal: z.string().trim().max(240).nullable().optional(),
    nameEnglish: z.string().trim().max(240).nullable().optional(),
    email: z.string().trim().email().max(255).nullable().optional(),
    phone: z.string().trim().max(40).nullable().optional(),
    phoneE164: z.string().trim().max(32).nullable().optional(),
    whatsapp: z.string().trim().max(40).nullable().optional(),
    company: z.string().trim().max(200).nullable().optional(),
    designation: z.string().trim().max(160).nullable().optional(),
    website: z.string().trim().max(255).nullable().optional(),
    industry: z.string().trim().max(120).nullable().optional(),
    city: z.string().trim().max(120).nullable().optional(),
    country: z.string().trim().max(100).default('India'),
    status: z.string().trim().min(1).max(64).default('new'),
    pipelineStage: z.string().trim().min(1).max(80).default('Lead In'),
    dealValue: MoneySchema.optional(),
    source: z.string().trim().max(80).nullable().optional(),
    concern: z.string().trim().max(200).nullable().optional(),
    campaignId: z.number().int().positive().nullable().optional(),
    campaignName: z.string().trim().max(160).nullable().optional(),
    doNotCall: z.boolean().default(false),
    notes: z.string().max(10_000).nullable().optional(),
  })
  .refine(
    (v) =>
      Boolean(
        v.firstName ||
          v.lastName ||
          v.nameOriginal ||
          v.nameEnglish ||
          v.email ||
          v.phone ||
          v.phoneE164,
      ),
    { message: 'Provide at least a name, email, or phone number' },
  );

export type CreateContactBody = z.infer<typeof CreateContactSchema>;

/** Request body for updating a contact. */
export const UpdateContactSchema = z.object({
  branchId: z.number().int().positive().nullable().optional(),
  assignedUserId: z.number().int().positive().nullable().optional(),
  contactType: z.enum(CONTACT_TYPES).optional(),
  firstName: z.string().trim().max(120).optional(),
  lastName: z.string().trim().max(120).optional(),
  nameOriginal: z.string().trim().max(240).nullable().optional(),
  nameEnglish: z.string().trim().max(240).nullable().optional(),
  email: z.string().trim().email().max(255).nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  phoneE164: z.string().trim().max(32).nullable().optional(),
  whatsapp: z.string().trim().max(40).nullable().optional(),
  company: z.string().trim().max(200).nullable().optional(),
  designation: z.string().trim().max(160).nullable().optional(),
  website: z.string().trim().max(255).nullable().optional(),
  industry: z.string().trim().max(120).nullable().optional(),
  city: z.string().trim().max(120).nullable().optional(),
  country: z.string().trim().max(100).nullable().optional(),
  status: z.string().trim().min(1).max(64).optional(),
  pipelineStage: z.string().trim().min(1).max(80).optional(),
  dealValue: MoneySchema.optional(),
  source: z.string().trim().max(80).nullable().optional(),
  concern: z.string().trim().max(200).nullable().optional(),
  campaignId: z.number().int().positive().nullable().optional(),
  campaignName: z.string().trim().max(160).nullable().optional(),
  doNotCall: z.boolean().optional(),
  notes: z.string().max(10_000).nullable().optional(),
});

export type UpdateContactBody = z.infer<typeof UpdateContactSchema>;

/** Request body for bulk-updating contacts inside the caller's organization. */
export const BulkUpdateContactsSchema = z.object({
  ids: z.array(z.number().int().positive()).min(1).max(200),
  updates: z
    .object({
      contactType: z.enum(CONTACT_TYPES).optional(),
      branchId: z.number().int().positive().nullable().optional(),
      assignedUserId: z.number().int().positive().nullable().optional(),
      status: z.string().trim().min(1).max(64).optional(),
      pipelineStage: z.string().trim().min(1).max(80).optional(),
      doNotCall: z.boolean().optional(),
    })
    .refine((u) => Object.values(u).some((val) => val !== undefined), {
      message: 'Provide at least one field in updates',
    }),
});

export type BulkUpdateContactsBody = z.infer<typeof BulkUpdateContactsSchema>;

/** Request body for converting a CRM lead into a clinic patient. */
export const ConvertToPatientSchema = z
  .object({
    contactType: z.enum(['patient', 'both']).default('patient'),
    pipelineStage: z.string().trim().min(1).max(80).default('Patient'),
    status: z.string().trim().min(1).max(64).optional(),
    branchId: z.number().int().positive().nullable().optional(),
    concern: z.string().trim().max(200).nullable().optional(),
  })
  .optional()
  .default({});

export type ConvertToPatientBody = z.infer<typeof ConvertToPatientSchema>;

/** Request body for adding a clinical or operational note to a contact. */
export const CreateClinicNoteSchema = z.object({
  kind: z.string().trim().min(1).max(48).default('note'),
  title: z.string().trim().max(240).nullable().optional(),
  body: z.string().trim().min(1).max(10_000),
  meta: z.record(z.string(), z.unknown()).nullable().optional(),
});

export type CreateClinicNoteBody = z.infer<typeof CreateClinicNoteSchema>;

/** Request body for creating a treatment session package for a patient. */
export const CreateClinicPackageSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    totalSessions: z.number().int().min(1).max(1000).default(1),
    usedSessions: z.number().int().min(0).max(1000).default(0),
    amount: MoneySchema.default('0.00'),
    paidAmount: MoneySchema.default('0.00'),
    status: z.enum(PACKAGE_STATUSES).optional(),
  })
  .refine((v) => v.usedSessions <= v.totalSessions, {
    message: 'usedSessions cannot exceed totalSessions',
  });

export type CreateClinicPackageBody = z.infer<typeof CreateClinicPackageSchema>;

/** Request body for redeeming one or more sessions from a clinic package. */
export const UsePackageSessionSchema = z
  .object({
    sessions: z.number().int().min(1).max(100).default(1),
    note: z.string().trim().max(500).optional(),
  })
  .optional()
  .default({});

export type UsePackageSessionBody = z.infer<typeof UsePackageSessionSchema>;

/** Request body for creating a named contact list. */
export const CreateContactListSchema = z.object({
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().max(2000).nullable().optional(),
  contactIds: z.array(z.number().int().positive()).max(500).optional(),
});

export type CreateContactListBody = z.infer<typeof CreateContactListSchema>;

/** Request body for adding one or more contacts to a contact list. */
export const AddContactListItemsSchema = z
  .object({
    contactId: z.number().int().positive().optional(),
    contactIds: z.array(z.number().int().positive()).min(1).max(500).optional(),
  })
  .refine((v) => Boolean(v.contactId || (v.contactIds && v.contactIds.length > 0)), {
    message: 'Provide contactId or contactIds',
  });

export type AddContactListItemsBody = z.infer<typeof AddContactListItemsSchema>;
