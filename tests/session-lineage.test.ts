import { Prisma, ProfileStatus, UserRole } from '@prisma/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  abortOwnedSession,
  acquireSession,
  forceUnlockSession,
  sessionLockPrisma,
} from '../src/backend/services/session-lock.service';

function mockTransaction(transactionClient: object) {
  return vi.spyOn(sessionLockPrisma, '$transaction').mockImplementation((async (operation: unknown) => {
    if (typeof operation !== 'function') throw new Error('Expected an interactive transaction');
    const execute = operation as (client: object) => Promise<unknown>;
    return execute(transactionClient);
  }) as never);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('profile session lineage', () => {
  it('records the exact session identity atomically when acquiring a lock', async () => {
    const profile = {
      findUnique: vi.fn().mockResolvedValue({
        id: 'profile-1',
        status: ProfileStatus.ACTIVE,
        proxy: null,
      }),
      update: vi.fn().mockResolvedValue(undefined),
    };
    const sessionLock = {
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      create: vi.fn().mockResolvedValue(undefined),
    };
    const auditLog = { create: vi.fn().mockResolvedValue(undefined) };
    mockTransaction({ profile, sessionLock, auditLog });

    const acquired = await acquireSession({
      profileId: 'profile-1',
      userId: 'user-1',
      role: UserRole.ADMIN,
      clientId: 'desktop-1',
    });

    expect(profile.update).toHaveBeenCalledWith({
      where: { id: 'profile-1' },
      data: {
        status: ProfileStatus.LOCKED,
        lastUsedAt: expect.any(Date),
        lastSessionId: acquired.sessionId,
        lastSessionUserId: 'user-1',
        lastSessionClientId: 'desktop-1',
      },
    });
  });

  it('clears lineage when the owning client aborts a session', async () => {
    const sessionLock = {
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
      findUnique: vi.fn(),
    };
    const profile = { updateMany: vi.fn().mockResolvedValue({ count: 1 }) };
    const auditLog = { create: vi.fn().mockResolvedValue(undefined) };
    const transaction = mockTransaction({ sessionLock, profile, auditLog });

    await abortOwnedSession(
      'profile-1',
      { userId: 'user-1', role: UserRole.OPERATOR },
      'session-1',
      'desktop-1',
    );

    expect(profile.updateMany).toHaveBeenCalledWith({
      where: { id: 'profile-1', sessionLock: { is: null } },
      data: {
        status: ProfileStatus.ACTIVE,
        lastSessionId: null,
        lastSessionUserId: null,
        lastSessionClientId: null,
      },
    });
    expect(transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  });

  it('clears lineage when a manager force-unlocks a session', async () => {
    const sessionLock = { deleteMany: vi.fn().mockResolvedValue({ count: 1 }) };
    const profile = { updateMany: vi.fn().mockResolvedValue({ count: 1 }) };
    const auditLog = { create: vi.fn().mockResolvedValue(undefined) };
    const transaction = mockTransaction({ sessionLock, profile, auditLog });

    await expect(forceUnlockSession(
      'profile-1',
      { userId: 'manager-1', role: UserRole.MANAGER },
    )).resolves.toBe(true);

    expect(profile.updateMany).toHaveBeenNthCalledWith(1, {
      where: { id: 'profile-1' },
      data: {
        lastSessionId: null,
        lastSessionUserId: null,
        lastSessionClientId: null,
      },
    });
    expect(profile.updateMany).toHaveBeenNthCalledWith(2, {
      where: {
        id: 'profile-1',
        status: ProfileStatus.LOCKED,
        sessionLock: { is: null },
      },
      data: { status: ProfileStatus.ACTIVE },
    });
    expect(transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  });

  it('retries force-unlock after a serialization conflict', async () => {
    const sessionLock = { deleteMany: vi.fn().mockResolvedValue({ count: 1 }) };
    const profile = { updateMany: vi.fn().mockResolvedValue({ count: 1 }) };
    const auditLog = { create: vi.fn().mockResolvedValue(undefined) };
    const transaction = mockTransaction({ sessionLock, profile, auditLog });
    transaction.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError(
      'serialization conflict',
      { code: 'P2034', clientVersion: 'test' },
    ));

    await expect(forceUnlockSession(
      'profile-1',
      { userId: 'manager-1', role: UserRole.MANAGER },
    )).resolves.toBe(true);

    expect(transaction).toHaveBeenCalledTimes(2);
  });

  it('revokes retained lineage even when timeout cleanup already removed the lock', async () => {
    const sessionLock = { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) };
    const profile = { updateMany: vi.fn().mockResolvedValue({ count: 1 }) };
    const auditLog = { create: vi.fn().mockResolvedValue(undefined) };
    mockTransaction({ sessionLock, profile, auditLog });

    await expect(forceUnlockSession(
      'profile-1',
      { userId: 'manager-1', role: UserRole.MANAGER },
    )).resolves.toBe(false);

    expect(profile.updateMany).toHaveBeenCalledWith({
      where: { id: 'profile-1' },
      data: {
        lastSessionId: null,
        lastSessionUserId: null,
        lastSessionClientId: null,
      },
    });
    expect(auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'FORCE_UNLOCK_SESSION',
        details: { role: UserRole.MANAGER, released: false },
      }),
    });
  });
});
