import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  or,
  sql,
  contacts,
  emailReplies,
  metaComments,
  metaConversations,
  metaMessages,
  organizationIntegrations,
  outreachEmails,
  touchpoints,
  usageLedger,
  whatsappConversations,
  whatsappMessages,
  type AuraDatabase,
  type MetaComment,
} from '@aura/db';
import {
  replyToMetaComment,
  sendMetaDm,
  setMetaCommentVisibility,
} from '../../integrations/meta/client';
import {
  normalizeWhatsAppPhone,
  sendWhatsAppTemplate,
  sendWhatsAppText,
} from '../../integrations/whatsapp/client';
import {
  resolveSmtpConfig,
  sendSmtpEmail,
  tryDecryptIntegrationJson,
  type SmtpConfig,
  type SmtpSender,
} from '@aura/shared/server';
import { decryptSecret } from '../../lib/crypto';
import type { AuthActor } from '../../middleware/auth';
import { AppError } from '../../plugins/error-handler';
import { canContactChannel, normalizeEmail, normalizePhoneE164 } from '../consent/service';
import { inboxEvents, type InboxChannel } from './events';
import type {
  GetThreadQuery,
  InboxReplyBody,
  ListInboxQuery,
  ListMetaCommentsQuery,
  ReplyMetaCommentBody,
  SetMetaCommentVisibilityBody,
} from './schema';

/** Optional runtime dependencies for inbox operations (e.g. test fetch/SMTP injection). */
export interface InboxServiceOptions {
  fetchImpl?: typeof fetch;
  smtpSender?: SmtpSender;
}

/** Unified conversation item returned by GET /api/v1/inbox. */
export interface UnifiedInboxItem {
  id: number;
  channel: InboxChannel;
  contactId: number | null;
  displayName: string;
  handleOrAddress: string | null;
  avatarUrl: string | null;
  lastMessage: string;
  lastMessageAt: string;
  unreadCount: number;
  status: string;
  metadata?: Record<string, unknown>;
}

/** Normalized thread message item returned by GET /api/v1/inbox/thread. */
export interface UnifiedThreadMessage {
  id: number;
  direction: 'inbound' | 'outbound';
  channel: InboxChannel;
  body: string;
  subject?: string | null;
  quotedBody?: string | null;
  templateName?: string | null;
  externalId?: string | null;
  mediaUrl?: string | null;
  attachments?: unknown[] | null;
  status: string;
  sentAt: string;
}

/** Thread response returned by GET /api/v1/inbox/thread. */
export interface InboxThreadResult {
  channel: InboxChannel;
  conversation: UnifiedInboxItem;
  messages: UnifiedThreadMessage[];
}

interface OrgWhatsAppConfig {
  phoneNumberId?: string;
  accessToken?: string;
  graphVersion?: string;
}

interface OrgMetaConfig {
  accessToken?: string;
  pageAccessToken?: string;
  graphVersion?: string;
}

function buildContactDisplayName(
  contact: {
    firstName: string | null;
    lastName: string | null;
    nameEnglish: string | null;
  } | null,
  fallback: string,
): string {
  if (contact) {
    if (contact.nameEnglish?.trim()) return contact.nameEnglish.trim();
    const full = `${contact.firstName ?? ''} ${contact.lastName ?? ''}`.trim();
    if (full) return full;
  }
  return fallback;
}

async function resolveIntegrationJson<T extends object>(
  db: AuraDatabase,
  organizationId: number,
  provider: string,
  encryptionKey: string,
): Promise<T | null> {
  const [row] = await db
    .select({ encryptedConfig: organizationIntegrations.encryptedConfig })
    .from(organizationIntegrations)
    .where(
      and(
        eq(organizationIntegrations.organizationId, organizationId),
        eq(organizationIntegrations.provider, provider),
        eq(organizationIntegrations.isEnabled, true),
      ),
    )
    .limit(1);

  if (!row?.encryptedConfig) return null;

  try {
    const decrypted = decryptSecret(row.encryptedConfig, encryptionKey);
    const parsed = JSON.parse(decrypted) as T;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

async function resolveWhatsAppSendCredentials(
  db: AuraDatabase,
  organizationId: number,
  encryptionKey: string,
): Promise<{ phoneNumberId: string; accessToken: string; graphVersion?: string } | null> {
  const config = await resolveIntegrationJson<OrgWhatsAppConfig>(
    db,
    organizationId,
    'whatsapp',
    encryptionKey,
  );

  const phoneNumberId = config?.phoneNumberId?.trim() || process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  const accessToken = config?.accessToken?.trim() || process.env.WHATSAPP_ACCESS_TOKEN?.trim();

  if (!phoneNumberId || !accessToken) {
    return null;
  }

  return {
    phoneNumberId,
    accessToken,
    graphVersion: config?.graphVersion,
  };
}

async function resolveMetaAccessToken(
  db: AuraDatabase,
  organizationId: number,
  encryptionKey: string,
): Promise<{ accessToken: string; graphVersion?: string } | null> {
  const config = await resolveIntegrationJson<OrgMetaConfig>(
    db,
    organizationId,
    'meta',
    encryptionKey,
  );

  const accessToken =
    config?.pageAccessToken?.trim() ||
    config?.accessToken?.trim() ||
    process.env.META_PAGE_ACCESS_TOKEN?.trim();

  if (!accessToken) {
    return null;
  }

  return {
    accessToken,
    graphVersion: config?.graphVersion,
  };
}

async function resolveInboxSmtpConfig(
  db: AuraDatabase,
  organizationId: number,
  encryptionKey: string,
): Promise<SmtpConfig | null> {
  const rows = await db
    .select({ encryptedConfig: organizationIntegrations.encryptedConfig })
    .from(organizationIntegrations)
    .where(
      and(
        eq(organizationIntegrations.organizationId, organizationId),
        inArray(organizationIntegrations.provider, ['smtp', 'smtp_imap']),
        eq(organizationIntegrations.isEnabled, true),
      ),
    )
    .limit(2);

  for (const row of rows) {
    const parsed = tryDecryptIntegrationJson(row.encryptedConfig, encryptionKey);
    const resolved = resolveSmtpConfig(parsed);
    if (resolved) return resolved;
  }

  return resolveSmtpConfig(null);
}

/**
 * Lists unified omnichannel conversations across WhatsApp, Meta (IG/FB), and Email
 * strictly scoped to the authenticated organization.
 */
export async function listUnifiedInbox(
  db: AuraDatabase,
  organizationId: number,
  query: ListInboxQuery,
): Promise<{ items: UnifiedInboxItem[]; total: number }> {
  const fetchLimit = query.page * query.limit;
  const searchTerm = query.search?.trim().toLowerCase();
  const likeTerm = searchTerm ? `%${searchTerm}%` : null;

  const includeWhatsapp = query.channel === 'all' || query.channel === 'whatsapp';
  const includeMeta =
    query.channel === 'all' || query.channel === 'instagram' || query.channel === 'facebook';
  const includeEmail = query.channel === 'all' || query.channel === 'email';

  const items: UnifiedInboxItem[] = [];
  let total = 0;

  if (includeWhatsapp) {
    const waFilters = [eq(whatsappConversations.organizationId, organizationId)];
    if (likeTerm) {
      const searchCond = or(
        sql`LOWER(COALESCE(${whatsappConversations.phone}, '')) LIKE ${likeTerm}`,
        sql`LOWER(COALESCE(${whatsappConversations.nameEnglish}, '')) LIKE ${likeTerm}`,
        sql`LOWER(COALESCE(${whatsappConversations.nameOriginal}, '')) LIKE ${likeTerm}`,
        sql`LOWER(COALESCE(${whatsappConversations.lastMessage}, '')) LIKE ${likeTerm}`,
      );
      if (searchCond) waFilters.push(searchCond);
    }
    const waWhere = and(...waFilters);

    const [waCountRow, waRows] = await Promise.all([
      db.select({ total: count() }).from(whatsappConversations).where(waWhere),
      db
        .select({
          conv: whatsappConversations,
          contactFirstName: contacts.firstName,
          contactLastName: contacts.lastName,
          contactNameEnglish: contacts.nameEnglish,
        })
        .from(whatsappConversations)
        .leftJoin(
          contacts,
          and(
            eq(whatsappConversations.contactId, contacts.id),
            eq(contacts.organizationId, organizationId),
          ),
        )
        .where(waWhere)
        .orderBy(desc(whatsappConversations.lastMessageAt), desc(whatsappConversations.id))
        .limit(fetchLimit),
    ]);

    total += Number(waCountRow[0]?.total ?? 0);
    for (const row of waRows) {
      const conv = row.conv;
      const phone = conv.waPhoneNumber ?? conv.phone ?? null;
      const fallbackName =
        conv.nameEnglish?.trim() || conv.nameOriginal?.trim() || phone || 'WhatsApp Contact';
      const displayName = buildContactDisplayName(
        conv.contactId
          ? {
              firstName: row.contactFirstName,
              lastName: row.contactLastName,
              nameEnglish: row.contactNameEnglish,
            }
          : null,
        fallbackName,
      );

      items.push({
        id: conv.id,
        channel: 'whatsapp',
        contactId: conv.contactId,
        displayName,
        handleOrAddress: phone,
        avatarUrl: null,
        lastMessage: conv.lastMessage ?? '',
        lastMessageAt: conv.lastMessageAt.toISOString(),
        unreadCount: conv.unreadCount,
        status: conv.status,
        metadata: {
          state: conv.state,
          language: conv.language,
        },
      });
    }
  }

  if (includeMeta) {
    const metaFilters = [eq(metaConversations.organizationId, organizationId)];
    if (query.channel === 'instagram' || query.channel === 'facebook') {
      metaFilters.push(eq(metaConversations.channel, query.channel));
    }
    if (likeTerm) {
      const searchCond = or(
        sql`LOWER(COALESCE(${metaConversations.senderName}, '')) LIKE ${likeTerm}`,
        sql`LOWER(COALESCE(${metaConversations.senderUsername}, '')) LIKE ${likeTerm}`,
        sql`LOWER(COALESCE(${metaConversations.lastMessage}, '')) LIKE ${likeTerm}`,
      );
      if (searchCond) metaFilters.push(searchCond);
    }
    const metaWhere = and(...metaFilters);

    const [metaCountRow, metaRows] = await Promise.all([
      db.select({ total: count() }).from(metaConversations).where(metaWhere),
      db
        .select({
          conv: metaConversations,
          contactFirstName: contacts.firstName,
          contactLastName: contacts.lastName,
          contactNameEnglish: contacts.nameEnglish,
        })
        .from(metaConversations)
        .leftJoin(
          contacts,
          and(
            eq(metaConversations.contactId, contacts.id),
            eq(contacts.organizationId, organizationId),
          ),
        )
        .where(metaWhere)
        .orderBy(desc(metaConversations.lastMessageAt), desc(metaConversations.id))
        .limit(fetchLimit),
    ]);

    total += Number(metaCountRow[0]?.total ?? 0);
    for (const row of metaRows) {
      const conv = row.conv;
      const fallbackName =
        conv.senderName?.trim() ||
        (conv.senderUsername ? `@${conv.senderUsername}` : `${conv.channel} User`);
      const displayName = buildContactDisplayName(
        conv.contactId
          ? {
              firstName: row.contactFirstName,
              lastName: row.contactLastName,
              nameEnglish: row.contactNameEnglish,
            }
          : null,
        fallbackName,
      );

      items.push({
        id: conv.id,
        channel: conv.channel,
        contactId: conv.contactId,
        displayName,
        handleOrAddress: conv.senderUsername ? `@${conv.senderUsername}` : conv.externalId,
        avatarUrl: conv.senderAvatar ?? null,
        lastMessage: conv.lastMessage ?? '',
        lastMessageAt: conv.lastMessageAt.toISOString(),
        unreadCount: conv.unreadCount,
        status: conv.status,
        metadata: {
          externalId: conv.externalId,
          windowExpiresAt: conv.windowExpiresAt?.toISOString() ?? null,
          assignedTo: conv.assignedTo,
        },
      });
    }
  }

  if (includeEmail) {
    const emailFilters = [eq(emailReplies.organizationId, organizationId)];
    if (likeTerm) {
      const searchCond = or(
        sql`LOWER(COALESCE(${emailReplies.fromEmail}, '')) LIKE ${likeTerm}`,
        sql`LOWER(COALESCE(${emailReplies.fromName}, '')) LIKE ${likeTerm}`,
        sql`LOWER(COALESCE(${emailReplies.subject}, '')) LIKE ${likeTerm}`,
        sql`LOWER(COALESCE(${emailReplies.body}, '')) LIKE ${likeTerm}`,
      );
      if (searchCond) emailFilters.push(searchCond);
    }
    const emailWhere = and(...emailFilters);

    const [emailCountRow, emailRows] = await Promise.all([
      db.select({ total: count() }).from(emailReplies).where(emailWhere),
      db
        .select({
          reply: emailReplies,
          contactFirstName: contacts.firstName,
          contactLastName: contacts.lastName,
          contactNameEnglish: contacts.nameEnglish,
        })
        .from(emailReplies)
        .leftJoin(
          contacts,
          and(eq(emailReplies.contactId, contacts.id), eq(contacts.organizationId, organizationId)),
        )
        .where(emailWhere)
        .orderBy(desc(emailReplies.receivedAt), desc(emailReplies.createdAt), desc(emailReplies.id))
        .limit(fetchLimit),
    ]);

    total += Number(emailCountRow[0]?.total ?? 0);
    for (const row of emailRows) {
      const reply = row.reply;
      const fallbackName = reply.fromName?.trim() || reply.fromEmail?.trim() || 'Email Contact';
      const displayName = buildContactDisplayName(
        reply.contactId
          ? {
              firstName: row.contactFirstName,
              lastName: row.contactLastName,
              nameEnglish: row.contactNameEnglish,
            }
          : null,
        fallbackName,
      );
      const timestamp = reply.receivedAt ?? reply.createdAt;
      const preview = reply.subject
        ? `${reply.subject}${reply.body ? ` — ${reply.body.slice(0, 140)}` : ''}`
        : (reply.body ?? '');

      items.push({
        id: reply.id,
        channel: 'email',
        contactId: reply.contactId,
        displayName,
        handleOrAddress: reply.fromEmail ?? null,
        avatarUrl: null,
        lastMessage: preview,
        lastMessageAt: timestamp.toISOString(),
        unreadCount: 0,
        status: 'received',
        metadata: {
          subject: reply.subject,
          outreachEmailId: reply.outreachEmailId,
        },
      });
    }
  }

  items.sort((a, b) => new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime());

  const offset = (query.page - 1) * query.limit;
  return {
    items: items.slice(offset, offset + query.limit),
    total,
  };
}

/** Fetches a single tenant-scoped conversation thread and its ordered messages. */
export async function getInboxThread(
  db: AuraDatabase,
  organizationId: number,
  query: GetThreadQuery,
): Promise<InboxThreadResult> {
  if (query.type === 'whatsapp') {
    const [conv] = await db
      .select()
      .from(whatsappConversations)
      .where(
        and(
          eq(whatsappConversations.id, query.id),
          eq(whatsappConversations.organizationId, organizationId),
        ),
      )
      .limit(1);

    if (!conv) {
      throw new AppError(404, 'THREAD_NOT_FOUND', 'WhatsApp conversation not found');
    }

    const msgs = await db
      .select()
      .from(whatsappMessages)
      .where(
        and(
          eq(whatsappMessages.conversationId, conv.id),
          eq(whatsappMessages.organizationId, organizationId),
        ),
      )
      .orderBy(asc(whatsappMessages.sentAt), asc(whatsappMessages.id));

    if (conv.unreadCount > 0) {
      await db
        .update(whatsappConversations)
        .set({ unreadCount: 0 })
        .where(
          and(
            eq(whatsappConversations.id, conv.id),
            eq(whatsappConversations.organizationId, organizationId),
          ),
        );
    }

    const phone = conv.waPhoneNumber ?? conv.phone ?? null;
    return {
      channel: 'whatsapp',
      conversation: {
        id: conv.id,
        channel: 'whatsapp',
        contactId: conv.contactId,
        displayName: conv.nameEnglish?.trim() || conv.nameOriginal?.trim() || phone || 'WhatsApp',
        handleOrAddress: phone,
        avatarUrl: null,
        lastMessage: conv.lastMessage ?? '',
        lastMessageAt: conv.lastMessageAt.toISOString(),
        unreadCount: 0,
        status: conv.status,
      },
      messages: msgs.map((m) => ({
        id: m.id,
        direction: m.direction === 'inbound' ? 'inbound' : 'outbound',
        channel: 'whatsapp',
        body: m.body ?? '',
        templateName: m.templateName,
        externalId: m.waMessageId,
        status: m.status,
        sentAt: m.sentAt.toISOString(),
      })),
    };
  }

  if (query.type === 'instagram' || query.type === 'facebook') {
    const [conv] = await db
      .select()
      .from(metaConversations)
      .where(
        and(
          eq(metaConversations.id, query.id),
          eq(metaConversations.organizationId, organizationId),
          eq(metaConversations.channel, query.type),
        ),
      )
      .limit(1);

    if (!conv) {
      throw new AppError(404, 'THREAD_NOT_FOUND', 'Meta conversation not found');
    }

    const msgs = await db
      .select()
      .from(metaMessages)
      .where(
        and(
          eq(metaMessages.conversationId, conv.id),
          eq(metaMessages.organizationId, organizationId),
        ),
      )
      .orderBy(asc(metaMessages.sentAt), asc(metaMessages.id));

    if (conv.unreadCount > 0) {
      await db
        .update(metaConversations)
        .set({ unreadCount: 0 })
        .where(
          and(
            eq(metaConversations.id, conv.id),
            eq(metaConversations.organizationId, organizationId),
          ),
        );
    }

    return {
      channel: query.type,
      conversation: {
        id: conv.id,
        channel: query.type,
        contactId: conv.contactId,
        displayName:
          conv.senderName?.trim() ||
          (conv.senderUsername ? `@${conv.senderUsername}` : conv.externalId),
        handleOrAddress: conv.senderUsername ? `@${conv.senderUsername}` : conv.externalId,
        avatarUrl: conv.senderAvatar ?? null,
        lastMessage: conv.lastMessage ?? '',
        lastMessageAt: conv.lastMessageAt.toISOString(),
        unreadCount: 0,
        status: conv.status,
        metadata: {
          externalId: conv.externalId,
          windowExpiresAt: conv.windowExpiresAt?.toISOString() ?? null,
        },
      },
      messages: msgs.map((m) => ({
        id: m.id,
        direction: m.direction,
        channel: m.channel,
        body: m.content ?? '',
        externalId: m.externalId,
        mediaUrl: m.mediaUrl,
        attachments: m.attachments ?? null,
        status: m.status,
        sentAt: m.sentAt.toISOString(),
      })),
    };
  }

  const [reply] = await db
    .select()
    .from(emailReplies)
    .where(and(eq(emailReplies.id, query.id), eq(emailReplies.organizationId, organizationId)))
    .limit(1);

  if (!reply) {
    throw new AppError(404, 'THREAD_NOT_FOUND', 'Email thread not found');
  }

  const normalizedAddr = normalizeEmail(reply.fromEmail);
  const [inboundRows, outboundRows] = await Promise.all([
    normalizedAddr
      ? db
          .select()
          .from(emailReplies)
          .where(
            and(
              eq(emailReplies.organizationId, organizationId),
              eq(emailReplies.fromEmail, normalizedAddr),
            ),
          )
      : Promise.resolve([reply]),
    normalizedAddr
      ? db
          .select()
          .from(outreachEmails)
          .where(
            and(
              eq(outreachEmails.organizationId, organizationId),
              eq(outreachEmails.recipientEmail, normalizedAddr),
            ),
          )
      : reply.outreachEmailId
        ? db
            .select()
            .from(outreachEmails)
            .where(
              and(
                eq(outreachEmails.organizationId, organizationId),
                eq(outreachEmails.id, reply.outreachEmailId),
              ),
            )
        : Promise.resolve([]),
  ]);

  const combinedMessages: UnifiedThreadMessage[] = [
    ...inboundRows.map((r) => ({
      id: r.id,
      direction: 'inbound' as const,
      channel: 'email' as const,
      body: r.body ?? '',
      subject: r.subject,
      quotedBody: r.quotedBody,
      externalId: r.messageId,
      status: 'received',
      sentAt: (r.receivedAt ?? r.createdAt).toISOString(),
    })),
    ...outboundRows.map((o) => ({
      id: o.id,
      direction: 'outbound' as const,
      channel: 'email' as const,
      body: o.body,
      subject: o.subject,
      externalId: o.messageId,
      status: o.status,
      sentAt: (o.sentAt ?? o.createdAt).toISOString(),
    })),
  ].sort((a, b) => new Date(a.sentAt).getTime() - new Date(b.sentAt).getTime());

  const timestamp = reply.receivedAt ?? reply.createdAt;
  return {
    channel: 'email',
    conversation: {
      id: reply.id,
      channel: 'email',
      contactId: reply.contactId,
      displayName: reply.fromName?.trim() || reply.fromEmail?.trim() || 'Email Contact',
      handleOrAddress: reply.fromEmail ?? null,
      avatarUrl: null,
      lastMessage: reply.body ?? '',
      lastMessageAt: timestamp.toISOString(),
      unreadCount: 0,
      status: 'received',
      metadata: {
        subject: reply.subject,
      },
    },
    messages: combinedMessages,
  };
}

/**
 * Sends a tenant-scoped inbox reply across WhatsApp, Email, or Meta (IG/FB),
 * enforcing consent/DND for WhatsApp and Email, metering to usage_ledger, and emitting SSE events.
 */
export async function sendInboxReply(
  db: AuraDatabase,
  actor: AuthActor,
  body: InboxReplyBody,
  encryptionKey: string,
  options: InboxServiceOptions = {},
): Promise<{
  channel: InboxChannel;
  conversationId: number;
  messageId: number;
  status: string;
  externalId: string | null;
}> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = new Date();
  const messageText =
    body.message?.trim() || (body.templateName ? `[Template: ${body.templateName}]` : '');

  if (body.type === 'whatsapp') {
    let convId = body.conversationId ?? null;
    let contactId = body.contactId ?? null;
    let targetPhone = body.to ?? null;

    if (convId !== null) {
      const [conv] = await db
        .select()
        .from(whatsappConversations)
        .where(
          and(
            eq(whatsappConversations.id, convId),
            eq(whatsappConversations.organizationId, actor.organizationId),
          ),
        )
        .limit(1);
      if (!conv) {
        throw new AppError(404, 'THREAD_NOT_FOUND', 'WhatsApp conversation not found');
      }
      contactId = contactId ?? conv.contactId;
      targetPhone = targetPhone ?? conv.waPhoneNumber ?? conv.phone;
    }

    let contactEmail: string | null = null;
    if (contactId !== null) {
      const [contact] = await db
        .select({
          id: contacts.id,
          email: contacts.email,
          phone: contacts.phone,
          phoneE164: contacts.phoneE164,
          whatsapp: contacts.whatsapp,
        })
        .from(contacts)
        .where(
          and(eq(contacts.id, contactId), eq(contacts.organizationId, actor.organizationId)),
        )
        .limit(1);
      if (!contact) {
        throw new AppError(404, 'CONTACT_NOT_FOUND', 'Contact not found');
      }
      contactEmail = contact.email;
      targetPhone = targetPhone ?? contact.whatsapp ?? contact.phoneE164 ?? contact.phone;
    }

    const phoneE164 = normalizePhoneE164(targetPhone);
    if (!phoneE164) {
      throw new AppError(400, 'INVALID_PHONE', 'A valid recipient phone number is required');
    }

    const allowed = await canContactChannel(db, actor.organizationId, 'whatsapp', {
      phoneE164,
      email: contactEmail,
    });
    if (!allowed) {
      throw new AppError(
        403,
        'CONSENT_BLOCKED',
        'Cannot send WhatsApp message: contact has DND enabled or opted out of WhatsApp',
      );
    }

    const waCreds = await resolveWhatsAppSendCredentials(db, actor.organizationId, encryptionKey);
    let externalId: string | null = null;
    let messageStatus = 'queued';

    if (waCreds) {
      const sendRes = body.templateName
        ? await sendWhatsAppTemplate(
            {
              ...waCreds,
              to: normalizeWhatsAppPhone(phoneE164),
              templateName: body.templateName,
              languageCode: body.templateLang,
              bodyParams: body.templateParams,
            },
            fetchImpl,
          )
        : await sendWhatsAppText(
            {
              ...waCreds,
              to: normalizeWhatsAppPhone(phoneE164),
              text: messageText,
            },
            fetchImpl,
          );

      if (!sendRes.ok) {
        throw new AppError(502, 'WHATSAPP_DELIVERY_FAILED', sendRes.error);
      }
      externalId = sendRes.messageId;
      messageStatus = 'sent';
    }

    if (convId === null) {
      const [existingConv] = await db
        .select({ id: whatsappConversations.id })
        .from(whatsappConversations)
        .where(
          and(
            eq(whatsappConversations.organizationId, actor.organizationId),
            or(
              eq(whatsappConversations.phone, phoneE164),
              eq(whatsappConversations.waPhoneNumber, phoneE164),
            ),
          ),
        )
        .limit(1);

      if (existingConv) {
        convId = existingConv.id;
      } else {
        const [newConv] = await db
          .insert(whatsappConversations)
          .values({
            organizationId: actor.organizationId,
            contactId,
            phone: phoneE164,
            waPhoneNumber: phoneE164,
            status: 'Active',
            state: 'replied',
            lastMessage: messageText,
            lastMessageAt: now,
          })
          .$returningId();
        convId = newConv!.id;
      }
    }

    await db
      .update(whatsappConversations)
      .set({
        lastMessage: messageText,
        lastMessageAt: now,
        state: 'replied',
      })
      .where(
        and(
          eq(whatsappConversations.id, convId),
          eq(whatsappConversations.organizationId, actor.organizationId),
        ),
      );

    const [msgInsert] = await db
      .insert(whatsappMessages)
      .values({
        organizationId: actor.organizationId,
        conversationId: convId,
        contactId,
        phone: phoneE164,
        direction: 'outbound',
        body: messageText,
        templateName: body.templateName ?? null,
        waMessageId: externalId,
        status: messageStatus,
        sentAt: now,
      })
      .$returningId();

    const messageId = msgInsert!.id;

    if (contactId !== null) {
      await db.insert(touchpoints).values({
        organizationId: actor.organizationId,
        contactId,
        userId: actor.id,
        channel: 'WhatsApp',
        subject: body.templateName ? `Template: ${body.templateName}` : 'WhatsApp Reply',
        body: messageText,
        status: messageStatus === 'sent' ? 'Sent' : 'Queued',
        sentAt: now,
      });
    }

    await db.insert(usageLedger).values({
      organizationId: actor.organizationId,
      userId: actor.id,
      channel: 'whatsapp',
      provider: 'whatsapp_cloud',
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      voiceSeconds: 0,
      estimatedCostUsd: '0.000000',
      metadata: { conversationId: convId, messageId, status: messageStatus },
    });

    inboxEvents.emitMessage({
      organizationId: actor.organizationId,
      channel: 'whatsapp',
      conversationId: convId,
      messageId,
      direction: 'outbound',
      preview: messageText.slice(0, 160),
      timestamp: now.toISOString(),
    });

    return {
      channel: 'whatsapp',
      conversationId: convId,
      messageId,
      status: messageStatus,
      externalId,
    };
  }

  if (body.type === 'email') {
    let convId = body.conversationId ?? null;
    let contactId = body.contactId ?? null;
    let targetEmail = normalizeEmail(body.to);
    let replySubject = body.subject?.trim() || null;

    if (convId !== null) {
      const [replyRow] = await db
        .select()
        .from(emailReplies)
        .where(
          and(
            eq(emailReplies.id, convId),
            eq(emailReplies.organizationId, actor.organizationId),
          ),
        )
        .limit(1);
      if (!replyRow) {
        throw new AppError(404, 'THREAD_NOT_FOUND', 'Email thread not found');
      }
      contactId = contactId ?? replyRow.contactId;
      targetEmail = targetEmail ?? normalizeEmail(replyRow.fromEmail);
      if (!replySubject && replyRow.subject) {
        replySubject = /^re:/i.test(replyRow.subject)
          ? replyRow.subject
          : `Re: ${replyRow.subject}`;
      }
    }

    let contactPhone: string | null = null;
    let toName: string | null = null;
    if (contactId !== null) {
      const [contact] = await db
        .select({
          id: contacts.id,
          email: contacts.email,
          phone: contacts.phone,
          phoneE164: contacts.phoneE164,
          firstName: contacts.firstName,
          lastName: contacts.lastName,
        })
        .from(contacts)
        .where(
          and(eq(contacts.id, contactId), eq(contacts.organizationId, actor.organizationId)),
        )
        .limit(1);
      if (!contact) {
        throw new AppError(404, 'CONTACT_NOT_FOUND', 'Contact not found');
      }
      targetEmail = targetEmail ?? normalizeEmail(contact.email);
      contactPhone = contact.phoneE164 ?? contact.phone;
      toName = `${contact.firstName} ${contact.lastName}`.trim() || null;
    }

    if (!targetEmail) {
      throw new AppError(400, 'INVALID_EMAIL', 'A valid recipient email address is required');
    }

    const allowed = await canContactChannel(db, actor.organizationId, 'email', {
      email: targetEmail,
      phoneE164: contactPhone,
    });
    if (!allowed) {
      throw new AppError(
        403,
        'CONSENT_BLOCKED',
        'Cannot send email reply: contact has DND enabled or opted out of email',
      );
    }

    const subject = replySubject || 'Reply from Aura Clinic';
    const smtpConfig = await resolveInboxSmtpConfig(db, actor.organizationId, encryptionKey);
    let externalId: string | null = null;
    let messageStatus: 'queued' | 'sent' = 'queued';

    if (smtpConfig) {
      const deliver = options.smtpSender ?? sendSmtpEmail;
      const sendRes = await deliver({
        config: smtpConfig,
        to: targetEmail,
        subject,
        text: messageText,
      });
      if (!sendRes.ok) {
        throw new AppError(502, 'SMTP_DELIVERY_FAILED', sendRes.error);
      }
      externalId = sendRes.messageId;
      messageStatus = 'sent';
    }

    const [outreachInsert] = await db
      .insert(outreachEmails)
      .values({
        organizationId: actor.organizationId,
        contactId,
        userId: actor.id,
        recipientEmail: targetEmail,
        toName,
        subject,
        body: messageText,
        messageId: externalId,
        status: messageStatus,
        sentAt: now,
      })
      .$returningId();

    const messageId = outreachInsert!.id;
    convId = convId ?? messageId;

    if (contactId !== null) {
      await db.insert(touchpoints).values({
        organizationId: actor.organizationId,
        contactId,
        userId: actor.id,
        channel: 'Email',
        subject,
        body: messageText,
        status: messageStatus === 'sent' ? 'Sent' : 'Queued',
        sentAt: now,
      });
    }

    await db.insert(usageLedger).values({
      organizationId: actor.organizationId,
      userId: actor.id,
      channel: 'email',
      provider: 'smtp',
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      voiceSeconds: 0,
      estimatedCostUsd: '0.000000',
      metadata: { conversationId: convId, messageId, status: messageStatus },
    });

    inboxEvents.emitMessage({
      organizationId: actor.organizationId,
      channel: 'email',
      conversationId: convId,
      messageId,
      direction: 'outbound',
      preview: messageText.slice(0, 160),
      timestamp: now.toISOString(),
    });

    return {
      channel: 'email',
      conversationId: convId,
      messageId,
      status: messageStatus,
      externalId,
    };
  }

  // Instagram or Facebook DM
  let conv = null;
  if (body.conversationId !== undefined) {
    const [found] = await db
      .select()
      .from(metaConversations)
      .where(
        and(
          eq(metaConversations.id, body.conversationId),
          eq(metaConversations.organizationId, actor.organizationId),
          eq(metaConversations.channel, body.type),
        ),
      )
      .limit(1);
    if (!found) {
      throw new AppError(404, 'THREAD_NOT_FOUND', 'Meta conversation not found');
    }
    conv = found;
  } else if (body.to) {
    const extId = body.to.trim();
    const [found] = await db
      .select()
      .from(metaConversations)
      .where(
        and(
          eq(metaConversations.organizationId, actor.organizationId),
          eq(metaConversations.channel, body.type),
          eq(metaConversations.externalId, extId),
        ),
      )
      .limit(1);
    if (found) {
      conv = found;
    } else {
      const [createdConv] = await db
        .insert(metaConversations)
        .values({
          organizationId: actor.organizationId,
          contactId: body.contactId ?? null,
          channel: body.type,
          externalId: extId,
          senderName: extId,
          lastMessage: messageText,
          lastMessageAt: now,
        })
        .$returningId();
      const [loaded] = await db
        .select()
        .from(metaConversations)
        .where(eq(metaConversations.id, createdConv!.id))
        .limit(1);
      conv = loaded ?? null;
    }
  }

  if (!conv) {
    throw new AppError(400, 'INVALID_CONVERSATION', 'Meta conversationId or recipient externalId is required');
  }

  if (conv.windowExpiresAt && conv.windowExpiresAt < now) {
    throw new AppError(409, 'WINDOW_EXPIRED', 'Meta 24-hour messaging window has expired');
  }

  const metaCreds = await resolveMetaAccessToken(db, actor.organizationId, encryptionKey);
  let externalId: string | null = null;
  let messageStatus = 'queued';

  if (metaCreds) {
    const dmRes = await sendMetaDm(
      {
        ...metaCreds,
        recipientId: conv.externalId,
        text: messageText,
      },
      fetchImpl,
    );

    if (!dmRes.ok) {
      await db.insert(metaMessages).values({
        organizationId: actor.organizationId,
        conversationId: conv.id,
        direction: 'outbound',
        channel: body.type,
        content: messageText,
        status: 'failed',
        errorMessage: dmRes.error,
        sentAt: now,
      });
      throw new AppError(502, 'META_DELIVERY_FAILED', dmRes.error);
    }

    externalId = dmRes.data.messageId;
    messageStatus = 'sent';
  }

  const [msgInsert] = await db
    .insert(metaMessages)
    .values({
      organizationId: actor.organizationId,
      conversationId: conv.id,
      direction: 'outbound',
      channel: body.type,
      externalId,
      content: messageText,
      status: messageStatus,
      sentAt: now,
    })
    .$returningId();

  await db
    .update(metaConversations)
    .set({
      lastMessage: messageText,
      lastMessageAt: now,
    })
    .where(
      and(
        eq(metaConversations.id, conv.id),
        eq(metaConversations.organizationId, actor.organizationId),
      ),
    );

  const messageId = msgInsert!.id;

  await db.insert(usageLedger).values({
    organizationId: actor.organizationId,
    userId: actor.id,
    channel: body.type,
    provider: 'meta_graph',
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    voiceSeconds: 0,
    estimatedCostUsd: '0.000000',
    metadata: { conversationId: conv.id, messageId, status: messageStatus },
  });

  inboxEvents.emitMessage({
    organizationId: actor.organizationId,
    channel: body.type,
    conversationId: conv.id,
    messageId,
    direction: 'outbound',
    preview: messageText.slice(0, 160),
    timestamp: now.toISOString(),
  });

  return {
    channel: body.type,
    conversationId: conv.id,
    messageId,
    status: messageStatus,
    externalId,
  };
}

/** Lists Instagram/Facebook post comments scoped by organization. */
export async function listMetaComments(
  db: AuraDatabase,
  organizationId: number,
  query: ListMetaCommentsQuery,
): Promise<{ items: MetaComment[]; total: number }> {
  const filters = [eq(metaComments.organizationId, organizationId)];
  if (query.channel !== 'all') {
    filters.push(eq(metaComments.channel, query.channel));
  }

  const whereClause = and(...filters);
  const offset = (query.page - 1) * query.limit;

  const [totalRow, items] = await Promise.all([
    db.select({ total: count() }).from(metaComments).where(whereClause),
    db
      .select()
      .from(metaComments)
      .where(whereClause)
      .orderBy(desc(metaComments.createdAt), desc(metaComments.id))
      .limit(query.limit)
      .offset(offset),
  ]);

  return {
    items,
    total: Number(totalRow[0]?.total ?? 0),
  };
}

async function findOrgMetaComment(
  db: AuraDatabase,
  organizationId: number,
  commentId: number | string,
): Promise<MetaComment> {
  const numericId = typeof commentId === 'number' ? commentId : Number(commentId);
  const extId = String(commentId).trim();

  const condition =
    Number.isInteger(numericId) && numericId > 0
      ? or(eq(metaComments.id, numericId), eq(metaComments.externalId, extId))!
      : eq(metaComments.externalId, extId);

  const [comment] = await db
    .select()
    .from(metaComments)
    .where(and(eq(metaComments.organizationId, organizationId), condition))
    .limit(1);

  if (!comment) {
    throw new AppError(404, 'COMMENT_NOT_FOUND', 'Meta comment not found');
  }
  return comment;
}

/** Replies to an Instagram/Facebook comment and updates the local comment record. */
export async function replyToOrgMetaComment(
  db: AuraDatabase,
  actor: AuthActor,
  body: ReplyMetaCommentBody,
  encryptionKey: string,
  options: InboxServiceOptions = {},
): Promise<MetaComment> {
  const comment = await findOrgMetaComment(db, actor.organizationId, body.commentId);
  const channel = body.channel ?? comment.channel;
  const metaCreds = await resolveMetaAccessToken(db, actor.organizationId, encryptionKey);

  let externalReplyId: string | null = null;
  if (metaCreds) {
    const res = await replyToMetaComment(
      {
        ...metaCreds,
        channel,
        commentId: comment.externalId,
        message: body.message,
      },
      options.fetchImpl ?? fetch,
    );
    if (!res.ok) {
      throw new AppError(502, 'META_COMMENT_REPLY_FAILED', res.error);
    }
    externalReplyId = res.data.replyId;
  }

  const now = new Date();
  const existingReplies = Array.isArray(comment.replies) ? [...comment.replies] : [];
  existingReplies.push({
    id: externalReplyId ?? `local_${now.getTime()}`,
    text: body.message,
    repliedAt: now.toISOString(),
    byUserId: actor.id,
  });

  await db
    .update(metaComments)
    .set({
      replyText: body.message,
      repliedAt: now,
      status: 'replied',
      unread: false,
      replies: existingReplies,
    })
    .where(
      and(
        eq(metaComments.id, comment.id),
        eq(metaComments.organizationId, actor.organizationId),
      ),
    );

  const [updated] = await db
    .select()
    .from(metaComments)
    .where(
      and(
        eq(metaComments.id, comment.id),
        eq(metaComments.organizationId, actor.organizationId),
      ),
    )
    .limit(1);

  return updated!;
}

/** Toggles visibility (hidden state) on a Meta comment within the organization. */
export async function setOrgMetaCommentVisibility(
  db: AuraDatabase,
  actor: AuthActor,
  body: SetMetaCommentVisibilityBody,
  encryptionKey: string,
  options: InboxServiceOptions = {},
): Promise<MetaComment> {
  const comment = await findOrgMetaComment(db, actor.organizationId, body.commentId);
  const metaCreds = await resolveMetaAccessToken(db, actor.organizationId, encryptionKey);

  if (metaCreds) {
    const res = await setMetaCommentVisibility(
      {
        ...metaCreds,
        commentId: comment.externalId,
        hidden: body.hidden,
      },
      options.fetchImpl ?? fetch,
    );
    if (!res.ok) {
      throw new AppError(502, 'META_COMMENT_VISIBILITY_FAILED', res.error);
    }
  }

  await db
    .update(metaComments)
    .set({ hidden: body.hidden })
    .where(
      and(
        eq(metaComments.id, comment.id),
        eq(metaComments.organizationId, actor.organizationId),
      ),
    );

  const [updated] = await db
    .select()
    .from(metaComments)
    .where(
      and(
        eq(metaComments.id, comment.id),
        eq(metaComments.organizationId, actor.organizationId),
      ),
    )
    .limit(1);

  return updated!;
}
