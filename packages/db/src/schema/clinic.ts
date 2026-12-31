import {
  bigint,
  boolean,
  decimal,
  index,
  int,
  json,
  mysqlTable,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';
import { branches, organizations, users } from './core';
import { contacts } from './crm';

/** Clinic appointments and synced Cal.com bookings. */
export const appointments = mysqlTable(
  'appointments',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    organizationId: bigint('organization_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    branchId: bigint('branch_id', { mode: 'number', unsigned: true }).references(() => branches.id, {
      onDelete: 'set null',
    }),
    contactId: bigint('contact_id', { mode: 'number', unsigned: true }).references(
      () => contacts.id,
      { onDelete: 'set null' },
    ),
    patientName: varchar('patient_name', { length: 240 }).notNull(),
    patientNameOriginal: varchar('patient_name_original', { length: 240 }),
    patientNameEnglish: varchar('patient_name_english', { length: 240 }),
    patientNameSource: varchar('patient_name_source', { length: 48 }).default('import'),
    phone: varchar('phone', { length: 40 }),
    email: varchar('email', { length: 255 }),
    treatment: varchar('treatment', { length: 200 }),
    branchName: varchar('branch_name', { length: 120 }),
    provider: varchar('provider', { length: 160 }),
    concern: varchar('concern', { length: 240 }),
    source: varchar('source', { length: 80 }),
    callId: bigint('call_id', { mode: 'number', unsigned: true }),
    externalUri: varchar('external_uri', { length: 255 }),
    calUid: varchar('cal_uid', { length: 128 }),
    bookingMetadata: json('booking_metadata').$type<Record<string, unknown>>(),
    bookingCreatedAt: timestamp('booking_created_at'),
    startsAt: timestamp('starts_at').notNull(),
    durationMin: int('duration_min', { unsigned: true }).notNull().default(45),
    status: varchar('status', { length: 48 }).notNull().default('booked'),
    notes: text('notes'),
    amount: decimal('amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    reminderSentAt: timestamp('reminder_sent_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow().onUpdateNow(),
  },
  (table) => [
    index('appointments_org_starts_idx').on(table.organizationId, table.startsAt),
    index('appointments_org_contact_idx').on(table.organizationId, table.contactId),
    index('appointments_cal_uid_idx').on(table.calUid),
    index('appointments_ext_uri_idx').on(table.externalUri),
  ],
);

/** Completed clinic visits recorded separately from scheduled bookings. */
export const clinicVisits = mysqlTable(
  'clinic_visits',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    organizationId: bigint('organization_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    branchId: bigint('branch_id', { mode: 'number', unsigned: true }).references(() => branches.id, {
      onDelete: 'set null',
    }),
    contactId: bigint('contact_id', { mode: 'number', unsigned: true }).references(
      () => contacts.id,
      { onDelete: 'set null' },
    ),
    appointmentId: bigint('appointment_id', { mode: 'number', unsigned: true }).references(
      () => appointments.id,
      { onDelete: 'set null' },
    ),
    patientName: varchar('patient_name', { length: 240 }),
    phone: varchar('phone', { length: 40 }),
    branchName: varchar('branch_name', { length: 120 }),
    provider: varchar('provider', { length: 160 }),
    visitType: varchar('visit_type', { length: 64 }).notNull().default('consultation'),
    visitDate: timestamp('visit_date').notNull(),
    notes: text('notes'),
    outcome: varchar('outcome', { length: 160 }),
    nextSteps: text('next_steps'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow().onUpdateNow(),
  },
  (table) => [
    index('clinic_visits_org_date_idx').on(table.organizationId, table.visitDate),
    index('clinic_visits_contact_idx').on(table.contactId),
  ],
);

/** Clinical or operational notes attached to a patient/contact. */
export const clinicNotes = mysqlTable(
  'clinic_notes',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    organizationId: bigint('organization_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    contactId: bigint('contact_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => contacts.id, { onDelete: 'cascade' }),
    authorUserId: bigint('author_user_id', { mode: 'number', unsigned: true }).references(
      () => users.id,
      { onDelete: 'set null' },
    ),
    kind: varchar('kind', { length: 48 }).notNull().default('note'),
    title: varchar('title', { length: 240 }),
    body: text('body'),
    meta: json('meta').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [index('clinic_notes_org_contact_idx').on(table.organizationId, table.contactId)],
);

/** Clinic follow-up tasks for front-desk and staff. */
export const clinicTasks = mysqlTable(
  'clinic_tasks',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    organizationId: bigint('organization_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    branchId: bigint('branch_id', { mode: 'number', unsigned: true }).references(() => branches.id, {
      onDelete: 'set null',
    }),
    contactId: bigint('contact_id', { mode: 'number', unsigned: true }).references(
      () => contacts.id,
      { onDelete: 'set null' },
    ),
    assignedUserId: bigint('assigned_user_id', { mode: 'number', unsigned: true }).references(
      () => users.id,
      { onDelete: 'set null' },
    ),
    title: varchar('title', { length: 255 }).notNull(),
    detail: text('detail'),
    priority: varchar('priority', { length: 32 }).notNull().default('normal'),
    status: varchar('status', { length: 32 }).notNull().default('open'),
    dueAt: timestamp('due_at'),
    href: varchar('href', { length: 255 }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [index('clinic_tasks_org_status_idx').on(table.organizationId, table.status)],
);

/** Treatment session packages purchased by patients. */
export const clinicPackages = mysqlTable(
  'clinic_packages',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    organizationId: bigint('organization_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    contactId: bigint('contact_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => contacts.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 200 }).notNull(),
    totalSessions: int('total_sessions', { unsigned: true }).notNull().default(1),
    usedSessions: int('used_sessions', { unsigned: true }).notNull().default(0),
    amount: decimal('amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    paidAmount: decimal('paid_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    status: varchar('status', { length: 32 }).notNull().default('active'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [index('clinic_packages_org_contact_idx').on(table.organizationId, table.contactId)],
);

/** Clinic patient reviews (Google / manual) and reply tracking. */
export const clinicReviews = mysqlTable(
  'clinic_reviews',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    organizationId: bigint('organization_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    contactId: bigint('contact_id', { mode: 'number', unsigned: true }).references(
      () => contacts.id,
      { onDelete: 'set null' },
    ),
    author: varchar('author', { length: 160 }),
    rating: int('rating', { unsigned: true }).notNull().default(5),
    channel: varchar('channel', { length: 48 }).notNull().default('Google'),
    body: text('body'),
    status: varchar('status', { length: 32 }).notNull().default('new'),
    reply: text('reply'),
    branchName: varchar('branch_name', { length: 120 }),
    sourceUrl: varchar('source_url', { length: 512 }),
    externalId: varchar('external_id', { length: 191 }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('clinic_reviews_org_ext_uq').on(table.organizationId, table.externalId),
    index('clinic_reviews_org_idx').on(table.organizationId),
  ],
);

/** Durable pagination cursor for Google review sync per organization/branch. */
export const clinicReviewSyncState = mysqlTable(
  'clinic_review_sync_state',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    organizationId: bigint('organization_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    branchCode: varchar('branch_code', { length: 80 }).notNull(),
    placeId: varchar('place_id', { length: 160 }).notNull(),
    dataId: varchar('data_id', { length: 160 }),
    nextPageToken: text('next_page_token'),
    completed: boolean('completed').notNull().default(false),
    pagesFetched: int('pages_fetched', { unsigned: true }).notNull().default(0),
    reviewsFetched: int('reviews_fetched', { unsigned: true }).notNull().default(0),
    totalReviews: int('total_reviews', { unsigned: true }),
    rating: decimal('rating', { precision: 3, scale: 2 }),
    lastError: text('last_error'),
    updatedAt: timestamp('updated_at').notNull().defaultNow().onUpdateNow(),
  },
  (table) => [uniqueIndex('clinic_review_sync_org_branch_uq').on(table.organizationId, table.branchCode)],
);

/** Clinic playbooks (AI/staff scripts per channel & stage). */
export const clinicPlaybooks = mysqlTable(
  'clinic_playbooks',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    organizationId: bigint('organization_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    title: varchar('title', { length: 200 }).notNull(),
    channel: varchar('channel', { length: 48 }).notNull().default('call'),
    stage: varchar('stage', { length: 80 }),
    body: text('body'),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [index('clinic_playbooks_org_active_idx').on(table.organizationId, table.active)],
);

/** Per-organization clinic profile, hours, treatments, and consent defaults. */
export const clinicSettings = mysqlTable(
  'clinic_settings',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    organizationId: bigint('organization_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    clinicName: varchar('clinic_name', { length: 200 }),
    tagline: varchar('tagline', { length: 512 }),
    contactInfo: text('contact_info'),
    website: varchar('website', { length: 255 }),
    phone: varchar('phone', { length: 40 }),
    branchesConfig: json('branches_config').$type<unknown[]>(),
    treatments: json('treatments').$type<unknown[]>(),
    hours: json('hours').$type<Record<string, unknown>>(),
    aiNotes: text('ai_notes'),
    consentConfig: json('consent_config').$type<Record<string, unknown>>(),
    updatedAt: timestamp('updated_at').notNull().defaultNow().onUpdateNow(),
  },
  (table) => [uniqueIndex('clinic_settings_org_uq').on(table.organizationId)],
);

export type Appointment = typeof appointments.$inferSelect;
export type NewAppointment = typeof appointments.$inferInsert;
export type ClinicVisit = typeof clinicVisits.$inferSelect;
export type ClinicNote = typeof clinicNotes.$inferSelect;
export type ClinicTask = typeof clinicTasks.$inferSelect;
export type ClinicPackage = typeof clinicPackages.$inferSelect;
export type ClinicReview = typeof clinicReviews.$inferSelect;
export type ClinicPlaybook = typeof clinicPlaybooks.$inferSelect;
export type ClinicSetting = typeof clinicSettings.$inferSelect;
