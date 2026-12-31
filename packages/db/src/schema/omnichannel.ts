import {
  bigint,
  boolean,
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
import { contacts, outreachEmails } from './crm';

/** WhatsApp conversations scoped by organization. */
export const whatsappConversations = mysqlTable(
  'whatsapp_conversations',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    organizationId: bigint('organization_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    contactId: bigint('contact_id', { mode: 'number', unsigned: true }).references(
      () => contacts.id,
      { onDelete: 'set null' },
    ),
    phone: varchar('phone', { length: 40 }),
    waPhoneNumber: varchar('wa_phone_number', { length: 40 }),
    nameOriginal: varchar('name_original', { length: 240 }),
    nameEnglish: varchar('name_english', { length: 240 }),
    nameSource: varchar('name_source', { length: 48 }).default('import'),
    status: varchar('status', { length: 48 }).notNull().default('Active'),
    state: varchar('state', { length: 48 }).notNull().default('all'),
    language: varchar('language', { length: 32 }).notNull().default('english'),
    unreadCount: int('unread_count', { unsigned: true }).notNull().default(0),
    lastMessage: text('last_message'),
    lastMessageAt: timestamp('last_message_at').notNull().defaultNow(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow().onUpdateNow(),
  },
  (table) => [
    index('wa_conv_org_phone_idx').on(table.organizationId, table.phone),
    index('wa_conv_org_last_msg_idx').on(table.organizationId, table.lastMessageAt),
  ],
);

/** WhatsApp messages belonging to a conversation. */
export const whatsappMessages = mysqlTable(
  'whatsapp_messages',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    organizationId: bigint('organization_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    conversationId: bigint('conversation_id', { mode: 'number', unsigned: true }).references(
      () => whatsappConversations.id,
      { onDelete: 'cascade' },
    ),
    contactId: bigint('contact_id', { mode: 'number', unsigned: true }).references(
      () => contacts.id,
      { onDelete: 'set null' },
    ),
    phone: varchar('phone', { length: 40 }),
    direction: varchar('direction', { length: 24 }).notNull().default('outbound'),
    body: text('body'),
    templateName: varchar('template_name', { length: 160 }),
    waMessageId: varchar('wa_message_id', { length: 191 }),
    status: varchar('status', { length: 32 }).notNull().default('sent'),
    errorCode: varchar('error_code', { length: 64 }),
    errorMessage: text('error_message'),
    sentAt: timestamp('sent_at').notNull().defaultNow(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('wa_msg_conv_sent_idx').on(table.conversationId, table.sentAt),
    index('wa_msg_wa_id_idx').on(table.waMessageId),
  ],
);

/** Instagram and Facebook DM conversations. */
export const metaConversations = mysqlTable(
  'meta_conversations',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    organizationId: bigint('organization_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    contactId: bigint('contact_id', { mode: 'number', unsigned: true }).references(
      () => contacts.id,
      { onDelete: 'set null' },
    ),
    channel: mysqlEnum('channel', ['facebook', 'instagram']).notNull(),
    externalId: varchar('external_id', { length: 160 }).notNull(),
    senderName: varchar('sender_name', { length: 200 }),
    senderUsername: varchar('sender_username', { length: 160 }),
    senderAvatar: varchar('sender_avatar', { length: 512 }),
    unreadCount: int('unread_count', { unsigned: true }).notNull().default(0),
    lastMessage: text('last_message'),
    lastMessageAt: timestamp('last_message_at').notNull().defaultNow(),
    labels: json('labels').$type<string[]>(),
    assignedTo: varchar('assigned_to', { length: 160 }),
    windowExpiresAt: timestamp('window_expires_at'),
    adId: varchar('ad_id', { length: 120 }),
    status: varchar('status', { length: 32 }).notNull().default('active'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow().onUpdateNow(),
  },
  (table) => [
    uniqueIndex('meta_conv_org_ch_ext_uq').on(table.organizationId, table.channel, table.externalId),
    index('meta_conv_org_last_msg_idx').on(table.organizationId, table.lastMessageAt),
  ],
);

/** Instagram and Facebook messages. */
export const metaMessages = mysqlTable(
  'meta_messages',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    organizationId: bigint('organization_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    conversationId: bigint('conversation_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => metaConversations.id, { onDelete: 'cascade' }),
    direction: mysqlEnum('direction', ['inbound', 'outbound']).notNull(),
    channel: mysqlEnum('channel', ['facebook', 'instagram']).notNull(),
    externalId: varchar('external_id', { length: 191 }),
    content: text('content'),
    mediaUrl: varchar('media_url', { length: 512 }),
    attachments: json('attachments').$type<unknown[]>(),
    sharedPost: json('shared_post').$type<Record<string, unknown>>(),
    reactions: json('reactions').$type<unknown[]>(),
    status: varchar('status', { length: 32 }).notNull().default('sent'),
    errorMessage: text('error_message'),
    sentAt: timestamp('sent_at').notNull().defaultNow(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('meta_msg_ext_uq').on(table.externalId),
    index('meta_msg_conv_sent_idx').on(table.conversationId, table.sentAt),
  ],
);

/** Instagram and Facebook post comments synced into Inbox. */
export const metaComments = mysqlTable(
  'meta_comments',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    organizationId: bigint('organization_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    channel: mysqlEnum('channel', ['facebook', 'instagram']).notNull(),
    externalId: varchar('external_id', { length: 191 }).notNull(),
    postId: varchar('post_id', { length: 160 }),
    postUrl: varchar('post_url', { length: 512 }),
    postTitle: varchar('post_title', { length: 512 }),
    mediaType: varchar('media_type', { length: 64 }),
    mediaThumbnail: varchar('media_thumbnail', { length: 512 }),
    senderId: varchar('sender_id', { length: 160 }),
    senderName: varchar('sender_name', { length: 200 }),
    senderUsername: varchar('sender_username', { length: 160 }),
    senderAvatar: varchar('sender_avatar', { length: 512 }),
    text: text('text').notNull(),
    likeCount: int('like_count', { unsigned: true }).notNull().default(0),
    replyText: text('reply_text'),
    repliedAt: timestamp('replied_at'),
    replies: json('replies').$type<unknown[]>(),
    hidden: boolean('hidden').notNull().default(false),
    status: varchar('status', { length: 32 }).notNull().default('pending'),
    unread: boolean('unread').notNull().default(true),
    parentId: varchar('parent_id', { length: 160 }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow().onUpdateNow(),
  },
  (table) => [
    uniqueIndex('meta_comments_org_ext_uq').on(table.organizationId, table.externalId),
    index('meta_comments_org_created_idx').on(table.organizationId, table.createdAt),
  ],
);

/** Inbound email replies fetched by IMAP worker. */
export const emailReplies = mysqlTable(
  'email_replies',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    organizationId: bigint('organization_id', { mode: 'number', unsigned: true })
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    contactId: bigint('contact_id', { mode: 'number', unsigned: true }).references(
      () => contacts.id,
      { onDelete: 'set null' },
    ),
    outreachEmailId: bigint('outreach_email_id', { mode: 'number', unsigned: true }).references(
      () => outreachEmails.id,
      { onDelete: 'set null' },
    ),
    fromEmail: varchar('from_email', { length: 255 }),
    fromName: varchar('from_name', { length: 200 }),
    subject: varchar('subject', { length: 512 }),
    body: text('body'),
    quotedBody: text('quoted_body'),
    messageId: varchar('message_id', { length: 191 }),
    receivedAt: timestamp('received_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('email_replies_msg_id_uq').on(table.messageId),
    index('email_replies_org_idx').on(table.organizationId, table.receivedAt),
  ],
);

/** Durable IMAP sync cursor per organization. */
export const emailReplyState = mysqlTable('email_reply_state', {
  organizationId: bigint('organization_id', { mode: 'number', unsigned: true })
    .primaryKey()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  lastPolledAt: timestamp('last_polled_at'),
});

/** Persisted inbound webhook events for asynchronous processing and dead-letter retries. */
export const webhookEvents = mysqlTable(
  'webhook_events',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    organizationId: bigint('organization_id', { mode: 'number', unsigned: true }).references(
      () => organizations.id,
      { onDelete: 'set null' },
    ),
    platform: varchar('platform', { length: 48 }).notNull(),
    eventType: varchar('event_type', { length: 80 }),
    signatureVerified: boolean('signature_verified').notNull().default(false),
    payload: json('payload').$type<Record<string, unknown>>().notNull(),
    status: mysqlEnum('status', ['pending', 'processed', 'failed', 'dead_letter'])
      .notNull()
      .default('pending'),
    attempts: int('attempts', { unsigned: true }).notNull().default(0),
    lastError: text('last_error'),
    nextRetryAt: timestamp('next_retry_at'),
    processedAt: timestamp('processed_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('webhook_events_status_retry_idx').on(table.status, table.nextRetryAt),
    index('webhook_events_platform_created_idx').on(table.platform, table.createdAt),
  ],
);

export type WhatsappConversation = typeof whatsappConversations.$inferSelect;
export type WhatsappMessage = typeof whatsappMessages.$inferSelect;
export type MetaConversation = typeof metaConversations.$inferSelect;
export type MetaMessage = typeof metaMessages.$inferSelect;
export type MetaComment = typeof metaComments.$inferSelect;
export type EmailReply = typeof emailReplies.$inferSelect;
export type WebhookEvent = typeof webhookEvents.$inferSelect;
