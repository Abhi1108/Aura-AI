import {
  bigint,
  boolean,
  index,
  int,
  json,
  mysqlEnum,
  mysqlTable,
  decimal,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';
import { branches, organizations, users } from './core';

/** Pending team invitations with hashed single-use acceptance tokens. */
export const userInvites = mysqlTable(
  'user_invites',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    organizationId: bigint('organization_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    branchId: bigint('branch_id', { mode: 'number', unsigned: true }).references(() => branches.id, {
      onDelete: 'set null',
    }),
    email: varchar('email', { length: 255 }).notNull(),
    firstName: varchar('first_name', { length: 120 }).notNull().default(''),
    lastName: varchar('last_name', { length: 120 }).notNull().default(''),
    role: mysqlEnum('role', ['admin', 'leader', 'executive']).notNull().default('executive'),
    tokenHash: varchar('token_hash', { length: 128 }).notNull(),
    invitedByUserId: bigint('invited_by_user_id', { mode: 'number', unsigned: true }).references(
      () => users.id,
      { onDelete: 'set null' },
    ),
    expiresAt: timestamp('expires_at').notNull(),
    acceptedAt: timestamp('accepted_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('user_invites_token_hash_uq').on(table.tokenHash),
    index('user_invites_org_email_idx').on(table.organizationId, table.email),
  ],
);

/** Encrypted third-party integration credentials per organization. */
export const organizationIntegrations = mysqlTable(
  'organization_integrations',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    organizationId: bigint('organization_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    provider: varchar('provider', { length: 64 }).notNull(),
    encryptedConfig: text('encrypted_config').notNull(),
    isEnabled: boolean('is_enabled').notNull().default(true),
    updatedByUserId: bigint('updated_by_user_id', { mode: 'number', unsigned: true }).references(
      () => users.id,
      { onDelete: 'set null' },
    ),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow().onUpdateNow(),
  },
  (table) => [
    uniqueIndex('org_integrations_org_provider_uq').on(table.organizationId, table.provider),
  ],
);

/** Monthly AI token, voice minute, and messaging quotas per organization. */
export const orgQuotas = mysqlTable(
  'org_quotas',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    organizationId: bigint('organization_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    monthlyTokenLimit: bigint('monthly_token_limit', { mode: 'number', unsigned: true })
      .notNull()
      .default(2_000_000),
    monthlyVoiceMinuteLimit: int('monthly_voice_minute_limit', { unsigned: true })
      .notNull()
      .default(1000),
    monthlyMessageLimit: int('monthly_message_limit', { unsigned: true }).notNull().default(10_000),
    softAlertPercent: int('soft_alert_percent', { unsigned: true }).notNull().default(80),
    hardStopEnabled: boolean('hard_stop_enabled').notNull().default(false),
    updatedAt: timestamp('updated_at').notNull().defaultNow().onUpdateNow(),
  },
  (table) => [uniqueIndex('org_quotas_org_uq').on(table.organizationId)],
);

/** Metered AI, voice, and messaging usage ledger. */
export const usageLedger = mysqlTable(
  'usage_ledger',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    organizationId: bigint('organization_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: bigint('user_id', { mode: 'number', unsigned: true }).references(() => users.id, {
      onDelete: 'set null',
    }),
    channel: varchar('channel', { length: 48 }).notNull(),
    provider: varchar('provider', { length: 48 }).notNull(),
    model: varchar('model', { length: 80 }),
    promptTokens: int('prompt_tokens', { unsigned: true }).notNull().default(0),
    completionTokens: int('completion_tokens', { unsigned: true }).notNull().default(0),
    totalTokens: int('total_tokens', { unsigned: true }).notNull().default(0),
    voiceSeconds: int('voice_seconds', { unsigned: true }).notNull().default(0),
    estimatedCostUsd: decimal('estimated_cost_usd', { precision: 10, scale: 6 })
      .notNull()
      .default('0.000000'),
    metadata: json('metadata').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('usage_ledger_org_created_idx').on(table.organizationId, table.createdAt),
    index('usage_ledger_user_created_idx').on(table.userId, table.createdAt),
  ],
);

/** Smart response cache to prevent redundant external LLM and audit API spend. */
export const aiResponseCache = mysqlTable(
  'ai_response_cache',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    organizationId: bigint('organization_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    cacheKey: varchar('cache_key', { length: 128 }).notNull(),
    provider: varchar('provider', { length: 48 }).notNull(),
    model: varchar('model', { length: 80 }).notNull(),
    responseText: text('response_text').notNull(),
    tokensSaved: int('tokens_saved', { unsigned: true }).notNull().default(0),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('ai_cache_org_key_uq').on(table.organizationId, table.cacheKey),
    index('ai_cache_expires_idx').on(table.expiresAt),
  ],
);

/** Central patient/lead consent, DND, and one-click unsubscribe registry. */
export const contactConsents = mysqlTable(
  'contact_consents',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    organizationId: bigint('organization_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    email: varchar('email', { length: 255 }),
    phoneE164: varchar('phone_e164', { length: 32 }),
    emailOptIn: boolean('email_opt_in').notNull().default(true),
    whatsappOptIn: boolean('whatsapp_opt_in').notNull().default(true),
    voiceOptIn: boolean('voice_opt_in').notNull().default(true),
    dnd: boolean('dnd').notNull().default(false),
    unsubscribeToken: varchar('unsubscribe_token', { length: 96 }).notNull(),
    source: varchar('source', { length: 64 }).notNull().default('system'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow().onUpdateNow(),
  },
  (table) => [
    uniqueIndex('contact_consents_unsub_token_uq').on(table.unsubscribeToken),
    index('contact_consents_org_email_idx').on(table.organizationId, table.email),
    index('contact_consents_org_phone_idx').on(table.organizationId, table.phoneE164),
  ],
);

export type UserInvite = typeof userInvites.$inferSelect;
export type OrganizationIntegration = typeof organizationIntegrations.$inferSelect;
export type OrgQuota = typeof orgQuotas.$inferSelect;
export type UsageLedgerEntry = typeof usageLedger.$inferSelect;
export type AiResponseCacheEntry = typeof aiResponseCache.$inferSelect;
export type ContactConsent = typeof contactConsents.$inferSelect;
