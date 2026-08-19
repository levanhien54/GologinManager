import { describe, it, expect } from 'vitest';
import { decryptSecret, encryptSecret } from '../src/backend/utils/crypto';
import { encryptTikTokCredentials } from '../src/backend/routes/profile.routes';

const ENCRYPTED_FORMAT = /^[0-9a-fA-F]{24}:[0-9a-fA-F]{32}:[0-9a-fA-F]{2,}$/;

function isValidEncrypted(value: string | null | undefined): boolean {
  if (!value || typeof value !== 'string') return false;
  try {
    decryptSecret(value);
    return true;
  } catch {
    return false;
  }
}

function verifyEncryptedOrAbort(value: string, profileId: number, fieldName: string): boolean {
  if (!ENCRYPTED_FORMAT.test(value)) {
    return false;
  }
  try {
    decryptSecret(value);
    return true;
  } catch {
    throw new Error(
      `[Profile ${profileId}] ${fieldName} matches encrypted format but fails authentication; migration aborted to prevent data loss`,
    );
  }
}

function shouldEncrypt(value: string | null | undefined, profileId = 0, fieldName = 'credential'): boolean {
  if (!value || typeof value !== 'string') return false;
  if (value === '') return false;
  if (verifyEncryptedOrAbort(value, profileId, fieldName)) return false;
  return true;
}

describe('encryptTikTokCredentials route helper', () => {
  it('leaves null untouched', () => {
    const out = encryptTikTokCredentials({
      twoFactorSecret: null,
      accountPassword: null,
      recoveryEmail: null,
    });
    expect(out.twoFactorSecret).toBeNull();
    expect(out.accountPassword).toBeNull();
    expect(out.recoveryEmail).toBeNull();
  });

  it('does not emit keys that were not sent', () => {
    const out = encryptTikTokCredentials({});
    expect('twoFactorSecret' in out).toBe(false);
    expect('accountPassword' in out).toBe(false);
    expect('recoveryEmail' in out).toBe(false);
  });

  it('encrypts nonempty inputs with AES-256-GCM', () => {
    const out = encryptTikTokCredentials({
      twoFactorSecret: 'JBSWY3DPEHPK3PXP',
      accountPassword: 'MySecureP@ss!23',
      recoveryEmail: 'recovery@example.com',
    });
    expect(out.twoFactorSecret).toMatch(ENCRYPTED_FORMAT);
    expect(out.accountPassword).toMatch(ENCRYPTED_FORMAT);
    expect(out.recoveryEmail).toMatch(ENCRYPTED_FORMAT);
    expect(decryptSecret(out.twoFactorSecret as string)).toBe('JBSWY3DPEHPK3PXP');
    expect(decryptSecret(out.accountPassword as string)).toBe('MySecureP@ss!23');
    expect(decryptSecret(out.recoveryEmail as string)).toBe('recovery@example.com');
  });

  it('preserves empty string without encrypting but encrypts whitespace-only strings', () => {
    const out = encryptTikTokCredentials({
      twoFactorSecret: '',
      accountPassword: '   ',
      recoveryEmail: '',
    });
    expect(out.twoFactorSecret).toBe('');
    expect(out.accountPassword).toMatch(ENCRYPTED_FORMAT);
    expect(decryptSecret(out.accountPassword as string)).toBe('   ');
    expect(out.recoveryEmail).toBe('');
  });

  it('encrypts only the fields that are present', () => {
    const out = encryptTikTokCredentials({ twoFactorSecret: 'only-one' });
    expect(out.twoFactorSecret).toMatch(ENCRYPTED_FORMAT);
    expect('accountPassword' in out).toBe(false);
    expect('recoveryEmail' in out).toBe(false);
  });
});

describe('migration idempotency and malformed values', () => {
  it('recognizes valid authenticated ciphertext by decryption', () => {
    const ciphertext = encryptSecret('already-encrypted');
    expect(isValidEncrypted(ciphertext)).toBe(true);
    expect(shouldEncrypt(ciphertext)).toBe(false);
  });

  it('treats legacy plaintext as needing encryption', () => {
    expect(shouldEncrypt('plaintext-secret', 1, 'test')).toBe(true);
    expect(shouldEncrypt('backup@mail.test', 1, 'test')).toBe(true);
  });

  it('treats null and empty as not needing encryption but encrypts whitespace', () => {
    expect(shouldEncrypt(null, 1, 'test')).toBe(false);
    expect(shouldEncrypt('', 1, 'test')).toBe(false);
    expect(shouldEncrypt('   ', 1, 'test')).toBe(true);
    expect(isValidEncrypted(null)).toBe(false);
    expect(isValidEncrypted('')).toBe(false);
  });

  it('treats malformed colon values as plaintext needing encryption', () => {
    expect(isValidEncrypted('not:encrypted')).toBe(false);
    expect(isValidEncrypted('abc:def:ghi')).toBe(false);
    expect(isValidEncrypted('0123456789abcdef01234567:0123456789abcdef0123456789abcdef:zzzz')).toBe(
      false,
    );
    expect(shouldEncrypt('abc:def:ghi', 1, 'test')).toBe(true);
  });

  it('aborts on format-matching ciphertext that fails authentication', () => {
    const corrupted = '0123456789abcdef01234567:0123456789abcdef0123456789abcdef:deadbeef';
    expect(ENCRYPTED_FORMAT.test(corrupted)).toBe(true);
    expect(isValidEncrypted(corrupted)).toBe(false);
    expect(() => shouldEncrypt(corrupted, 42, 'accountPassword')).toThrow(
      'migration aborted to prevent data loss',
    );
  });

  it('is idempotent: an encrypted value stays skipped on a second pass', () => {
    const plain = 'IdempotencyTest';
    const first = encryptSecret(plain);
    expect(isValidEncrypted(first)).toBe(true);
    expect(shouldEncrypt(first)).toBe(false);
    expect(decryptSecret(first)).toBe(plain);
  });
});
