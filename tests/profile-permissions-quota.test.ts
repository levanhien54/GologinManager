import { describe, expect, it, vi, beforeEach } from 'vitest';
import { ProfileStatus, UserRole } from '@prisma/client';
import { acquireSession, SessionLockError } from '../src/backend/services/session-lock.service';
import { prisma } from '../src/backend/database/prisma';

vi.mock('../src/backend/database/prisma', () => ({
  prisma: {
    $transaction: vi.fn(),
    sessionLock: {
      count: vi.fn(),
      deleteMany: vi.fn(),
      create: vi.fn(),
    },
    profile: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    auditLog: {
      create: vi.fn(),
    },
  },
}));

describe('Profile Permissions & Concurrent Launch Quota', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects launch when OPERATOR has reached maximum concurrent quota (10 profiles)', async () => {
    const mockTx = {
      profile: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'p-1',
          status: ProfileStatus.ACTIVE,
          name: 'Profile 1',
          proxy: null,
          cachedCookies: [],
          userAgent: 'Mozilla/5.0',
          permissions: [{ canLaunch: true }],
        }),
        update: vi.fn(),
      },
      profilePermission: {
        findUnique: vi.fn().mockResolvedValue({ canLaunch: true }),
      },
      sessionLock: {
        count: vi.fn().mockResolvedValue(10), // already 10 active
        deleteMany: vi.fn(),
        create: vi.fn(),
      },
      auditLog: {
        create: vi.fn(),
      },
    };

    (prisma.$transaction as unknown as ReturnType<typeof vi.fn>).mockImplementation((callback: (tx: unknown) => unknown) =>
      callback(mockTx),
    );

    await expect(
      acquireSession({
        profileId: 'p-1',
        userId: 'op-123',
        clientId: 'client-node-1',
        clientIp: '127.0.0.1',
        role: UserRole.OPERATOR,
      }),
    ).rejects.toThrowError(SessionLockError);

    expect(mockTx.sessionLock.count).toHaveBeenCalledWith({
      where: {
        userId: 'op-123',
        expiresAt: { gt: expect.any(Date) },
      },
    });
  });

  it('allows launch when OPERATOR is below quota (e.g. 3 active profiles)', async () => {
    const mockTx = {
      profile: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'p-1',
          status: ProfileStatus.ACTIVE,
          name: 'Profile 1',
          proxy: null,
          cachedCookies: [],
          userAgent: 'Mozilla/5.0',
          permissions: [{ canLaunch: true }],
        }),
        update: vi.fn(),
      },
      profilePermission: {
        findUnique: vi.fn().mockResolvedValue({ canLaunch: true }),
      },
      sessionLock: {
        count: vi.fn().mockResolvedValue(3), // only 3 active
        deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
        create: vi.fn().mockResolvedValue({ id: 'lock-1' }),
      },
      auditLog: {
        create: vi.fn().mockResolvedValue({ id: 'log-1' }),
      },
    };

    (prisma.$transaction as unknown as ReturnType<typeof vi.fn>).mockImplementation((callback: (tx: unknown) => unknown) =>
      callback(mockTx),
    );

    const result = await acquireSession({
      profileId: 'p-1',
      userId: 'op-123',
      clientId: 'client-node-1',
      clientIp: '127.0.0.1',
      role: UserRole.OPERATOR,
    });

    expect(result.sessionId).toBeDefined();
    expect(mockTx.sessionLock.create).toHaveBeenCalled();
  });

  it('bypasses operator quota when role is ADMIN', async () => {
    const mockTx = {
      profile: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'p-admin',
          status: ProfileStatus.ACTIVE,
          name: 'Admin Profile',
          proxy: null,
          cachedCookies: [],
          userAgent: 'Mozilla/5.0',
        }),
        update: vi.fn(),
      },
      sessionLock: {
        count: vi.fn().mockResolvedValue(25), // 25 active sessions
        deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
        create: vi.fn().mockResolvedValue({ id: 'lock-admin' }),
      },
      auditLog: {
        create: vi.fn().mockResolvedValue({ id: 'log-1' }),
      },
    };

    (prisma.$transaction as unknown as ReturnType<typeof vi.fn>).mockImplementation((callback: (tx: unknown) => unknown) =>
      callback(mockTx),
    );

    const result = await acquireSession({
      profileId: 'p-admin',
      userId: 'admin-1',
      clientId: 'client-admin',
      clientIp: '127.0.0.1',
      role: UserRole.ADMIN,
    });

    expect(result.sessionId).toBeDefined();
    expect(mockTx.sessionLock.count).not.toHaveBeenCalled(); // Admin has no quota check
  });
});
