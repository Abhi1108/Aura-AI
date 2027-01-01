import {
  and,
  appointments,
  contactConsents,
  contacts,
  eq,
  metaComments,
  metaConversations,
  metaMessages,
  or,
  sql,
  webhookEvents,
  whatsappConversations,
  whatsappMessages,
  type AuraDatabase,
  type WebhookEvent,
} from '@aura/db';
import { normalizePhoneE164 } from '@aura/shared';
import type { Logger } from 'pino';

const OPTOUT_KEYWORD_RE = /^(stop|unsubscribe|opt\s*out|cancel|end|quit)\b/i;

function readString(obj: Record<string, unknown> | undefined, ...keys: string[]): string | null {
  if (!obj) return null;
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === 'string' && val.trim()) {
      return val.trim();
    }
  }
  return null;
}

function asRecord(val: unknown): Record<string, unknown> | undefined {
  return val && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : undefined;
}

function extractWhatsAppMessageText(msg: Record<string, unknown>): string {
  const textObj = asRecord(msg.text);
  if (typeof textObj?.body === 'string' && textObj.body.trim()) {
    return textObj.body.trim();
  }
  const buttonObj = asRecord(msg.button);
  if (typeof buttonObj?.text === 'string' && buttonObj.text.trim()) {
    return buttonObj.text.trim();
  }
  const interactive = asRecord(msg.interactive);
  const buttonReply = asRecord(interactive?.button_reply);
  if (typeof buttonReply?.title === 'string' && buttonReply.title.trim()) {
    return buttonReply.title.trim();
  }
  const listReply = asRecord(interactive?.list_reply);
  if (typeof listReply?.title === 'string' && listReply.title.trim()) {
    return listReply.title.trim();
  }
  const msgType = typeof msg.type === 'string' ? msg.type : 'message';
  return `[${msgType}]`;
}

async function processWhatsAppWebhookPayload(
  db: AuraDatabase,
  organizationId: number,
  payload: Record<string, unknown>,
): Promise<void> {
  const entries = Array.isArray(payload.entry) ? payload.entry : [];

  for (const entryRaw of entries) {
    const entry = asRecord(entryRaw);
    const changes = Array.isArray(entry?.changes) ? entry.changes : [];

    for (const changeRaw of changes) {
      const change = asRecord(changeRaw);
      const value = asRecord(change?.value);
      if (!value) continue;

      const contactsList = Array.isArray(value.contacts) ? value.contacts : [];
      const contactNamesByWaId = new Map<string, string>();
      for (const item of contactsList) {
        const c = asRecord(item);
        const waId = readString(c, 'wa_id');
        const profileName = readString(asRecord(c?.profile), 'name');
        if (waId && profileName) {
          contactNamesByWaId.set(waId, profileName);
        }
      }

      const statuses = Array.isArray(value.statuses) ? value.statuses : [];
      for (const stRaw of statuses) {
        const st = asRecord(stRaw);
        const waMessageId = readString(st, 'id');
        const statusValue = readString(st, 'status');
        if (!waMessageId || !statusValue) continue;

        const firstErr = Array.isArray(st?.errors) ? asRecord(st.errors[0]) : undefined;
        await db
          .update(whatsappMessages)
          .set({
            status: statusValue.slice(0, 32),
            errorCode: firstErr?.code != null ? String(firstErr.code).slice(0, 64) : null,
            errorMessage: readString(firstErr, 'title', 'message'),
          })
          .where(
            and(
              eq(whatsappMessages.organizationId, organizationId),
              eq(whatsappMessages.waMessageId, waMessageId),
            ),
          );
      }

      const messages = Array.isArray(value.messages) ? value.messages : [];
      for (const msgRaw of messages) {
        const msg = asRecord(msgRaw);
        if (!msg) continue;

        const fromRaw = readString(msg, 'from');
        const waMessageId = readString(msg, 'id');
        const phoneE164 = normalizePhoneE164(fromRaw);
        if (!phoneE164) continue;

        if (waMessageId) {
          const [existingMsg] = await db
            .select({ id: whatsappMessages.id })
            .from(whatsappMessages)
            .where(
              and(
                eq(whatsappMessages.organizationId, organizationId),
                eq(whatsappMessages.waMessageId, waMessageId),
              ),
            )
            .limit(1);
          if (existingMsg) continue;
        }

        const body = extractWhatsAppMessageText(msg);
        const tsNum = Number(msg.timestamp);
        const sentAt =
          Number.isFinite(tsNum) && tsNum > 0 ? new Date(tsNum * 1000) : new Date();
        const senderName =
          (fromRaw ? contactNamesByWaId.get(fromRaw) : undefined) ?? phoneE164;

        const [matchedContact] = await db
          .select({ id: contacts.id })
          .from(contacts)
          .where(
            and(
              eq(contacts.organizationId, organizationId),
              or(eq(contacts.phoneE164, phoneE164), eq(contacts.whatsapp, phoneE164)),
            ),
          )
          .limit(1);

        const [existingConv] = await db
          .select({ id: whatsappConversations.id })
          .from(whatsappConversations)
          .where(
            and(
              eq(whatsappConversations.organizationId, organizationId),
              or(
                eq(whatsappConversations.phone, phoneE164),
                eq(whatsappConversations.waPhoneNumber, phoneE164),
              ),
            ),
          )
          .limit(1);

        let conversationId: number;
        if (existingConv) {
          conversationId = existingConv.id;
          await db
            .update(whatsappConversations)
            .set({
              contactId: matchedContact?.id ?? undefined,
              lastMessage: body,
              lastMessageAt: sentAt,
              unreadCount: sql`${whatsappConversations.unreadCount} + 1`,
              state: 'inbound',
            })
            .where(eq(whatsappConversations.id, conversationId));
        } else {
          const [createdConv] = await db
            .insert(whatsappConversations)
            .values({
              organizationId,
              contactId: matchedContact?.id ?? null,
              phone: phoneE164,
              waPhoneNumber: phoneE164,
              nameOriginal: senderName,
              nameEnglish: senderName,
              nameSource: 'whatsapp_webhook',
              status: 'Active',
              state: 'inbound',
              unreadCount: 1,
              lastMessage: body,
              lastMessageAt: sentAt,
            })
            .$returningId();
          conversationId = createdConv!.id;
        }

        await db.insert(whatsappMessages).values({
          organizationId,
          conversationId,
          contactId: matchedContact?.id ?? null,
          phone: phoneE164,
          direction: 'inbound',
          body,
          waMessageId,
          status: 'received',
          sentAt,
        });

        if (OPTOUT_KEYWORD_RE.test(body)) {
          await db
            .update(contactConsents)
            .set({ whatsappOptIn: false })
            .where(
              and(
                eq(contactConsents.organizationId, organizationId),
                eq(contactConsents.phoneE164, phoneE164),
              ),
            );
        }
      }
    }
  }
}

async function processMetaWebhookPayload(
  db: AuraDatabase,
  organizationId: number,
  payload: Record<string, unknown>,
): Promise<void> {
  const channel = payload.object === 'instagram' ? 'instagram' : 'facebook';
  const entries = Array.isArray(payload.entry) ? payload.entry : [];

  for (const entryRaw of entries) {
    const entry = asRecord(entryRaw);
    if (!entry) continue;

    const messaging = Array.isArray(entry.messaging) ? entry.messaging : [];
    for (const itemRaw of messaging) {
      const item = asRecord(itemRaw);
      const message = asRecord(item?.message);
      if (!item || !message || message.is_echo === true) continue;

      const senderId = readString(asRecord(item.sender), 'id');
      const externalMessageId = readString(message, 'mid');
      if (!senderId) continue;

      if (externalMessageId) {
        const [dup] = await db
          .select({ id: metaMessages.id })
          .from(metaMessages)
          .where(eq(metaMessages.externalId, externalMessageId))
          .limit(1);
        if (dup) continue;
      }

      const content = readString(message, 'text') ?? 'Sent an attachment';
      const tsNum = Number(item.timestamp);
      const sentAt =
        Number.isFinite(tsNum) && tsNum > 0
          ? new Date(tsNum > 1e12 ? tsNum : tsNum * 1000)
          : new Date();

      const [existingConv] = await db
        .select({ id: metaConversations.id })
        .from(metaConversations)
        .where(
          and(
            eq(metaConversations.organizationId, organizationId),
            eq(metaConversations.channel, channel),
            eq(metaConversations.externalId, senderId),
          ),
        )
        .limit(1);

      let conversationId: number;
      if (existingConv) {
        conversationId = existingConv.id;
        await db
          .update(metaConversations)
          .set({
            lastMessage: content,
            lastMessageAt: sentAt,
            unreadCount: sql`${metaConversations.unreadCount} + 1`,
          })
          .where(eq(metaConversations.id, conversationId));
      } else {
        const [createdConv] = await db
          .insert(metaConversations)
          .values({
            organizationId,
            channel,
            externalId: senderId,
            senderName: senderId,
            unreadCount: 1,
            lastMessage: content,
            lastMessageAt: sentAt,
          })
          .$returningId();
        conversationId = createdConv!.id;
      }

      await db.insert(metaMessages).values({
        organizationId,
        conversationId,
        direction: 'inbound',
        channel,
        externalId: externalMessageId,
        content,
        status: 'received',
        sentAt,
      });
    }

    const changes = Array.isArray(entry.changes) ? entry.changes : [];
    for (const chRaw of changes) {
      const ch = asRecord(chRaw);
      const value = asRecord(ch?.value);
      if (!value) continue;

      const commentId = readString(value, 'id', 'comment_id');
      const text = readString(value, 'text', 'message');
      if (!commentId || !text) continue;

      const from = asRecord(value.from);
      await db
        .insert(metaComments)
        .values({
          organizationId,
          channel,
          externalId: commentId,
          postId: readString(value, 'post_id', 'media_id'),
          senderId: readString(from, 'id'),
          senderName: readString(from, 'name', 'username'),
          senderUsername: readString(from, 'username'),
          text,
          status: 'pending',
          unread: true,
        })
        .onDuplicateKeyUpdate({
          set: {
            text,
            senderName: readString(from, 'name', 'username'),
          },
        });
    }
  }
}

async function processCalWebhookPayload(
  db: AuraDatabase,
  organizationId: number,
  payload: Record<string, unknown>,
): Promise<void> {
  const triggerEvent = (readString(payload, 'triggerEvent') ?? '').toUpperCase();
  const data = asRecord(payload.payload) ?? payload;
  const calUid = readString(data, 'uid');
  if (!calUid) return;

  const startRaw = readString(data, 'startTime', 'startsAt', 'start');
  const startsAt = startRaw ? new Date(startRaw) : null;
  const validStart = startsAt && !Number.isNaN(startsAt.getTime()) ? startsAt : null;

  const nextStatus = triggerEvent.includes('CANCEL')
    ? 'cancelled'
    : triggerEvent.includes('RESCHEDULE')
      ? 'rescheduled'
      : 'booked';

  const [existingAppt] = await db
    .select({ id: appointments.id })
    .from(appointments)
    .where(and(eq(appointments.organizationId, organizationId), eq(appointments.calUid, calUid)))
    .limit(1);

  if (existingAppt) {
    await db
      .update(appointments)
      .set({
        status: nextStatus,
        ...(validStart ? { startsAt: validStart } : {}),
        bookingMetadata: data,
      })
      .where(
        and(eq(appointments.id, existingAppt.id), eq(appointments.organizationId, organizationId)),
      );
    return;
  }

  const attendees = Array.isArray(data.attendees) ? data.attendees : [];
  const firstAttendee = asRecord(attendees[0]);
  const responses = asRecord(data.responses);
  const patientName =
    readString(firstAttendee, 'name') ??
    readString(asRecord(responses?.name), 'value') ??
    'Patient';
  const email =
    readString(firstAttendee, 'email')?.toLowerCase() ??
    readString(asRecord(responses?.email), 'value')?.toLowerCase() ??
    null;
  const phone = normalizePhoneE164(
    readString(firstAttendee, 'phoneNumber') ??
      readString(asRecord(responses?.phone), 'value'),
  );

  await db.insert(appointments).values({
    organizationId,
    patientName,
    phone,
    email,
    source: 'cal_webhook',
    calUid,
    bookingMetadata: data,
    startsAt: validStart ?? new Date(),
    status: nextStatus,
    notes: readString(data, 'additionalNotes', 'description'),
  });
}

/**
 * Processes an inbound webhook_events row idempotently for WhatsApp, Meta, or Cal.com,
 * enforcing verified signature checks and updating the event status atomically.
 */
export async function processPersistedWebhookEvent(
  db: AuraDatabase,
  event: WebhookEvent,
  logger: Logger,
): Promise<void> {
  if (event.status === 'processed' || event.status === 'dead_letter') {
    return;
  }

  if (!event.signatureVerified) {
    await db
      .update(webhookEvents)
      .set({
        status: 'dead_letter',
        attempts: event.attempts + 1,
        lastError: 'Webhook signature not verified',
      })
      .where(eq(webhookEvents.id, event.id));
    return;
  }

  if (event.organizationId) {
    if (event.platform === 'whatsapp') {
      await processWhatsAppWebhookPayload(db, event.organizationId, event.payload);
    } else if (event.platform === 'meta') {
      await processMetaWebhookPayload(db, event.organizationId, event.payload);
    } else if (event.platform === 'cal') {
      await processCalWebhookPayload(db, event.organizationId, event.payload);
    }
  }

  await db
    .update(webhookEvents)
    .set({
      status: 'processed',
      attempts: event.attempts + 1,
      processedAt: new Date(),
      lastError: null,
    })
    .where(eq(webhookEvents.id, event.id));

  logger.info(
    { webhookEventId: event.id, platform: event.platform, organizationId: event.organizationId },
    'Inbound webhook event persisted and marked processed',
  );
}
