import crypto from 'node:crypto';
import { normalizePhone, normalizePhoneE164 } from '@aura/shared';

export const SUPPORTED_VOICE_PROVIDERS = ['sarvam'] as const;
export type VoiceProviderName = (typeof SUPPORTED_VOICE_PROVIDERS)[number];

/** Explicit Sarvam Samvaad tenant credentials (never hardcoded). */
export interface SarvamCredentials {
  apiKey: string;
  orgId: string;
  workspaceId: string;
  appId: string;
  appVersion?: number;
  connectionId: string;
  agentPhoneNumber: string;
  webhookUrl?: string;
}

/** Input parameters for launching an outbound Sarvam AI voice call. */
export interface LaunchSarvamCallInput {
  credentials: SarvamCredentials;
  phoneE164: string;
  vars?: Record<string, string>;
  metadata?: Record<string, unknown>;
  initialBotMessage?: string;
  fetchImpl?: typeof fetch;
}

/** Result returned by {@link launchSarvamCall}. */
export type LaunchSarvamCallResult =
  | {
      ok: true;
      requestId: string | null;
      raw: Record<string, unknown>;
    }
  | {
      ok: false;
      status?: number;
      error: string;
    };

/** Normalized Sarvam webhook event payload across single outbound, inbound, and bulk calls. */
export interface NormalizedSarvamOutcome {
  interactionId: string | null;
  requestId: string | null;
  campaignId: string | null;
  userIdentifier: string | null;
  direction: 'inbound' | 'outbound';
  fromPhone: string | null;
  toPhone: string | null;
  durationSecs: number;
  callStatus: string;
  outcome: string;
  summary: string;
  confirmedSlot: string;
  sentiment: string;
  spokenName: string;
  transcript: unknown[] | null;
  recordingUrl: string | null;
  metadata: Record<string, unknown>;
  startedAt: Date;
}

const PLACEHOLDER_RE = /^(none|null|undefined|nil|n\/a|na|no|false)$/i;
const BAD_SPOKEN_NAME_RE =
  /^(none|null|undefined|nil|n\/a|na|no|false|unknown|customer|patient|caller|manan|misha|ria|riya|vishw|aditya|aura|skinnonest)$/i;

/** Sanitizes an API key by trimming whitespace and optional wrapping quotes. */
export function sanitizeSarvamApiKey(raw: string | null | undefined): string {
  let value = String(raw ?? '').trim();
  if (value.length >= 2) {
    const quote = value[0];
    if ((quote === '"' || quote === "'") && value[value.length - 1] === quote) {
      value = value.slice(1, -1).trim();
    }
  }
  return value;
}

function cleanDisplayName(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .replace(/\s+/g, ' ')
    .replace(/["'\u2018\u2019\u201C\u201D]/g, '')
    .trim();
}

/** Builds clean Sarvam agent variables for outbound calls. */
export function buildSarvamAgentVars(input: {
  name?: string | null;
  phone?: string | null;
  email?: string | null;
  city?: string | null;
}): Record<string, string> {
  const vars: Record<string, string> = {};
  const cleanName = cleanDisplayName(input.name);
  if (cleanName && !PLACEHOLDER_RE.test(cleanName)) {
    vars.userName = cleanName;
  }

  const phoneObj = normalizePhone(input.phone);
  if (phoneObj) {
    vars.userPhone = phoneObj.local;
  }

  const email = String(input.email ?? '')
    .trim()
    .toLowerCase();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    vars.userEmail = email;
  }

  const city = cleanDisplayName(input.city);
  if (city && !PLACEHOLDER_RE.test(city)) {
    vars.userCity = city;
  }

  return vars;
}

function extractErrorMessage(data: Record<string, unknown> | null, status: number): string {
  if (!data) return `HTTP ${status}`;
  const errObj =
    typeof data.error === 'object' && data.error !== null
      ? (data.error as Record<string, unknown>)
      : null;
  if (errObj && typeof errObj.message === 'string') {
    return errObj.message;
  }
  if (typeof data.error === 'string') return data.error;
  if (typeof data.message === 'string') return data.message;
  if (typeof data.detail === 'string') return data.detail;
  return `HTTP ${status}`;
}

/**
 * Launches a single outbound AI voice call via Sarvam Samvaad Outbounds API.
 */
export async function launchSarvamCall(
  input: LaunchSarvamCallInput,
): Promise<LaunchSarvamCallResult> {
  const apiKey = sanitizeSarvamApiKey(input.credentials.apiKey);
  const { orgId, workspaceId, appId, connectionId, agentPhoneNumber, webhookUrl, appVersion } =
    input.credentials;

  if (!apiKey || !orgId || !workspaceId || !appId || !connectionId || !agentPhoneNumber) {
    return { ok: false, error: 'Sarvam credentials are incomplete' };
  }

  const phoneE164 = normalizePhoneE164(input.phoneE164);
  if (!phoneE164) {
    return { ok: false, error: `Invalid destination phone number: ${input.phoneE164}` };
  }

  const appConfig: Record<string, unknown> = {
    app_id: appId,
    connection_config: {
      connection_id: connectionId,
      agent_phone_number: agentPhoneNumber,
    },
    agent_variables: input.vars ?? {},
  };
  if (appVersion !== undefined) {
    appConfig.app_version = appVersion;
  }
  if (input.initialBotMessage) {
    appConfig.app_overrides = { initial_bot_message: input.initialBotMessage };
  }

  const body: Record<string, unknown> = {
    app_config: appConfig,
    user_config: { user_phone_number: phoneE164 },
  };
  if (webhookUrl) {
    body.webhook_config = {
      url: webhookUrl,
      metadata: input.metadata ?? {},
    };
  }

  const url = `https://apps.sarvam.ai/api/outbounds/v1/orgs/${encodeURIComponent(orgId)}/workspaces/${encodeURIComponent(workspaceId)}/outbounds`;
  const fetchFn = input.fetchImpl ?? fetch;

  try {
    const response = await fetchFn(url, {
      method: 'POST',
      headers: {
        'X-API-Key': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });

    const raw = ((await response.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        error: extractErrorMessage(raw, response.status),
      };
    }

    const requestId =
      (typeof raw.attempt_id === 'string' && raw.attempt_id) ||
      (typeof raw.outbound_id === 'string' && raw.outbound_id) ||
      (typeof raw.request_id === 'string' && raw.request_id) ||
      (typeof raw.id === 'string' && raw.id) ||
      (typeof raw.call_id === 'string' && raw.call_id) ||
      null;

    return { ok: true, requestId, raw };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Sarvam call request failed',
    };
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '';
}

function extractValidSlot(fv: Record<string, unknown>): string {
  const direct = [
    fv.confirmed_slot,
    fv.booking_slot,
    fv.appointment_slot,
    fv.confirmed_time,
  ]
    .map((v) => asString(v).trim())
    .find(Boolean);

  let raw = direct ?? '';
  if (!raw) {
    const key = Object.keys(fv).find(
      (k) =>
        /(confirmed_slot|booking_slot|confirmed_time|appointment_time)/i.test(k) &&
        !/(duration|reminder|channel|intent|reason|notes|preparation|modes|fee|existing|minutes|selected)/i.test(
          k,
        ) &&
        asString(fv[k]).trim().length > 0,
    );
    if (key) raw = asString(fv[key]).trim();
  }

  if (!raw || PLACEHOLDER_RE.test(raw) || /^\d+$/.test(raw)) {
    return '';
  }
  return raw;
}

function extractSpokenName(fv: Record<string, unknown>): string {
  const raw =
    [fv.confirmed_name, fv.user_name, fv.customer_name, fv.caller_name, fv.patient_name]
      .map((v) => asString(v).trim())
      .find((v) => v.length > 0 && !BAD_SPOKEN_NAME_RE.test(v)) ?? '';
  if (!raw) return '';

  const words = raw
    .split(/\s+/)
    .filter((w) => /^[\p{Script=Latin}\p{Script=Devanagari}\p{Script=Gujarati}\p{M}]+$/u.test(w));
  if (words.length === 0 || words.length > 3) return '';
  return words.join(' ');
}

/**
 * Normalizes a Sarvam webhook payload (direct outbound, inbound, or campaign attempt)
 * into a consistent call outcome, status, transcript, and metadata structure.
 */
export function normalizeSarvamWebhookPayload(
  rawPayload: Record<string, unknown>,
): NormalizedSarvamOutcome {
  const interactionId = asString(rawPayload.interaction_id).trim() || null;
  const attemptId = asString(rawPayload.attempt_id).trim() || null;
  const requestId = attemptId ?? interactionId;
  const campaignId = asString(rawPayload.campaign_id).trim() || null;
  const userIdentifier = asString(rawPayload.user_identifier).trim() || null;

  const connectivityStatus = asString(rawPayload.connectivity_status).toLowerCase();
  const completionStatus = asString(rawPayload.completion_status).toLowerCase();
  const rawStatus = asString(rawPayload.status).toLowerCase();
  const connected = connectivityStatus === 'connected' || Boolean(interactionId);
  const status =
    rawStatus || (connected ? 'completed' : connectivityStatus || completionStatus || 'failed');

  const finalAgentVars = {
    ...asRecord(rawPayload.output_agent_variables),
    ...asRecord(rawPayload.final_agent_variables),
  };

  const disposition = asString(finalAgentVars.call_disposition).toLowerCase().trim();
  const slotValue = extractValidSlot(finalAgentVars);
  const spokenName = extractSpokenName(finalAgentVars);

  let callStatus: string;
  let outcome: string;

  if (
    status === 'no_answer' ||
    status === 'noanswer' ||
    status === 'no-answer' ||
    status === 'busy' ||
    status === 'failed' ||
    status === 'canceled' ||
    status === 'cancelled'
  ) {
    callStatus =
      status === 'noanswer' || status === 'no-answer'
        ? 'no_answer'
        : status === 'canceled'
          ? 'cancelled'
          : status;
    outcome = callStatus;
  } else {
    callStatus = 'completed';
    const negative =
      /(^|_)(not|no|never|declin|reject|cancel|wrong)/.test(disposition) ||
      /not.?book|no.?book/.test(disposition);

    if (
      asString(finalAgentVars.do_not_call).trim().toLowerCase() === 'yes' ||
      disposition === 'do_not_call'
    ) {
      outcome = 'do_not_call';
    } else if (/not.?interest/.test(disposition) || disposition === 'wrong_person') {
      outcome = 'not_interested';
    } else if (disposition === 'callback_requested') {
      outcome = 'callback_requested';
    } else if (!negative && (disposition === 'booked' || Boolean(slotValue))) {
      outcome = 'booked';
    } else {
      outcome = 'not_booked';
    }
  }

  const transcript = Array.isArray(rawPayload.interaction_transcript)
    ? (rawPayload.interaction_transcript as unknown[])
    : Array.isArray(rawPayload.transcript)
      ? (rawPayload.transcript as unknown[])
      : null;

  let summary = asString(finalAgentVars.call_summary || finalAgentVars.summary).trim();
  if (!summary && transcript && transcript.length > 0) {
    summary = transcript
      .slice(-3)
      .map((entry) => {
        const turn = asRecord(entry);
        const role = asString(turn.role || turn.speaker || 'speaker');
        const text = asString(turn.en_text || turn.text || turn.content);
        return text ? `${role}: ${text}` : '';
      })
      .filter(Boolean)
      .join(' | ');
  }

  const sentiment =
    asString(finalAgentVars.sentiment || finalAgentVars.call_sentiment).trim() || 'Neutral';
  const confirmedSlot = outcome === 'booked' ? slotValue : '';

  const rawDirection = asString(rawPayload.channel_direction || rawPayload.direction).toLowerCase();
  const direction: 'inbound' | 'outbound' = rawDirection === 'inbound' ? 'inbound' : 'outbound';

  const userConfig = asRecord(rawPayload.user_config);
  const customerPhoneRaw =
    direction === 'inbound'
      ? asString(
          rawPayload.caller_number || rawPayload.user_phone_number || rawPayload.from_number,
        )
      : asString(
          rawPayload.user_phone_number || userConfig.user_phone_number || rawPayload.phone_number,
        );
  const customerPhone = normalizePhoneE164(customerPhoneRaw) ?? (customerPhoneRaw.trim() || null);
  const botPhoneRaw = asString(rawPayload.bot_contact_identifier).trim();
  const botPhone = normalizePhoneE164(botPhoneRaw) ?? (botPhoneRaw || null);

  const fromPhone = direction === 'inbound' ? customerPhone : botPhone;
  const toPhone = direction === 'inbound' ? botPhone : customerPhone;

  const durationNum = Number(rawPayload.duration ?? rawPayload.duration_in_seconds ?? 0);
  const durationSecs =
    Number.isFinite(durationNum) && durationNum > 0 ? Math.round(durationNum) : 0;

  const webhookConfig = asRecord(rawPayload.webhook_config);
  const metadata = {
    ...asRecord(webhookConfig.metadata),
    ...asRecord(rawPayload.metadata),
  };

  const startedRaw = asString(rawPayload.start_datetime || rawPayload.executed_at).trim();
  const parsedDate = startedRaw ? new Date(startedRaw) : new Date();
  const startedAt = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;

  const recordingUrl = asString(rawPayload.recording_url).trim() || null;

  return {
    interactionId,
    requestId,
    campaignId,
    userIdentifier,
    direction,
    fromPhone,
    toPhone,
    durationSecs,
    callStatus,
    outcome,
    summary,
    confirmedSlot,
    sentiment,
    spokenName,
    transcript,
    recordingUrl,
    metadata,
    startedAt,
  };
}

/**
 * Extracts validated Sarvam Samvaad credentials from decrypted tenant JSON config
 * with optional fallback to `process.env.SARVAM_*`. Returns `null` if incomplete.
 */
export function extractSarvamCredentials(
  config: Record<string, unknown> | null | undefined,
  env: NodeJS.ProcessEnv = process.env,
): SarvamCredentials | null {
  const c = config ?? {};
  const apiKey = asString(c.apiKey ?? c.api_key ?? env.SARVAM_API_KEY).trim();
  const orgId = asString(c.orgId ?? c.org_id ?? env.SARVAM_ORG_ID).trim();
  const workspaceId = asString(c.workspaceId ?? c.workspace_id ?? env.SARVAM_WORKSPACE_ID).trim();
  const appId = asString(c.appId ?? c.app_id ?? env.SARVAM_APP_ID ?? env.SARVAM_RIA_APP_ID).trim();
  const connectionId = asString(
    c.connectionId ?? c.connection_id ?? env.SARVAM_CONNECTION_ID,
  ).trim();
  const agentPhoneNumber = asString(
    c.agentPhoneNumber ??
      c.agent_phone_number ??
      c.phoneNumber ??
      env.SARVAM_AGENT_PHONE_NUMBER,
  ).trim();
  const webhookUrl =
    asString(c.webhookUrl ?? c.webhook_url ?? env.SARVAM_WEBHOOK_URL).trim() || undefined;
  const rawVersion = Number(c.appVersion ?? c.app_version ?? env.SARVAM_APP_VERSION);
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

/** Verifies an inbound Sarvam webhook secret using constant-time string comparison. */
export function verifySarvamWebhookSecret(
  expectedSecret: string | null | undefined,
  providedSecret: string | null | undefined,
): boolean {
  const expected = String(expectedSecret ?? '').trim();
  const provided = String(providedSecret ?? '').trim();
  if (!expected || !provided) return false;
  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(provided, 'utf8');
  if (expectedBuf.length !== providedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}
