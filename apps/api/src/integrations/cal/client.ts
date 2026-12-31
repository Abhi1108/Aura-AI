import type { CalBookingInput } from './metadata';

const CAL_API_BASE_URL = 'https://api.cal.com/v2';
const CAL_API_VERSION = '2024-08-13';

/** Default Cal.com event type IDs for clinic consultation and partnership tracks. */
export const CAL_EVENT_TYPES = {
  ria: 7316960,
  misha: 8029367,
} as const;

/** Cal.com v2 attendee summary. */
export interface CalAttendee {
  name?: string;
  email?: string;
  phoneNumber?: string;
  timeZone?: string;
  language?: string;
}

/** Cal.com v2 booking response record. */
export interface CalBookingRecord extends CalBookingInput {
  id: number | string;
  uid: string;
  status?: string;
  start?: string;
  startTime?: string;
  end?: string;
  endTime?: string;
  duration?: number;
  attendees?: CalAttendee[];
}

/** Generic Cal.com API result wrapper. */
export type CalApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; status?: number; error: string };

/** Parameters for creating a booking via Cal.com v2 API. */
export interface CreateCalBookingInput {
  apiKey: string;
  category?: 'ria' | 'misha' | string;
  eventTypeId?: number;
  patientName: string;
  email?: string | null;
  phone?: string | null;
  startsAt: string | Date;
  treatment?: string | null;
  branch?: string | null;
  notes?: string | null;
  timeZone?: string;
}

/** Result returned by createCalBooking including normalized attendee contact details. */
export type CreateCalBookingResult =
  | {
      ok: true;
      data: CalBookingRecord;
      isSkinnonest: boolean;
      attendeeEmail: string;
      phoneNumber: string | null;
    }
  | {
      ok: false;
      status?: number;
      error: string;
    };

/** Optional filter parameters for fetching Cal.com v2 bookings. */
export interface FetchCalBookingsParams {
  status?: string;
  afterStart?: string;
  beforeEnd?: string;
  take?: number;
  skip?: number;
}

interface CalApiEnvelope<T> {
  data?: T;
  error?: { message?: string };
  message?: string;
}

/** Normalizes a raw phone number into E.164 format (defaulting 10-digit numbers to +91). */
export function formatE164Phone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return null;
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return `+${digits}`;
  return `+${digits}`;
}

function extractCalErrorMessage(body: unknown, fallback: string): string {
  if (typeof body === 'object' && body !== null) {
    const envelope = body as CalApiEnvelope<unknown>;
    if (envelope.error?.message) return envelope.error.message;
    if (envelope.message) return envelope.message;
  }
  return fallback;
}

function buildCalHeaders(apiKey: string, withJsonContentType = false): Record<string, string> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    'cal-api-version': CAL_API_VERSION,
  };
  if (withJsonContentType) {
    headers['Content-Type'] = 'application/json';
  }
  return headers;
}

async function parseJsonSafe(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    return {};
  }
}

/** Fetches bookings from Cal.com v2 API using an explicit tenant API key. */
export async function fetchCalBookings(
  apiKey: string,
  params: FetchCalBookingsParams = {},
  fetchImpl: typeof fetch = fetch,
): Promise<CalApiResult<CalBookingRecord[]>> {
  if (!apiKey.trim()) {
    return { ok: false, error: 'Cal.com API key is required' };
  }

  const query = new URLSearchParams();
  if (params.status) query.set('status', params.status);
  if (params.afterStart) query.set('afterStart', params.afterStart);
  if (params.beforeEnd) query.set('beforeEnd', params.beforeEnd);
  if (params.take !== undefined) query.set('take', String(params.take));
  if (params.skip !== undefined) query.set('skip', String(params.skip));

  const qs = query.toString();
  const url = `${CAL_API_BASE_URL}/bookings${qs ? `?${qs}` : ''}`;

  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      headers: buildCalHeaders(apiKey),
    });

    const body = await parseJsonSafe(res);
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: extractCalErrorMessage(body, `Cal.com fetch failed (${res.status})`),
      };
    }

    const envelope = body as CalApiEnvelope<CalBookingRecord[]>;
    return { ok: true, data: Array.isArray(envelope.data) ? envelope.data : [] };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Network error calling Cal.com',
    };
  }
}

/** Resolves a Cal.com alphanumeric booking UID from an appointment record or Cal.com API lookup. */
export async function resolveCalBookingUid(
  row: {
    calUid?: string | null;
    externalUri?: string | null;
    bookingMetadata?: Record<string, unknown> | null;
  } | null | undefined,
  apiKey?: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string | null> {
  if (!row) return null;
  if (row.calUid && row.calUid.trim()) {
    return row.calUid.trim();
  }

  const metaUid = row.bookingMetadata?.cal_uid;
  if (typeof metaUid === 'string' && metaUid.trim()) {
    return metaUid.trim();
  }

  const rawUri = String(row.externalUri ?? '').trim();
  if (!rawUri) return null;

  const stripped = rawUri.replace(/^cal_/, '');
  if (stripped.length >= 10 && /[a-zA-Z]/.test(stripped)) {
    return stripped;
  }

  if (apiKey && apiKey.trim()) {
    const listRes = await fetchCalBookings(apiKey, {}, fetchImpl);
    if (listRes.ok) {
      const found = listRes.data.find(
        (b) => String(b.id) === stripped || String(b.uid) === stripped,
      );
      if (found?.uid) {
        return found.uid;
      }
    }
  }

  return stripped;
}

/** Creates a new booking in Cal.com v2 API with normalized attendee and metadata fields. */
export async function createCalBooking(
  input: CreateCalBookingInput,
  fetchImpl: typeof fetch = fetch,
): Promise<CreateCalBookingResult> {
  if (!input.apiKey.trim()) {
    return { ok: false, error: 'Cal.com API key is required' };
  }

  const startDate = input.startsAt instanceof Date ? input.startsAt : new Date(input.startsAt);
  if (Number.isNaN(startDate.getTime())) {
    return { ok: false, error: 'Invalid booking start date' };
  }

  const isSkinnonest =
    input.category === 'misha' ||
    /skinnonest|makeup\s*artist|vishw/i.test(`${input.treatment ?? ''} ${input.notes ?? ''}`);

  const eventTypeId =
    input.eventTypeId ?? (isSkinnonest ? CAL_EVENT_TYPES.misha : CAL_EVENT_TYPES.ria);

  const phoneNumber = formatE164Phone(input.phone);
  const digits = String(input.phone ?? '').replace(/\D/g, '');
  const trimmedEmail = input.email?.trim() ?? '';
  const cleanEmail =
    trimmedEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail) ? trimmedEmail : null;

  const attendeeEmail =
    cleanEmail ??
    (digits.length >= 10
      ? `${digits.length === 10 ? `91${digits}` : digits}@sms.cal.com`
      : `booking.${Date.now()}@aura.clinic`);

  const provider = isSkinnonest ? 'Vishw' : 'Dr. Aditya Shah';
  const concern =
    input.treatment?.trim() ||
    (isSkinnonest ? 'Skinnonest Makeup Artist Partnership' : 'Clinical Consultation');
  const resolvedBranch =
    input.branch?.trim() || (isSkinnonest ? 'Online (Google Meet)' : 'Alkapuri Main Clinic');

  const payload = {
    eventTypeId,
    start: startDate.toISOString(),
    attendee: {
      name: input.patientName.trim() || 'Patient',
      email: attendeeEmail,
      timeZone: input.timeZone ?? 'Asia/Kolkata',
      language: 'en',
      ...(phoneNumber ? { phoneNumber } : {}),
    },
    metadata: {
      channel: 'manual_aura_dashboard',
      branch: resolvedBranch,
      provider,
      concern,
      event_slug: isSkinnonest ? 'skinnonest' : '30min',
      agent_type: isSkinnonest ? 'makeup_artist' : 'clinic_consultation',
      ...(input.notes ? { notes: input.notes.slice(0, 500) } : {}),
    },
  };

  try {
    const res = await fetchImpl(`${CAL_API_BASE_URL}/bookings`, {
      method: 'POST',
      headers: buildCalHeaders(input.apiKey, true),
      body: JSON.stringify(payload),
    });

    const body = await parseJsonSafe(res);
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: extractCalErrorMessage(body, `Cal.com booking failed (${res.status})`),
      };
    }

    const envelope = body as CalApiEnvelope<CalBookingRecord>;
    if (!envelope.data) {
      return { ok: false, error: 'Cal.com response missing booking data' };
    }

    return {
      ok: true,
      data: envelope.data,
      isSkinnonest,
      attendeeEmail,
      phoneNumber,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Network error creating Cal.com booking',
    };
  }
}

/** Reschedules an existing Cal.com v2 booking to a new start timestamp. */
export async function rescheduleCalBooking(
  apiKey: string,
  uid: string,
  newStartIso: string | Date,
  fetchImpl: typeof fetch = fetch,
): Promise<CalApiResult<CalBookingRecord>> {
  if (!apiKey.trim()) {
    return { ok: false, error: 'Cal.com API key is required' };
  }
  if (!uid.trim()) {
    return { ok: false, error: 'Cal.com booking UID is required' };
  }

  const startDate = newStartIso instanceof Date ? newStartIso : new Date(newStartIso);
  if (Number.isNaN(startDate.getTime())) {
    return { ok: false, error: 'Invalid reschedule start date' };
  }

  try {
    const res = await fetchImpl(
      `${CAL_API_BASE_URL}/bookings/${encodeURIComponent(uid.trim())}/reschedule`,
      {
        method: 'POST',
        headers: buildCalHeaders(apiKey, true),
        body: JSON.stringify({ start: startDate.toISOString() }),
      },
    );

    const body = await parseJsonSafe(res);
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: extractCalErrorMessage(body, `Cal.com reschedule failed (${res.status})`),
      };
    }

    const envelope = body as CalApiEnvelope<CalBookingRecord>;
    return { ok: true, data: envelope.data as CalBookingRecord };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Network error rescheduling Cal.com booking',
    };
  }
}

/** Cancels an existing Cal.com v2 booking with an optional cancellation reason. */
export async function cancelCalBooking(
  apiKey: string,
  uid: string,
  reason = 'Cancelled by clinic admin',
  fetchImpl: typeof fetch = fetch,
): Promise<CalApiResult<CalBookingRecord>> {
  if (!apiKey.trim()) {
    return { ok: false, error: 'Cal.com API key is required' };
  }
  if (!uid.trim()) {
    return { ok: false, error: 'Cal.com booking UID is required' };
  }

  try {
    const res = await fetchImpl(
      `${CAL_API_BASE_URL}/bookings/${encodeURIComponent(uid.trim())}/cancel`,
      {
        method: 'POST',
        headers: buildCalHeaders(apiKey, true),
        body: JSON.stringify({ cancellationReason: reason }),
      },
    );

    const body = await parseJsonSafe(res);
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: extractCalErrorMessage(body, `Cal.com cancel failed (${res.status})`),
      };
    }

    const envelope = body as CalApiEnvelope<CalBookingRecord>;
    return { ok: true, data: envelope.data as CalBookingRecord };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Network error cancelling Cal.com booking',
    };
  }
}
