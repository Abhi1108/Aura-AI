/** Normalized Indian phone representation with E.164 and 10-digit local forms. */
export interface NormalizedPhone {
  e164: string;
  local: string;
}

/**
 * Normalizes a raw phone number into E.164 format (defaulting 10-digit numbers to +91).
 * Returns null when the input cannot form a valid 7-15 digit E.164 number.
 */
export function normalizePhoneE164(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let cleaned = raw.trim().replace(/[\s().-]/g, '');
  if (!cleaned) return null;

  if (cleaned.startsWith('00')) {
    cleaned = `+${cleaned.slice(2)}`;
  }

  if (cleaned.startsWith('+')) {
    const digits = cleaned.slice(1).replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 15) return null;
    return `+${digits}`;
  }

  const digits = cleaned.replace(/\D/g, '');
  if (digits.length === 10) {
    return `+91${digits}`;
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return `+91${digits.slice(1)}`;
  }
  if (digits.length === 12 && digits.startsWith('91')) {
    return `+${digits}`;
  }
  if (digits.length >= 7 && digits.length <= 15) {
    return `+${digits}`;
  }
  return null;
}

/**
 * Normalizes a raw Indian phone number (10-digit, 0-prefixed 11-digit, or 91-prefixed 12-digit)
 * into E.164 (`+91XXXXXXXXXX`) and 10-digit local formats.
 */
export function normalizePhone(raw: string | null | undefined): NormalizedPhone | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10) {
    return { e164: `+91${digits}`, local: digits };
  }
  if (digits.length === 12 && digits.startsWith('91')) {
    return { e164: `+${digits}`, local: digits.slice(2) };
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    const local = digits.slice(1);
    return { e164: `+91${local}`, local };
  }
  return null;
}
