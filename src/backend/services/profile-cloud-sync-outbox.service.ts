import { Prisma, type PrismaClient } from '@prisma/client';
import { quickAddJob, type AddJobFunction, type TaskSpec } from 'graphile-worker';
import { readStoredCookies } from './cookie-state.service';
import {
  GologinCloudError,
  GologinCloudService,
  gologinCloudService,
} from './gologin-cloud.service';
import { prisma } from '../database/prisma';

const COOKIE_SYNC_TASK = 'syncProfileCookies';
const DISPATCH_BATCH_SIZE = 100;
const ENQUEUE_STALE_AFTER_MS = 15 * 60 * 1_000;

type ProfileCloudSyncDatabase = Pick<
  PrismaClient,
  '$transaction' | 'profile' | 'profileCloudSyncOutbox'
>;

function cookieSyncJobSpec(profileId: string): TaskSpec {
  return {
    jobKey: `sync-profile-cookies:${profileId}`,
    jobKeyMode: 'replace',
    queueName: `sync-profile-cookies:${profileId}`,
    maxAttempts: 25,
  };
}

function persistedError(error: unknown): string {
  if (error instanceof GologinCloudError) {
    return `${error.code}: ${error.message}`.slice(0, 2_000);
  }
  return 'Cookie synchronization failed';
}

export async function markProfileCookieSyncPending(
  tx: Prisma.TransactionClient,
  profileId: string,
  cookieHash: string,
  requestedAt = new Date(),
): Promise<void> {
  await tx.profileCloudSyncOutbox.upsert({
    where: { profileId },
    create: { profileId, cookieHash, requestedAt },
    update: {
      cookieHash,
      requestedAt,
      enqueuedAt: null,
      attemptCount: 0,
      lastAttemptAt: null,
      lastError: null,
    },
  });
}

export async function nudgeProfileCookieSync(
  profileId: string,
  cookieHash: string,
): Promise<boolean> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) return false;

  try {
    await quickAddJob(
      { connectionString },
      COOKIE_SYNC_TASK,
      { profileId },
      cookieSyncJobSpec(profileId),
    );
    await prisma.profileCloudSyncOutbox.updateMany({
      where: { profileId, cookieHash },
      data: { enqueuedAt: new Date() },
    });
    return true;
  } catch {
    console.warn(`[CloudSyncOutbox] Immediate enqueue failed for profile ${profileId}`);
    return false;
  }
}

export class ProfileCloudSyncOutboxService {
  constructor(
    private readonly database: ProfileCloudSyncDatabase = prisma,
    private readonly cloud: Pick<GologinCloudService, 'updateCookies'> = gologinCloudService,
  ) {}

  async dispatchPending(addJob: AddJobFunction): Promise<number> {
    const staleBefore = new Date(Date.now() - ENQUEUE_STALE_AFTER_MS);
    const pending = await this.database.profileCloudSyncOutbox.findMany({
      where: {
        OR: [
          { enqueuedAt: null },
          { enqueuedAt: { lt: staleBefore } },
        ],
      },
      orderBy: { requestedAt: 'asc' },
      take: DISPATCH_BATCH_SIZE,
      select: { profileId: true, cookieHash: true, requestedAt: true },
    });
    for (const item of pending) {
      await addJob(
        COOKIE_SYNC_TASK,
        { profileId: item.profileId },
        cookieSyncJobSpec(item.profileId),
      );
      await this.database.profileCloudSyncOutbox.updateMany({
        where: {
          profileId: item.profileId,
          cookieHash: item.cookieHash,
          requestedAt: item.requestedAt,
        },
        data: { enqueuedAt: new Date() },
      });
    }
    return pending.length;
  }

  async syncPending(profileId: string): Promise<void> {
    const pending = await this.database.profileCloudSyncOutbox.findUnique({
      where: { profileId },
      select: { cookieHash: true, requestedAt: true },
    });
    if (!pending) return;

    const profile = await this.database.profile.findUnique({
      where: { id: profileId },
      select: { gologinId: true, cachedCookies: true, cookieHash: true },
    });
    if (!profile) {
      await this.database.profileCloudSyncOutbox.deleteMany({
        where: { profileId, cookieHash: pending.cookieHash },
      });
      return;
    }
    if (profile.cookieHash !== pending.cookieHash) return;

    try {
      const cookies = readStoredCookies(profile.cachedCookies);
      await this.cloud.updateCookies(profile.gologinId, cookies);

      await this.database.$transaction(async (tx) => {
        // The delete is the acknowledgement and version guard. Only its winner
        // may record delivery; a newer cookie hash must remain pending.
        const acknowledged = await tx.profileCloudSyncOutbox.deleteMany({
          where: {
            profileId,
            cookieHash: pending.cookieHash,
            requestedAt: pending.requestedAt,
          },
        });
        if (acknowledged.count === 0) return;

        const queueAudit = await tx.auditLog.findFirst({
          where: {
            action: 'QUEUE_PROFILE_COOKIE_SYNC',
            entity: 'PROFILE',
            entityId: profileId,
            AND: [
              {
                details: {
                  path: ['requestedAt'],
                  equals: pending.requestedAt.toISOString(),
                },
              },
              {
                details: {
                  path: ['cookieHash'],
                  equals: pending.cookieHash,
                },
              },
            ],
          },
          orderBy: { createdAt: 'desc' },
          select: { id: true, userId: true },
        });
        if (!queueAudit) return;

        await tx.auditLog.create({
          data: {
            action: 'PROFILE_COOKIE_SYNC_DELIVERED',
            entity: 'PROFILE',
            entityId: profileId,
            userId: queueAudit.userId,
            details: {
              queueAuditId: queueAudit.id,
              cookieCount: cookies.length,
              cookieHash: pending.cookieHash,
              requestedAt: pending.requestedAt.toISOString(),
              delivery: 'gologin_cloud',
              deliveryStatus: 'succeeded',
            },
          },
        });
      });
    } catch (error: unknown) {
      await this.database.profileCloudSyncOutbox.updateMany({
        where: {
          profileId,
          cookieHash: pending.cookieHash,
          requestedAt: pending.requestedAt,
        },
        data: {
          attemptCount: { increment: 1 },
          lastAttemptAt: new Date(),
          lastError: persistedError(error),
        },
      });
      throw error;
    }
  }
}
