import {
  bigint,
  boolean,
  decimal,
  index,
  int,
  json,
  mysqlEnum,
  mysqlTable,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';
import { branches, organizations, users } from './core';

/** Unified CRM leads and Clinic OS patients scoped by organization and branch. */
export const contacts = mysqlTable(
  'contacts',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    organizationId: bigint('organization_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    branchId: bigint('branch_id', { mode: 'number', unsigned: true }).references(() => branches.id, {
      onDelete: 'set null',
    }),
    assignedUserId: bigint('assigned_user_id', { mode: 'number', unsigned: true }).references(
      () => users.id,
      { onDelete: 'set null' },
    ),
    contactType: mysqlEnum('contact_type', ['lead', 'patient', 'both']).notNull().default('lead'),
    firstName: varchar('first_name', { length: 120 }).notNull().default(''),
    lastName: varchar('last_name', { length: 120 }).notNull().default(''),
    nameOriginal: varchar('name_original', { length: 240 }),
    nameEnglish: varchar('name_english', { length: 240 }),
    nameSource: varchar('name_source', { length: 48 }).notNull().default('import'),
    nameLocked: boolean('name_locked').notNull().default(false),
    email: varchar('email', { length: 255 }),
    phone: varchar('phone', { length: 40 }),
    phoneE164: varchar('phone_e164', { length: 32 }),
    whatsapp: varchar('whatsapp', { length: 40 }),
    company: varchar('company', { length: 200 }),
    designation: varchar('designation', { length: 160 }),
    website: varchar('website', { length: 255 }),
    industry: varchar('industry', { length: 120 }),
    city: varchar('city', { length: 120 }),
    country: varchar('country', { length: 100 }).default('India'),
    status: varchar('status', { length: 64 }).notNull().default('new'),
    pipelineStage: varchar('pipeline_stage', { length: 80 }).notNull().default('Lead In'),
    dealValue: decimal('deal_value', { precision: 12, scale: 2 }).notNull().default('0.00'),
    source: varchar('source', { length: 80 }),
    concern: varchar('concern', { length: 200 }),
    campaignId: bigint('campaign_id', { mode: 'number', unsigned: true }),
    campaignName: varchar('campaign_name', { length: 160 }),
    doNotCall: boolean('do_not_call').notNull().default(false),
    brandAuditReport: text('brand_audit_report'),
    auditShareToken: varchar('audit_share_token', { length: 96 }),
    notes: text('notes'),
    lastAiCallStatus: varchar('last_ai_call_status', { length: 64 }),
    lastAiCallAt: timestamp('last_ai_call_at'),
    lastAiCallRequestId: varchar('last_ai_call_request_id', { length: 128 }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow().onUpdateNow(),
  },
  (table) => [
    index('contacts_org_branch_idx').on(table.organizationId, table.branchId),
    index('contacts_org_phone_idx').on(table.organizationId, table.phoneE164),
    index('contacts_org_email_idx').on(table.organizationId, table.email),
    index('contacts_org_stage_idx').on(table.organizationId, table.pipelineStage),
    uniqueIndex('contacts_audit_share_token_uq').on(table.auditShareToken),
  ],
);

/** Named contact lists for segmented outreach and calling. */
export const contactLists = mysqlTable(
  'contact_lists',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    organizationId: bigint('organization_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 160 }).notNull(),
    description: text('description'),
    createdByUserId: bigint('created_by_user_id', { mode: 'number', unsigned: true }).references(
      () => users.id,
      { onDelete: 'set null' },
    ),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [index('contact_lists_org_idx').on(table.organizationId)],
);

/** Many-to-many join between contact_lists and contacts. */
export const contactListItems = mysqlTable(
  'contact_list_items',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    listId: bigint('list_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => contactLists.id, { onDelete: 'cascade' }),
    contactId: bigint('contact_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => contacts.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [uniqueIndex('contact_list_items_uq').on(table.listId, table.contactId)],
);

/** Ideal Customer Profiles (ICPs) for lead targeting and outreach generation. */
export const icps = mysqlTable(
  'icps',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    organizationId: bigint('organization_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    createdByUserId: bigint('created_by_user_id', { mode: 'number', unsigned: true }).references(
      () => users.id,
      { onDelete: 'set null' },
    ),
    name: varchar('name', { length: 160 }).notNull(),
    companySize: varchar('company_size', { length: 80 }),
    roles: json('roles').$type<string[]>(),
    industries: json('industries').$type<string[]>(),
    markets: json('markets').$type<string[]>(),
    filters: json('filters').$type<Record<string, unknown>>(),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [index('icps_org_idx').on(table.organizationId)],
);

/** Marketing and patient outreach campaigns. */
export const campaigns = mysqlTable(
  'campaigns',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    organizationId: bigint('organization_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    createdByUserId: bigint('created_by_user_id', { mode: 'number', unsigned: true }).references(
      () => users.id,
      { onDelete: 'set null' },
    ),
    name: varchar('name', { length: 180 }).notNull(),
    channel: varchar('channel', { length: 48 }).notNull().default('email'),
    icpName: varchar('icp_name', { length: 160 }),
    status: varchar('status', { length: 48 }).notNull().default('Active'),
    contactedCount: int('contacted_count', { unsigned: true }).notNull().default(0),
    responseRate: varchar('response_rate', { length: 24 }).notNull().default('0%'),
    config: json('config').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow().onUpdateNow(),
  },
  (table) => [index('campaigns_org_idx').on(table.organizationId)],
);

/** Outbound email drafts and sent emails linked to contacts. */
export const outreachEmails = mysqlTable(
  'outreach_emails',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    organizationId: bigint('organization_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    contactId: bigint('contact_id', { mode: 'number', unsigned: true }).references(
      () => contacts.id,
      { onDelete: 'cascade' },
    ),
    userId: bigint('user_id', { mode: 'number', unsigned: true }).references(() => users.id, {
      onDelete: 'set null',
    }),
    recipientEmail: varchar('recipient_email', { length: 255 }),
    toName: varchar('to_name', { length: 160 }),
    company: varchar('company', { length: 160 }),
    subject: varchar('subject', { length: 512 }).notNull(),
    body: text('body').notNull(),
    status: varchar('status', { length: 48 }).notNull().default('draft'),
    messageId: varchar('message_id', { length: 255 }),
    sentAt: timestamp('sent_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow().onUpdateNow(),
  },
  (table) => [
    index('outreach_emails_org_status_idx').on(table.organizationId, table.status),
    index('outreach_emails_contact_idx').on(table.contactId),
  ],
);

/** Sales proposals linked to contacts. */
export const proposals = mysqlTable(
  'proposals',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    organizationId: bigint('organization_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    contactId: bigint('contact_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => contacts.id, { onDelete: 'cascade' }),
    title: varchar('title', { length: 255 }).notNull(),
    investment: int('investment', { unsigned: true }).notNull().default(0),
    roiEstimate: int('roi_estimate', { unsigned: true }).notNull().default(0),
    services: json('services').$type<string[]>(),
    body: text('body'),
    status: varchar('status', { length: 48 }).notNull().default('Draft'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow().onUpdateNow(),
  },
  (table) => [index('proposals_org_contact_idx').on(table.organizationId, table.contactId)],
);

/** Multi-channel touchpoints log per contact. */
export const touchpoints = mysqlTable(
  'touchpoints',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    organizationId: bigint('organization_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    contactId: bigint('contact_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => contacts.id, { onDelete: 'cascade' }),
    userId: bigint('user_id', { mode: 'number', unsigned: true }).references(() => users.id, {
      onDelete: 'set null',
    }),
    channel: varchar('channel', { length: 64 }).notNull(),
    subject: varchar('subject', { length: 512 }),
    body: text('body'),
    status: varchar('status', { length: 48 }).notNull().default('Sent'),
    sentAt: timestamp('sent_at').notNull().defaultNow(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [index('touchpoints_org_contact_idx').on(table.organizationId, table.contactId)],
);

export type Contact = typeof contacts.$inferSelect;
export type NewContact = typeof contacts.$inferInsert;
export type ContactList = typeof contactLists.$inferSelect;
export type Icp = typeof icps.$inferSelect;
export type Campaign = typeof campaigns.$inferSelect;
export type OutreachEmail = typeof outreachEmails.$inferSelect;
export type Proposal = typeof proposals.$inferSelect;
export type Touchpoint = typeof touchpoints.$inferSelect;
