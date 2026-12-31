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

/** Unified voice calls (Plivo browser dialer + Sarvam/ElevenLabs AI calls). */
export const calls = mysqlTable(
  'calls',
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
    userId: bigint('user_id', { mode: 'number', unsigned: true }).references(() => users.id, {
      onDelete: 'set null',
    }),
    provider: varchar('provider', { length: 32 }).notNull().default('plivo'),
    direction: varchar('direction', { length: 24 }).notNull().default('outbound'),
    conversationId: varchar('conversation_id', { length: 160 }),
    callSid: varchar('call_sid', { length: 160 }),
    fromPhone: varchar('from_phone', { length: 40 }),
    toPhone: varchar('to_phone', { length: 40 }),
    leadName: varchar('lead_name', { length: 240 }),
    leadNameOriginal: varchar('lead_name_original', { length: 240 }),
    leadNameEnglish: varchar('lead_name_english', { length: 240 }),
    leadNameSource: varchar('lead_name_source', { length: 48 }).default('call'),
    companyName: varchar('company_name', { length: 200 }),
    agentName: varchar('agent_name', { length: 120 }),
    bookingType: varchar('booking_type', { length: 64 }).default('clinic_consultation'),
    status: varchar('status', { length: 48 }).notNull().default('in-progress'),
    outcome: varchar('outcome', { length: 80 }),
    sentiment: varchar('sentiment', { length: 48 }),
    startedAt: timestamp('started_at').notNull().defaultNow(),
    durationSecs: int('duration_secs', { unsigned: true }).notNull().default(0),
    recordingUrl: varchar('recording_url', { length: 512 }),
    transcriptSummary: text('transcript_summary'),
    transcript: json('transcript').$type<unknown[]>(),
    transcriptionStatus: varchar('transcription_status', { length: 32 }).default('pending'),
    transcriptionError: text('transcription_error'),
    callRate: decimal('call_rate', { precision: 10, scale: 4 }),
    callCost: decimal('call_cost', { precision: 10, scale: 4 }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow().onUpdateNow(),
  },
  (table) => [
    uniqueIndex('calls_conv_id_uq').on(table.conversationId),
    index('calls_org_started_idx').on(table.organizationId, table.startedAt),
    index('calls_org_to_phone_idx').on(table.organizationId, table.toPhone),
  ],
);

/** Bulk AI calling campaigns. */
export const bulkCampaigns = mysqlTable(
  'bulk_campaigns',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    organizationId: bigint('organization_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    createdByUserId: bigint('created_by_user_id', { mode: 'number', unsigned: true }).references(
      () => users.id,
      { onDelete: 'set null' },
    ),
    name: varchar('name', { length: 200 }).notNull(),
    enabled: boolean('enabled').notNull().default(false),
    status: varchar('status', { length: 48 }).notNull().default('draft'),
    maxAttempts: int('max_attempts', { unsigned: true }).notNull().default(2),
    retryDelayMin: int('retry_delay_min', { unsigned: true }).notNull().default(30),
    gapSeconds: int('gap_seconds', { unsigned: true }).notNull().default(20),
    total: int('total', { unsigned: true }).notNull().default(0),
    sarvamCampaignId: varchar('sarvam_campaign_id', { length: 160 }),
    sarvamSettings: json('sarvam_settings').$type<Record<string, unknown>>(),
    errorMessage: text('error_message'),
    startedAt: timestamp('started_at'),
    finishedAt: timestamp('finished_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [index('bulk_campaigns_org_status_idx').on(table.organizationId, table.status)],
);

/** Contacts enrolled in a bulk calling campaign. */
export const bulkContacts = mysqlTable(
  'bulk_contacts',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    organizationId: bigint('organization_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    campaignId: bigint('campaign_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => bulkCampaigns.id, { onDelete: 'cascade' }),
    contactId: bigint('contact_id', { mode: 'number', unsigned: true }).references(
      () => contacts.id,
      { onDelete: 'set null' },
    ),
    name: varchar('name', { length: 240 }),
    nameOriginal: varchar('name_original', { length: 240 }),
    nameEnglish: varchar('name_english', { length: 240 }),
    nameSource: varchar('name_source', { length: 48 }).default('import'),
    company: varchar('company', { length: 200 }),
    phoneE164: varchar('phone_e164', { length: 32 }),
    phone10: varchar('phone10', { length: 16 }),
    email: varchar('email', { length: 255 }),
    extraJson: json('extra_json').$type<Record<string, unknown>>(),
    status: varchar('status', { length: 48 }).notNull().default('pending'),
    attempts: int('attempts', { unsigned: true }).notNull().default(0),
    lastAttemptAt: timestamp('last_attempt_at'),
    nextAttemptAt: timestamp('next_attempt_at'),
    lastRequestId: varchar('last_request_id', { length: 160 }),
    bookedDatetimeText: varchar('booked_datetime_text', { length: 160 }),
    lastSummary: text('last_summary'),
    lastSentiment: varchar('last_sentiment', { length: 48 }),
    recordingUrl: varchar('recording_url', { length: 512 }),
    transcript: json('transcript').$type<unknown[]>(),
  },
  (table) => [
    index('bulk_contacts_campaign_status_idx').on(table.campaignId, table.status),
    index('bulk_contacts_org_phone10_idx').on(table.organizationId, table.phone10),
  ],
);

/** Individual call attempts per bulk contact. */
export const bulkAttempts = mysqlTable(
  'bulk_attempts',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    organizationId: bigint('organization_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    contactRowId: bigint('contact_row_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => bulkContacts.id, { onDelete: 'cascade' }),
    campaignId: bigint('campaign_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => bulkCampaigns.id, { onDelete: 'cascade' }),
    attemptNo: int('attempt_no', { unsigned: true }).notNull().default(1),
    requestId: varchar('request_id', { length: 160 }),
    interactionId: varchar('interaction_id', { length: 160 }),
    startedAt: timestamp('started_at').notNull().defaultNow(),
    endedAt: timestamp('ended_at'),
    durationSec: int('duration_sec', { unsigned: true }),
    callStatus: varchar('call_status', { length: 48 }),
    outcome: varchar('outcome', { length: 80 }),
    summary: text('summary'),
    sentiment: varchar('sentiment', { length: 48 }),
    recordingUrl: varchar('recording_url', { length: 512 }),
    transcript: json('transcript').$type<unknown[]>(),
    rawJson: json('raw_json').$type<Record<string, unknown>>(),
    leadName: varchar('lead_name', { length: 240 }),
    leadNameOriginal: varchar('lead_name_original', { length: 240 }),
    leadNameEnglish: varchar('lead_name_english', { length: 240 }),
    leadNameSource: varchar('lead_name_source', { length: 48 }).default('call'),
  },
  (table) => [
    index('bulk_attempts_campaign_idx').on(table.campaignId),
    index('bulk_attempts_req_idx').on(table.requestId),
  ],
);

export type Call = typeof calls.$inferSelect;
export type BulkCampaign = typeof bulkCampaigns.$inferSelect;
export type BulkContact = typeof bulkContacts.$inferSelect;
export type BulkAttempt = typeof bulkAttempts.$inferSelect;
