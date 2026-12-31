import {
  bigint,
  boolean,
  decimal,
  foreignKey,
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
import { organizations } from './core';
import { contacts } from './crm';

/** Tracked SEO & Google Maps keywords for Visibility Audit. */
export const visibilityAuditKeywords = mysqlTable(
  'visibility_audit_keywords',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    organizationId: bigint('organization_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    keyword: varchar('keyword', { length: 191 }).notNull(),
    category: varchar('category', { length: 80 }).notNull(),
    targetCity: varchar('target_city', { length: 100 }).notNull().default('Vadodara'),
    branchName: varchar('branch_name', { length: 100 }).notNull().default('Alkapuri'),
    currentRank: int('current_rank'),
    previousRank: int('previous_rank'),
    rankChange: int('rank_change').notNull().default(0),
    mapsRank: int('maps_rank'),
    organicRank: int('organic_rank'),
    mapsRankPrev: int('maps_rank_prev'),
    organicRankPrev: int('organic_rank_prev'),
    rankedUrl: varchar('ranked_url', { length: 512 }),
    matchedName: varchar('matched_name', { length: 255 }),
    matchedAddress: varchar('matched_address', { length: 512 }),
    branchExact: boolean('branch_exact'),
    rating: decimal('rating', { precision: 3, scale: 1 }),
    reviews: int('reviews', { unsigned: true }),
    source: varchar('source', { length: 48 }),
    lastError: text('last_error'),
    serpFeatures: json('serp_features').$type<unknown[]>(),
    topResults: json('top_results').$type<unknown[]>(),
    history: json('history').$type<unknown[]>(),
    aiOverviewRank: int('ai_overview_rank'),
    aiOverviewMentioned: boolean('ai_overview_mentioned').notNull().default(false),
    aiOverviewData: json('ai_overview_data').$type<Record<string, unknown>>(),
    lastCheckedAt: timestamp('last_checked_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('vis_keywords_org_kw_uq').on(table.organizationId, table.keyword),
    index('vis_keywords_org_idx').on(table.organizationId),
  ],
);

/** Summary and fix checklist for Visibility Audit. */
export const visibilityAuditSummary = mysqlTable(
  'visibility_audit_summary',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    organizationId: bigint('organization_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    openFixes: json('open_fixes').$type<unknown[]>(),
    lastAuditAt: timestamp('last_audit_at'),
    updatedAt: timestamp('updated_at').notNull().defaultNow().onUpdateNow(),
  },
  (table) => [uniqueIndex('vis_summary_org_uq').on(table.organizationId)],
);

/** Questions tested across AI search engines (ChatGPT/Gemini/Perplexity). */
export const visibilityAuditAiQuestions = mysqlTable(
  'visibility_audit_ai_questions',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    organizationId: bigint('organization_id', { mode: 'number', unsigned: true }).notNull(),
    question: varchar('question', { length: 191 }).notNull(),
    branchName: varchar('branch_name', { length: 100 }),
  },
  (table) => [
    uniqueIndex('vis_ai_q_org_q_uq').on(table.organizationId, table.question),
    foreignKey({
      name: 'fk_vis_ai_q_org',
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
    }).onDelete('cascade'),
  ],
);

/** Results per AI engine for each tracked visibility question. */
export const visibilityAuditAiResults = mysqlTable(
  'visibility_audit_ai_results',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    organizationId: bigint('organization_id', { mode: 'number', unsigned: true }).notNull(),
    questionId: bigint('question_id', { mode: 'number', unsigned: true }).notNull(),
    engine: varchar('engine', { length: 48 }).notNull(),
    answered: boolean('answered').notNull().default(true),
    mentioned: boolean('mentioned').notNull().default(false),
    position: int('position'),
    snippet: text('snippet'),
    competitors: json('competitors').$type<unknown[]>(),
    citations: json('citations').$type<unknown[]>(),
    checkedAt: timestamp('checked_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('vis_ai_res_q_engine_uq').on(table.questionId, table.engine),
    foreignKey({
      name: 'fk_vis_ai_res_org',
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'fk_vis_ai_res_q',
      columns: [table.questionId],
      foreignColumns: [visibilityAuditAiQuestions.id],
    }).onDelete('cascade'),
  ],
);

/** Automation workflows and execution logs. */
export const automations = mysqlTable(
  'automations',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    organizationId: bigint('organization_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 180 }).notNull(),
    trigger: varchar('trigger', { length: 80 }).notNull(),
    description: text('description'),
    active: boolean('active').notNull().default(false),
    runs: int('runs', { unsigned: true }).notNull().default(0),
    conversions: int('conversions', { unsigned: true }).notNull().default(0),
    steps: json('steps').$type<unknown[]>(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow().onUpdateNow(),
  },
  (table) => [index('automations_org_idx').on(table.organizationId)],
);

/** Individual automation run instances processed by apps/worker. */
export const automationRuns = mysqlTable(
  'automation_runs',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    organizationId: bigint('organization_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    automationId: bigint('automation_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => automations.id, { onDelete: 'cascade' }),
    trigger: varchar('trigger', { length: 80 }).notNull(),
    entityType: varchar('entity_type', { length: 64 }),
    entityId: bigint('entity_id', { mode: 'number', unsigned: true }),
    context: json('context').$type<Record<string, unknown>>(),
    stepIndex: int('step_index', { unsigned: true }).notNull().default(0),
    runAfter: timestamp('run_after'),
    status: varchar('status', { length: 32 }).notNull().default('running'),
    log: json('log').$type<unknown[]>(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow().onUpdateNow(),
  },
  (table) => [index('automation_runs_status_due_idx').on(table.status, table.runAfter)],
);

/** Agent hub settings & activity log. */
export const agentSettings = mysqlTable(
  'agent_settings',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    organizationId: bigint('organization_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    agentKey: varchar('agent_key', { length: 64 }).notNull(),
    config: json('config').$type<Record<string, unknown>>().notNull(),
    updatedAt: timestamp('updated_at').notNull().defaultNow().onUpdateNow(),
  },
  (table) => [uniqueIndex('agent_settings_org_key_uq').on(table.organizationId, table.agentKey)],
);

export const agentActivity = mysqlTable(
  'agent_activity',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    organizationId: bigint('organization_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    agentKey: varchar('agent_key', { length: 64 }).notNull(),
    event: varchar('event', { length: 120 }).notNull(),
    details: json('details').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [index('agent_activity_org_created_idx').on(table.organizationId, table.createdAt)],
);

/** Sales Brain AI chat history per contact. */
export const salesBrainChats = mysqlTable(
  'sales_brain_chats',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    organizationId: bigint('organization_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    contactId: bigint('contact_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => contacts.id, { onDelete: 'cascade' }),
    role: mysqlEnum('role', ['user', 'assistant']).notNull(),
    content: text('content').notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [index('sales_brain_contact_idx').on(table.contactId, table.createdAt)],
);

/** MySQL-backed durable background job queue executed by apps/worker. */
export const workerJobs = mysqlTable(
  'worker_jobs',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    organizationId: bigint('organization_id', { mode: 'number', unsigned: true }).references(
      () => organizations.id,
      { onDelete: 'cascade' },
    ),
    queue: varchar('queue', { length: 64 }).notNull().default('default'),
    jobType: varchar('job_type', { length: 80 }).notNull(),
    payload: json('payload').$type<Record<string, unknown>>().notNull(),
    status: mysqlEnum('status', ['pending', 'processing', 'completed', 'failed'])
      .notNull()
      .default('pending'),
    attempts: int('attempts', { unsigned: true }).notNull().default(0),
    maxAttempts: int('max_attempts', { unsigned: true }).notNull().default(3),
    runAt: timestamp('run_at').notNull().defaultNow(),
    lockedAt: timestamp('locked_at'),
    lastError: text('last_error'),
    completedAt: timestamp('completed_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('worker_jobs_poll_idx').on(table.queue, table.status, table.runAt),
    index('worker_jobs_org_idx').on(table.organizationId, table.createdAt),
  ],
);

export type VisibilityAuditKeyword = typeof visibilityAuditKeywords.$inferSelect;
export type Automation = typeof automations.$inferSelect;
export type AutomationRun = typeof automationRuns.$inferSelect;
export type WorkerJob = typeof workerJobs.$inferSelect;
