const PLACEHOLDER_VALUES = new Set([
  '',
  'your_gologin_master_api_key_here',
  'your_gologin_master_token_here',
  'gologin_manager_jwt_access_secret_super_secure_32_chars',
  'gologin_manager_jwt_refresh_secret_super_secure_32_chars',
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
]);

function required(name: string, minLength: number): string {
  const value = process.env[name]?.trim() || '';
  if (value.length < minLength || PLACEHOLDER_VALUES.has(value)) {
    throw new Error(`${name} must be configured with a non-placeholder value`);
  }
  return value;
}

/** Read at the call site so imports that precede environment bootstrap cannot snapshot the key. */
export function getGologinMasterApiKey(): string | undefined {
  const token = process.env.GOLOGIN_MASTER_API_KEY?.trim();
  return token || undefined;
}

/** Fail fast for production while keeping local development setup ergonomic. */
export function validateServerEnv(): void {
  if (process.env.NODE_ENV !== 'production') return;

  required('DATABASE_URL', 20);
  required('GOLOGIN_MASTER_API_KEY', 20);
  required('JWT_ACCESS_SECRET', 32);
  required('JWT_REFRESH_SECRET', 32);

  const encryptionKey = required('DATA_ENCRYPTION_KEY', 64);
  if (!/^[0-9a-fA-F]{64}$/.test(encryptionKey)) {
    throw new Error('DATA_ENCRYPTION_KEY must be exactly 64 hexadecimal characters');
  }
}
