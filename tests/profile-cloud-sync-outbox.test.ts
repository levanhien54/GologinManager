import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Prisma, PrismaClient } from '@prisma/client';
import { GologinCloudError } from '../src/backend/services/gologin-cloud.service';
import {
  markProfileCookieSyncPending,
  ProfileCloudSyncOutboxService,
} from '../src/backend/services/profile-cloud-sync-outbox.service';

function createHarness() {
  const profile = {
    findUnique: vi.fn(),
  };
  const profileCloudSyncOutbox = {
    deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
    findMany: vi.fn().mockResolvedValue([]),
    findUnique: vi.fn(),
    updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    upsert: vi.fn().mockResolvedValue(undefined),
  };
  const cloud = {
    updateCookies: vi.fn().mockResolvedValue(undefined),
  };
  const auditLog = {
    create: vi.fn().mockResolvedValue(undefined),
    findFirst: vi.fn().mockResolvedValue(null),
  };
  const tx = { auditLog, profileCloudSyncOutbox };
  const database = {
    $transaction: vi.fn(async (
      callback: (transaction: typeof tx) => Promise<unknown>,
    ) => callback(tx)),
    profile,
    profileCloudSyncOutbox,
  } as unknown as Pick<
    PrismaClient,
    '$transaction' | 'profile' | 'profileCloudSyncOutbox'
  >;
  const service = new ProfileCloudSyncOutboxService(database, cloud);

  return { auditLog, cloud, database, profile, profileCloudSyncOutbox, service };
}

beforeEach(() => {
  vi.useRealTimers();
});

describe('ProfileCloudSyncOutboxService', () => {
  it('upserts the desired cookie hash through the caller transaction', async () => {
    const { profileCloudSyncOutbox } = createHarness();
    const tx = { profileCloudSyncOutbox } as unknown as Prisma.TransactionClient;
    const requestedAt = new Date('2026-08-15T00:00:00.000Z');

    await markProfileCookieSyncPending(tx, 'profile-1', 'hash-1', requestedAt);

    expect(profileCloudSyncOutbox.upsert).toHaveBeenCalledWith({
      where: { profileId: 'profile-1' },
      create: { profileId: 'profile-1', cookieHash: 'hash-1', requestedAt },
      update: {
        cookieHash: 'hash-1',
        requestedAt,
        enqueuedAt: null,
        attemptCount: 0,
        lastAttemptAt: null,
        lastError: null,
      },
    });
  });

  it('uploads the current jar and acknowledges only the expected hash', async () => {
    const { auditLog, cloud, profile, profileCloudSyncOutbox, service } = createHarness();
    const requestedAt = new Date('2026-08-15T00:00:00.000Z');
    profileCloudSyncOutbox.findUnique.mockResolvedValue({ cookieHash: 'hash-1', requestedAt });
    auditLog.findFirst.mockResolvedValue({ id: 'audit-queue-1', userId: 'user-1' });
    profile.findUnique.mockResolvedValue({
      gologinId: 'cloud-1',
      cookieHash: 'hash-1',
      cachedCookies: [{
        name: 'sid',
        value: 'value',
        domain: '.example.com',
        path: '/',
        httpOnly: true,
        secure: true,
      }],
    });

    await service.syncPending('profile-1');

    expect(cloud.updateCookies).toHaveBeenCalledWith('cloud-1', [
      expect.objectContaining({ name: 'sid', value: 'value' }),
    ]);
    expect(profileCloudSyncOutbox.deleteMany).toHaveBeenCalledWith({
      where: { profileId: 'profile-1', cookieHash: 'hash-1', requestedAt },
    });
    expect(auditLog.findFirst).toHaveBeenCalledWith({
      where: {
        action: 'QUEUE_PROFILE_COOKIE_SYNC',
        entity: 'PROFILE',
        entityId: 'profile-1',
        AND: [
          {
            details: {
              path: ['requestedAt'],
              equals: requestedAt.toISOString(),
            },
          },
          {
            details: {
              path: ['cookieHash'],
              equals: 'hash-1',
            },
          },
        ],
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true, userId: true },
    });
    expect(auditLog.create).toHaveBeenCalledWith({
      data: {
        action: 'PROFILE_COOKIE_SYNC_DELIVERED',
        entity: 'PROFILE',
        entityId: 'profile-1',
        userId: 'user-1',
        details: {
          queueAuditId: 'audit-queue-1',
          cookieCount: 1,
          cookieHash: 'hash-1',
          requestedAt: requestedAt.toISOString(),
          delivery: 'gologin_cloud',
          deliveryStatus: 'succeeded',
        },
      },
    });
    expect(cloud.updateCookies.mock.invocationCallOrder[0]).toBeLessThan(
      auditLog.create.mock.invocationCallOrder[0] ?? Number.POSITIVE_INFINITY,
    );
  });

  it('makes every queued job consume the latest pending hash', async () => {
    const { cloud, profile, profileCloudSyncOutbox, service } = createHarness();
    profileCloudSyncOutbox.findUnique.mockResolvedValue({
      cookieHash: 'hash-2',
      requestedAt: new Date('2026-08-15T00:01:00.000Z'),
    });
    profile.findUnique.mockResolvedValue({
      gologinId: 'cloud-1',
      cookieHash: 'hash-2',
      cachedCookies: [],
    });

    await service.syncPending('profile-1');

    expect(cloud.updateCookies).toHaveBeenCalledWith('cloud-1', []);
    expect(profileCloudSyncOutbox.deleteMany).toHaveBeenCalledWith({
      where: {
        profileId: 'profile-1',
        cookieHash: 'hash-2',
        requestedAt: new Date('2026-08-15T00:01:00.000Z'),
      },
    });
  });

  it('records a bounded cloud failure and keeps the outbox row pending', async () => {
    const { auditLog, cloud, database, profile, profileCloudSyncOutbox, service } = createHarness();
    profileCloudSyncOutbox.findUnique.mockResolvedValue({
      cookieHash: 'hash-1',
      requestedAt: new Date('2026-08-15T00:00:00.000Z'),
    });
    profile.findUnique.mockResolvedValue({
      gologinId: 'cloud-1',
      cookieHash: 'hash-1',
      cachedCookies: [],
    });
    cloud.updateCookies.mockRejectedValue(new GologinCloudError('Cloud unavailable', 503));

    await expect(service.syncPending('profile-1')).rejects.toThrow('Cloud unavailable');

    expect(profileCloudSyncOutbox.updateMany).toHaveBeenCalledWith({
      where: {
        profileId: 'profile-1',
        cookieHash: 'hash-1',
        requestedAt: new Date('2026-08-15T00:00:00.000Z'),
      },
      data: {
        attemptCount: { increment: 1 },
        lastAttemptAt: expect.any(Date),
        lastError: 'CLOUD_ERROR: Cloud unavailable',
      },
    });
    expect(profileCloudSyncOutbox.deleteMany).not.toHaveBeenCalled();
    expect(database.$transaction).not.toHaveBeenCalled();
    expect(auditLog.create).not.toHaveBeenCalled();
  });

  it('does not audit delivery when a newer outbox version wins before acknowledgement', async () => {
    const { auditLog, cloud, profile, profileCloudSyncOutbox, service } = createHarness();
    profileCloudSyncOutbox.findUnique.mockResolvedValue({
      cookieHash: 'hash-1',
      requestedAt: new Date('2026-08-15T00:00:00.000Z'),
    });
    profile.findUnique.mockResolvedValue({
      gologinId: 'cloud-1',
      cookieHash: 'hash-1',
      cachedCookies: [],
    });
    profileCloudSyncOutbox.deleteMany.mockResolvedValue({ count: 0 });

    await service.syncPending('profile-1');

    expect(cloud.updateCookies).toHaveBeenCalledOnce();
    expect(auditLog.findFirst).not.toHaveBeenCalled();
    expect(auditLog.create).not.toHaveBeenCalled();
  });

  it('does not acknowledge a newer request that has the same cookie hash', async () => {
    const { auditLog, cloud, profile, profileCloudSyncOutbox, service } = createHarness();
    const requestedAt = new Date('2026-08-15T00:00:00.000Z');
    profileCloudSyncOutbox.findUnique.mockResolvedValue({ cookieHash: 'hash-1', requestedAt });
    profile.findUnique.mockResolvedValue({
      gologinId: 'cloud-1',
      cookieHash: 'hash-1',
      cachedCookies: [],
    });
    profileCloudSyncOutbox.deleteMany.mockResolvedValue({ count: 0 });

    await service.syncPending('profile-1');

    expect(profileCloudSyncOutbox.deleteMany).toHaveBeenCalledWith({
      where: { profileId: 'profile-1', cookieHash: 'hash-1', requestedAt },
    });
    expect(cloud.updateCookies).toHaveBeenCalledOnce();
    expect(auditLog.create).not.toHaveBeenCalled();
  });

  it('dispatches only missing or stale jobs and records the matching enqueue', async () => {
    const { profileCloudSyncOutbox, service } = createHarness();
    profileCloudSyncOutbox.findMany.mockResolvedValue([
      {
        profileId: 'profile-1',
        cookieHash: 'hash-1',
        requestedAt: new Date('2026-08-15T00:00:00.000Z'),
      },
    ]);
    const addJob = vi.fn().mockResolvedValue({ id: 'job-1' });

    await expect(service.dispatchPending(addJob)).resolves.toBe(1);

    expect(profileCloudSyncOutbox.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        OR: [
          { enqueuedAt: null },
          { enqueuedAt: { lt: expect.any(Date) } },
        ],
      },
      take: 100,
    }));
    expect(addJob).toHaveBeenCalledWith(
      'syncProfileCookies',
      { profileId: 'profile-1' },
      expect.objectContaining({
        jobKey: 'sync-profile-cookies:profile-1',
        queueName: 'sync-profile-cookies:profile-1',
      }),
    );
    expect(profileCloudSyncOutbox.updateMany).toHaveBeenCalledWith({
      where: {
        profileId: 'profile-1',
        cookieHash: 'hash-1',
        requestedAt: new Date('2026-08-15T00:00:00.000Z'),
      },
      data: { enqueuedAt: expect.any(Date) },
    });
  });
});
