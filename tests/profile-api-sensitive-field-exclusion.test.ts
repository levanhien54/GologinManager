import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

/**
 * REGRESSION TEST: Profile API Serialization Security
 *
 * Critical requirement: Standard profile API responses MUST NOT contain:
 * - twoFactorSecret, accountPassword, recoveryEmail (credential fields)
 * - cachedCookies, cachedLocalStorage, cookieHash (cached state)
 * - proxy.password, proxy.username (proxy credentials in response)
 *
 * Defense layers:
 * 1. publicProfileSelect: Prisma select that omits sensitive DB columns
 * 2. serializePublicProfile: Strips proxy username, replaces with hasAuth boolean
 *
 * Test strategy: Structural validation of profile.routes.ts source to verify
 * these exclusions are maintained across refactors.
 */
describe('Profile API Serialization Security - Sensitive Field Exclusion', () => {
  const PROFILE_ROUTES_PATH = path.resolve(__dirname, '../src/backend/routes/profile.routes.ts');

  const BANNED_CREDENTIAL_FIELDS = [
    'twoFactorSecret',
    'accountPassword',
    'recoveryEmail',
  ] as const;

  const BANNED_CACHE_FIELDS = [
    'cachedCookies',
    'cachedLocalStorage',
    'cookieHash',
  ] as const;

  const ALL_BANNED_FIELDS = [...BANNED_CREDENTIAL_FIELDS, ...BANNED_CACHE_FIELDS] as const;

  it('publicProfileSelect excludes all sensitive credential fields (2FA, password, recovery)', () => {
    const source = fs.readFileSync(PROFILE_ROUTES_PATH, 'utf-8');

    const selectRegex = /const publicProfileSelect = \{([\s\S]*?)\} satisfies Prisma\.ProfileSelect;/;
    const match = source.match(selectRegex);

    expect(match, 'publicProfileSelect constant must be defined in profile.routes.ts').toBeTruthy();

    const selectBody = match![1];

    for (const field of BANNED_CREDENTIAL_FIELDS) {
      const explicitInclude = new RegExp(`^\\s*${field}:\\s*true`, 'm');
      expect(
        selectBody.match(explicitInclude),
        `SECURITY: publicProfileSelect must NOT include ${field}`
      ).toBeNull();
    }
  });

  it('publicProfileSelect excludes all cached state fields (cookies, localStorage, hash)', () => {
    const source = fs.readFileSync(PROFILE_ROUTES_PATH, 'utf-8');

    const selectRegex = /const publicProfileSelect = \{([\s\S]*?)\} satisfies Prisma\.ProfileSelect;/;
    const match = source.match(selectRegex);
    expect(match).toBeTruthy();

    const selectBody = match![1];

    for (const field of BANNED_CACHE_FIELDS) {
      const explicitInclude = new RegExp(`^\\s*${field}:\\s*true`, 'm');
      expect(
        selectBody.match(explicitInclude),
        `SECURITY: publicProfileSelect must NOT include ${field} (cached state must not leak to API)`
      ).toBeNull();
    }
  });

  it('publicProfileSelect proxy nested select excludes password but includes username for hasAuth derivation', () => {
    const source = fs.readFileSync(PROFILE_ROUTES_PATH, 'utf-8');

    const proxySelectRegex = /proxy:\s*\{\s*select:\s*\{([\s\S]*?)\s*\},?\s*\}/;
    const match = source.match(proxySelectRegex);

    expect(match, 'proxy nested select must be defined in publicProfileSelect').toBeTruthy();

    const proxySelectBody = match![1];

    expect(
      proxySelectBody,
      'SECURITY: proxy select must NOT include password field'
    ).not.toMatch(/password:\s*true/);

    expect(
      proxySelectBody,
      'proxy select must include username (for hasAuth calculation only, stripped in serializer)'
    ).toMatch(/username:\s*true/);
  });

  it('serializePublicProfile strips proxy username and exposes only hasAuth boolean', () => {
    const source = fs.readFileSync(PROFILE_ROUTES_PATH, 'utf-8');

    const funcRegex = /function serializePublicProfile\(profile: PublicProfile\)\s*\{([\s\S]*?)^ {2}return \{/m;
    const match = source.match(funcRegex);

    expect(match, 'serializePublicProfile function must be defined').toBeTruthy();

    const funcBody = match![1];

    expect(
      funcBody,
      'SECURITY: serializePublicProfile must destructure away proxy.username before returning'
    ).toMatch(/const\s*\{\s*username\s*,\s*\.\.\.proxy\s*\}\s*=\s*profile\.proxy/);

    expect(
      funcBody,
      'SECURITY: serializePublicProfile must replace credentials with hasAuth boolean'
    ).toMatch(/hasAuth:\s*Boolean\(username\)/);
  });

  it('comprehensive check: no banned field appears in publicProfileSelect at all', () => {
    const source = fs.readFileSync(PROFILE_ROUTES_PATH, 'utf-8');

    const selectRegex = /const publicProfileSelect = \{([\s\S]*?)\} satisfies Prisma\.ProfileSelect;/;
    const match = source.match(selectRegex);
    expect(match).toBeTruthy();

    const selectBody = match![1];

    for (const field of ALL_BANNED_FIELDS) {
      expect(
        selectBody,
        `REGRESSION: ${field} must never appear in publicProfileSelect (sensitive data leak risk)`
      ).not.toContain(`${field}:`);
    }
  });

  it('verifies standard GET routes use publicProfileSelect and serializePublicProfile', () => {
    const source = fs.readFileSync(PROFILE_ROUTES_PATH, 'utf-8');

    // Extract the entire file's GET routes collectively - more robust than per-route regex.
    // Global count verifies both GET '/' and GET '/:id' use the sanitized select.
    const publicSelectUsages = (source.match(/select:\s*publicProfileSelect/g) ?? []).length;
    expect(
      publicSelectUsages,
      'Expected multiple usages of publicProfileSelect across GET routes'
    ).toBeGreaterThanOrEqual(2);

    expect(
      source,
      'GET /:id must serialize through serializePublicProfile before returning'
    ).toContain('serializePublicProfile(profile)');

    expect(
      source,
      'GET / list must map with serializePublicProfile'
    ).toMatch(/\.map\(serializePublicProfile\)/);

    // Also verify both GET route definitions exist
    expect(source).toContain("profileRouter.get('/',");
    expect(source).toContain("profileRouter.get('/:id',");
  });
});
