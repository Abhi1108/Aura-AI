/**
 * Single source of truth for turning a Cal.com booking (or stored appointment row)
 * into canonical clinic metadata fields.
 *
 * Rules:
 * - branch: metadata.branch -> "Branch: X" in notes -> null (never location/address).
 * - provider / concern: metadata first, then "With:" / "Service:" in notes.
 * - source: metadata.channel === 'ai_voice_agent' -> "AI Call"
 *   (booking_type proposal_call -> "AI Call · Proposal"), else "Online Booking" / "Manual".
 */

/** Canonical lowercase branch codes recognized across clinic bookings. */
export const VALID_BRANCHES = ['alkapuri', 'waghodia', 'manjalpur', 'vasna'] as const;

export type ValidBranchCode = (typeof VALID_BRANCHES)[number];
export type CanonicalBranchName = 'Alkapuri' | 'Waghodia' | 'Manjalpur' | 'Vasna' | '';

/** Flexible input shape supporting Cal.com v2 payloads and stored appointment rows. */
export interface CalBookingInput {
  eventType?: { slug?: string | null } | null;
  eventTypeId?: number | null;
  title?: string | null;
  event_name?: string | null;
  metadata?: Record<string, unknown> | string | null;
  bookingMetadata?: Record<string, unknown> | string | null;
  bookingFieldsResponses?: Record<string, unknown> | null;
  notes?: string | null;
  description?: string | null;
  source?: string | null;
  booking_created_at?: string | Date | null;
  bookingCreatedAt?: string | Date | null;
  createdAt?: string | Date | null;
  created_at?: string | Date | null;
  created?: string | Date | null;
}

/** Canonical clinic fields extracted from a Cal.com booking or stored appointment. */
export interface ResolvedBookingFields {
  metadata: Record<string, unknown>;
  branch: string | null;
  provider: string | null;
  concern: string | null;
  source: string;
  interactionId: string | null;
  bookingCreatedAt: Date | null;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseJsonRecord(raw: unknown): Record<string, unknown> | null {
  if (isPlainRecord(raw)) {
    return { ...raw };
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (isPlainRecord(parsed)) {
        return { ...parsed };
      }
    } catch {
      return null;
    }
  }
  return null;
}

function firstNonEmptyString(values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) {
      return value.trim();
    }
    if (typeof value === 'number' && Number.isFinite(value)) {
      return String(value);
    }
  }
  return null;
}

/** Normalizes any branch label variant into a canonical branch display name or empty string. */
export function normalizeBranch(branch: unknown): CanonicalBranchName {
  if (!branch) return '';
  const normalized = String(branch).toLowerCase().trim();
  if (normalized.includes('alkapuri')) return 'Alkapuri';
  if (normalized.includes('waghodia')) return 'Waghodia';
  if (normalized.includes('manjalpur')) return 'Manjalpur';
  if (normalized.includes('vasna')) return 'Vasna';
  return '';
}

/** Checks whether a raw branch code/name matches one of the canonical clinic branch codes. */
export function isValidBranch(branch: unknown): boolean {
  const normalized = String(branch ?? '')
    .toLowerCase()
    .trim();
  return (VALID_BRANCHES as readonly string[]).includes(normalized);
}

/** Extracts "Branch: <name>" from structured booking notes. */
export function parseBranchFromNotes(notes: unknown): string {
  if (!notes) return '';
  const match = /Branch:\s*([A-Za-z ]+?)(?:\s*\||$)/i.exec(String(notes));
  return match?.[1]?.trim() ?? '';
}

/** Extracts "With: <provider>" from structured booking notes. */
export function parseProviderFromNotes(notes: unknown): string {
  if (!notes) return '';
  const match = /With:\s*([A-Za-z .]+?)(?:\s*\||$)/i.exec(String(notes));
  return match?.[1]?.trim() ?? '';
}

/** Extracts "Service: <service>" from structured booking notes. */
export function parseServiceFromNotes(notes: unknown): string {
  if (!notes) return '';
  const match = /Service:\s*([A-Za-z ]+?)(?:\s*\||$)/i.exec(String(notes));
  return match?.[1]?.trim() ?? '';
}

/** Identifies whether a booking belongs to the Skinnonest Makeup Artist Partnership flow. */
export function isSkinnonestBooking(booking: CalBookingInput | null | undefined): boolean {
  if (!booking) return false;
  if (booking.eventType?.slug === 'skinnonest') return true;
  if (booking.eventTypeId === 8029367) return true;

  const directMeta = parseJsonRecord(booking.metadata ?? booking.bookingMetadata);
  if (directMeta?.event_slug === 'skinnonest' || directMeta?.coordinator === 'Misha') {
    return true;
  }

  if (typeof booking.title === 'string' && /^skinnonest\b/i.test(booking.title.trim())) {
    return true;
  }
  if (typeof booking.event_name === 'string' && /^skinnonest\b/i.test(booking.event_name.trim())) {
    return true;
  }
  return false;
}

/** Extracts and normalizes metadata from Cal.com payload or stored booking fields. */
export function bookingMetadata(
  booking: CalBookingInput | null | undefined,
): Record<string, unknown> {
  const b = booking ?? {};
  let md = parseJsonRecord(b.metadata ?? b.bookingMetadata) ?? {};

  if (Object.keys(md).length === 0 && b.bookingFieldsResponses) {
    const bfr = b.bookingFieldsResponses;
    for (const key of ['metadata', 'Metadata']) {
      const parsed = parseJsonRecord(bfr[key]);
      if (parsed) {
        md = parsed;
        break;
      }
    }
  }

  if (isSkinnonestBooking(b)) {
    md.agent_type = md.agent_type ?? 'makeup_artist';
    md.coordinator = md.coordinator ?? 'Misha';
    md.event_slug = md.event_slug ?? 'skinnonest';
  }

  return md;
}

/** Extracts consolidated notes/description text from a Cal.com booking. */
export function bookingNotes(booking: CalBookingInput | null | undefined): string {
  const b = booking ?? {};
  const bfr = b.bookingFieldsResponses ?? {};
  const candidate =
    b.notes ??
    b.description ??
    bfr.notes ??
    bfr['Notes'] ??
    bfr['Please provide a brief summary of your business & what it is that you do?'] ??
    '';
  return typeof candidate === 'string' ? candidate : String(candidate ?? '');
}

/** Resolves canonical branch name from booking metadata or structured notes. */
export function resolveBranch(booking: CalBookingInput | null | undefined): string | null {
  const md = bookingMetadata(booking);
  const direct = normalizeBranch(
    md.branch ?? md.Branch ?? md.clinic_branch ?? md.location_branch,
  );
  if (direct) return direct;

  const fromNotes = normalizeBranch(parseBranchFromNotes(bookingNotes(booking)));
  return fromNotes || null;
}

/** Resolves practitioner/provider name from booking metadata or notes. */
export function resolveProvider(booking: CalBookingInput | null | undefined): string | null {
  const md = bookingMetadata(booking);
  const direct = firstNonEmptyString([md.provider, md.doctor, md.doctor_name, md.practitioner]);
  if (direct) return direct;

  const fromNotes = parseProviderFromNotes(bookingNotes(booking));
  if (fromNotes) return fromNotes;

  if (isSkinnonestBooking(booking)) return 'Vishw';
  return null;
}

/** Resolves treatment/concern from booking metadata or notes. */
export function resolveConcern(booking: CalBookingInput | null | undefined): string | null {
  const md = bookingMetadata(booking);
  const direct = firstNonEmptyString([md.concern, md.service, md.treatment, md.purpose]);
  if (direct) return direct;

  const fromNotes = parseServiceFromNotes(bookingNotes(booking));
  if (fromNotes) return fromNotes;

  if (isSkinnonestBooking(booking)) return 'Skinnonest Makeup Artist Partnership';
  return null;
}

/** Resolves linked AI voice/chat interaction identifier from booking metadata. */
export function resolveInteractionId(booking: CalBookingInput | null | undefined): string | null {
  const md = bookingMetadata(booking);
  return firstNonEmptyString([
    md.interaction_id,
    md.conversation_id,
    md.interactionId,
    md.conversationId,
    md.call_id,
  ]);
}

/** Resolves human-readable acquisition source for a booking. */
export function resolveSource(booking: CalBookingInput | null | undefined): string {
  const md = bookingMetadata(booking);
  const channel = String(md.channel ?? md.source_channel ?? '').toLowerCase();
  if (channel === 'ai_voice_agent') {
    const type = String(md.booking_type ?? md.bookingType ?? '').toLowerCase();
    return type === 'proposal_call' ? 'AI Call · Proposal' : 'AI Call';
  }

  const explicit = String(booking?.source ?? '').toLowerCase();
  if (explicit === 'manual' || explicit === 'clinic') return 'Manual';

  const notes = bookingNotes(booking);
  if (/ai[\s_-]*voice[\s_-]*agent/i.test(notes)) {
    return /proposal/i.test(notes) ? 'AI Call · Proposal' : 'AI Call';
  }

  return 'Online Booking';
}

/** Parses original booking creation timestamp when present and valid. */
export function resolveBookingCreatedAt(
  booking: CalBookingInput | null | undefined,
): Date | null {
  if (!booking) return null;
  const raw =
    booking.booking_created_at ??
    booking.bookingCreatedAt ??
    booking.createdAt ??
    booking.created_at ??
    booking.created;
  if (!raw) return null;

  const parsed = raw instanceof Date ? raw : new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** Resolves all canonical clinic fields from a Cal.com booking payload. */
export function resolveBookingFields(
  booking: CalBookingInput | null | undefined,
): ResolvedBookingFields {
  return {
    metadata: bookingMetadata(booking),
    branch: resolveBranch(booking),
    provider: resolveProvider(booking),
    concern: resolveConcern(booking),
    source: resolveSource(booking),
    interactionId: resolveInteractionId(booking),
    bookingCreatedAt: resolveBookingCreatedAt(booking),
  };
}
