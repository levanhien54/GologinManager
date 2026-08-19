import { Cookie } from 'tough-cookie';
import { cookieItemSchema } from '@shared/schemas/profile.schema';
import type { CookieItem } from '@shared/types/session.types';

const MAX_COOKIES = 10000;

/** Normalizes untrusted cookie data for both PostgreSQL storage and CDP. */
export function sanitizeCookies(input: unknown): CookieItem[] {
  if (!Array.isArray(input)) return [];

  const result: CookieItem[] = [];
  for (const candidate of input.slice(0, MAX_COOKIES)) {
    const parsed = cookieItemSchema.safeParse(candidate);
    if (!parsed.success || !parsed.data.name) continue;

    const cookie = parsed.data;
    const domain = cookie.domain.trim();
    const path = cookie.path.startsWith('/') ? cookie.path : `/${cookie.path}`;

    // tough-cookie validates control characters and malformed cookie values.
    const serialized = `${cookie.name}=${cookie.value}; Path=${path}${domain ? `; Domain=${domain}` : ''}`;
    if (!Cookie.parse(serialized)) continue;

    result.push({
      name: cookie.name.trim(),
      value: cookie.value,
      domain,
      path,
      expires: cookie.expires,
      httpOnly: cookie.httpOnly,
      secure: cookie.secure,
      sameSite: cookie.sameSite,
    });
  }
  return result;
}
