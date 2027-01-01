import {
  buildSarvamAgentVars,
  extractSarvamCredentials,
  launchSarvamCall,
} from '@aura/ai';
import {
  and,
  appointments,
  asc,
  bulkAttempts,
  bulkCampaigns,
  bulkContacts,
  contactConsents,
  contacts,
  eq,
  gte,
  inArray,
  isNull,
  lte,
  or,
  organizationIntegrations,
  type AuraDatabase,
  type WorkerJob,
} from '@aura/db';
import { normalizePhoneE164 } from '@aura/shared';
import {
  resolveSmtpConfig,
  sendSmtpEmail,
  sendWhatsAppTemplate,
  sendWhatsAppText,
  tryDecryptIntegrationJson,
  type SmtpSender,
} from '@aura/shared/server';
import type { Logger } from 'pino';
import { enqueueJob } from './worker-queue';

export interface OutboundDispatchDeps {
  encryptionKey?: string;
  fetchImpl?: typeof fetch;
  smtpSender?: SmtpSender;
  logger: Logger;
}

async function resolveWorkerIntegration(
  db: AuraDatabase,
  organizationId: number,
  providers: string[],
  encryptionKey?: string,
): Promise<Record<string, unknown> | null> {
  if (!encryptionKey) return null;
  const rows = await db
    .select({ encryptedConfig: organizationIntegrations.encryptedConfig })
    .from(organizationIntegrations)
    .where(
      and(
        eq(organizationIntegrations.organizationId, organizationId),
        inArray(organizationIntegrations.provider, providers),
        eq(organizationIntegrations.isEnabled, true),
      ),
    )
    .limit(2);

  for (const row of rows) {
    const parsed = tryDecryptIntegrationJson(row.encryptedConfig, encryptionKey);
    if (parsed) return parsed;
  }
  return null;
}

async function checkChannelConsent(
  db: AuraDatabase,
  organizationId: number,
  channel: 'voice' | 'whatsapp' | 'email',
  identifiers: { phoneE164?: string | null; email?: string | null },
): Promise<boolean> {
  const filters = [];
  if (identifiers.phoneE164) {
    filters.push(eq(contactConsents.phoneE164, identifiers.phoneE164));
  }
  if (identifiers.email) {
    filters.push(eq(contactConsents.email, identifiers.email.trim().toLowerCase()));
  }
  if (filters.length === 0) return true;

  const idFilter = filters.length === 1 ? filters[0]! : or(...filters)!;
  const rows = await db
    .select({
      dnd: contactConsents.dnd,
      voiceOptIn: contactConsents.voiceOptIn,
      whatsappOptIn: contactConsents.whatsappOptIn,
      emailOptIn: contactConsents.emailOptIn,
    })
    .from(contactConsents)
    .where(and(eq(contactConsents.organizationId, organizationId), idFilter));

  if (rows.some((r) => r.dnd)) return false;
  if (channel === 'voice') return !rows.some((r) => !r.voiceOptIn);
  if (channel === 'whatsapp') return !rows.some((r) => !r.whatsappOptIn);
  return !rows.some((r) => !r.emailOptIn);
}

function readStepString(step: Record<string, unknown>, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const val = step[key];
    if (typeof val === 'string' && val.trim()) return val.trim();
  }
  return undefined;
}

/**
 * Executes real outbound delivery (WhatsApp, SMTP Email, or Sarvam AI Call)
 * for an automation step when target contact details and channel credentials exist.
 */
export async function dispatchAutomationStepAction(
  db: AuraDatabase,
  params: {
    organizationId: number;
    entityType: string | null;
    entityId: number | null;
    actionType: string;
    step: Record<string, unknown>;
    context: Record<string, unknown>;
    aiGeneratedText: string | null;
    deps: OutboundDispatchDeps;
  },
): Promise<{ status: string; externalId?: string | null; reason?: string }> {
  const action = params.actionType.toLowerCase();
  const isWhatsapp = action.includes('whatsapp');
  const isEmail = action.includes('email');
  const isCall = action.includes('call') || action.includes('voice');
  if (!isWhatsapp && !isEmail && !isCall) {
    return { status: 'logged_only' };
  }

  let phoneE164 = normalizePhoneE164(
    readStepString(params.context, 'phone', 'phoneE164', 'to'),
  );
  let email = readStepString(params.context, 'email')?.toLowerCase() ?? null;
  let name = readStepString(params.context, 'name', 'patientName') ?? 'Patient';

  if (params.entityType === 'contact' && params.entityId) {
    const [contact] = await db
      .select()
      .from(contacts)
      .where(
        and(eq(contacts.id, params.entityId), eq(contacts.organizationId, params.organizationId)),
      )
      .limit(1);
    if (contact) {
      phoneE164 = phoneE164 ?? normalizePhoneE164(contact.phoneE164 ?? contact.whatsapp ?? contact.phone);
      email = email ?? contact.email?.trim().toLowerCase() ?? null;
      name =
        `${contact.firstName} ${contact.lastName}`.trim() ||
        contact.nameEnglish ||
        name;
      if (isCall && contact.doNotCall) {
        return { status: 'skipped_dnd', reason: 'Contact flagged Do-Not-Call' };
      }
    }
  }

  const channel: 'whatsapp' | 'email' | 'voice' = isWhatsapp
    ? 'whatsapp'
    : isEmail
      ? 'email'
      : 'voice';
  const consentAllowed = await checkChannelConsent(db, params.organizationId, channel, {
    phoneE164,
    email,
  });
  if (!consentAllowed) {
    return { status: 'skipped_dnd', reason: `Opted out or DND for ${channel}` };
  }

  const messageText =
    params.aiGeneratedText ??
    readStepString(params.step, 'message', 'body', 'text') ??
    'Hello from Aura Clinic.';

  if (channel === 'whatsapp') {
    if (!phoneE164) return { status: 'skipped_missing_recipient' };
    const cfg = await resolveWorkerIntegration(
      db,
      params.organizationId,
      ['whatsapp'],
      params.deps.encryptionKey,
    );
    const phoneNumberId =
      readStepString(cfg ?? {}, 'phoneNumberId') ?? process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
    const accessToken =
      readStepString(cfg ?? {}, 'accessToken') ?? process.env.WHATSAPP_ACCESS_TOKEN?.trim();
    if (!phoneNumberId || !accessToken) return { status: 'not_configured' };

    const tpl = readStepString(params.step, 'templateName');
    const res = tpl
      ? await sendWhatsAppTemplate(
          {
            phoneNumberId,
            accessToken,
            to: phoneE164,
            templateName: tpl,
            bodyParams: [name],
          },
          params.deps.fetchImpl,
        )
      : await sendWhatsAppText(
          { phoneNumberId, accessToken, to: phoneE164, text: messageText },
          params.deps.fetchImpl,
        );

    return res.ok
      ? { status: 'sent', externalId: res.messageId }
      : { status: 'failed', reason: res.error };
  }

  if (channel === 'email') {
    if (!email) return { status: 'skipped_missing_recipient' };
    const cfg = await resolveWorkerIntegration(
      db,
      params.organizationId,
      ['smtp', 'smtp_imap'],
      params.deps.encryptionKey,
    );
    const smtpConfig = resolveSmtpConfig(cfg);
    if (!smtpConfig) return { status: 'not_configured' };

    const deliver = params.deps.smtpSender ?? sendSmtpEmail;
    const subject = readStepString(params.step, 'subject') ?? 'Follow-up from Aura Clinic';
    const res = await deliver({
      config: smtpConfig,
      to: email,
      subject,
      text: messageText,
    });
    return res.ok
      ? { status: 'sent', externalId: res.messageId }
      : { status: 'failed', reason: res.error };
  }

  if (!phoneE164) return { status: 'skipped_missing_recipient' };
  const sarvamCfg = await resolveWorkerIntegration(
    db,
    params.organizationId,
    ['sarvam'],
    params.deps.encryptionKey,
  );
  const sarvamCreds = extractSarvamCredentials(sarvamCfg);
  if (!sarvamCreds) return { status: 'not_configured' };

  const callRes = await launchSarvamCall({
    credentials: sarvamCreds,
    phoneE164,
    vars: buildSarvamAgentVars({ name, phone: phoneE164, email }),
    fetchImpl: params.deps.fetchImpl,
  });
  return callRes.ok
    ? { status: 'sent', externalId: callRes.requestId }
    : { status: 'failed', reason: callRes.error };
}

/**
 * Advances active bulk-calling campaigns: verifies consent/DND, dispatches eligible
 * calls via Sarvam AI when configured, records `bulk_attempts`, and schedules follow-up ticks.
 */
export async function runBulkCallTick(
  db: AuraDatabase,
  job: WorkerJob,
  deps: OutboundDispatchDeps,
): Promise<void> {
  const rawCampaignId = job.payload.campaignId;
  const campaignId =
    typeof rawCampaignId === 'number' && Number.isInteger(rawCampaignId) && rawCampaignId > 0
      ? rawCampaignId
      : null;
  const rawOrgId = job.payload.organizationId;
  const orgId =
    (typeof rawOrgId === 'number' && Number.isInteger(rawOrgId) && rawOrgId > 0
      ? rawOrgId
      : null) ?? job.organizationId;

  const filters = [
    eq(bulkCampaigns.enabled, true),
    inArray(bulkCampaigns.status, ['running', 'active', 'queued']),
  ];
  if (campaignId) filters.push(eq(bulkCampaigns.id, campaignId));
  if (orgId) filters.push(eq(bulkCampaigns.organizationId, orgId));

  const activeCampaigns = await db
    .select()
    .from(bulkCampaigns)
    .where(and(...filters))
    .orderBy(asc(bulkCampaigns.id))
    .limit(10);

  const now = new Date();
  for (const campaign of activeCampaigns) {
    const dueContacts = await db
      .select()
      .from(bulkContacts)
      .where(
        and(
          eq(bulkContacts.campaignId, campaign.id),
          eq(bulkContacts.organizationId, campaign.organizationId),
          eq(bulkContacts.status, 'pending'),
          or(isNull(bulkContacts.nextAttemptAt), lte(bulkContacts.nextAttemptAt, now)),
        ),
      )
      .orderBy(asc(bulkContacts.id))
      .limit(5);

    if (dueContacts.length === 0) {
      const [remainingPending] = await db
        .select({ id: bulkContacts.id })
        .from(bulkContacts)
        .where(
          and(
            eq(bulkContacts.campaignId, campaign.id),
            eq(bulkContacts.organizationId, campaign.organizationId),
            eq(bulkContacts.status, 'pending'),
          ),
        )
        .limit(1);

      if (!remainingPending) {
        await db
          .update(bulkCampaigns)
          .set({ status: 'completed', finishedAt: now })
          .where(eq(bulkCampaigns.id, campaign.id));
      }
      continue;
    }

    const sarvamCfg = await resolveWorkerIntegration(
      db,
      campaign.organizationId,
      ['sarvam'],
      deps.encryptionKey,
    );
    const mergedSarvam = {
      ...(sarvamCfg ?? {}),
      ...(campaign.sarvamSettings ?? {}),
    };
    const sarvamCreds = extractSarvamCredentials(mergedSarvam);

    for (const contact of dueContacts) {
      const allowed = await checkChannelConsent(db, campaign.organizationId, 'voice', {
        phoneE164: contact.phoneE164,
        email: contact.email,
      });

      if (!allowed) {
        await db
          .update(bulkContacts)
          .set({ status: 'skipped_dnd', lastAttemptAt: now })
          .where(eq(bulkContacts.id, contact.id));
        continue;
      }

      const nextAttempts = contact.attempts + 1;
      const exhausted = nextAttempts >= campaign.maxAttempts;
      let requestId: string | null = null;
      let callStatus = 'queued';
      let lastSummary = contact.lastSummary;

      if (sarvamCreds && contact.phoneE164) {
        const launchRes = await launchSarvamCall({
          credentials: sarvamCreds,
          phoneE164: contact.phoneE164,
          vars: buildSarvamAgentVars({
            name: contact.nameEnglish ?? contact.name,
            phone: contact.phoneE164,
            email: contact.email,
          }),
          metadata: {
            organizationId: campaign.organizationId,
            campaignId: campaign.id,
            contactRowId: contact.id,
            contactId: contact.contactId,
          },
          fetchImpl: deps.fetchImpl,
        });

        if (launchRes.ok) {
          requestId = launchRes.requestId;
          callStatus = 'initiated';
        } else {
          callStatus = 'failed';
          lastSummary = launchRes.error;
          deps.logger.warn(
            { campaignId: campaign.id, contactId: contact.id, error: launchRes.error },
            'Bulk call dispatch to Sarvam AI failed',
          );
        }
      }

      if (sarvamCreds) {
        await db.insert(bulkAttempts).values({
          organizationId: campaign.organizationId,
          contactRowId: contact.id,
          campaignId: campaign.id,
          attemptNo: nextAttempts,
          requestId,
          startedAt: now,
          callStatus,
          leadName: contact.nameEnglish ?? contact.name,
        });
      }

      await db
        .update(bulkContacts)
        .set({
          attempts: nextAttempts,
          lastAttemptAt: now,
          lastRequestId: requestId ?? contact.lastRequestId,
          lastSummary,
          status:
            callStatus === 'initiated'
              ? 'calling'
              : exhausted
                ? 'queued_exhausted'
                : 'pending',
          nextAttemptAt:
            callStatus === 'initiated' || exhausted
              ? null
              : new Date(now.getTime() + campaign.retryDelayMin * 60_000),
        })
        .where(eq(bulkContacts.id, contact.id));
    }

    const [stillPending] = await db
      .select({ id: bulkContacts.id })
      .from(bulkContacts)
      .where(
        and(
          eq(bulkContacts.campaignId, campaign.id),
          eq(bulkContacts.organizationId, campaign.organizationId),
          eq(bulkContacts.status, 'pending'),
        ),
      )
      .limit(1);

    if (stillPending && sarvamCreds) {
      await enqueueJob(db, {
        organizationId: campaign.organizationId,
        queue: job.queue || 'bulk_calling',
        jobType: 'bulk_call_tick',
        payload: {
          campaignId: campaign.id,
          organizationId: campaign.organizationId,
        },
        runAt: new Date(now.getTime() + Math.max(5, campaign.gapSeconds) * 1000),
      });
    }
  }
}

/**
 * Dispatches appointment reminders for upcoming booked consultations within 24 hours,
 * strictly verifying contact consent and updating `appointments.reminder_sent_at`.
 */
export async function runAppointmentReminders(
  db: AuraDatabase,
  organizationId: number | null,
  deps: OutboundDispatchDeps,
): Promise<{ processed: number; sent: number }> {
  const now = new Date();
  const windowEnd = new Date(now.getTime() + 24 * 60 * 60 * 1000);

  const filters = [
    eq(appointments.status, 'booked'),
    isNull(appointments.reminderSentAt),
    gte(appointments.startsAt, now),
    lte(appointments.startsAt, windowEnd),
  ];
  if (organizationId) {
    filters.push(eq(appointments.organizationId, organizationId));
  }

  const dueAppointments = await db
    .select()
    .from(appointments)
    .where(and(...filters))
    .orderBy(asc(appointments.startsAt))
    .limit(50);

  let sent = 0;
  for (const appt of dueAppointments) {
    const phoneE164 = normalizePhoneE164(appt.phone);
    const email = appt.email?.trim().toLowerCase() ?? null;
    const whenText = appt.startsAt.toLocaleString('en-IN', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Asia/Kolkata',
    });
    const reminderText = `Reminder: ${appt.patientName}, your ${appt.treatment || 'clinic consultation'} appointment${
      appt.branchName ? ` at ${appt.branchName}` : ''
    } is scheduled for ${whenText}.`;

    let delivered = false;
    if (phoneE164) {
      const waAllowed = await checkChannelConsent(db, appt.organizationId, 'whatsapp', {
        phoneE164,
        email,
      });
      if (waAllowed) {
        const waCfg = await resolveWorkerIntegration(
          db,
          appt.organizationId,
          ['whatsapp'],
          deps.encryptionKey,
        );
        const phoneNumberId =
          readStepString(waCfg ?? {}, 'phoneNumberId') ??
          process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
        const accessToken =
          readStepString(waCfg ?? {}, 'accessToken') ?? process.env.WHATSAPP_ACCESS_TOKEN?.trim();
        if (phoneNumberId && accessToken) {
          const waRes = await sendWhatsAppText(
            { phoneNumberId, accessToken, to: phoneE164, text: reminderText },
            deps.fetchImpl,
          );
          if (waRes.ok) delivered = true;
        }
      }
    }

    if (!delivered && email) {
      const emailAllowed = await checkChannelConsent(db, appt.organizationId, 'email', {
        phoneE164,
        email,
      });
      if (emailAllowed) {
        const smtpCfg = await resolveWorkerIntegration(
          db,
          appt.organizationId,
          ['smtp', 'smtp_imap'],
          deps.encryptionKey,
        );
        const resolvedSmtp = resolveSmtpConfig(smtpCfg);
        if (resolvedSmtp) {
          const deliver = deps.smtpSender ?? sendSmtpEmail;
          const mailRes = await deliver({
            config: resolvedSmtp,
            to: email,
            subject: 'Appointment Reminder — Aura Clinic',
            text: reminderText,
          });
          if (mailRes.ok) delivered = true;
        }
      }
    }

    if (delivered) {
      await db
        .update(appointments)
        .set({ reminderSentAt: now })
        .where(eq(appointments.id, appt.id));
      sent += 1;
    }
  }

  return { processed: dueAppointments.length, sent };
}
