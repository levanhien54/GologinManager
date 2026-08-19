import { Prisma, type PrismaClient } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { hashCookies } from '../src/backend/services/cookie-state.service';
import {
  queueManualProfileCookieSync,
} from '../src/backend/services/manual-profile-cookie-sync.service';

const oldCookies = [{
  name: 'sid',
  value: 'old',
  domain: '.example.com',
  path: '/',
  httpOnly: true,
  secure: true,
}];
const newCookies = [{
  name: 'sid',
  value: 'new',
  domain: '.example.com',
  path: '/',
  httpOnly: true,
  secure: true,
}];

function createHarness() {
  const profile = {
    findUnique: vi.fn(),
    update: vi.fn().mockResolvedValue(undefined),
  };
  const profileCloudSyncOutbox = {
    upsert: vi.fn().mockResolvedValue(undefined),
  };
  const auditLog = {
    create: vi.fn().mockResolvedValue({ id: 'audit-queue-1' }),
  };
  const tx = { profile, profileCloudSyncOutbox, auditLog };
  const database = {
    $transaction: vi.fn(async (
      callback: (transaction: typeof tx) => Promise<unknown>,
    ) => callback(tx)),
  } as unknown as Pick<PrismaClient, '$transaction'>;
  const nudge = vi.fn().mockResolvedValue(true);

  return { auditLog, database, nudge, profile, profileCloudSyncOutbox, tx };
}

describe('queueManualProfileCookieSync', () => {
  it('atomically records the current cookie version and queues a profile-only job', async () => {
    const { auditLog, database, nudge, profile, profileCloudSyncOutbox } = createHarness();
    const cookieHash = hashCookies(newCookies);
    profile.findUnique.mockResolvedValue({
      id: 'profile-1',
      cachedCookies: newCookies,
      cookieHash: 'legacy-hash',
    });

    await expect(queueManualProfileCookieSync(
      database,
      'profile-1',
      'user-1',
      nudge,
    )).resolves.toEqual({
      cookiesQueued: 1,
      queued: true,
      jobDispatched: true,
      queueAuditId: 'audit-queue-1',
    });

    expect(profile.update).toHaveBeenCalledWith({
      where: { id: 'profile-1' },
      data: { cookieHash },
    });
    expect(profileCloudSyncOutbox.upsert).toHaveBeenCalledWith({
      where: { profileId: 'profile-1' },
      create: {
        profileId: 'profile-1',
        cookieHash,
        requestedAt: expect.any(Date),
      },
      update: {
        cookieHash,
        requestedAt: expect.any(Date),
        enqueuedAt: null,
        attemptCount: 0,
        lastAttemptAt: null,
        lastError: null,
      },
    });
    expect(auditLog.create).toHaveBeenCalledWith({
      data: {
        action: 'QUEUE_PROFILE_COOKIE_SYNC',
        entity: 'PROFILE',
        entityId: 'profile-1',
        userId: 'user-1',
        details: {
          cookieCount: 1,
          delivery: 'profile_cloud_sync_outbox',
          deliveryStatus: 'queued',
          cookieHash,
          requestedAt: expect.any(String),
        },
      },
      select: { id: true },
    });
    expect(nudge).toHaveBeenCalledWith('profile-1', cookieHash);
  });

  it('reports durable queueing even when the immediate worker nudge fails', async () => {
    const { database, nudge, profile } = createHarness();
    profile.findUnique.mockResolvedValue({
      id: 'profile-1',
      cachedCookies: newCookies,
      cookieHash: hashCookies(newCookies),
    });
    nudge.mockResolvedValue(false);

    await expect(queueManualProfileCookieSync(
      database,
      'profile-1',
      'user-1',
      nudge,
    )).resolves.toEqual({
      cookiesQueued: 1,
      queued: true,
      jobDispatched: false,
      queueAuditId: 'audit-queue-1',
    });
  });

  it('retries a serialization race and nudges only the cookie version that committed', async () => {
    const { database, nudge, profile, tx } = createHarness();
    const oldHash = hashCookies(oldCookies);
    const newHash = hashCookies(newCookies);
    profile.findUnique
      .mockResolvedValueOnce({ id: 'profile-1', cachedCookies: oldCookies, cookieHash: oldHash })
      .mockResolvedValueOnce({ id: 'profile-1', cachedCookies: newCookies, cookieHash: newHash });

    const transaction = vi.mocked(database.$transaction);
    transaction
      .mockImplementationOnce(async (callback) => {
        await callback(tx as never);
        throw new Prisma.PrismaClientKnownRequestError('Concurrent cookie update', {
          code: 'P2034',
          clientVersion: '6.19.3',
        });
      })
      .mockImplementationOnce(async (callback) => callback(tx as never));

    await queueManualProfileCookieSync(database, 'profile-1', 'user-1', nudge);

    expect(transaction).toHaveBeenCalledTimes(2);
    expect(nudge).toHaveBeenCalledTimes(1);
    expect(nudge).toHaveBeenCalledWith('profile-1', newHash);
    expect(nudge).not.toHaveBeenCalledWith('profile-1', oldHash);
  });

  it('rejects an invalid stored jar without creating an outbox request', async () => {
    const { database, nudge, profile, profileCloudSyncOutbox } = createHarness();
    profile.findUnique.mockResolvedValue({
      id: 'profile-1',
      cachedCookies: [{ invalid: true }],
      cookieHash: null,
    });

    await expect(queueManualProfileCookieSync(
      database,
      'profile-1',
      'user-1',
      nudge,
    )).rejects.toMatchObject({
      code: 'INVALID_COOKIE_STATE',
      statusCode: 422,
    });

    expect(profileCloudSyncOutbox.upsert).not.toHaveBeenCalled();
    expect(nudge).not.toHaveBeenCalled();
  });
});
