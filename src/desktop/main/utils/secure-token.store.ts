import { safeStorage } from 'electron';
import Store from 'electron-store';

export interface RefreshCredential {
  refreshToken: string;
  ownerUserId: string;
}

interface StoredCredentialEnvelope extends RefreshCredential {
  version: 1;
}

interface SecureTokenState {
  refreshCredential?: string;
  refreshToken?: string;
}

export interface SecureTokenPersistence {
  get: (key: keyof SecureTokenState) => string | undefined;
  set: (key: keyof SecureTokenState, value: string) => void;
  delete: (key: keyof SecureTokenState) => void;
}

export interface OsSecureStorage {
  isEncryptionAvailable: () => boolean;
  encryptString: (plaintext: string) => Buffer;
  decryptString: (encrypted: Buffer) => string;
}

const CREDENTIAL_KEY = 'refreshCredential';
const LEGACY_TOKEN_KEY = 'refreshToken';

function isStoredCredential(value: unknown): value is StoredCredentialEnvelope {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return candidate.version === 1
    && typeof candidate.refreshToken === 'string'
    && candidate.refreshToken.length > 0
    && typeof candidate.ownerUserId === 'string'
    && candidate.ownerUserId.length > 0;
}

export class SecureTokenStore {
  constructor(
    private readonly persistence: SecureTokenPersistence,
    private readonly encryption: OsSecureStorage,
  ) {}

  saveCredential(credential: RefreshCredential): void {
    if (!credential.refreshToken || !credential.ownerUserId) {
      throw new Error('Refresh credential is incomplete');
    }
    this.assertEncryptionAvailable();
    const envelope: StoredCredentialEnvelope = { version: 1, ...credential };
    this.persistence.set(
      CREDENTIAL_KEY,
      this.encryption.encryptString(JSON.stringify(envelope)).toString('base64'),
    );
    this.persistence.delete(LEGACY_TOKEN_KEY);
  }

  readCredential(): RefreshCredential | null {
    const encoded = this.persistence.get(CREDENTIAL_KEY);
    if (!encoded || !this.encryption.isEncryptionAvailable()) return null;
    try {
      const plaintext = this.encryption.decryptString(Buffer.from(encoded, 'base64'));
      const parsed: unknown = JSON.parse(plaintext);
      if (!isStoredCredential(parsed)) return null;
      return {
        refreshToken: parsed.refreshToken,
        ownerUserId: parsed.ownerUserId,
      };
    } catch {
      return null;
    }
  }

  saveLegacyToken(token: string): void {
    if (!token) throw new Error('Refresh token is required');
    this.assertEncryptionAvailable();
    this.persistence.set(
      LEGACY_TOKEN_KEY,
      this.encryption.encryptString(token).toString('base64'),
    );
  }

  readToken(): string | null {
    const credential = this.readCredential();
    if (credential) return credential.refreshToken;

    const encoded = this.persistence.get(LEGACY_TOKEN_KEY);
    if (!encoded || !this.encryption.isEncryptionAvailable()) return null;
    try {
      return this.encryption.decryptString(Buffer.from(encoded, 'base64'));
    } catch {
      return null;
    }
  }

  clear(): void {
    this.persistence.delete(CREDENTIAL_KEY);
    this.persistence.delete(LEGACY_TOKEN_KEY);
  }

  private assertEncryptionAvailable(): void {
    if (!this.encryption.isEncryptionAvailable()) {
      throw new Error('OS secure storage is unavailable');
    }
  }
}

const electronStore = new Store<SecureTokenState>({ name: 'secure-session' });
const secureTokenStore = new SecureTokenStore(
  {
    get: (key) => electronStore.get(key),
    set: (key, value) => electronStore.set(key, value),
    delete: (key) => electronStore.delete(key),
  },
  safeStorage,
);

export function saveRefreshCredential(credential: RefreshCredential): void {
  secureTokenStore.saveCredential(credential);
}

export function readRefreshCredential(): RefreshCredential | null {
  return secureTokenStore.readCredential();
}

/** Compatibility wrapper for callers that have not migrated to owner-bound credentials. */
export function saveRefreshToken(token: string): void {
  secureTokenStore.saveLegacyToken(token);
}

export function readRefreshToken(): string | null {
  return secureTokenStore.readToken();
}

export function clearRefreshToken(): void {
  secureTokenStore.clear();
}
