import { Prisma, type PrismaClient } from '@prisma/client';
import { hashCookies, readStoredCookies } from './cookie-state.service';
import {
  markProfileCookieSyncPending,
  nudgeProfileCookieSync,
} from './profile-cloud-sync-outbox.service';

const MANUAL_SYNC_TRANSACTION_ATTEMPTS = 3;

type ManualCookieSyncDatabase = Pick<PrismaClient, '$transaction'>;
type CookieSyncNudger = (profileId: string, cookieHash: string) => Promise<boolean>;

type ManualProfileCookieSyncErrorCode =
  | 'PROFILE_NOT_FOUND'
  | 'COOKIE_STATE_MISSING'
  | 'INVALID_COOKIE_STATE';

export interface ManualProfileCookieSyncResult {
  cookiesQueued: number;
  queued: true;
  jobDispatched: boolean;
  queueAuditId: string;
}

interface PendingManualSync {
  cookieCount: number;
  cookieHash: string;
  queueAuditId: string;
}

export class ManualProfileCookieSyncError extends Error {
  constructor(
    readonly code: ManualProfileCookieSyncErrorCode,
    message: string,
    readonly statusCode: 404 | 409 | 422,
  ) {
    super(message);
    this.name = 'ManualProfileCookieSyncError';
  }
}

function isRetryableTransactionRace(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034';
}

async function persistManualSyncRequest(
  database: ManualCookieSyncDatabase,
  profileId: string,
  userId: string,
  requestedAt: Date,
): Promise<PendingManualSync> {
  return database.$transaction(async (tx) => {
    const profile = await tx.profile.findUnique({
      where: { id: profileId },
      select: { id: true, cachedCookies: true, cookieHash: true },
    });
    if (!profile) {
      throw new ManualProfileCookieSyncError(
        'PROFILE_NOT_FOUND',
        'Profile not found',
        404,
      );
    }
    if (profile.cachedCookies === null) {
      throw new ManualProfileCookieSyncError(
        'COOKIE_STATE_MISSING',
        'The profile has no captured cookie state to synchronize',
        409,
      );
    }

    let cookies: ReturnType<typeof readStoredCookies>;
    try {
      cookies = readStoredCookies(profile.cachedCookies);
    } catch {
      throw new ManualProfileCookieSyncError(
        'INVALID_COOKIE_STATE',
        'Stored cookies failed validation and were not queued for GoLogin Cloud',
        422,
      );
    }

    const cookieHash = hashCookies(cookies);
    if (profile.cookieHash !== cookieHash) {
      await tx.profile.update({
        where: { id: profile.id },
        data: { cookieHash },
      });
    }
    await markProfileCookieSyncPending(tx, profile.id, cookieHash, requestedAt);
    const queueAudit = await tx.auditLog.create({
      data: {
        action: 'QUEUE_PROFILE_COOKIE_SYNC',
        entity: 'PROFILE',
        entityId: profile.id,
        userId,
        details: {
          cookieCount: cookies.length,
          delivery: 'profile_cloud_sync_outbox',
          deliveryStatus: 'queued',
          cookieHash,
          requestedAt: requestedAt.toISOString(),
        },
      },
      select: { id: true },
    });

    return { cookieCount: cookies.length, cookieHash, queueAuditId: queueAudit.id };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

export async function queueManualProfileCookieSync(
  database: ManualCookieSyncDatabase,
  profileId: string,
  userId: string,
  nudgeCookieSync: CookieSyncNudger = nudgeProfileCookieSync,
): Promise<ManualProfileCookieSyncResult> {
  let pending: PendingManualSync | undefined;
  let lastError: unknown;
  const requestedAt = new Date();

  for (let attempt = 0; attempt < MANUAL_SYNC_TRANSACTION_ATTEMPTS; attempt += 1) {
    try {
      pending = await persistManualSyncRequest(database, profileId, userId, requestedAt);
      break;
    } catch (error: unknown) {
      lastError = error;
      if (!isRetryableTransactionRace(error) || attempt + 1 >= MANUAL_SYNC_TRANSACTION_ATTEMPTS) {
        throw error;
      }
    }
  }

  if (!pending) {
    throw lastError ?? new Error('Unable to queue profile cookie synchronization');
  }

  const jobDispatched = await nudgeCookieSync(profileId, pending.cookieHash);
  return {
    cookiesQueued: pending.cookieCount,
    queued: true,
    jobDispatched,
    queueAuditId: pending.queueAuditId,
  };
}
