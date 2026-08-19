import { describe, expect, it } from 'vitest';
import {
  parseNetscapeCookies,
  serializeNetscapeCookies,
  detectCookieFormat,
} from '../src/desktop/renderer/src/components/CookieManagerModal';
import { type CookieItem } from '../src/shared/types/session.types';

describe('Cookie Format Converter Utility', () => {
  const sampleCookies: CookieItem[] = [
    {
      name: 'sessionid',
      value: 'abc123xyz',
      domain: '.tiktok.com',
      path: '/',
      expires: 1750000000,
      httpOnly: false,
      secure: true,
      sameSite: 'Lax',
    },
    {
      name: 'tt_csrf_token',
      value: 'token_val_456',
      domain: '.tiktok.com',
      path: '/',
      expires: 1750000000,
      httpOnly: false,
      secure: false,
    },
  ];

  it('detects JSON format correctly', () => {
    expect(detectCookieFormat('[{"name": "test", "value": "1"}]')).toBe('JSON');
    expect(detectCookieFormat('{"name": "test", "value": "1"}')).toBe('JSON');
  });

  it('detects Netscape format correctly', () => {
    const netscapeSample = '.tiktok.com\tTRUE\t/\tTRUE\t1750000000\tsessionid\tabc123xyz';
    expect(detectCookieFormat(netscapeSample)).toBe('NETSCAPE');
  });

  it('serializes cookies to Netscape format correctly', () => {
    const serialized = serializeNetscapeCookies(sampleCookies);
    expect(serialized).toContain('# Netscape HTTP Cookie File');
    expect(serialized).toContain('.tiktok.com\tTRUE\t/\tTRUE\t1750000000\tsessionid\tabc123xyz');
    expect(serialized).toContain('.tiktok.com\tTRUE\t/\tFALSE\t1750000000\ttt_csrf_token\ttoken_val_456');
  });

  it('parses Netscape cookies tab-delimited and space-delimited accurately', () => {
    const netscapeContent = `# Netscape HTTP Cookie File
.tiktok.com\tTRUE\t/\tTRUE\t1750000000\tsessionid\tabc123xyz
.tiktok.com\tTRUE\t/\tFALSE\t1750000000\ttt_csrf_token\ttoken_val_456
`;
    const parsed = parseNetscapeCookies(netscapeContent);
    expect(parsed.length).toBe(2);
    expect(parsed[0].name).toBe('sessionid');
    expect(parsed[0].value).toBe('abc123xyz');
    expect(parsed[0].domain).toBe('.tiktok.com');
    expect(parsed[0].secure).toBe(true);

    expect(parsed[1].name).toBe('tt_csrf_token');
    expect(parsed[1].value).toBe('token_val_456');
    expect(parsed[1].secure).toBe(false);
  });
});
