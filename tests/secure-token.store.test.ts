import { beforeEach, describe, expect, it, vi } from 'vitest';

const moduleMocks = vi.hoisted(() => ({
  values: new Map<string, string>(),
  encryptionAvailable: true,
}));

vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: () => moduleMocks.encryptionAvailable,
    encryptString: (plaintext: string) => Buffer.from(plaintext, 'utf8'),
    decryptString: (encrypted: Buffer) => encrypted.toString('utf8'),
  },
}));

vi.mock('electron-store', () => ({
  default: class MockStore {
    get(key: string): string | undefined {
      return moduleMocks.values.get(key);
    }

    set(key: string, value: string): void {
      moduleMocks.values.set(key, value);
    }

    delete(key: string): void {
      moduleMocks.values.delete(key);
    }
  },
}));

import {
  SecureTokenStore,
  type OsSecureStorage,
  type SecureTokenPersistence,
} from '../src/desktop/main/utils/secure-token.store';

function xorCipher(): OsSecureStorage {
  const transform = (input: Buffer): Buffer => Buffer.from(input.map((value) => value ^ 0xa5));
  return {
    isEncryptionAvailable: () => true,
    encryptString: (plaintext) => transform(Buffer.from(plaintext, 'utf8')),
    decryptString: (encrypted) => transform(encrypted).toString('utf8'),
  };
}

function memoryPersistence(): { persistence: SecureTokenPersistence; values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    persistence: {
      get: (key) => values.get(key),
      set: (key, value) => values.set(key, value),
      delete: (key) => {
        values.delete(key);
      },
    },
  };
}

beforeEach(() => {
  moduleMocks.values.clear();
  moduleMocks.encryptionAvailable = true;
});

describe('SecureTokenStore', () => {
  it('encrypts the owner id and refresh token in one credential blob', () => {
    const { persistence, values } = memoryPersistence();
    const store = new SecureTokenStore(persistence, xorCipher());

    store.saveCredential({ refreshToken: 'refresh-secret', ownerUserId: 'user-owner' });

    const serialized = JSON.stringify([...values.entries()]);
    expect(serialized).not.toContain('refresh-secret');
    expect(serialized).not.toContain('user-owner');
    expect(store.readCredential()).toEqual({
      refreshToken: 'refresh-secret',
      ownerUserId: 'user-owner',
    });
    expect(values.has('refreshToken')).toBe(false);
  });

  it('never falls back to plaintext when OS encryption is unavailable', () => {
    const { persistence, values } = memoryPersistence();
    const encryption: OsSecureStorage = {
      ...xorCipher(),
      isEncryptionAvailable: () => false,
    };
    const store = new SecureTokenStore(persistence, encryption);

    expect(() => store.saveCredential({ refreshToken: 'secret', ownerUserId: 'user-1' }))
      .toThrow('OS secure storage is unavailable');
    expect(values.size).toBe(0);
  });

  it('returns null for corrupt ciphertext and clears both credential formats', () => {
    const { persistence, values } = memoryPersistence();
    const store = new SecureTokenStore(persistence, xorCipher());
    values.set('refreshCredential', Buffer.from('not-a-valid-envelope').toString('base64'));
    values.set('refreshToken', Buffer.from('legacy').toString('base64'));

    expect(store.readCredential()).toBeNull();
    store.clear();
    expect(values.size).toBe(0);
  });
});
