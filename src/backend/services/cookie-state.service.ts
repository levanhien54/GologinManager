import { createHash } from 'node:crypto';
import { Cookie, CookieJar } from 'tough-cookie';
import parseSetCookie from 'set-cookie-parser';
import { cookieItemSchema, localStorageSchema } from '@shared/schemas/profile.schema';
import type { CookieItem } from '@shared/types/session.types';

/**
 * Normalize browser cookies at the gateway boundary. Browser/CDP cookies are
 * converted through RFC6265 parsers before they are persisted or hashed.
 */
export function normalizeCookies(input: readonly CookieItem[]): CookieItem[] {
  const normalized = input.map((candidate) => {
    const parsed = cookieItemSchema.parse(candidate);
    const path = parsed.path.startsWith('/') ? parsed.path : `/${parsed.path}`;
    const domain = parsed.domain.trim().toLowerCase();
    const host = domain.replace(/^\./, '');
    const protocol = parsed.secure ? 'https' : 'http';

    let header = `${parsed.name}=${parsed.value}; Path=${path}`;
    if (domain) header += `; Domain=${domain}`;
    if (parsed.httpOnly) header += '; HttpOnly';
    if (parsed.secure) header += '; Secure';
    if (parsed.sameSite) header += `; SameSite=${parsed.sameSite}`;
    // CDP uses -1 for a session cookie. It must not be serialized as an
    // Expires attribute because that is not a valid RFC6265 date.
    if (typeof parsed.expires === 'number' && parsed.expires > 0) {
      header += `; Expires=${new Date(parsed.expires * 1000).toUTCString()}`;
    }

    const parsedHeader = parseSetCookie(header, { decodeValues: false, silent: true })[0];
    const toughCookie = Cookie.parse(header);
    if (!parsedHeader || !toughCookie) {
      throw new Error(`Invalid cookie: ${parsed.name}`);
    }
    if (parsedHeader.name !== parsed.name || parsedHeader.value !== parsed.value) {
      throw new Error(`Cookie value could not be represented safely: ${parsed.name}`);
    }

    // CookieJar performs domain/path/secure checks that a regex cannot provide.
    const jar = new CookieJar();
    const stored = jar.setCookieSync(header, `${protocol}://${host}/`);
    if (!stored) {
      throw new Error(`Cookie rejected by RFC6265 validation: ${parsed.name}`);
    }

    return {
      name: parsed.name,
      value: parsed.value,
      domain,
      path,
      ...(typeof parsed.expires === 'number' && parsed.expires > 0
        ? { expires: parsed.expires }
        : {}),
      httpOnly: parsed.httpOnly,
      secure: parsed.secure,
      ...(parsed.sameSite ? { sameSite: parsed.sameSite } : {}),
    } satisfies CookieItem;
  });

  return normalized.sort((left, right) => {
    const leftKey = `${left.domain}\u0000${left.path}\u0000${left.name}`;
    const rightKey = `${right.domain}\u0000${right.path}\u0000${right.name}`;
    return leftKey.localeCompare(rightKey);
  });
}

export function hashCookies(input: readonly CookieItem[]): string {
  const canonical = normalizeCookies(input);
  return createHash('sha256').update(JSON.stringify(canonical), 'utf8').digest('hex');
}

export function normalizeLocalStorage(input: unknown): Record<string, Record<string, string>> | undefined {
  if (input === undefined) return undefined;
  const parsed = localStorageSchema.parse(input);
  if (parsed === undefined) return undefined;

  const origins = Object.keys(parsed).sort();
  return Object.fromEntries(origins.map((origin) => {
    const values = parsed[origin];
    const keys = Object.keys(values).sort();
    return [origin, Object.fromEntries(keys.map((key) => [key, values[key]]))];
  }));
}

/** Safely recover a previously persisted JSON cookie array. */
export function readStoredCookies(value: unknown): CookieItem[] {
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value)) {
    throw new Error('Stored cookie state is not an array');
  }
  const parsed = value.map((item) => cookieItemSchema.safeParse(item));
  if (parsed.some((result) => !result.success)) {
    throw new Error('Stored cookie state contains an invalid cookie');
  }
  return normalizeCookies(parsed.map((result) => result.success ? result.data : undefined).filter((item): item is CookieItem => item !== undefined));
}
