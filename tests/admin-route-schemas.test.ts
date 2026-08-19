import { ProxyProtocol, UserRole } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import {
  proxyCreateInputSchema,
  proxyListQuerySchema,
} from '../src/backend/routes/proxy.routes';
import {
  groupCreateInputSchema,
  groupListQuerySchema,
} from '../src/backend/routes/group.routes';
import {
  auditListQuerySchema,
  redactAuditDetails,
} from '../src/backend/routes/audit.routes';
import {
  userCreateInputSchema,
  userUpdateInputSchema,
} from '../src/backend/routes/user.routes';
import { cloudProfileSchema } from '../src/backend/routes/sync.routes';

describe('administrative route schemas', () => {
  it('normalizes bounded pagination and rejects malformed query values', () => {
    expect(proxyListQuerySchema.parse({})).toMatchObject({ page: 1, limit: 50 });
    expect(groupListQuerySchema.parse({ page: '2', limit: '25' })).toMatchObject({ page: 2, limit: 25 });
    expect(auditListQuerySchema.safeParse({ page: '0' }).success).toBe(false);
    expect(proxyListQuerySchema.safeParse({ limit: '201' }).success).toBe(false);
    expect(proxyListQuerySchema.safeParse({ page: ['1'] }).success).toBe(false);
  });

  it('requires valid proxy credentials as a pair and strips no unknown input', () => {
    expect(proxyCreateInputSchema.safeParse({
      host: '127.0.0.1',
      port: 8080,
      protocol: ProxyProtocol.HTTP,
      username: 'operator',
    }).success).toBe(false);
    expect(proxyCreateInputSchema.safeParse({
      host: '127.0.0.1',
      port: 8080,
      protocol: ProxyProtocol.HTTP,
      password: 'secret',
    }).success).toBe(false);
    expect(proxyCreateInputSchema.safeParse({
      host: '127.0.0.1',
      port: 8080,
      protocol: ProxyProtocol.HTTP,
      unexpected: true,
    }).success).toBe(false);
  });

  it('enforces user password length and role values', () => {
    expect(userCreateInputSchema.safeParse({
      username: 'operator_1',
      email: 'operator@example.com',
      password: 'short',
      role: UserRole.OPERATOR,
    }).success).toBe(false);
    expect(userCreateInputSchema.safeParse({
      username: 'operator_1',
      email: 'OPERATOR@EXAMPLE.COM',
      password: 'LongPassword12',
      role: 'OWNER',
    }).success).toBe(false);

    const valid = userCreateInputSchema.parse({
      username: 'operator_1',
      email: 'OPERATOR@EXAMPLE.COM',
      password: 'LongPassword12',
      role: UserRole.OPERATOR,
    });
    expect(valid.email).toBe('operator@example.com');
    expect(userUpdateInputSchema.safeParse({}).success).toBe(false);
  });

  it('validates group colors and bounded names', () => {
    expect(groupCreateInputSchema.safeParse({ name: 'Operations', color: '#12abEF' }).success).toBe(true);
    expect(groupCreateInputSchema.safeParse({ name: 'Operations', color: 'blue' }).success).toBe(false);
  });

  it('rejects incomplete cloud profiles instead of fabricating fields', () => {
    expect(cloudProfileSchema.safeParse({ id: 'cloud-1', name: 'Profile' }).success).toBe(false);
    const parsed = cloudProfileSchema.parse({
      id: 'cloud-1',
      name: 'Profile',
      os: 'win',
      userAgent: 'fabricated-value',
    });
    expect(parsed).not.toHaveProperty('userAgent');
  });

  it('recursively redacts secrets from audit details', () => {
    expect(redactAuditDetails({
      profileId: 'profile-1',
      password: 'hidden',
      nested: {
        accessToken: 'hidden',
        values: [{ cookieValue: 'hidden', safe: 'visible' }],
      },
    })).toEqual({
      profileId: 'profile-1',
      password: '[REDACTED]',
      nested: {
        accessToken: '[REDACTED]',
        values: [{ cookieValue: '[REDACTED]', safe: 'visible' }],
      },
    });
  });
});
