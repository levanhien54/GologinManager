import crypto from 'crypto';

const ALGORITHM = 'aes-256-gcm';

export class SecretDecryptionError extends Error {
  constructor() {
    super('Encrypted secret is invalid or could not be authenticated');
    this.name = 'SecretDecryptionError';
  }
}

function getMasterKey(): Buffer {
  const keyHex = process.env.DATA_ENCRYPTION_KEY;
  if (!keyHex || !/^[0-9a-fA-F]{64}$/.test(keyHex)) {
    throw new Error('DATA_ENCRYPTION_KEY must be a 64-character hexadecimal key');
  }
  return Buffer.from(keyHex, 'hex');
}

export function encryptSecret(plainText: string): string {
  if (!plainText) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, getMasterKey(), iv);

  let encrypted = cipher.update(plainText, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const authTag = cipher.getAuthTag();

  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted}`;
}

export function decryptSecret(cipherText: string): string {
  if (!cipherText) return '';

  const parts = cipherText.split(':');
  if (parts.length !== 3) throw new SecretDecryptionError();

  const [ivHex, authTagHex, encrypted] = parts;
  if (
    !/^[0-9a-fA-F]{24}$/.test(ivHex)
    || !/^[0-9a-fA-F]{32}$/.test(authTagHex)
    || !/^(?:[0-9a-fA-F]{2})+$/.test(encrypted)
  ) {
    throw new SecretDecryptionError();
  }

  try {
    const iv = Buffer.from(ivHex, 'hex');
    const authTag = Buffer.from(authTagHex, 'hex');
    const decipher = crypto.createDecipheriv(ALGORITHM, getMasterKey(), iv);
    decipher.setAuthTag(authTag);

    let decrypted = decipher.update(encrypted, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted;
  } catch {
    throw new SecretDecryptionError();
  }
}
