import { createHash } from 'node:crypto';
import { Prisma, ProfileStatus, type PrismaClient } from '@prisma/client';
import type { StopSessionPayload } from '@shared/types/session.types';
import {
  hashCookies,
  normalizeCookies,
  normalizeLocalStorage,
  readStoredCookies,
} from './cookie-state.service';
import {
  markProfileCookieSyncPending,
  nudgeProfileCookieSync,
} from './profile-cloud-sync-outbox.service';
import { SessionLockError } from './session-lock.service';
import { prisma } from '../database/prisma';

const STOP_TRANSACTION_ATTEMPTS = 3;
const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1_000;
export const SESSION_STOP_RECEIPT_RETENTION_DAYS = 30;

const stopReceiptSelect = {
  stopRequestId: true,
  sessionId: true,
  profileId: true,
  userId: true,
  clientId: true,
  payloadHash: true,
  cookiesChanged: true,
} satisfies Prisma.SessionStopReceiptSelect;

type StopReceipt = Prisma.SessionStopReceiptGetPayload<{ select: typeof stopReceiptSelect }>;
type SessionStopDatabase = Pick<
  PrismaClient,
  '$transaction' | 'sessionStopReceipt' | 'profileCloudSyncOutbox'
>;
type CookieSyncNudger = (profileId: string, cookieHash: string) => Promise<boolean>;

export interface FinalizeSessionStopInput extends StopSessionPayload {
  profileId: string;
  userId: string;
}

export interface FinalizeSessionStopResult {
  stopRequestId: string;
  disposition: 'committed' | 'already_committed';
  alreadyCommitted: boolean;
  cookiesChanged: boolean;
  cookieSyncPending: boolean;
  cookieSyncQueued: boolean;
}

interface NormalizedStopInput {
  cookies: ReturnType<typeof normalizeCookies> | undefined;
  localStorage: ReturnType<typeof normalizeLocalStorage>;
  nextCookieHash: string | undefined;
  payloadHash: string;
}

interface StopTransactionResult extends Omit<FinalizeSessionStopResult, 'cookieSyncQueued'> {
  cookieHashToSync: string | undefined;
}

export class SessionStopError extends Error {
  readonly code = 'STOP_REPLAY_CONFLICT';
  readonly statusCode = 409;

  constructor(message = 'Stop request conflicts with an already committed session stop') {
    super(message);
    this.name = 'SessionStopError';
  }
}

function normalizeStopInput(input: FinalizeSessionStopInput): NormalizedStopInput {
  const cookies = input.cookies === undefined ? undefined : normalizeCookies(input.cookies);
  const localStorage = normalizeLocalStorage(input.localStorage);
  const nextCookieHash = cookies === undefined ? undefined : hashCookies(cookies);
  const canonicalPayload = {
    version: 1,
    sessionId: input.sessionId,
    clientId: input.clientId,
    cookies: cookies ?? null,
    localStorage: localStorage ?? null,
    durationSeconds: input.durationSeconds ?? null,
  };

  return {
    cookies,
    localStorage,
    nextCookieHash,
    payloadHash: createHash('sha256')
      .update(JSON.stringify(canonicalPayload), 'utf8')
      .digest('hex'),
  };
}

function assertMatchingReceipt(
  receipt: StopReceipt,
  input: FinalizeSessionStopInput,
  payloadHash: string,
): void {
  if (
    receipt.sessionId !== input.sessionId
    || receipt.profileId !== input.profileId
    || receipt.userId !== input.userId
    || receipt.clientId !== input.clientId
    || receipt.payloadHash !== payloadHash
  ) {
    throw new SessionStopError();
  }
}

function resolveReceipt(
  receipts: readonly StopReceipt[],
  input: FinalizeSessionStopInput,
  payloadHash: string,
): StopReceipt | null {
  if (receipts.length === 0) return null;
  for (const receipt of receipts) {
    assertMatchingReceipt(receipt, input, payloadHash);
  }

  const receipt = receipts[0];
  if (receipts.some((candidate) => candidate.stopRequestId !== receipt.stopRequestId)) {
    throw new SessionStopError();
  }
  return receipt;
}

function isRetryableStopRace(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError
    && (error.code === 'P2034' || error.code === 'P2002');
}

function replayResult(
  receipt: StopReceipt,
  cookieHashToSync: string | undefined,
): StopTransactionResult {
  return {
    stopRequestId: receipt.stopRequestId,
    disposition: 'already_committed',
    alreadyCommitted: true,
    cookiesChanged: receipt.cookiesChanged,
    cookieSyncPending: cookieHashToSync !== undefined,
    cookieHashToSync,
  };
}

function matchesSessionLineage(
  profile: {
    lastSessionId: string | null;
    lastSessionUserId: string | null;
    lastSessionClientId: string | null;
  },
  input: FinalizeSessionStopInput,
): boolean {
  return profile.lastSessionId === input.sessionId
    && profile.lastSessionUserId === input.userId
    && profile.lastSessionClientId === input.clientId;
}

export class SessionStopService {
  constructor(
    private readonly database: SessionStopDatabase = prisma,
    private readonly nudgeCookieSync: CookieSyncNudger = nudgeProfileCookieSync,
  ) {}

  async pruneReceipts(now = new Date()): Promise<number> {
    const committedBefore = new Date(
      now.getTime() - SESSION_STOP_RECEIPT_RETENTION_DAYS * MILLISECONDS_PER_DAY,
    );
    const deleted = await this.database.sessionStopReceipt.deleteMany({
      where: { committedAt: { lt: committedBefore } },
    });
    return deleted.count;
  }

  async finalize(input: FinalizeSessionStopInput): Promise<FinalizeSessionStopResult> {
    const normalized = normalizeStopInput(input);
    let result: StopTransactionResult | undefined;
    let lastError: unknown;

    for (let attempt = 0; attempt < STOP_TRANSACTION_ATTEMPTS; attempt += 1) {
      try {
        result = await this.finalizeTransaction(input, normalized);
        break;
      } catch (error: unknown) {
        lastError = error;

        // A concurrent commit can release the lock before this transaction's
        // snapshot observes its receipt. Re-read outside that snapshot before
        // surfacing an ownership/expiry error.
        if (error instanceof SessionLockError) {
          const replay = await this.findCommittedReplay(input, normalized.payloadHash);
          if (replay) {
            result = replay;
            break;
          }
        }

        if (isRetryableStopRace(error) && attempt + 1 < STOP_TRANSACTION_ATTEMPTS) {
          continue;
        }
        if (isRetryableStopRace(error)) {
          const replay = await this.findCommittedReplay(input, normalized.payloadHash);
          if (replay) {
            result = replay;
            break;
          }
        }
        throw error;
      }
    }

    if (!result) {
      throw lastError ?? new Error('Unable to finalize session stop');
    }

    const cookieSyncQueued = result.cookieHashToSync
      ? await this.nudgeCookieSync(input.profileId, result.cookieHashToSync)
      : false;

    return {
      stopRequestId: result.stopRequestId,
      disposition: result.disposition,
      alreadyCommitted: result.alreadyCommitted,
      cookiesChanged: result.cookiesChanged,
      cookieSyncPending: result.cookieSyncPending,
      cookieSyncQueued,
    };
  }

  private async findCommittedReplay(
    input: FinalizeSessionStopInput,
    payloadHash: string,
  ): Promise<StopTransactionResult | null> {
    const receipts = await this.database.sessionStopReceipt.findMany({
      where: {
        OR: [
          { stopRequestId: input.stopRequestId },
          { sessionId: input.sessionId },
        ],
      },
      select: stopReceiptSelect,
    });
    const receipt = resolveReceipt(receipts, input, payloadHash);
    if (!receipt) return null;

    const pending = await this.database.profileCloudSyncOutbox.findUnique({
      where: { profileId: input.profileId },
      select: { cookieHash: true },
    });
    return replayResult(receipt, pending?.cookieHash);
  }

  private async finalizeTransaction(
    input: FinalizeSessionStopInput,
    normalized: NormalizedStopInput,
  ): Promise<StopTransactionResult> {
    return this.database.$transaction(async (tx) => {
      const receipts = await tx.sessionStopReceipt.findMany({
        where: {
          OR: [
            { stopRequestId: input.stopRequestId },
            { sessionId: input.sessionId },
          ],
        },
        select: stopReceiptSelect,
      });
      const receipt = resolveReceipt(receipts, input, normalized.payloadHash);
      if (receipt) {
        const pending = await tx.profileCloudSyncOutbox.findUnique({
          where: { profileId: input.profileId },
          select: { cookieHash: true },
        });
        return replayResult(receipt, pending?.cookieHash);
      }

      const now = new Date();
      const released = await tx.sessionLock.deleteMany({
        where: {
          profileId: input.profileId,
          sessionId: input.sessionId,
          userId: input.userId,
          clientId: input.clientId,
        },
      });
      if (released.count === 0) {
        const lock = await tx.sessionLock.findUnique({ where: { profileId: input.profileId } });
        if (lock) {
          throw new SessionLockError(
            'SESSION_NOT_OWNER',
            'Session is not owned by this client',
            409,
            lock,
          );
        }
      }

      const profile = await tx.profile.findUnique({
        where: { id: input.profileId },
        select: {
          cachedCookies: true,
          cookieHash: true,
          lastSessionId: true,
          lastSessionUserId: true,
          lastSessionClientId: true,
        },
      });
      if (!profile) {
        throw new SessionLockError('PROFILE_NOT_FOUND', 'Profile not found', 404);
      }
      if (released.count === 0 && !matchesSessionLineage(profile, input)) {
        if (profile.lastSessionId !== null) {
          throw new SessionLockError(
            'SESSION_NOT_OWNER',
            'Session was superseded by a newer client session',
            409,
          );
        }
        throw new SessionLockError('SESSION_EXPIRED', 'Session has expired', 404);
      }

      let cookiesChanged = false;
      if (normalized.cookies !== undefined && normalized.nextCookieHash !== undefined) {
        let previousCookieHash: string | undefined;
        let storedCookiesValid = true;
        try {
          const storedCookies = readStoredCookies(profile.cachedCookies);
          previousCookieHash = profile.cookieHash ?? hashCookies(storedCookies);
        } catch (error: unknown) {
          storedCookiesValid = false;
          console.warn(
            `[SessionStop] Replacing invalid stored cookie state for ${input.profileId}`,
            error instanceof Error ? error.message : 'Unknown cookie state error',
          );
        }
        cookiesChanged = !storedCookiesValid || previousCookieHash !== normalized.nextCookieHash;
      }

      const profileUpdate: Prisma.ProfileUpdateInput = {
        updatedAt: now,
        lastSessionId: null,
        lastSessionUserId: null,
        lastSessionClientId: null,
        ...(cookiesChanged && normalized.cookies !== undefined && normalized.nextCookieHash !== undefined
          ? {
              cachedCookies: normalized.cookies as unknown as Prisma.InputJsonValue,
              cookieHash: normalized.nextCookieHash,
            }
          : {}),
        ...(normalized.localStorage !== undefined
          ? { cachedLocalStorage: normalized.localStorage as unknown as Prisma.InputJsonValue }
          : {}),
      };
      await tx.profile.update({
        where: { id: input.profileId },
        data: profileUpdate,
      });
      await tx.profile.updateMany({
        where: {
          id: input.profileId,
          status: ProfileStatus.LOCKED,
          sessionLock: { is: null },
        },
        data: { status: ProfileStatus.ACTIVE },
      });

      let cookieHashToSync: string | undefined;
      if (cookiesChanged && normalized.nextCookieHash !== undefined) {
        await markProfileCookieSyncPending(
          tx,
          input.profileId,
          normalized.nextCookieHash,
          now,
        );
        cookieHashToSync = normalized.nextCookieHash;
      } else {
        const pending = await tx.profileCloudSyncOutbox.findUnique({
          where: { profileId: input.profileId },
          select: { cookieHash: true },
        });
        if (pending) {
          await tx.profileCloudSyncOutbox.updateMany({
            where: { profileId: input.profileId, cookieHash: pending.cookieHash },
            data: { requestedAt: now, enqueuedAt: null },
          });
          cookieHashToSync = pending.cookieHash;
        }
      }

      await tx.sessionStopReceipt.create({
        data: {
          stopRequestId: input.stopRequestId,
          sessionId: input.sessionId,
          profileId: input.profileId,
          userId: input.userId,
          clientId: input.clientId,
          payloadHash: normalized.payloadHash,
          cookiesChanged,
          cookieHash: cookieHashToSync ?? null,
          committedAt: now,
        },
      });
      await tx.auditLog.create({
        data: {
          action: 'STOP_SESSION',
          entity: 'PROFILE',
          entityId: input.profileId,
          userId: input.userId,
          details: {
            stopRequestId: input.stopRequestId,
            sessionId: input.sessionId,
            clientId: input.clientId,
            cookiesChanged,
            stateCaptured: normalized.cookies !== undefined,
            cookieCount: normalized.cookies?.length ?? null,
            finalizedFrom: released.count === 1 ? 'session_lock' : 'session_lineage',
            ...(input.durationSeconds !== undefined
              ? { durationSeconds: input.durationSeconds }
              : {}),
          },
        },
      });

      return {
        stopRequestId: input.stopRequestId,
        disposition: 'committed',
        alreadyCommitted: false,
        cookiesChanged,
        cookieSyncPending: cookieHashToSync !== undefined,
        cookieHashToSync,
      };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
}

export const sessionStopService = new SessionStopService();
