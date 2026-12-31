import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(crypto.scrypt);
const KEY_LEN = 64;
const PREFIX = 'scrypt';

/** Hashes a plaintext password using scrypt with a random 16-byte per-user salt. */
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = (await scryptAsync(password, salt, KEY_LEN)) as Buffer;
  return `${PREFIX}$${salt}$${derived.toString('hex')}`;
}

/** Verifies a plaintext password against a stored scrypt hash in constant time. */
export async function verifyPassword(password: string, storedHash: string | null): Promise<boolean> {
  if (!storedHash) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== PREFIX) return false;

  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex || !/^[0-9a-f]{128}$/i.test(expectedHex)) return false;

  const derived = (await scryptAsync(password, salt, KEY_LEN)) as Buffer;
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;

  return crypto.timingSafeEqual(derived, expected);
}
