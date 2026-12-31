import { describe, expect, it } from 'vitest';
import { decryptSecret, encryptSecret, sha256Hex } from '../src/lib/crypto';
import { signAccessToken, verifyAccessToken } from '../src/lib/jwt';
import { hashPassword, verifyPassword } from '../src/lib/password';

describe('Security & Crypto Utilities', () => {
  it('hashes and verifies passwords with per-user salts', async () => {
    const hash1 = await hashPassword('StrongPass!2026');
    const hash2 = await hashPassword('StrongPass!2026');

    expect(hash1).not.toEqual(hash2);
    expect(await verifyPassword('StrongPass!2026', hash1)).toBe(true);
    expect(await verifyPassword('WrongPass!2026', hash1)).toBe(false);
    expect(await verifyPassword('StrongPass!2026', null)).toBe(false);
  });

  it('encrypts and decrypts secrets with AES-256-GCM', () => {
    const key = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    const ciphertext = encryptSecret('sk-live-secret-token', key);

    expect(ciphertext).not.toContain('sk-live-secret-token');
    expect(decryptSecret(ciphertext, key)).toBe('sk-live-secret-token');
    expect(() => decryptSecret('tampered:payload:data', key)).toThrow();
  });

  it('signs and verifies JWT access tokens', async () => {
    const secret = 'test-access-secret-must-be-at-least-32-chars';
    const token = await signAccessToken({ sub: '42', orgId: 7, role: 'admin' }, secret);
    const claims = await verifyAccessToken(token, secret);

    expect(claims).toEqual({ sub: '42', orgId: 7, role: 'admin' });
    await expect(verifyAccessToken(token, 'wrong-secret-must-also-be-at-least-32-chars')).rejects.toThrow();
  });

  it('produces deterministic SHA-256 hex digests', () => {
    expect(sha256Hex('token-abc')).toHaveLength(64);
    expect(sha256Hex('token-abc')).toBe(sha256Hex('token-abc'));
  });
});
