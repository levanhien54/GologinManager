import { Prisma, ProfileStatus } from '@prisma/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cleanupStaleSessions,
  sessionLockPrisma,
} from '../src/backend/services/session-lock.service';

const now = new Date('2026-08-14T08:00:00.000Z');
const candidate = { id: 'lock-old', profileId: 'profile-1', sessionId: 'ses-old' };

function arrangeCleanup(replacementLock: { id: string } | null) {
  const findFirst = vi.fn().mockResolvedValue({ id: candidate.id });
  const deleteMany = vi.fn().mockResolvedValue({ count: 1 });
  const findUnique = vi.fn().mockResolvedValue(replacementLock);
  const updateMany = vi.fn().mockResolvedValue({ count: 1 });
  const transactionClient = {
    sessionLock: { findFirst, deleteMany, findUnique },
    profile: { updateMany },
  };

  vi.spyOn(sessionLockPrisma.sessionLock, 'findMany').mockResolvedValue([candidate] as never);
  const transaction = vi.spyOn(sessionLockPrisma, '$transaction');
  transaction.mockImplementation((async (operation: unknown) => {
    if (typeof operation !== 'function') throw new Error('Expected an interactive transaction');
    const execute = operation as (client: typeof transactionClient) => Promise<unknown>;
    return execute(transactionClient);
  }) as never);

  return { transaction, findFirst, deleteMany, findUnique, updateMany };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('stale session cleanup', () => {
  it('deletes and unlocks a stale session without clearing its durable lineage', async () => {
    const { transaction, updateMany } = arrangeCleanup(null);

    await expect(cleanupStaleSessions(now)).resolves.toEqual({ count: 1, sessionIds: [candidate.sessionId] });

    expect(transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    expect(updateMany).toHaveBeenCalledWith({
      where: {
        id: candidate.profileId,
        status: ProfileStatus.LOCKED,
        sessionLock: { is: null },
      },
      data: { status: ProfileStatus.ACTIVE },
    });
  });

  it('does not mark the profile active when a replacement lock is present', async () => {
    const { updateMany } = arrangeCleanup({ id: 'lock-new' });

    await expect(cleanupStaleSessions(now)).resolves.toEqual({ count: 1, sessionIds: [candidate.sessionId] });

    expect(updateMany).not.toHaveBeenCalled();
  });

  it('retries a P2034 serialization conflict', async () => {
    const { transaction } = arrangeCleanup(null);
    const executeTransaction = transaction.getMockImplementation();
    if (!executeTransaction) throw new Error('Transaction mock was not configured');
    transaction
      .mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError('serialization conflict', {
        code: 'P2034',
        clientVersion: 'test',
      }))
      .mockImplementation(executeTransaction);

    await expect(cleanupStaleSessions(now)).resolves.toEqual({ count: 1, sessionIds: [candidate.sessionId] });

    expect(transaction).toHaveBeenCalledTimes(2);
  });
});
