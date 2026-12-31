import {
  and,
  branches,
  bulkAttempts,
  bulkCampaigns,
  bulkContacts,
  calls,
  contactConsents,
  contacts,
  count,
  desc,
  eq,
  or,
  organizationIntegrations,
  sql,
  usageLedger,
  webhookEvents,
  type AuraDatabase,
  type BulkAttempt,
  type Call,
  type Contact,
} from '@aura/db';
import {
  DEFAULT_GEMINI_FAST_MODEL,
  buildSarvamAgentVars,
  launchSarvamCall,
  normalizeSarvamWebhookPayload,
  runMeteredAiPrompt,
  verifySarvamWebhookSecret,
  type AiProviderExecutor,
  type SarvamCredentials,
} from '@aura/ai';
import { recordSecurityAudit } from '../../lib/audit';
import { decryptSecret } from '../../lib/crypto';
import { cleanEnglishName, normalizePhone } from '../../lib/phone-utils';
import type { AuthActor } from '../../middleware/auth';
import { AppError } from '../../plugins/error-handler';
import {
  canContactChannel,
  ensureConsentRecord,
  normalizePhoneE164,
} from '../consent/service';
import type {
  CallReviewListQuery,
  CreateDialerCallBody,
  DialerLeadsQuery,
  TranscribeCallBody,
  UpdateDialerCallBody,
  WebhookQuery,
} from './schema';

/** Result returned when initiating a dialer call. */
export interface InitiateDialerCallResult {
  call: Call;
  dispatched: boolean;
  externalId: string | null;
  dispatchError: string | null;
}

/** Result returned when analyzing/summarizing a call transcript with AI. */
export interface TranscribeCallResult {
  call: Call;
  analysis: {
    summary: string;
    sentiment: string;
    outcome: string | null;
    tokensUsed: number;
    cached: boolean;
    estimatedCostUsd: number;
  };
}

/** Result returned by Sarvam webhook processing. */
export interface SarvamWebhookResult {
  ok: true;
  organizationId: number | null;
  callId: number | null;
  bulkAttemptId: number | null;
  voiceSecondsLogged: number;
}

function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, '\\$&').toLowerCase();
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '';
}

function asPositiveInt(value: unknown): number | null {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

async function assertBranchInOrg(
  db: AuraDatabase,
  organizationId: number,
  branchId: number | null | undefined,
): Promise<void> {
  if (branchId === null || branchId === undefined) return;
  const [branch] = await db
    .select({ id: branches.id })
    .from(branches)
    .where(and(eq(branches.id, branchId), eq(branches.organizationId, organizationId)))
    .limit(1);
  if (!branch) {
    throw new AppError(400, 'INVALID_BRANCH', 'Branch does not belong to this organization');
  }
}

async function getIntegrationConfig(
  db: AuraDatabase,
  organizationId: number,
  provider: string,
  encryptionKey: string,
): Promise<Record<string, unknown> | null> {
  const [row] = await db
    .select()
    .from(organizationIntegrations)
    .where(
      and(
        eq(organizationIntegrations.organizationId, organizationId),
        eq(organizationIntegrations.provider, provider),
        eq(organizationIntegrations.isEnabled, true),
      ),
    )
    .limit(1);

  if (!row) return null;

  try {
    const plaintext = decryptSecret(row.encryptedConfig, encryptionKey).trim();
    if (!plaintext) return null;
    if (plaintext.startsWith('{')) {
      const parsed = JSON.parse(plaintext) as unknown;
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
      return null;
    }
    return { apiKey: plaintext };
  } catch {
    return null;
  }
}

function extractSarvamCredentials(config: Record<string, unknown> | null): SarvamCredentials | null {
  if (!config) return null;
  const apiKey = asString(config.apiKey ?? config.api_key).trim();
  const orgId = asString(config.orgId ?? config.org_id).trim();
  const workspaceId = asString(config.workspaceId ?? config.workspace_id).trim();
  const appId = asString(config.appId ?? config.app_id).trim();
  const connectionId = asString(config.connectionId ?? config.connection_id).trim();
  const agentPhoneNumber = asString(
    config.agentPhoneNumber ?? config.agent_phone_number ?? config.phoneNumber,
  ).trim();
  const webhookUrl = asString(config.webhookUrl ?? config.webhook_url).trim() || undefined;
  const rawVersion = Number(config.appVersion ?? config.app_version);
  const appVersion = Number.isFinite(rawVersion) && rawVersion > 0 ? rawVersion : undefined;

  if (!apiKey || !orgId || !workspaceId || !appId || !connectionId || !agentPhoneNumber) {
    return null;
  }

  return {
    apiKey,
    orgId,
    workspaceId,
    appId,
    appVersion,
    connectionId,
    agentPhoneNumber,
    webhookUrl,
  };
}

/**
 * Lists recent callable contacts (`doNotCall = false` and not blocked in `contact_consents`)
 * scoped to the authenticated user's organization.
 */
export async function listDialerLeads(
  db: AuraDatabase,
  organizationId: number,
  query: DialerLeadsQuery,
): Promise<{ items: Contact[]; total: number }> {
  const filters = [
    eq(contacts.organizationId, organizationId),
    eq(contacts.doNotCall, false),
    sql`(${contacts.phoneE164} IS NOT NULL OR ${contacts.phone} IS NOT NULL)`,
    sql`NOT EXISTS (
      SELECT 1 FROM ${contactConsents} cc
      WHERE cc.organization_id = ${organizationId}
        AND (cc.dnd = true OR cc.voice_opt_in = false)
        AND (
          (cc.phone_e164 IS NOT NULL AND cc.phone_e164 = ${contacts.phoneE164})
          OR (cc.email IS NOT NULL AND cc.email = ${contacts.email})
        )
    )`,
  ];

  if (query.branchId !== undefined) {
    filters.push(eq(contacts.branchId, query.branchId));
  }

  if (query.search) {
    const pattern = `%${escapeLikePattern(query.search)}%`;
    filters.push(
      or(
        sql`LOWER(${contacts.firstName}) LIKE ${pattern}`,
        sql`LOWER(${contacts.lastName}) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${contacts.nameEnglish}, '')) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${contacts.phoneE164}, '')) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${contacts.phone}, '')) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${contacts.concern}, '')) LIKE ${pattern}`,
      )!,
    );
  }

  const whereClause = and(...filters);
  const offset = (query.page - 1) * query.limit;

  const [items, totalRows] = await Promise.all([
    db
      .select()
      .from(contacts)
      .where(whereClause)
      .orderBy(desc(contacts.updatedAt), desc(contacts.id))
      .limit(query.limit)
      .offset(offset),
    db.select({ total: count() }).from(contacts).where(whereClause),
  ]);

  return {
    items,
    total: totalRows[0]?.total ?? 0,
  };
}

/**
 * Initiates an outbound dialer call after verifying voice consent and DND status.
 * Inserts a `calls` record and dispatches to Sarvam AI when tenant credentials are configured.
 */
export async function initiateDialerCall(
  db: AuraDatabase,
  actor: AuthActor,
  body: CreateDialerCallBody,
  options: {
    encryptionKey: string;
    sarvamFetch?: typeof fetch;
    ipAddress?: string;
  },
): Promise<InitiateDialerCallResult> {
  let contact: Contact | null = null;
  if (body.contactId !== undefined) {
    const [found] = await db
      .select()
      .from(contacts)
      .where(and(eq(contacts.id, body.contactId), eq(contacts.organizationId, actor.organizationId)))
      .limit(1);
    if (!found) {
      throw new AppError(404, 'CONTACT_NOT_FOUND', 'Contact not found');
    }
    contact = found;
  }

  if (body.branchId !== undefined) {
    await assertBranchInOrg(db, actor.organizationId, body.branchId);
  }

  const rawPhone = body.toPhone ?? contact?.phoneE164 ?? contact?.phone ?? null;
  const phoneE164 = normalizePhoneE164(rawPhone) ?? normalizePhone(rawPhone)?.e164 ?? null;
  if (!phoneE164) {
    throw new AppError(400, 'INVALID_PHONE', 'A valid destination phone number is required');
  }

  const allowed = await canContactChannel(db, actor.organizationId, 'voice', {
    email: contact?.email ?? null,
    phoneE164,
  });
  if (!allowed) {
    throw new AppError(
      403,
      'DND_BLOCKED',
      'Contact is flagged Do-Not-Call or has opted out of voice calls',
    );
  }

  const rawName =
    body.leadName ??
    (contact
      ? [contact.firstName, contact.lastName].filter(Boolean).join(' ').trim() ||
        contact.nameEnglish ||
        contact.nameOriginal
      : null);
  const cleanedName = cleanEnglishName(rawName, 'Patient');
  const resolvedBranchId = body.branchId ?? contact?.branchId ?? actor.branchId ?? null;

  let dispatched = false;
  let dispatchError: string | null = null;
  let callSid: string | null = null;
  let conversationId: string | null = null;
  let fromPhone = normalizePhoneE164(body.fromPhone) ?? body.fromPhone ?? null;

  if (body.dispatch) {
    const config = await getIntegrationConfig(
      db,
      actor.organizationId,
      'sarvam',
      options.encryptionKey,
    );

    const sarvamCreds = extractSarvamCredentials(config);
    if (sarvamCreds) {
      const res = await launchSarvamCall({
        credentials: sarvamCreds,
        phoneE164,
        vars: buildSarvamAgentVars({
          name: cleanedName,
          phone: phoneE164,
          email: contact?.email,
          city: contact?.city,
        }),
        metadata: {
          organizationId: actor.organizationId,
          contactId: contact?.id ?? null,
          bookingType: body.bookingType,
        },
        fetchImpl: options.sarvamFetch,
      });
      if (res.ok) {
        dispatched = true;
        conversationId = res.requestId;
        callSid = res.requestId;
        fromPhone = fromPhone ?? sarvamCreds.agentPhoneNumber;
      } else {
        dispatchError = res.error;
      }
    }
  }

  const [inserted] = await db
    .insert(calls)
    .values({
      organizationId: actor.organizationId,
      branchId: resolvedBranchId,
      contactId: contact?.id ?? null,
      userId: actor.id,
      provider: body.provider,
      direction: 'outbound',
      conversationId,
      callSid,
      fromPhone,
      toPhone: phoneE164,
      leadName: cleanedName,
      leadNameOriginal: rawName ?? null,
      leadNameEnglish: cleanedName,
      leadNameSource: 'dialer',
      companyName: body.companyName ?? contact?.company ?? null,
      agentName: body.agentName ?? `${actor.firstName} ${actor.lastName}`.trim(),
      bookingType: body.bookingType,
      status: 'in-progress',
      startedAt: new Date(),
    })
    .$returningId();

  const [call] = await db
    .select()
    .from(calls)
    .where(and(eq(calls.id, inserted!.id), eq(calls.organizationId, actor.organizationId)))
    .limit(1);

  await recordSecurityAudit(db, {
    organizationId: actor.organizationId,
    actorUserId: actor.id,
    action: 'dialer.call_initiated',
    resourceType: 'call',
    resourceId: inserted!.id,
    ipAddress: options.ipAddress,
    metadata: {
      provider: body.provider,
      contactId: contact?.id ?? null,
      dispatched,
    },
  });

  return {
    call: call!,
    dispatched,
    externalId: callSid ?? conversationId,
    dispatchError,
  };
}

/** Updates disposition, outcome, notes/summary, or status on an organization-scoped call. */
export async function updateDialerCall(
  db: AuraDatabase,
  actor: AuthActor,
  callId: number,
  body: UpdateDialerCallBody,
  ipAddress?: string,
): Promise<Call> {
  const [existing] = await db
    .select()
    .from(calls)
    .where(and(eq(calls.id, callId), eq(calls.organizationId, actor.organizationId)))
    .limit(1);

  if (!existing) {
    throw new AppError(404, 'CALL_NOT_FOUND', 'Call record not found');
  }

  const resolvedOutcome = body.outcome !== undefined ? body.outcome : body.disposition;
  const resolvedSummary =
    body.transcriptSummary !== undefined ? body.transcriptSummary : body.notes;

  const patch: Partial<typeof calls.$inferInsert> = {};
  if (body.status !== undefined) patch.status = body.status;
  if (resolvedOutcome !== undefined) patch.outcome = resolvedOutcome;
  if (body.sentiment !== undefined) patch.sentiment = body.sentiment;
  if (resolvedSummary !== undefined) patch.transcriptSummary = resolvedSummary;
  if (body.durationSecs !== undefined) patch.durationSecs = body.durationSecs;
  if (body.recordingUrl !== undefined) patch.recordingUrl = body.recordingUrl;

  if (Object.keys(patch).length > 0) {
    await db
      .update(calls)
      .set(patch)
      .where(and(eq(calls.id, callId), eq(calls.organizationId, actor.organizationId)));
  }

  if (body.doNotCall === true || resolvedOutcome === 'do_not_call') {
    if (existing.contactId) {
      await db
        .update(contacts)
        .set({ doNotCall: true })
        .where(
          and(eq(contacts.id, existing.contactId), eq(contacts.organizationId, actor.organizationId)),
        );
    }
    if (existing.toPhone) {
      await ensureConsentRecord(db, actor.organizationId, {
        phoneE164: existing.toPhone,
        voiceOptIn: false,
        source: 'dialer_dnd',
      });
    }
  }

  const [updated] = await db
    .select()
    .from(calls)
    .where(and(eq(calls.id, callId), eq(calls.organizationId, actor.organizationId)))
    .limit(1);

  await recordSecurityAudit(db, {
    organizationId: actor.organizationId,
    actorUserId: actor.id,
    action: 'dialer.call_updated',
    resourceType: 'call',
    resourceId: callId,
    ipAddress,
    metadata: {
      status: updated?.status,
      outcome: updated?.outcome,
    },
  });

  return updated!;
}

/** Lists organization-scoped calls for Call Review with provider/direction/branch/search filters. */
export async function listCallReview(
  db: AuraDatabase,
  organizationId: number,
  query: CallReviewListQuery,
): Promise<{ items: Call[]; total: number }> {
  const filters = [eq(calls.organizationId, organizationId)];

  if (query.provider) {
    filters.push(eq(calls.provider, query.provider));
  }
  if (query.direction) {
    filters.push(eq(calls.direction, query.direction));
  }
  if (query.branchId !== undefined) {
    filters.push(eq(calls.branchId, query.branchId));
  }
  if (query.status) {
    filters.push(eq(calls.status, query.status));
  }
  if (query.outcome) {
    filters.push(eq(calls.outcome, query.outcome));
  }
  if (query.search) {
    const pattern = `%${escapeLikePattern(query.search)}%`;
    filters.push(
      or(
        sql`LOWER(COALESCE(${calls.leadName}, '')) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${calls.leadNameEnglish}, '')) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${calls.toPhone}, '')) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${calls.fromPhone}, '')) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${calls.transcriptSummary}, '')) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${calls.conversationId}, '')) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${calls.callSid}, '')) LIKE ${pattern}`,
      )!,
    );
  }

  const whereClause = and(...filters);
  const offset = (query.page - 1) * query.limit;

  const [items, totalRows] = await Promise.all([
    db
      .select()
      .from(calls)
      .where(whereClause)
      .orderBy(desc(calls.startedAt), desc(calls.id))
      .limit(query.limit)
      .offset(offset),
    db.select({ total: count() }).from(calls).where(whereClause),
  ]);

  return {
    items,
    total: totalRows[0]?.total ?? 0,
  };
}

/** Returns a single call review record scoped to the organization. */
export async function getCallReviewDetail(
  db: AuraDatabase,
  organizationId: number,
  callId: number,
): Promise<Call> {
  const [call] = await db
    .select()
    .from(calls)
    .where(and(eq(calls.id, callId), eq(calls.organizationId, organizationId)))
    .limit(1);

  if (!call) {
    throw new AppError(404, 'CALL_NOT_FOUND', 'Call record not found');
  }
  return call;
}

function serializeTranscriptTurns(transcript: unknown[] | null | undefined): string {
  if (!Array.isArray(transcript) || transcript.length === 0) return '';
  return transcript
    .map((entry) => {
      if (typeof entry === 'string') return entry;
      if (typeof entry === 'object' && entry !== null) {
        const turn = entry as Record<string, unknown>;
        const role = asString(turn.role || turn.speaker || 'speaker');
        const text = asString(turn.en_text || turn.text || turn.content || turn.message).trim();
        return text ? `${role}: ${text}` : '';
      }
      return '';
    })
    .filter(Boolean)
    .join('\n');
}

function parseAiCallAnalysis(rawText: string): {
  summary: string;
  sentiment: string;
  outcome: string | null;
} {
  const trimmed = rawText.trim();
  const jsonMatch = /\{[\s\S]*\}/.exec(trimmed);
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[0]) as Record<string, unknown>;
      const summary = asString(parsed.summary).trim() || trimmed;
      const sentiment = asString(parsed.sentiment).trim() || 'Neutral';
      const outcome = asString(parsed.outcome).trim() || null;
      return { summary, sentiment, outcome };
    } catch {
      // Fallback to text extraction below.
    }
  }

  let sentiment = 'Neutral';
  if (/\bpositive\b/i.test(trimmed)) sentiment = 'Positive';
  else if (/\bnegative\b/i.test(trimmed)) sentiment = 'Negative';

  return {
    summary: trimmed,
    sentiment,
    outcome: null,
  };
}

/**
 * Analyzes and summarizes a call transcript via the central metered AI Gateway (`runMeteredAiPrompt`).
 */
export async function transcribeAndAnalyzeCall(
  db: AuraDatabase,
  actor: AuthActor,
  callId: number,
  body: TranscribeCallBody,
  options: {
    encryptionKey: string;
    aiCallProvider?: AiProviderExecutor;
  },
): Promise<TranscribeCallResult> {
  const [call] = await db
    .select()
    .from(calls)
    .where(and(eq(calls.id, callId), eq(calls.organizationId, actor.organizationId)))
    .limit(1);

  if (!call) {
    throw new AppError(404, 'CALL_NOT_FOUND', 'Call record not found');
  }

  const transcriptSource =
    body.transcriptText?.trim() ||
    serializeTranscriptTurns(call.transcript) ||
    call.transcriptSummary?.trim() ||
    '';

  if (!transcriptSource) {
    throw new AppError(
      400,
      'TRANSCRIPT_UNAVAILABLE',
      'No transcript or transcriptText is available for analysis',
    );
  }

  const integrationConfig = await getIntegrationConfig(
    db,
    actor.organizationId,
    body.provider,
    options.encryptionKey,
  );
  const integrationKey = asString(integrationConfig?.apiKey).trim();
  const envKey = process.env.GEMINI_API_KEY;
  const apiKey = integrationKey || envKey || undefined;
  const model = body.model ?? DEFAULT_GEMINI_FAST_MODEL;

  const prompt = [
    `Analyze the following clinic phone call transcript for ${call.leadName ?? 'Patient'} (${call.bookingType ?? 'clinic_consultation'}).`,
    'Return strict JSON with keys: "summary" (concise 2-sentence clinical/booking summary), "sentiment" ("Positive" | "Neutral" | "Negative"), and "outcome" ("booked" | "callback_requested" | "not_interested" | "not_booked" | "do_not_call").',
    '',
    'Transcript:',
    transcriptSource,
  ].join('\n');

  const aiResult = await runMeteredAiPrompt(db, {
    organizationId: actor.organizationId,
    userId: actor.id,
    channel: 'voice_review',
    provider: body.provider,
    model,
    prompt,
    systemPrompt:
      'You are an expert clinic QA assistant for Aura Laser & Cosmetic Clinic. Respond strictly in JSON.',
    cacheTtlSeconds: 3600,
    apiKey,
    metadata: {
      callId: call.id,
      callProvider: call.provider,
    },
    callProvider: options.aiCallProvider,
  });

  const parsed = parseAiCallAnalysis(aiResult.text);
  const updatePatch: Partial<typeof calls.$inferInsert> = {
    transcriptSummary: parsed.summary,
    transcriptionStatus: 'completed',
    transcriptionError: null,
    sentiment: parsed.sentiment,
  };
  if (parsed.outcome && !call.outcome) {
    updatePatch.outcome = parsed.outcome;
  }
  if (body.transcriptText && (!call.transcript || call.transcript.length === 0)) {
    updatePatch.transcript = [{ role: 'transcript', text: body.transcriptText.trim() }];
  }

  await db
    .update(calls)
    .set(updatePatch)
    .where(and(eq(calls.id, call.id), eq(calls.organizationId, actor.organizationId)));

  const [updated] = await db
    .select()
    .from(calls)
    .where(and(eq(calls.id, call.id), eq(calls.organizationId, actor.organizationId)))
    .limit(1);

  return {
    call: updated!,
    analysis: {
      summary: parsed.summary,
      sentiment: parsed.sentiment,
      outcome: parsed.outcome,
      tokensUsed: aiResult.tokensUsed,
      cached: aiResult.cached,
      estimatedCostUsd: aiResult.estimatedCostUsd,
    },
  };
}

/**
 * Processes an inbound Sarvam webhook callback: verifies webhook secret when configured,
 * logs the raw event, updates `calls` and `bulk_attempts`, and records `voiceSeconds` in `usage_ledger`.
 */
export async function handleSarvamWebhook(
  db: AuraDatabase,
  params: {
    payload: Record<string, unknown>;
    query: WebhookQuery;
    headerSecret?: string | null;
    encryptionKey: string;
  },
): Promise<SarvamWebhookResult> {
  const normalized = normalizeSarvamWebhookPayload(params.payload);

  // Locate matching call, bulk attempt, or bulk campaign to resolve organizationId.
  let matchedCall: Call | null = null;
  if (normalized.interactionId || normalized.requestId) {
    const conds = [];
    if (normalized.interactionId) conds.push(eq(calls.conversationId, normalized.interactionId));
    if (normalized.requestId) conds.push(eq(calls.callSid, normalized.requestId));
    const [found] = await db
      .select()
      .from(calls)
      .where(conds.length === 1 ? conds[0]! : or(...conds)!)
      .limit(1);
    matchedCall = found ?? null;
  }

  let matchedAttempt: BulkAttempt | null = null;
  if (normalized.requestId || normalized.interactionId) {
    const conds = [];
    if (normalized.requestId) conds.push(eq(bulkAttempts.requestId, normalized.requestId));
    if (normalized.interactionId) {
      conds.push(eq(bulkAttempts.interactionId, normalized.interactionId));
    }
    const [found] = await db
      .select()
      .from(bulkAttempts)
      .where(conds.length === 1 ? conds[0]! : or(...conds)!)
      .limit(1);
    matchedAttempt = found ?? null;
  }

  let matchedCampaignId: number | null = asPositiveInt(
    normalized.metadata.campaignId ?? normalized.metadata.campaign_id,
  );
  let organizationId: number | null =
    params.query.orgId ??
    asPositiveInt(normalized.metadata.organizationId ?? normalized.metadata.orgId) ??
    matchedCall?.organizationId ??
    matchedAttempt?.organizationId ??
    null;

  if (normalized.campaignId) {
    const numericCampaignId = asPositiveInt(normalized.campaignId);
    const campFilter = numericCampaignId
      ? or(
          eq(bulkCampaigns.sarvamCampaignId, normalized.campaignId),
          eq(bulkCampaigns.id, numericCampaignId),
        )!
      : eq(bulkCampaigns.sarvamCampaignId, normalized.campaignId);
    const [camp] = await db.select().from(bulkCampaigns).where(campFilter).limit(1);
    if (camp) {
      matchedCampaignId = camp.id;
      organizationId = organizationId ?? camp.organizationId;
    }
  }

  let matchedContactRowId: number | null = matchedAttempt?.contactRowId ?? null;
  if (!matchedContactRowId && matchedCampaignId) {
    const cid = asPositiveInt(normalized.userIdentifier);
    if (cid) {
      const [bc] = await db
        .select()
        .from(bulkContacts)
        .where(and(eq(bulkContacts.id, cid), eq(bulkContacts.campaignId, matchedCampaignId)))
        .limit(1);
      if (bc) {
        matchedContactRowId = bc.id;
        organizationId = organizationId ?? bc.organizationId;
      }
    } else if (normalized.toPhone) {
      const phoneObj = normalizePhone(normalized.toPhone);
      if (phoneObj) {
        const [bc] = await db
          .select()
          .from(bulkContacts)
          .where(
            and(
              eq(bulkContacts.campaignId, matchedCampaignId),
              eq(bulkContacts.phone10, phoneObj.local),
            ),
          )
          .limit(1);
        if (bc) {
          matchedContactRowId = bc.id;
          organizationId = organizationId ?? bc.organizationId;
        }
      }
    }
  }

  let expectedSecret = process.env.SARVAM_WEBHOOK_SECRET?.trim() || null;
  if (organizationId) {
    const config = await getIntegrationConfig(db, organizationId, 'sarvam', params.encryptionKey);
    const orgSecret = asString(config?.webhookSecret ?? config?.webhook_secret).trim();
    if (orgSecret) expectedSecret = orgSecret;
  }

  const providedSecret = params.query.secret ?? params.headerSecret ?? null;
  const signatureVerified = expectedSecret
    ? verifySarvamWebhookSecret(expectedSecret, providedSecret)
    : true;

  if (expectedSecret && !signatureVerified) {
    await db.insert(webhookEvents).values({
      organizationId,
      platform: 'sarvam',
      eventType: 'call_webhook',
      signatureVerified: false,
      payload: params.payload,
      status: 'failed',
      attempts: 1,
      lastError: 'Invalid Sarvam webhook secret',
    });
    throw new AppError(401, 'WEBHOOK_SIGNATURE_INVALID', 'Invalid Sarvam webhook secret');
  }

  await db.insert(webhookEvents).values({
    organizationId,
    platform: 'sarvam',
    eventType: 'call_webhook',
    signatureVerified,
    payload: params.payload,
    status: 'processed',
    attempts: 1,
    processedAt: new Date(),
  });

  if (!organizationId) {
    return {
      ok: true,
      organizationId: null,
      callId: null,
      bulkAttemptId: null,
      voiceSecondsLogged: 0,
    };
  }

  const prevDuration = matchedCall?.durationSecs ?? 0;
  let callId: number | null = matchedCall?.id ?? null;

  if (matchedCall) {
    await db
      .update(calls)
      .set({
        status: normalized.callStatus,
        outcome: normalized.outcome,
        sentiment: normalized.sentiment,
        durationSecs: Math.max(prevDuration, normalized.durationSecs),
        transcriptSummary: normalized.summary || matchedCall.transcriptSummary,
        recordingUrl: normalized.recordingUrl ?? matchedCall.recordingUrl,
        transcript: normalized.transcript ?? matchedCall.transcript,
        transcriptionStatus: normalized.transcript ? 'completed' : matchedCall.transcriptionStatus,
        conversationId: normalized.interactionId ?? matchedCall.conversationId,
        callSid: normalized.requestId ?? matchedCall.callSid,
      })
      .where(and(eq(calls.id, matchedCall.id), eq(calls.organizationId, organizationId)));
  } else {
    const [insertedCall] = await db
      .insert(calls)
      .values({
        organizationId,
        provider: 'sarvam',
        direction: normalized.direction,
        conversationId: normalized.interactionId,
        callSid: normalized.requestId,
        fromPhone: normalized.fromPhone,
        toPhone: normalized.toPhone,
        leadName: normalized.spokenName || 'AI Caller',
        leadNameEnglish: normalized.spokenName || 'AI Caller',
        status: normalized.callStatus,
        outcome: normalized.outcome,
        sentiment: normalized.sentiment,
        durationSecs: normalized.durationSecs,
        transcriptSummary: normalized.summary || null,
        recordingUrl: normalized.recordingUrl,
        transcript: normalized.transcript,
        transcriptionStatus: normalized.transcript ? 'completed' : 'pending',
        startedAt: normalized.startedAt,
      })
      .$returningId();
    callId = insertedCall!.id;
  }

  let bulkAttemptId: number | null = matchedAttempt?.id ?? null;
  if (matchedAttempt) {
    await db
      .update(bulkAttempts)
      .set({
        interactionId: normalized.interactionId ?? matchedAttempt.interactionId,
        endedAt: new Date(),
        durationSec: normalized.durationSecs,
        callStatus: normalized.callStatus,
        outcome: normalized.outcome,
        summary: normalized.summary || matchedAttempt.summary,
        sentiment: normalized.sentiment,
        recordingUrl: normalized.recordingUrl ?? matchedAttempt.recordingUrl,
        transcript: normalized.transcript ?? matchedAttempt.transcript,
        rawJson: params.payload,
      })
      .where(
        and(eq(bulkAttempts.id, matchedAttempt.id), eq(bulkAttempts.organizationId, organizationId)),
      );
  } else if (matchedCampaignId && matchedContactRowId) {
    const [insAttempt] = await db
      .insert(bulkAttempts)
      .values({
        organizationId,
        contactRowId: matchedContactRowId,
        campaignId: matchedCampaignId,
        attemptNo: 1,
        requestId: normalized.requestId,
        interactionId: normalized.interactionId,
        startedAt: normalized.startedAt,
        endedAt: new Date(),
        durationSec: normalized.durationSecs,
        callStatus: normalized.callStatus,
        outcome: normalized.outcome,
        summary: normalized.summary || null,
        sentiment: normalized.sentiment,
        recordingUrl: normalized.recordingUrl,
        transcript: normalized.transcript,
        rawJson: params.payload,
      })
      .$returningId();
    bulkAttemptId = insAttempt!.id;
  }

  if (matchedContactRowId) {
    const nextBulkStatus =
      normalized.outcome === 'booked'
        ? 'booked'
        : normalized.outcome === 'do_not_call'
          ? 'do_not_call'
          : normalized.outcome === 'not_interested'
            ? 'not_interested'
            : normalized.callStatus === 'no_answer' ||
                normalized.callStatus === 'busy' ||
                normalized.callStatus === 'failed'
              ? normalized.callStatus
              : 'not_booked';

    await db
      .update(bulkContacts)
      .set({
        status: nextBulkStatus,
        lastSummary: normalized.summary || null,
        lastSentiment: normalized.sentiment,
        recordingUrl: normalized.recordingUrl ?? undefined,
        transcript: normalized.transcript ?? undefined,
        bookedDatetimeText: normalized.outcome === 'booked' ? normalized.confirmedSlot || null : null,
      })
      .where(
        and(
          eq(bulkContacts.id, matchedContactRowId),
          eq(bulkContacts.organizationId, organizationId),
        ),
      );
  }

  if (normalized.outcome === 'do_not_call') {
    const targetPhone = normalizePhoneE164(normalized.toPhone ?? normalized.fromPhone);
    if (matchedCall?.contactId) {
      await db
        .update(contacts)
        .set({ doNotCall: true })
        .where(
          and(
            eq(contacts.id, matchedCall.contactId),
            eq(contacts.organizationId, organizationId),
          ),
        );
    }
    if (targetPhone) {
      await ensureConsentRecord(db, organizationId, {
        phoneE164: targetPhone,
        voiceOptIn: false,
        source: 'sarvam_webhook_dnd',
      });
    }
  }

  const voiceSecondsDelta = Math.max(0, normalized.durationSecs - prevDuration);
  if (voiceSecondsDelta > 0) {
    await db.insert(usageLedger).values({
      organizationId,
      userId: matchedCall?.userId ?? null,
      channel: 'voice',
      provider: 'sarvam',
      model: 'samvaad-voice',
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      voiceSeconds: voiceSecondsDelta,
      estimatedCostUsd: ((voiceSecondsDelta / 60) * 0.03).toFixed(6),
      metadata: {
        callId,
        bulkAttemptId,
        interactionId: normalized.interactionId,
      },
    });
  }

  return {
    ok: true,
    organizationId,
    callId,
    bulkAttemptId,
    voiceSecondsLogged: voiceSecondsDelta,
  };
}
