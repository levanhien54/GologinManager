import { describe, expect, it } from 'vitest';
import { heartbeatSessionSchema, startSessionSchema, stopSessionSchema } from '@shared/schemas/profile.schema';
import { hashCookies, normalizeLocalStorage } from '@backend/services/cookie-state.service';

describe('Session contracts', () => {
  it('requires a session id for heartbeat and stop', () => {
    expect(heartbeatSessionSchema.safeParse({}).success).toBe(false);
    expect(stopSessionSchema.safeParse({ cookies: [] }).success).toBe(false);
    expect(stopSessionSchema.safeParse({
      sessionId: 'session-1',
      clientId: 'desktop-1',
      cookies: [],
    }).success).toBe(false);
    expect(stopSessionSchema.safeParse({
      stopRequestId: 'stop-request-1',
      sessionId: 'session-1',
      clientId: 'desktop-1',
      cookies: [],
    }).success).toBe(true);
    expect(startSessionSchema.safeParse({ clientId: 'desktop-1' }).success).toBe(true);
  });

  it('canonicalizes cookie order and localStorage keys', () => {
    const first = [{ name: 'b', value: '2', domain: '.example.com', path: '/', httpOnly: false, secure: true }, { name: 'a', value: '1', domain: '.example.com', path: '/', httpOnly: false, secure: true }];
    const second = [...first].reverse();
    expect(hashCookies(first)).toBe(hashCookies(second));
    expect(normalizeLocalStorage({ 'https://example.com': { z: '2', a: '1' } })).toEqual({ 'https://example.com': { a: '1', z: '2' } });
  });
});
