// Deterministic test-only keys. Production requires real secrets explicitly.
process.env.DATA_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
process.env.NODE_ENV = 'test';
for (const name of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET'] as const) {
  if (!process.env[name]) {
    process.env[name] = `test-only-${name.toLowerCase()}-secret-0123456789abcdef`;
  }
}
