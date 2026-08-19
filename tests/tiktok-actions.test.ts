import { describe, expect, it } from 'vitest';
import {
  parseTikTokCookies,
  ProfileActionError,
} from '../src/backend/services/tiktok-profile.service';

describe('TikTok cookie import', () => {
  it('normalizes CDP arrays and Cookie header strings through RFC6265 parsing', () => {
    const arrayCookies = parseTikTokCookies([
      {
        name: 'sessionid',
        value: 'xyz123',
        domain: '.tiktok.com',
        path: '/',
        secure: true,
        httpOnly: true,
      },
    ]);
    expect(arrayCookies).toHaveLength(1);
    expect(arrayCookies[0]).toMatchObject({
      name: 'sessionid',
      value: 'xyz123',
      domain: '.tiktok.com',
    });

    const headerCookies = parseTikTokCookies(
      'sessionid=xyz123; passport_csrf_token=abc456',
    );
    expect(headerCookies).toHaveLength(2);
    expect(headerCookies.map((cookie) => cookie.name).sort()).toEqual([
      'passport_csrf_token',
      'sessionid',
    ]);
    expect(headerCookies.every((cookie) => cookie.domain === '.tiktok.com')).toBe(true);
  });

  it('rejects malformed JSON instead of silently replacing saved cookies', () => {
    expect(() => parseTikTokCookies('[{"name":')).toThrow(ProfileActionError);
  });
});
