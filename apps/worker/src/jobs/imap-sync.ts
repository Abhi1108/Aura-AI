import {
  and,
  contacts,
  emailReplies,
  emailReplyState,
  eq,
  inArray,
  organizationIntegrations,
  outreachEmails,
  type AuraDatabase,
} from '@aura/db';
import { tryDecryptIntegrationJson } from '@aura/shared/server';
import { ImapFlow } from 'imapflow';
import type { Logger } from 'pino';

/** Resolved IMAP mailbox configuration. */
export interface ImapConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  mailbox: string;
}

/** Normalized email message returned by IMAP polling or test doubles. */
export interface FetchedImapMessage {
  messageId: string;
  fromEmail: string;
  fromName: string | null;
  subject: string | null;
  body: string;
  receivedAt: Date;
}

/** Optional injectable IMAP fetcher for unit/integration tests. */
export type ImapMessageFetcher = (
  config: ImapConfig,
  since: Date | null,
) => Promise<FetchedImapMessage[]>;

function readNonEmptyString(val: unknown): string | undefined {
  return typeof val === 'string' && val.trim() ? val.trim() : undefined;
}

/** Resolves IMAP credentials from decrypted integration JSON or `process.env.IMAP_*`. */
export function resolveImapConfig(
  config: Record<string, unknown> | null | undefined,
  env: NodeJS.ProcessEnv = process.env,
): ImapConfig | null {
  const host =
    readNonEmptyString(config?.imapHost ?? config?.host) ?? readNonEmptyString(env.IMAP_HOST);
  const user =
    readNonEmptyString(config?.imapUser ?? config?.user ?? config?.username) ??
    readNonEmptyString(env.IMAP_USER);
  const pass =
    readNonEmptyString(config?.imapPass ?? config?.pass ?? config?.password) ??
    readNonEmptyString(env.IMAP_PASS);

  if (!host || !user || !pass) return null;

  const rawPort = Number(config?.imapPort ?? config?.port ?? env.IMAP_PORT ?? 993);
  const port = Number.isInteger(rawPort) && rawPort > 0 && rawPort <= 65535 ? rawPort : 993;
  const rawSecure = config?.imapSecure ?? config?.secure ?? env.IMAP_SECURE;
  const secure =
    typeof rawSecure === 'boolean'
      ? rawSecure
      : typeof rawSecure === 'string'
        ? rawSecure.trim().toLowerCase() === 'true'
        : port === 993;

  const mailbox =
    readNonEmptyString(config?.mailbox) ?? readNonEmptyString(env.IMAP_MAILBOX) ?? 'INBOX';

  return { host, port, secure, user, pass, mailbox };
}

function stripRawEmailText(rawSource: Buffer): string {
  const raw = rawSource.toString('utf8');
  const splitIdx = raw.search(/\r?\n\r?\n/);
  const body = splitIdx >= 0 ? raw.slice(splitIdx).trim() : raw.trim();
  return body
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 8000);
}

/** Connects via ImapFlow and fetches unseen/recent inbox messages since the previous cursor. */
export async function fetchMessagesViaImapFlow(
  config: ImapConfig,
  since: Date | null,
): Promise<FetchedImapMessage[]> {
  const client = new ImapFlow({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: { user: config.user, pass: config.pass },
    logger: false,
  });

  const results: FetchedImapMessage[] = [];
  await client.connect();
  try {
    const lock = await client.getMailboxLock(config.mailbox);
    try {
      const searchQuery = since ? { since } : { seen: false };
      for await (const msg of client.fetch(searchQuery, {
        envelope: true,
        source: true,
        internalDate: true,
      })) {
        const envelope = msg.envelope;
        const fromFirst = envelope?.from?.[0];
        const fromEmail = fromFirst?.address?.trim().toLowerCase();
        if (!fromEmail) continue;

        const messageId =
          envelope?.messageId?.trim() || `<imap-${msg.uid}@${config.host}>`;
        const receivedAt =
          msg.internalDate instanceof Date ? msg.internalDate : new Date();

        results.push({
          messageId: messageId.slice(0, 191),
          fromEmail,
          fromName: fromFirst?.name?.trim() || null,
          subject: envelope?.subject?.trim() || null,
          body: msg.source ? stripRawEmailText(msg.source) : '',
          receivedAt,
        });
      }
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => undefined);
  }

  return results;
}

/**
 * Syncs IMAP replies for a single organization, matching contacts and deduplicating
 * `email_replies` rows while advancing `email_reply_state.last_polled_at`.
 */
export async function syncOrgImapReplies(
  db: AuraDatabase,
  organizationId: number,
  options: {
    encryptionKey?: string;
    fetcher?: ImapMessageFetcher;
    logger: Logger;
  },
): Promise<{ imported: number; configured: boolean }> {
  const now = new Date();
  const [integration] = await db
    .select({ encryptedConfig: organizationIntegrations.encryptedConfig })
    .from(organizationIntegrations)
    .where(
      and(
        eq(organizationIntegrations.organizationId, organizationId),
        inArray(organizationIntegrations.provider, ['imap', 'smtp_imap']),
        eq(organizationIntegrations.isEnabled, true),
      ),
    )
    .limit(1);

  const decrypted = tryDecryptIntegrationJson(
    integration?.encryptedConfig,
    options.encryptionKey,
  );
  const imapConfig = resolveImapConfig(decrypted);

  const [stateRow] = await db
    .select({ lastPolledAt: emailReplyState.lastPolledAt })
    .from(emailReplyState)
    .where(eq(emailReplyState.organizationId, organizationId))
    .limit(1);

  let imported = 0;
  if (imapConfig) {
    const fetchFn = options.fetcher ?? fetchMessagesViaImapFlow;
    const messages = await fetchFn(imapConfig, stateRow?.lastPolledAt ?? null);

    for (const msg of messages) {
      const [existing] = await db
        .select({ id: emailReplies.id })
        .from(emailReplies)
        .where(eq(emailReplies.messageId, msg.messageId))
        .limit(1);
      if (existing) continue;

      const [contact] = await db
        .select({ id: contacts.id })
        .from(contacts)
        .where(
          and(eq(contacts.organizationId, organizationId), eq(contacts.email, msg.fromEmail)),
        )
        .limit(1);

      const [outreach] = await db
        .select({ id: outreachEmails.id })
        .from(outreachEmails)
        .where(
          and(
            eq(outreachEmails.organizationId, organizationId),
            eq(outreachEmails.recipientEmail, msg.fromEmail),
          ),
        )
        .limit(1);

      await db.insert(emailReplies).values({
        organizationId,
        contactId: contact?.id ?? null,
        outreachEmailId: outreach?.id ?? null,
        fromEmail: msg.fromEmail,
        fromName: msg.fromName,
        subject: msg.subject,
        body: msg.body,
        messageId: msg.messageId,
        receivedAt: msg.receivedAt,
      });
      imported += 1;
    }
  }

  await db
    .insert(emailReplyState)
    .values({ organizationId, lastPolledAt: now })
    .onDuplicateKeyUpdate({ set: { lastPolledAt: now } });

  options.logger.info(
    { organizationId, configured: Boolean(imapConfig), imported },
    'IMAP email sync cursor updated',
  );

  return { imported, configured: Boolean(imapConfig) };
}
