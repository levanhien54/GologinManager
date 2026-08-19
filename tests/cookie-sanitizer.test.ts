import { describe, expect, it } from 'vitest';
import { sanitizeCookies } from '@backend/services/cookie-sanitizer.service';
import { normalizeCookies, readStoredCookies } from '@backend/services/cookie-state.service';

describe('Cookie sanitizer', () => {
  it('normalizes valid cookies and rejects malformed values', () => {
    const result = sanitizeCookies([
      { name: 'sid', value: 'abc', domain: '.example.com', path: 'account', secure: true },
      { name: 'bad\nname', value: 'x', domain: '.example.com' },
    ]);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ name: 'sid', domain: '.example.com', path: '/account' });
  });

  it('returns an empty list for non-array input', () => {
    expect(sanitizeCookies({})).toEqual([]);
    expect(sanitizeCookies([{
      name: 'host-only',
      value: 'value',
      domain: '',
      path: '/',
    }])).toEqual([]);
  });

  it('distinguishes missing cookie state from corrupt persisted state', () => {
    expect(readStoredCookies(null)).toEqual([]);
    expect(() => readStoredCookies({ cookies: [] })).toThrow('not an array');
    expect(() => readStoredCookies([{ name: '', value: 'bad' }])).toThrow('invalid cookie');
  });

  it('normalizes the CDP session-cookie sentinel without persisting an expiry', () => {
    expect(normalizeCookies([{
      name: 'session',
      value: 'value',
      domain: '.example.com',
      path: '/',
      expires: -1,
      httpOnly: true,
      secure: true,
    }])).toEqual([{
      name: 'session',
      value: 'value',
      domain: '.example.com',
      path: '/',
      httpOnly: true,
      secure: true,
    }]);
  });
});
