import crypto from 'node:crypto';

const DEFAULT_GRAPH_VERSION = 'v25.0';

/** Explicit credentials required for WhatsApp Cloud API requests. */
export interface WhatsAppCredentials {
  phoneNumberId: string;
  accessToken: string;
  graphVersion?: string;
}

/** Input for sending a free-form WhatsApp text message within the 24-hour window. */
export interface SendWhatsAppTextInput extends WhatsAppCredentials {
  to: string;
  text: string;
  previewUrl?: boolean;
}

/** Template parameter object accepted by Meta WhatsApp Cloud API. */
export interface WhatsAppTemplateParameter {
  type: 'text' | 'currency' | 'date_time' | 'image' | 'document' | 'video';
  text?: string;
  parameter_name?: string;
}

/** Template component block (header, body, or button) for Meta WhatsApp Cloud API. */
export interface WhatsAppTemplateComponent {
  type: 'header' | 'body' | 'button';
  sub_type?: 'url' | 'quick_reply';
  index?: string;
  parameters: WhatsAppTemplateParameter[];
}

/** Input for sending an approved WhatsApp template message. */
export interface SendWhatsAppTemplateInput extends WhatsAppCredentials {
  to: string;
  templateName: string;
  languageCode?: string;
  components?: WhatsAppTemplateComponent[];
  bodyParams?: string[];
}

/** Result returned by WhatsApp Cloud API send operations. */
export type WhatsAppSendResult =
  | {
      ok: true;
      messageId: string | null;
      raw: Record<string, unknown>;
    }
  | {
      ok: false;
      status?: number;
      errorCode?: string | null;
      error: string;
      raw?: Record<string, unknown>;
    };

interface MetaGraphErrorPayload {
  messages?: Array<{ id?: string }>;
  error?: {
    message?: string;
    code?: number | string;
    error_user_msg?: string;
    error_data?: { details?: string };
  };
}

/**
 * Verifies a Meta / WhatsApp webhook `X-Hub-Signature-256` HMAC-SHA256 header
 * against the exact raw request body using constant-time comparison.
 */
export function verifyMetaHmacSignature(
  rawBody: Buffer | string,
  signatureHeader: string | undefined | null,
  appSecret: string | undefined | null,
): boolean {
  if (!appSecret || !signatureHeader) {
    return false;
  }

  const trimmedHeader = signatureHeader.trim();
  if (!trimmedHeader.startsWith('sha256=')) {
    return false;
  }

  const hexSignature = trimmedHeader.slice(7).trim();
  if (!/^[0-9a-fA-F]{64}$/.test(hexSignature)) {
    return false;
  }

  const expectedDigest = crypto.createHmac('sha256', appSecret).update(rawBody).digest();
  const providedDigest = Buffer.from(hexSignature, 'hex');

  if (expectedDigest.length !== providedDigest.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedDigest, providedDigest);
}

/**
 * Normalizes a destination phone number to numeric digits for Meta WhatsApp Cloud API
 * (defaulting 10-digit Indian mobile numbers to country code 91).
 */
export function normalizeWhatsAppPhone(phone: string): string {
  let digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0') && digits.length === 11) {
    digits = digits.slice(1);
  }
  if (digits.length === 10 && /^[6-9]/.test(digits)) {
    digits = `91${digits}`;
  }
  return digits;
}

async function postWhatsAppMessage(
  credentials: WhatsAppCredentials,
  payload: Record<string, unknown>,
  fetchImpl: typeof fetch,
): Promise<WhatsAppSendResult> {
  const phoneNumberId = credentials.phoneNumberId.trim();
  const accessToken = credentials.accessToken.trim();
  if (!phoneNumberId || !accessToken) {
    return {
      ok: false,
      error: 'WhatsApp phoneNumberId and accessToken are required',
    };
  }

  const graphVersion = credentials.graphVersion?.trim() || DEFAULT_GRAPH_VERSION;
  const url = `https://graph.facebook.com/${encodeURIComponent(graphVersion)}/${encodeURIComponent(phoneNumberId)}/messages`;

  try {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    const raw = (await response.json().catch(() => ({}))) as MetaGraphErrorPayload;
    if (!response.ok || raw.error) {
      const errorCode = raw.error?.code != null ? String(raw.error.code) : null;
      const errorMsg =
        raw.error?.error_data?.details ||
        raw.error?.error_user_msg ||
        raw.error?.message ||
        `WhatsApp API request failed (${response.status})`;
      return {
        ok: false,
        status: response.status,
        errorCode,
        error: errorMsg,
        raw: raw as Record<string, unknown>,
      };
    }

    const messageId = raw.messages?.[0]?.id ?? null;
    return {
      ok: true,
      messageId,
      raw: raw as Record<string, unknown>,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Network error calling WhatsApp Cloud API',
    };
  }
}

/** Sends a plain-text WhatsApp message via Meta Graph API using explicit credentials. */
export async function sendWhatsAppText(
  input: SendWhatsAppTextInput,
  fetchImpl: typeof fetch = fetch,
): Promise<WhatsAppSendResult> {
  const to = normalizeWhatsAppPhone(input.to);
  if (!to || to.length < 7) {
    return { ok: false, error: 'Valid destination phone number is required' };
  }
  const body = input.text.trim();
  if (!body) {
    return { ok: false, error: 'Message text is required' };
  }

  return postWhatsAppMessage(
    input,
    {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'text',
      text: {
        preview_url: Boolean(input.previewUrl),
        body,
      },
    },
    fetchImpl,
  );
}

/** Sends an approved WhatsApp template message via Meta Graph API using explicit credentials. */
export async function sendWhatsAppTemplate(
  input: SendWhatsAppTemplateInput,
  fetchImpl: typeof fetch = fetch,
): Promise<WhatsAppSendResult> {
  const to = normalizeWhatsAppPhone(input.to);
  if (!to || to.length < 7) {
    return { ok: false, error: 'Valid destination phone number is required' };
  }
  const templateName = input.templateName.trim();
  if (!templateName) {
    return { ok: false, error: 'Template name is required' };
  }

  const components: WhatsAppTemplateComponent[] = input.components ? [...input.components] : [];
  if (components.length === 0 && input.bodyParams && input.bodyParams.length > 0) {
    components.push({
      type: 'body',
      parameters: input.bodyParams.map((param) => ({
        type: 'text',
        text: String(param).replace(/[\r\n\t]+/g, ' ').trim(),
      })),
    });
  }

  return postWhatsAppMessage(
    input,
    {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'template',
      template: {
        name: templateName,
        language: { code: input.languageCode?.trim() || 'en_US' },
        ...(components.length > 0 ? { components } : {}),
      },
    },
    fetchImpl,
  );
}
