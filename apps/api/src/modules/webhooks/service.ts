import crypto from 'node:crypto';
import {
  and,
  eq,
  inArray,
  organizationIntegrations,
  webhookEvents,
  workerJobs,
  type AuraDatabase,
} from '@aura/db';
import { verifyMetaHmacSignature } from '../../integrations/whatsapp/client';
import { decryptSecret } from '../../lib/crypto';
import { AppError } from '../../plugins/error-handler';
import { inboxEvents, type InboxChannel } from '../inbox/events';
import type { MetaVerifyQuery, WebhookPlatform } from './schema';

interface DecryptedIntegration {
  organizationId: number;
  provider: string;
  config: Record<string, unknown>;
}

/** Optional runtime configuration for webhook handlers (e.g. secret overrides in tests). */
export interface WebhookServiceOptions {
  whatsappAppSecret?: string;
  metaAppSecret?: string;
  calWebhookSecret?: string;
}

/** Verifies Cal.com `x-cal-signature-256` HMAC-SHA256 signature using constant-time comparison. */
export function verifyCalHmacSignature(
  rawBody: Buffer | string,
  signatureHeader: string | undefined | null,
  webhookSecret: string | undefined | null,
): boolean {
  if (!webhookSecret || !signatureHeader) {
    return false;
  }

  let hex = signatureHeader.trim();
  if (hex.startsWith('sha256=')) {
    hex = hex.slice(7).trim();
  }
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) {
    return false;
  }

  const expected = crypto.createHmac('sha256', webhookSecret).update(rawBody).digest();
  const provided = Buffer.from(hex, 'hex');
  if (expected.length !== provided.length) {
    return false;
  }
  return crypto.timingSafeEqual(expected, provided);
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function redactSensitivePayload(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => redactSensitivePayload(item));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (/^(access_?token|app_?secret|secret|api_?key|password|token)$/i.test(key)) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = redactSensitivePayload(val);
      }
    }
    return out;
  }
  if (typeof value === 'string') {
    return value.replace(/EAA[a-zA-Z0-9_-]{10,}/g, 'EAA***');
  }
  return value;
}

async function loadEnabledIntegrations(
  db: AuraDatabase,
  providers: string[],
  encryptionKey: string,
  organizationId?: number,
): Promise<DecryptedIntegration[]> {
  const filters = [
    inArray(organizationIntegrations.provider, providers),
    eq(organizationIntegrations.isEnabled, true),
  ];
  if (organizationId !== undefined) {
    filters.push(eq(organizationIntegrations.organizationId, organizationId));
  }

  const rows = await db
    .select({
      organizationId: organizationIntegrations.organizationId,
      provider: organizationIntegrations.provider,
      encryptedConfig: organizationIntegrations.encryptedConfig,
    })
    .from(organizationIntegrations)
    .where(and(...filters));

  const results: DecryptedIntegration[] = [];
  for (const row of rows) {
    try {
      const decrypted = decryptSecret(row.encryptedConfig, encryptionKey);
      const parsed = JSON.parse(decrypted) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object') {
        results.push({
          organizationId: row.organizationId,
          provider: row.provider,
          config: parsed,
        });
      }
    } catch {
      // Ignore unreadable integration config rows
    }
  }
  return results;
}

function getStringField(obj: Record<string, unknown>, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === 'string' && val.trim()) {
      return val.trim();
    }
  }
  return undefined;
}

/** Verifies Meta/WhatsApp GET hub.challenge subscription requests without hardcoded fallback tokens. */
export async function verifyMetaWebhookChallenge(
  db: AuraDatabase,
  platform: 'whatsapp' | 'meta',
  query: MetaVerifyQuery,
  encryptionKey: string,
): Promise<string> {
  const providers = platform === 'whatsapp' ? ['whatsapp'] : ['meta'];
  const integrations = await loadEnabledIntegrations(db, providers, encryptionKey, query.orgId);

  const expectedTokens: string[] = [];
  for (const item of integrations) {
    const token = getStringField(item.config, 'webhookVerifyToken', 'verifyToken');
    if (token) expectedTokens.push(token);
  }

  const envTokens =
    platform === 'whatsapp'
      ? [process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN, process.env.META_WEBHOOK_VERIFY_TOKEN]
      : [
          process.env.META_WEBHOOK_VERIFY_TOKEN,
          process.env.META_VERIFY_TOKEN,
          process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN,
        ];

  for (const envToken of envTokens) {
    if (envToken?.trim()) {
      expectedTokens.push(envToken.trim());
    }
  }

  if (expectedTokens.length === 0) {
    throw new AppError(
      500,
      'WEBHOOK_VERIFY_TOKEN_MISSING',
      `No webhook verify token configured for ${platform}`,
    );
  }

  const mode = query['hub.mode'];
  const providedToken = query['hub.verify_token'];
  const challenge = query['hub.challenge'] ?? '';

  if (mode !== 'subscribe' || !providedToken) {
    throw new AppError(403, 'WEBHOOK_VERIFICATION_FAILED', 'Invalid webhook verification parameters');
  }

  const matched = expectedTokens.some((expected) => timingSafeStringEqual(providedToken, expected));
  if (!matched) {
    throw new AppError(403, 'WEBHOOK_VERIFICATION_FAILED', 'Verification token mismatch');
  }

  return challenge;
}

function extractWhatsAppPhoneNumberId(payload: Record<string, unknown>): string | undefined {
  const entries = Array.isArray(payload.entry) ? payload.entry : [];
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    const changes = Array.isArray((entry as Record<string, unknown>).changes)
      ? ((entry as Record<string, unknown>).changes as unknown[])
      : [];
    for (const change of changes) {
      if (!change || typeof change !== 'object') continue;
      const value = (change as Record<string, unknown>).value;
      if (value && typeof value === 'object') {
        const metadata = (value as Record<string, unknown>).metadata;
        if (metadata && typeof metadata === 'object') {
          const id = (metadata as Record<string, unknown>).phone_number_id;
          if (typeof id === 'string' && id.trim()) return id.trim();
        }
      }
    }
  }
  return undefined;
}

function extractMetaEntryIds(payload: Record<string, unknown>): string[] {
  const entries = Array.isArray(payload.entry) ? payload.entry : [];
  const ids: string[] = [];
  for (const entry of entries) {
    if (entry && typeof entry === 'object') {
      const id = (entry as Record<string, unknown>).id;
      if (typeof id === 'string' && id.trim()) {
        ids.push(id.trim());
      } else if (typeof id === 'number') {
        ids.push(String(id));
      }
    }
  }
  return ids;
}

function resolveEventType(platform: WebhookPlatform, payload: Record<string, unknown>): string {
  if (platform === 'cal') {
    const triggerEvent = payload.triggerEvent;
    if (typeof triggerEvent === 'string' && triggerEvent.trim()) {
      return triggerEvent.trim();
    }
    return 'cal.webhook';
  }

  if (platform === 'whatsapp') {
    const entries = Array.isArray(payload.entry) ? payload.entry : [];
    const firstEntry = entries[0] as Record<string, unknown> | undefined;
    const firstChange = Array.isArray(firstEntry?.changes)
      ? (firstEntry.changes[0] as Record<string, unknown> | undefined)
      : undefined;
    const value = firstChange?.value as Record<string, unknown> | undefined;
    if (Array.isArray(value?.messages) && value.messages.length > 0) return 'messages';
    if (Array.isArray(value?.statuses) && value.statuses.length > 0) return 'statuses';
    return 'whatsapp.webhook';
  }

  const entries = Array.isArray(payload.entry) ? payload.entry : [];
  const firstEntry = entries[0] as Record<string, unknown> | undefined;
  if (Array.isArray(firstEntry?.messaging)) return 'messaging';
  if (Array.isArray(firstEntry?.changes)) return 'changes';
  return typeof payload.object === 'string' && payload.object ? payload.object : 'meta.webhook';
}

function emitInboundInboxEvents(
  platform: WebhookPlatform,
  organizationId: number,
  payload: Record<string, unknown>,
): void {
  const nowIso = new Date().toISOString();

  if (platform === 'whatsapp') {
    const entries = Array.isArray(payload.entry) ? payload.entry : [];
    for (const entry of entries) {
      if (!entry || typeof entry !== 'object') continue;
      const changes = Array.isArray((entry as Record<string, unknown>).changes)
        ? ((entry as Record<string, unknown>).changes as unknown[])
        : [];
      for (const change of changes) {
        if (!change || typeof change !== 'object') continue;
        const value = (change as Record<string, unknown>).value as
          | Record<string, unknown>
          | undefined;
        const messages = Array.isArray(value?.messages) ? value.messages : [];
        for (const msg of messages) {
          if (!msg || typeof msg !== 'object') continue;
          const m = msg as Record<string, unknown>;
          const textObj = m.text as Record<string, unknown> | undefined;
          const preview =
            typeof textObj?.body === 'string'
              ? textObj.body
              : `[${typeof m.type === 'string' ? m.type : 'whatsapp'} message]`;
          inboxEvents.emitMessage({
            organizationId,
            channel: 'whatsapp',
            conversationId: 0,
            direction: 'inbound',
            preview: preview.slice(0, 160),
            senderName: typeof m.from === 'string' ? m.from : null,
            timestamp: nowIso,
            metadata: { waMessageId: m.id ?? null },
          });
        }
      }
    }
    return;
  }

  if (platform === 'meta') {
    const channel: InboxChannel = payload.object === 'instagram' ? 'instagram' : 'facebook';
    const entries = Array.isArray(payload.entry) ? payload.entry : [];
    for (const entry of entries) {
      if (!entry || typeof entry !== 'object') continue;
      const messaging = Array.isArray((entry as Record<string, unknown>).messaging)
        ? ((entry as Record<string, unknown>).messaging as unknown[])
        : [];
      for (const item of messaging) {
        if (!item || typeof item !== 'object') continue;
        const ev = item as Record<string, unknown>;
        const message = ev.message as Record<string, unknown> | undefined;
        if (!message || message.is_echo === true) continue;
        const preview =
          typeof message.text === 'string' && message.text.trim()
            ? message.text
            : 'Sent an attachment';
        const sender = ev.sender as Record<string, unknown> | undefined;
        inboxEvents.emitMessage({
          organizationId,
          channel,
          conversationId: 0,
          direction: 'inbound',
          preview: preview.slice(0, 160),
          senderName: typeof sender?.id === 'string' ? sender.id : null,
          timestamp: nowIso,
          metadata: { externalMessageId: message.mid ?? null },
        });
      }
    }
  }
}

export interface ProcessWebhookInput {
  platform: WebhookPlatform;
  rawBody: Buffer;
  payload: Record<string, unknown>;
  signatureHeader?: string;
  orgIdHint?: number;
  encryptionKey: string;
  options?: WebhookServiceOptions;
}

/**
 * Verifies inbound webhook HMAC signatures when a secret is configured,
 * persists the raw event to webhook_events, enqueues a worker_jobs entry,
 * and emits real-time inboxEvents for inbound messages.
 */
export async function processInboundWebhook(
  db: AuraDatabase,
  input: ProcessWebhookInput,
): Promise<{
  received: true;
  eventId: number;
  organizationId: number | null;
  signatureVerified: boolean;
}> {
  const providers =
    input.platform === 'whatsapp'
      ? ['whatsapp']
      : input.platform === 'meta'
        ? ['meta']
        : ['cal', 'calcom'];

  const integrations = await loadEnabledIntegrations(
    db,
    providers,
    input.encryptionKey,
    input.orgIdHint,
  );

  let matchedIntegration: DecryptedIntegration | undefined = integrations[0];

  if (input.orgIdHint === undefined && integrations.length > 0) {
    if (input.platform === 'whatsapp') {
      const phoneNumberId = extractWhatsAppPhoneNumberId(input.payload);
      if (phoneNumberId) {
        matchedIntegration =
          integrations.find(
            (i) => getStringField(i.config, 'phoneNumberId') === phoneNumberId,
          ) ?? matchedIntegration;
      }
    } else if (input.platform === 'meta') {
      const entryIds = extractMetaEntryIds(input.payload);
      if (entryIds.length > 0) {
        matchedIntegration =
          integrations.find((i) => {
            const pageId = getStringField(i.config, 'pageId');
            const igId = getStringField(i.config, 'igAccountId', 'instagramAccountId');
            return (pageId && entryIds.includes(pageId)) || (igId && entryIds.includes(igId));
          }) ?? matchedIntegration;
      }
    }
  }

  const organizationId = input.orgIdHint ?? matchedIntegration?.organizationId ?? null;

  let secret: string | undefined;
  if (input.platform === 'whatsapp') {
    secret =
      (matchedIntegration && getStringField(matchedIntegration.config, 'appSecret')) ||
      input.options?.whatsappAppSecret?.trim() ||
      process.env.WHATSAPP_APP_SECRET?.trim() ||
      process.env.META_APP_SECRET?.trim();
  } else if (input.platform === 'meta') {
    secret =
      (matchedIntegration && getStringField(matchedIntegration.config, 'appSecret')) ||
      input.options?.metaAppSecret?.trim() ||
      process.env.META_APP_SECRET?.trim();
  } else {
    secret =
      (matchedIntegration && getStringField(matchedIntegration.config, 'webhookSecret')) ||
      input.options?.calWebhookSecret?.trim() ||
      process.env.CAL_WEBHOOK_SECRET?.trim();
  }

  let signatureVerified = false;
  if (secret) {
    const valid =
      input.platform === 'cal'
        ? verifyCalHmacSignature(input.rawBody, input.signatureHeader, secret)
        : verifyMetaHmacSignature(input.rawBody, input.signatureHeader, secret);

    if (!valid) {
      throw new AppError(
        401,
        'INVALID_WEBHOOK_SIGNATURE',
        `Invalid or missing ${input.platform === 'cal' ? 'x-cal-signature-256' : 'X-Hub-Signature-256'} HMAC signature`,
      );
    }
    signatureVerified = true;
  }

  const eventType = resolveEventType(input.platform, input.payload);
  const sanitizedPayload = redactSensitivePayload(input.payload) as Record<string, unknown>;

  const [eventInsert] = await db
    .insert(webhookEvents)
    .values({
      organizationId,
      platform: input.platform,
      eventType,
      signatureVerified,
      payload: sanitizedPayload,
      status: 'pending',
      attempts: 0,
    })
    .$returningId();

  const eventId = eventInsert!.id;

  await db.insert(workerJobs).values({
    organizationId,
    queue: 'webhooks',
    jobType: `${input.platform}.webhook`,
    payload: {
      webhookEventId: eventId,
      platform: input.platform,
      eventType,
      organizationId,
    },
    status: 'pending',
  });

  if (organizationId !== null) {
    emitInboundInboxEvents(input.platform, organizationId, input.payload);
  }

  return {
    received: true,
    eventId,
    organizationId,
    signatureVerified,
  };
}
