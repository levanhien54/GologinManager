import { describe, it, expect } from 'vitest';
import {
  decryptSecret,
  encryptSecret,
  SecretDecryptionError,
} from '../src/backend/utils/crypto';

describe('Crypto Utility (AES-256-GCM)', () => {
  it('should encrypt and decrypt a plaintext string correctly', () => {
    const originalText = 'SuperSecretProxyPassword123!@#';
    const encrypted = encryptSecret(originalText);

    expect(encrypted).toBeDefined();
    expect(encrypted).not.toBe(originalText);
    expect(encrypted).toContain(':'); // Format: iv:authTag:encrypted

    const decrypted = decryptSecret(encrypted);
    expect(decrypted).toBe(originalText);
  });

  it('should return empty string for empty input', () => {
    expect(encryptSecret('')).toBe('');
    expect(decryptSecret('')).toBe('');
  });

  it('rejects plaintext, malformed ciphertext, and failed authentication', () => {
    expect(() => decryptSecret('plaintext_password')).toThrowError(SecretDecryptionError);
    expect(() => decryptSecret('1234:5678:90ab')).toThrowError(SecretDecryptionError);

    const encrypted = encryptSecret('authenticated-secret');
    const [iv, tag, ciphertext] = encrypted.split(':');
    const tamperedTag = `${tag.slice(0, -2)}${tag.endsWith('00') ? '01' : '00'}`;
    expect(() => decryptSecret(`${iv}:${tamperedTag}:${ciphertext}`)).toThrowError(
      SecretDecryptionError,
    );
  });
});
