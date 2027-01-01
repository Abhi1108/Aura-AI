import crypto from 'node:crypto';
import {
  and,
  asc,
  campaigns,
  clinicPlaybooks,
  clinicSettings,
  contacts,
  count,
  desc,
  eq,
  icps,
  inArray,
  or,
  organizationIntegrations,
  organizations,
  outreachEmails,
  proposals,
  salesBrainChats,
  touchpoints,
  type AuraDatabase,
  type Campaign,
  type ClinicPlaybook,
  type Contact,
  type Icp,
  type OutreachEmail,
  type Proposal,
  type Touchpoint,
} from '@aura/db';
import { runMeteredAiPrompt, type AiProviderExecutor } from '@aura/ai';
import {
  resolveSmtpConfig,
  sendSmtpEmail,
  tryDecryptIntegrationJson,
  type SmtpConfig,
  type SmtpSender,
} from '@aura/shared/server';
import { decryptSecret } from '../../lib/crypto';
import { AppError } from '../../plugins/error-handler';
import {
  canContactChannel,
  ensureConsentRecord,
  normalizeEmail,
  normalizePhoneE164,
} from '../consent/service';
import type {
  ComposeOutreachBody,
  CreateCampaignBody,
  CreateIcpBody,
  CreatePlaybookBody,
  CreateProposalBody,
  ListOutreachEmailsQuery,
  ListPlaybooksQuery,
  ListProposalsQuery,
  PublicChatbotBody,
  SalesBrainChatBody,
  SendOutreachBody,
  UpdateCampaignBody,
  UpdateIcpBody,
  UpdatePlaybookBody,
  UpdateProposalBody,
} from './schema';

const PROVIDER_ENV_KEYS: Record<string, string> = {
  gemini: 'GEMINI_API_KEY',
};

async function resolveProviderApiKey(
  db: AuraDatabase,
  organizationId: number,
  provider: string,
  encryptionKey: string,
): Promise<string | undefined> {
  const [integration] = await db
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

  if (integration?.encryptedConfig) {
    try {
      const decrypted = decryptSecret(integration.encryptedConfig, encryptionKey);
      if (decrypted.trim().startsWith('{')) {
        const parsed = JSON.parse(decrypted) as { apiKey?: unknown };
        if (typeof parsed.apiKey === 'string' && parsed.apiKey.trim()) {
          return parsed.apiKey.trim();
        }
      } else if (decrypted.trim()) {
        return decrypted.trim();
      }
    } catch {
      // Fall back to environment key if stored integration payload cannot be decoded.
    }
  }

  const envKey = PROVIDER_ENV_KEYS[provider];
  const envValue = envKey ? process.env[envKey] : undefined;
  return envValue && envValue.trim() ? envValue.trim() : undefined;
}

async function resolveOrgSmtpConfig(
  db: AuraDatabase,
  organizationId: number,
  encryptionKey?: string,
): Promise<SmtpConfig | null> {
  if (encryptionKey) {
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
  }

  return resolveSmtpConfig(null);
}

async function getOrgContactOrThrow(
  db: AuraDatabase,
  organizationId: number,
  contactId: number,
): Promise<Contact> {
  const [contact] = await db
    .select()
    .from(contacts)
    .where(and(eq(contacts.id, contactId), eq(contacts.organizationId, organizationId)))
    .limit(1);

  if (!contact) {
    throw new AppError(404, 'CONTACT_NOT_FOUND', 'Contact not found');
  }
  return contact;
}

function parseEmailDraftText(
  rawText: string,
  fallbackSubject: string,
): { subject: string; body: string } {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { subject: fallbackSubject, body: '' };
  }

  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as { subject?: unknown; body?: unknown };
      if (typeof parsed.subject === 'string' && typeof parsed.body === 'string') {
        return {
          subject: parsed.subject.trim() || fallbackSubject,
          body: parsed.body.trim(),
        };
      }
    } catch {
      // Fall through to line parsing.
    }
  }

  const lines = trimmed.split('\n');
  const firstLine = lines[0]?.trim() ?? '';
  if (/^subject\s*:/i.test(firstLine)) {
    const subject = firstLine.replace(/^subject\s*:\s*/i, '').trim() || fallbackSubject;
    const body = lines.slice(1).join('\n').trim();
    return { subject, body: body || trimmed };
  }

  return { subject: fallbackSubject, body: trimmed };
}

function injectUnsubscribeFooter(body: string, unsubscribeUrl: string, token: string): string {
  if (body.includes(token) || body.includes(unsubscribeUrl)) {
    return body;
  }

  const isHtml = /<\/[a-z]+>/i.test(body);
  if (isHtml) {
    return `${body}\n<p style="margin-top:24px;font-size:12px;color:#6b7280;">If you prefer not to receive these emails, <a href="${unsubscribeUrl}">unsubscribe in one click</a>.</p>`;
  }

  return `${body}\n\n---\nUnsubscribe: ${unsubscribeUrl}`;
}

function splitFullName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: 'Guest', lastName: '' };
  if (parts.length === 1) return { firstName: parts[0]!, lastName: '' };
  return { firstName: parts[0]!, lastName: parts.slice(1).join(' ') };
}

/* -------------------------------------------------------------------------- */
/*                                    ICPs                                    */
/* -------------------------------------------------------------------------- */

/** Lists Ideal Customer Profiles belonging to an organization. */
export async function listIcps(db: AuraDatabase, organizationId: number): Promise<Icp[]> {
  return db
    .select()
    .from(icps)
    .where(eq(icps.organizationId, organizationId))
    .orderBy(desc(icps.id));
}

/** Creates a new Ideal Customer Profile scoped to the authenticated organization. */
export async function createIcp(
  db: AuraDatabase,
  organizationId: number,
  userId: number,
  input: CreateIcpBody,
): Promise<Icp> {
  const [inserted] = await db
    .insert(icps)
    .values({
      organizationId,
      createdByUserId: userId,
      name: input.name,
      companySize: input.companySize ?? null,
      roles: input.roles ?? [],
      industries: input.industries ?? [],
      markets: input.markets ?? [],
      filters: input.filters ?? {},
      active: input.active,
    })
    .$returningId();

  const [created] = await db
    .select()
    .from(icps)
    .where(and(eq(icps.id, inserted!.id), eq(icps.organizationId, organizationId)))
    .limit(1);

  return created!;
}

/** Updates an existing ICP scoped by organization. */
export async function updateIcp(
  db: AuraDatabase,
  organizationId: number,
  icpId: number,
  input: UpdateIcpBody,
): Promise<Icp> {
  const [existing] = await db
    .select({ id: icps.id })
    .from(icps)
    .where(and(eq(icps.id, icpId), eq(icps.organizationId, organizationId)))
    .limit(1);

  if (!existing) {
    throw new AppError(404, 'ICP_NOT_FOUND', 'ICP not found');
  }

  const patch: Partial<typeof icps.$inferInsert> = {};
  if (input.name !== undefined) patch.name = input.name;
  if (input.companySize !== undefined) patch.companySize = input.companySize;
  if (input.roles !== undefined) patch.roles = input.roles;
  if (input.industries !== undefined) patch.industries = input.industries;
  if (input.markets !== undefined) patch.markets = input.markets;
  if (input.filters !== undefined) patch.filters = input.filters;
  if (input.active !== undefined) patch.active = input.active;

  await db
    .update(icps)
    .set(patch)
    .where(and(eq(icps.id, icpId), eq(icps.organizationId, organizationId)));

  const [updated] = await db
    .select()
    .from(icps)
    .where(and(eq(icps.id, icpId), eq(icps.organizationId, organizationId)))
    .limit(1);

  return updated!;
}

/** Deletes an ICP scoped by organization. */
export async function deleteIcp(
  db: AuraDatabase,
  organizationId: number,
  icpId: number,
): Promise<{ deleted: true; id: number }> {
  const [existing] = await db
    .select({ id: icps.id })
    .from(icps)
    .where(and(eq(icps.id, icpId), eq(icps.organizationId, organizationId)))
    .limit(1);

  if (!existing) {
    throw new AppError(404, 'ICP_NOT_FOUND', 'ICP not found');
  }

  await db.delete(icps).where(and(eq(icps.id, icpId), eq(icps.organizationId, organizationId)));
  return { deleted: true, id: icpId };
}

/* -------------------------------------------------------------------------- */
/*                                 Campaigns                                  */
/* -------------------------------------------------------------------------- */

/** Lists outreach campaigns for an organization. */
export async function listCampaigns(db: AuraDatabase, organizationId: number): Promise<Campaign[]> {
  return db
    .select()
    .from(campaigns)
    .where(eq(campaigns.organizationId, organizationId))
    .orderBy(desc(campaigns.id));
}

/** Creates an outreach campaign scoped to the authenticated organization. */
export async function createCampaign(
  db: AuraDatabase,
  organizationId: number,
  userId: number,
  input: CreateCampaignBody,
): Promise<Campaign> {
  const [inserted] = await db
    .insert(campaigns)
    .values({
      organizationId,
      createdByUserId: userId,
      name: input.name,
      channel: input.channel,
      icpName: input.icpName ?? null,
      status: input.status,
      contactedCount: input.contactedCount,
      responseRate: input.responseRate,
      config: input.config ?? {},
    })
    .$returningId();

  const [created] = await db
    .select()
    .from(campaigns)
    .where(and(eq(campaigns.id, inserted!.id), eq(campaigns.organizationId, organizationId)))
    .limit(1);

  return created!;
}

/** Updates an outreach campaign scoped by organization. */
export async function updateCampaign(
  db: AuraDatabase,
  organizationId: number,
  campaignId: number,
  input: UpdateCampaignBody,
): Promise<Campaign> {
  const [existing] = await db
    .select({ id: campaigns.id })
    .from(campaigns)
    .where(and(eq(campaigns.id, campaignId), eq(campaigns.organizationId, organizationId)))
    .limit(1);

  if (!existing) {
    throw new AppError(404, 'CAMPAIGN_NOT_FOUND', 'Campaign not found');
  }

  const patch: Partial<typeof campaigns.$inferInsert> = {};
  if (input.name !== undefined) patch.name = input.name;
  if (input.channel !== undefined) patch.channel = input.channel;
  if (input.icpName !== undefined) patch.icpName = input.icpName;
  if (input.status !== undefined) patch.status = input.status;
  if (input.contactedCount !== undefined) patch.contactedCount = input.contactedCount;
  if (input.responseRate !== undefined) patch.responseRate = input.responseRate;
  if (input.config !== undefined) patch.config = input.config;

  await db
    .update(campaigns)
    .set(patch)
    .where(and(eq(campaigns.id, campaignId), eq(campaigns.organizationId, organizationId)));

  const [updated] = await db
    .select()
    .from(campaigns)
    .where(and(eq(campaigns.id, campaignId), eq(campaigns.organizationId, organizationId)))
    .limit(1);

  return updated!;
}

/* -------------------------------------------------------------------------- */
/*                               Outreach Emails                              */
/* -------------------------------------------------------------------------- */

/** Lists outreach email drafts and sent emails for an organization. */
export async function listOutreachEmails(
  db: AuraDatabase,
  organizationId: number,
  query: ListOutreachEmailsQuery,
): Promise<{ items: OutreachEmail[]; total: number }> {
  const filters = [eq(outreachEmails.organizationId, organizationId)];
  if (query.status) {
    filters.push(eq(outreachEmails.status, query.status));
  }
  if (query.contactId) {
    filters.push(eq(outreachEmails.contactId, query.contactId));
  }

  const whereClause = and(...filters);
  const offset = (query.page - 1) * query.limit;

  const [items, totalRows] = await Promise.all([
    db
      .select()
      .from(outreachEmails)
      .where(whereClause)
      .orderBy(desc(outreachEmails.id))
      .limit(query.limit)
      .offset(offset),
    db.select({ total: count() }).from(outreachEmails).where(whereClause),
  ]);

  return {
    items,
    total: Number(totalRows[0]?.total ?? 0),
  };
}

/** Generates a personalized outreach email draft using the metered AI gateway. */
export async function composeOutreachEmail(
  db: AuraDatabase,
  params: {
    organizationId: number;
    userId: number;
    input: ComposeOutreachBody;
    encryptionKey: string;
    callProvider?: AiProviderExecutor;
  },
): Promise<{
  subject: string;
  body: string;
  draft: OutreachEmail | null;
  ai: {
    cached: boolean;
    tokensUsed: number;
    estimatedCostUsd: number;
    provider: string;
    model: string;
  };
}> {
  const { organizationId, userId, input } = params;
  const contact = input.contactId
    ? await getOrgContactOrThrow(db, organizationId, input.contactId)
    : null;

  const recipientName =
    input.toName ||
    (contact ? `${contact.firstName} ${contact.lastName}`.trim() : '') ||
    'there';
  const recipientEmail = normalizeEmail(input.recipientEmail ?? contact?.email ?? undefined);
  const company = input.company ?? contact?.company ?? undefined;
  const treatment = input.treatment ?? contact?.concern ?? undefined;

  const [clinic] = await db
    .select({ clinicName: clinicSettings.clinicName, tagline: clinicSettings.tagline })
    .from(clinicSettings)
    .where(eq(clinicSettings.organizationId, organizationId))
    .limit(1);

  const clinicLabel = clinic?.clinicName || 'Aura Laser & Cosmetic Clinic';
  const systemPrompt = [
    `You are an outreach specialist for ${clinicLabel}.`,
    'Draft a concise, high-converting, respectful email.',
    'Format your reply starting with "Subject: <subject line>" on the first line, followed by a blank line and the email body.',
    'Do not include placeholder brackets like [Name].',
  ].join(' ');

  const prompt = [
    `Recipient Name: ${recipientName}`,
    company ? `Company/Context: ${company}` : null,
    treatment ? `Concern/Treatment Interest: ${treatment}` : null,
    input.goal || input.topic ? `Goal: ${input.goal ?? input.topic}` : null,
    `Tone: ${input.tone}`,
    input.instructions ? `Extra instructions: ${input.instructions}` : null,
  ]
    .filter(Boolean)
    .join('\n');

  const apiKey = await resolveProviderApiKey(
    db,
    organizationId,
    input.provider,
    params.encryptionKey,
  );

  const aiResult = await runMeteredAiPrompt(db, {
    organizationId,
    userId,
    channel: 'outreach_compose',
    provider: input.provider,
    model: input.model,
    prompt,
    systemPrompt,
    apiKey,
    callProvider: params.callProvider,
    metadata: { contactId: contact?.id ?? null },
  });

  const fallbackSubject = treatment
    ? `Your ${treatment} consultation at ${clinicLabel}`
    : `Consultation follow-up from ${clinicLabel}`;
  const { subject, body } = parseEmailDraftText(aiResult.text, fallbackSubject);

  let draft: OutreachEmail | null = null;
  if (input.saveDraft) {
    const [inserted] = await db
      .insert(outreachEmails)
      .values({
        organizationId,
        contactId: contact?.id ?? null,
        userId,
        recipientEmail,
        toName: recipientName,
        company: company ?? null,
        subject,
        body,
        status: 'draft',
      })
      .$returningId();

    const [created] = await db
      .select()
      .from(outreachEmails)
      .where(and(eq(outreachEmails.id, inserted!.id), eq(outreachEmails.organizationId, organizationId)))
      .limit(1);
    draft = created ?? null;
  }

  return {
    subject,
    body,
    draft,
    ai: {
      cached: aiResult.cached,
      tokensUsed: aiResult.tokensUsed,
      estimatedCostUsd: aiResult.estimatedCostUsd,
      provider: aiResult.provider,
      model: aiResult.model,
    },
  };
}

/**
 * Sends an outreach email after enforcing channel consent & DND, attaching a one-click
 * unsubscribe link, persisting the outreach_emails row, and recording a contact touchpoint.
 */
export async function sendOutreachEmail(
  db: AuraDatabase,
  organizationId: number,
  userId: number,
  input: SendOutreachBody,
  options: { encryptionKey?: string; smtpSender?: SmtpSender } = {},
): Promise<{
  email: OutreachEmail;
  touchpoint: Touchpoint | null;
  unsubscribeToken: string;
  unsubscribeUrl: string;
}> {
  let contact: Contact | null = null;
  if (input.contactId) {
    contact = await getOrgContactOrThrow(db, organizationId, input.contactId);
  }

  const recipientEmail = normalizeEmail(input.recipientEmail ?? contact?.email ?? undefined);
  if (!recipientEmail) {
    throw new AppError(400, 'MISSING_RECIPIENT_EMAIL', 'A valid recipient email is required');
  }

  if (!contact) {
    const [matchedContact] = await db
      .select()
      .from(contacts)
      .where(and(eq(contacts.organizationId, organizationId), eq(contacts.email, recipientEmail)))
      .limit(1);
    contact = matchedContact ?? null;
  }

  const allowed = await canContactChannel(db, organizationId, 'email', {
    email: recipientEmail,
    phoneE164: contact?.phoneE164 ?? contact?.phone ?? undefined,
  });

  if (!allowed) {
    throw new AppError(
      403,
      'CONSENT_OPTED_OUT',
      'Cannot send outreach email: recipient has opted out or enabled DND',
    );
  }

  const consent = await ensureConsentRecord(db, organizationId, {
    email: recipientEmail,
    phoneE164: contact?.phoneE164 ?? contact?.phone ?? undefined,
    source: 'outreach_email',
  });

  if (!consent) {
    throw new AppError(500, 'CONSENT_RECORD_FAILED', 'Unable to resolve consent record');
  }

  const baseUrl = (
    process.env.PUBLIC_WEB_URL ||
    process.env.APP_URL ||
    'http://localhost:3000'
  ).replace(/\/+$/, '');
  const unsubscribeUrl = `${baseUrl}/unsubscribe/${consent.unsubscribeToken}`;
  const bodyWithUnsubscribe = injectUnsubscribeFooter(
    input.body,
    unsubscribeUrl,
    consent.unsubscribeToken,
  );

  const now = new Date();
  let messageId = `<${crypto.randomUUID()}@aura-clinic.local>`;
  const smtpConfig = await resolveOrgSmtpConfig(db, organizationId, options.encryptionKey);
  if (smtpConfig) {
    const deliver = options.smtpSender ?? sendSmtpEmail;
    const delivery = await deliver({
      config: smtpConfig,
      to: recipientEmail,
      subject: input.subject,
      text: bodyWithUnsubscribe,
      headers: {
        'List-Unsubscribe': `<${unsubscribeUrl}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      },
    });
    if (!delivery.ok) {
      throw new AppError(502, 'SMTP_DELIVERY_FAILED', delivery.error);
    }
    if (delivery.messageId) {
      messageId = delivery.messageId;
    }
  }

  const toName =
    input.toName ??
    (contact ? `${contact.firstName} ${contact.lastName}`.trim() || null : null);
  const company = input.company ?? contact?.company ?? null;

  let emailId: number;
  if (input.draftId) {
    const [existingDraft] = await db
      .select({ id: outreachEmails.id })
      .from(outreachEmails)
      .where(
        and(eq(outreachEmails.id, input.draftId), eq(outreachEmails.organizationId, organizationId)),
      )
      .limit(1);

    if (!existingDraft) {
      throw new AppError(404, 'OUTREACH_EMAIL_NOT_FOUND', 'Draft outreach email not found');
    }

    await db
      .update(outreachEmails)
      .set({
        contactId: contact?.id ?? null,
        userId,
        recipientEmail,
        toName,
        company,
        subject: input.subject,
        body: bodyWithUnsubscribe,
        status: 'sent',
        messageId,
        sentAt: now,
      })
      .where(
        and(eq(outreachEmails.id, input.draftId), eq(outreachEmails.organizationId, organizationId)),
      );
    emailId = input.draftId;
  } else {
    const [inserted] = await db
      .insert(outreachEmails)
      .values({
        organizationId,
        contactId: contact?.id ?? null,
        userId,
        recipientEmail,
        toName,
        company,
        subject: input.subject,
        body: bodyWithUnsubscribe,
        status: 'sent',
        messageId,
        sentAt: now,
      })
      .$returningId();
    emailId = inserted!.id;
  }

  const [emailRow] = await db
    .select()
    .from(outreachEmails)
    .where(and(eq(outreachEmails.id, emailId), eq(outreachEmails.organizationId, organizationId)))
    .limit(1);

  let touchpointRow: Touchpoint | null = null;
  if (contact) {
    const [tpInsert] = await db
      .insert(touchpoints)
      .values({
        organizationId,
        contactId: contact.id,
        userId,
        channel: 'email',
        subject: input.subject,
        body: bodyWithUnsubscribe,
        status: 'Sent',
        sentAt: now,
      })
      .$returningId();

    const [createdTp] = await db
      .select()
      .from(touchpoints)
      .where(and(eq(touchpoints.id, tpInsert!.id), eq(touchpoints.organizationId, organizationId)))
      .limit(1);
    touchpointRow = createdTp ?? null;
  }

  return {
    email: emailRow!,
    touchpoint: touchpointRow,
    unsubscribeToken: consent.unsubscribeToken,
    unsubscribeUrl,
  };
}

/** Deletes an outreach email draft or log scoped by organization. */
export async function deleteOutreachEmail(
  db: AuraDatabase,
  organizationId: number,
  emailId: number,
): Promise<{ deleted: true; id: number }> {
  const [existing] = await db
    .select({ id: outreachEmails.id })
    .from(outreachEmails)
    .where(and(eq(outreachEmails.id, emailId), eq(outreachEmails.organizationId, organizationId)))
    .limit(1);

  if (!existing) {
    throw new AppError(404, 'OUTREACH_EMAIL_NOT_FOUND', 'Outreach email not found');
  }

  await db
    .delete(outreachEmails)
    .where(and(eq(outreachEmails.id, emailId), eq(outreachEmails.organizationId, organizationId)));

  return { deleted: true, id: emailId };
}

/* -------------------------------------------------------------------------- */
/*                                 Proposals                                  */
/* -------------------------------------------------------------------------- */

/** Lists proposals scoped to an organization, optionally filtered by contactId. */
export async function listProposals(
  db: AuraDatabase,
  organizationId: number,
  query: ListProposalsQuery,
): Promise<Proposal[]> {
  const filters = [eq(proposals.organizationId, organizationId)];
  if (query.contactId) {
    filters.push(eq(proposals.contactId, query.contactId));
  }

  return db
    .select()
    .from(proposals)
    .where(and(...filters))
    .orderBy(desc(proposals.id));
}

/** Creates a treatment/sales proposal for an org-scoped contact. */
export async function createProposal(
  db: AuraDatabase,
  organizationId: number,
  input: CreateProposalBody,
): Promise<Proposal> {
  await getOrgContactOrThrow(db, organizationId, input.contactId);

  const [inserted] = await db
    .insert(proposals)
    .values({
      organizationId,
      contactId: input.contactId,
      title: input.title,
      investment: input.investment,
      roiEstimate: input.roiEstimate,
      services: input.services ?? [],
      body: input.body ?? null,
      status: input.status,
    })
    .$returningId();

  const [created] = await db
    .select()
    .from(proposals)
    .where(and(eq(proposals.id, inserted!.id), eq(proposals.organizationId, organizationId)))
    .limit(1);

  return created!;
}

/** Updates a proposal scoped by organization. */
export async function updateProposal(
  db: AuraDatabase,
  organizationId: number,
  proposalId: number,
  input: UpdateProposalBody,
): Promise<Proposal> {
  const [existing] = await db
    .select({ id: proposals.id })
    .from(proposals)
    .where(and(eq(proposals.id, proposalId), eq(proposals.organizationId, organizationId)))
    .limit(1);

  if (!existing) {
    throw new AppError(404, 'PROPOSAL_NOT_FOUND', 'Proposal not found');
  }

  const patch: Partial<typeof proposals.$inferInsert> = {};
  if (input.title !== undefined) patch.title = input.title;
  if (input.investment !== undefined) patch.investment = input.investment;
  if (input.roiEstimate !== undefined) patch.roiEstimate = input.roiEstimate;
  if (input.services !== undefined) patch.services = input.services;
  if (input.body !== undefined) patch.body = input.body;
  if (input.status !== undefined) patch.status = input.status;

  await db
    .update(proposals)
    .set(patch)
    .where(and(eq(proposals.id, proposalId), eq(proposals.organizationId, organizationId)));

  const [updated] = await db
    .select()
    .from(proposals)
    .where(and(eq(proposals.id, proposalId), eq(proposals.organizationId, organizationId)))
    .limit(1);

  return updated!;
}

/* -------------------------------------------------------------------------- */
/*                              Clinic Playbooks                              */
/* -------------------------------------------------------------------------- */

/** Lists clinic playbooks for an organization with optional channel/active filters. */
export async function listPlaybooks(
  db: AuraDatabase,
  organizationId: number,
  query: ListPlaybooksQuery,
): Promise<ClinicPlaybook[]> {
  const filters = [eq(clinicPlaybooks.organizationId, organizationId)];
  if (query.channel) {
    filters.push(eq(clinicPlaybooks.channel, query.channel));
  }
  if (query.active !== undefined) {
    filters.push(eq(clinicPlaybooks.active, query.active));
  }

  return db
    .select()
    .from(clinicPlaybooks)
    .where(and(...filters))
    .orderBy(desc(clinicPlaybooks.id));
}

/** Creates a clinic playbook scoped by organization. */
export async function createPlaybook(
  db: AuraDatabase,
  organizationId: number,
  input: CreatePlaybookBody,
): Promise<ClinicPlaybook> {
  const [inserted] = await db
    .insert(clinicPlaybooks)
    .values({
      organizationId,
      title: input.title,
      channel: input.channel,
      stage: input.stage ?? null,
      body: input.body ?? null,
      active: input.active,
    })
    .$returningId();

  const [created] = await db
    .select()
    .from(clinicPlaybooks)
    .where(and(eq(clinicPlaybooks.id, inserted!.id), eq(clinicPlaybooks.organizationId, organizationId)))
    .limit(1);

  return created!;
}

/** Updates a clinic playbook scoped by organization. */
export async function updatePlaybook(
  db: AuraDatabase,
  organizationId: number,
  playbookId: number,
  input: UpdatePlaybookBody,
): Promise<ClinicPlaybook> {
  const [existing] = await db
    .select({ id: clinicPlaybooks.id })
    .from(clinicPlaybooks)
    .where(and(eq(clinicPlaybooks.id, playbookId), eq(clinicPlaybooks.organizationId, organizationId)))
    .limit(1);

  if (!existing) {
    throw new AppError(404, 'PLAYBOOK_NOT_FOUND', 'Clinic playbook not found');
  }

  const patch: Partial<typeof clinicPlaybooks.$inferInsert> = {};
  if (input.title !== undefined) patch.title = input.title;
  if (input.channel !== undefined) patch.channel = input.channel;
  if (input.stage !== undefined) patch.stage = input.stage;
  if (input.body !== undefined) patch.body = input.body;
  if (input.active !== undefined) patch.active = input.active;

  await db
    .update(clinicPlaybooks)
    .set(patch)
    .where(and(eq(clinicPlaybooks.id, playbookId), eq(clinicPlaybooks.organizationId, organizationId)));

  const [updated] = await db
    .select()
    .from(clinicPlaybooks)
    .where(and(eq(clinicPlaybooks.id, playbookId), eq(clinicPlaybooks.organizationId, organizationId)))
    .limit(1);

  return updated!;
}

/** Deletes a clinic playbook scoped by organization. */
export async function deletePlaybook(
  db: AuraDatabase,
  organizationId: number,
  playbookId: number,
): Promise<{ deleted: true; id: number }> {
  const [existing] = await db
    .select({ id: clinicPlaybooks.id })
    .from(clinicPlaybooks)
    .where(and(eq(clinicPlaybooks.id, playbookId), eq(clinicPlaybooks.organizationId, organizationId)))
    .limit(1);

  if (!existing) {
    throw new AppError(404, 'PLAYBOOK_NOT_FOUND', 'Clinic playbook not found');
  }

  await db
    .delete(clinicPlaybooks)
    .where(and(eq(clinicPlaybooks.id, playbookId), eq(clinicPlaybooks.organizationId, organizationId)));

  return { deleted: true, id: playbookId };
}

/* -------------------------------------------------------------------------- */
/*                                Sales Brain                                 */
/* -------------------------------------------------------------------------- */

/** Lists Sales Brain chat history for an org-scoped contact. */
export async function getSalesBrainHistory(
  db: AuraDatabase,
  organizationId: number,
  contactId: number,
) {
  await getOrgContactOrThrow(db, organizationId, contactId);

  return db
    .select()
    .from(salesBrainChats)
    .where(
      and(eq(salesBrainChats.organizationId, organizationId), eq(salesBrainChats.contactId, contactId)),
    )
    .orderBy(asc(salesBrainChats.createdAt), asc(salesBrainChats.id));
}

/**
 * Persists a user Sales Brain prompt for a contact, invokes the metered AI gateway with
 * contact/history context, and persists the assistant reply.
 */
export async function chatSalesBrain(
  db: AuraDatabase,
  params: {
    organizationId: number;
    userId: number;
    contactId: number;
    input: SalesBrainChatBody;
    encryptionKey: string;
    callProvider?: AiProviderExecutor;
  },
) {
  const { organizationId, userId, contactId, input } = params;
  const contact = await getOrgContactOrThrow(db, organizationId, contactId);

  const priorMessages = await db
    .select()
    .from(salesBrainChats)
    .where(
      and(eq(salesBrainChats.organizationId, organizationId), eq(salesBrainChats.contactId, contactId)),
    )
    .orderBy(desc(salesBrainChats.id))
    .limit(10);

  const [userMsgInsert] = await db
    .insert(salesBrainChats)
    .values({
      organizationId,
      contactId,
      role: 'user',
      content: input.message,
    })
    .$returningId();

  const historyContext = priorMessages
    .reverse()
    .map((m) => `${m.role === 'user' ? 'Staff' : 'Aura Sales Brain'}: ${m.content}`)
    .join('\n');

  const contactName = `${contact.firstName} ${contact.lastName}`.trim() || 'Lead';
  const systemPrompt = [
    'You are Aura Sales Brain, an AI clinic growth & patient conversion strategist.',
    `Lead: ${contactName}`,
    contact.company ? `Company: ${contact.company}` : null,
    contact.concern ? `Concern: ${contact.concern}` : null,
    `Stage: ${contact.pipelineStage}`,
    contact.notes ? `Notes: ${contact.notes}` : null,
  ]
    .filter(Boolean)
    .join(' | ');

  const prompt = historyContext
    ? `Recent conversation:\n${historyContext}\n\nStaff question: ${input.message}`
    : input.message;

  const apiKey = await resolveProviderApiKey(
    db,
    organizationId,
    input.provider,
    params.encryptionKey,
  );

  const aiResult = await runMeteredAiPrompt(db, {
    organizationId,
    userId,
    channel: 'sales_brain',
    provider: input.provider,
    model: input.model,
    prompt,
    systemPrompt,
    apiKey,
    callProvider: params.callProvider,
    metadata: { contactId },
  });

  const [assistantMsgInsert] = await db
    .insert(salesBrainChats)
    .values({
      organizationId,
      contactId,
      role: 'assistant',
      content: aiResult.text,
    })
    .$returningId();

  const [userMessage, assistantMessage] = await Promise.all([
    db
      .select()
      .from(salesBrainChats)
      .where(eq(salesBrainChats.id, userMsgInsert!.id))
      .limit(1)
      .then((rows) => rows[0]!),
    db
      .select()
      .from(salesBrainChats)
      .where(eq(salesBrainChats.id, assistantMsgInsert!.id))
      .limit(1)
      .then((rows) => rows[0]!),
  ]);

  return {
    userMessage,
    assistantMessage,
    ai: {
      cached: aiResult.cached,
      tokensUsed: aiResult.tokensUsed,
      estimatedCostUsd: aiResult.estimatedCostUsd,
      provider: aiResult.provider,
      model: aiResult.model,
    },
  };
}

/* -------------------------------------------------------------------------- */
/*                               Public Chatbot                               */
/* -------------------------------------------------------------------------- */

const CHATBOT_CACHE_TTL_SECONDS = 3600;

/**
 * Handles public clinic FAQ chatbot requests for a given organization slug.
 * Uses smart FAQ caching via runMeteredAiPrompt and optionally captures leads
 * into contacts + contact_consents.
 */
export async function handlePublicChatbot(
  db: AuraDatabase,
  params: {
    orgSlug: string;
    input: PublicChatbotBody;
    encryptionKey: string;
    callProvider?: AiProviderExecutor;
  },
) {
  const { orgSlug, input } = params;
  const [org] = await db
    .select()
    .from(organizations)
    .where(and(eq(organizations.slug, orgSlug), eq(organizations.isActive, true)))
    .limit(1);

  if (!org) {
    throw new AppError(404, 'ORGANIZATION_NOT_FOUND', 'Clinic not found');
  }

  const [settings] = await db
    .select()
    .from(clinicSettings)
    .where(eq(clinicSettings.organizationId, org.id))
    .limit(1);

  const clinicName = settings?.clinicName || org.name;
  const treatmentsText = Array.isArray(settings?.treatments)
    ? JSON.stringify(settings.treatments).slice(0, 1200)
    : null;
  const hoursText = settings?.hours ? JSON.stringify(settings.hours).slice(0, 600) : null;

  const systemPrompt = [
    `You are the helpful virtual concierge for ${clinicName}.`,
    settings?.tagline ? `Tagline: ${settings.tagline}.` : null,
    settings?.phone ? `Phone: ${settings.phone}.` : null,
    settings?.website ? `Website: ${settings.website}.` : null,
    treatmentsText ? `Treatments: ${treatmentsText}.` : null,
    hoursText ? `Clinic hours: ${hoursText}.` : null,
    settings?.aiNotes ? `Clinic notes: ${settings.aiNotes}.` : null,
    'Answer concisely, warmly, and invite the visitor to book a consultation when appropriate.',
  ]
    .filter(Boolean)
    .join(' ');

  const apiKey = await resolveProviderApiKey(db, org.id, input.provider, params.encryptionKey);

  const aiResult = await runMeteredAiPrompt(db, {
    organizationId: org.id,
    userId: null,
    channel: 'public_chatbot',
    provider: input.provider,
    model: input.model,
    prompt: input.message,
    systemPrompt,
    cacheTtlSeconds: CHATBOT_CACHE_TTL_SECONDS,
    apiKey,
    callProvider: params.callProvider,
    metadata: { orgSlug },
  });

  const leadName = input.lead?.name ?? input.name;
  const leadFirstName = input.lead?.firstName;
  const leadLastName = input.lead?.lastName;
  const leadEmail = normalizeEmail(input.lead?.email ?? input.email);
  const rawPhone = input.lead?.phone ?? input.phone;
  const leadPhoneE164 = normalizePhoneE164(rawPhone);
  const leadConcern = input.lead?.concern ?? input.concern;

  let contactId: number | null = null;
  let leadCaptured = false;

  if (leadEmail || leadPhoneE164 || leadName || leadFirstName) {
    const matchFilters = [];
    if (leadEmail) matchFilters.push(eq(contacts.email, leadEmail));
    if (leadPhoneE164) matchFilters.push(eq(contacts.phoneE164, leadPhoneE164));

    let existingContact: Contact | undefined;
    if (matchFilters.length > 0) {
      const identifierFilter = matchFilters.length === 1 ? matchFilters[0]! : or(...matchFilters)!;
      const found = await db
        .select()
        .from(contacts)
        .where(and(eq(contacts.organizationId, org.id), identifierFilter))
        .limit(1);
      existingContact = found[0];
    }

    if (existingContact) {
      contactId = existingContact.id;
    } else {
      const split = splitFullName(leadName ?? '');
      const firstName = leadFirstName?.trim() || split.firstName;
      const lastName = leadLastName?.trim() || split.lastName;
      const [inserted] = await db
        .insert(contacts)
        .values({
          organizationId: org.id,
          contactType: 'lead',
          firstName,
          lastName,
          nameOriginal: `${firstName} ${lastName}`.trim(),
          nameEnglish: `${firstName} ${lastName}`.trim(),
          nameSource: 'chatbot',
          email: leadEmail,
          phone: rawPhone?.trim() || leadPhoneE164,
          phoneE164: leadPhoneE164,
          source: 'public_chatbot',
          concern: leadConcern ?? null,
          status: 'new',
          pipelineStage: 'Lead In',
        })
        .$returningId();
      contactId = inserted!.id;
      leadCaptured = true;
    }

    if (leadEmail || leadPhoneE164) {
      await ensureConsentRecord(db, org.id, {
        email: leadEmail,
        phoneE164: leadPhoneE164,
        source: 'public_chatbot',
      });
    }
  }

  return {
    reply: aiResult.text,
    organization: {
      name: org.name,
      slug: org.slug,
      brandColor: org.brandColor,
    },
    leadCaptured,
    contactId,
    cached: aiResult.cached,
    tokensUsed: aiResult.tokensUsed,
  };
}
