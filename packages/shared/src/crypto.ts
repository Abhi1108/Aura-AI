import crypto from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;

/** Computes a deterministic SHA-256 hex digest for storing one-time/refresh tokens safely. */
export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

/** Generates a cryptographically secure URL-safe random token. */
export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

/** Encrypts sensitive strings (API keys, SMTP passwords) using AES-256-GCM. */
export function encryptSecret(plaintext: string, hexKey: string): string {
  const key = Buffer.from(hexKey, 'hex');
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('base64url')}:${authTag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

/** Decrypts an AES-256-GCM payload produced by {@link encryptSecret}. */
export function decryptSecret(payload: string, hexKey: string): string {
  const parts = payload.split(':');
  if (parts.length !== 3) {
    throw new Error('Invalid encrypted secret format');
  }

  const [ivB64, tagB64, dataB64] = parts;
  if (!ivB64 || !tagB64 || !dataB64) {
    throw new Error('Incomplete encrypted secret payload');
  }

  const key = Buffer.from(hexKey, 'hex');
  const decipher = crypto.createDecipheriv(ALGORITHM, key, Buffer.from(ivB64, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));

  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64url')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

/** Parses an encrypted JSON integration config safely, returning null when unreadable. */
export function tryDecryptIntegrationJson<T extends object = Record<string, unknown>>(
  encryptedConfig: string | null | undefined,
  hexKey: string | undefined,
): T | null {
  if (!encryptedConfig || !hexKey) return null;
  try {
    const raw = decryptSecret(encryptedConfig, hexKey);
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as T) : null;
  } catch {
    return null;
  }
}
