import { Prisma } from '@prisma/client';
import { prisma } from '../database/prisma';

export const GologinCloudRequestOutcome = {
  SUCCEEDED: 'SUCCEEDED',
  FAILED: 'FAILED',
  TOKEN_INVALIDATED: 'TOKEN_INVALIDATED',
} as const;
export type GologinCloudRequestOutcome =
  (typeof GologinCloudRequestOutcome)[keyof typeof GologinCloudRequestOutcome];

const REQUEST_LIMIT = 30;
const REQUEST_WINDOW_MS = 60_000;
const REQUEST_CADENCE_MS = 2_000;
const CLOUD_REQUEST_TIMEOUT_MS = 30_000;
const PENDING_LEASE_GRACE_MS = 15_000;
const PENDING_LEASE_MS = CLOUD_REQUEST_TIMEOUT_MS + PENDING_LEASE_GRACE_MS;
const PENDING_POLL_MS = 250;
const SERIALIZABLE_ATTEMPTS = 5;

interface ReservationState {
  windowStartedAt: Date;
  reservationCount: number;
  nextRequestAt: Date;
  pendingReservationId: string | null;
  pendingStartedAt: Date | null;
  invalidatedAt: Date | null;
}

interface CompletionState {
  pendingReservationId: string | null;
  lastReservationId: string | null;
  lastOutcome: GologinCloudRequestOutcome | null;
  invalidatedAt: Date | null;
}

function rateLimitDelegate(tx: Prisma.TransactionClient) {
  return (tx as Prisma.TransactionClient & {
    gologinCloudRateLimit: {
      upsert(args: {
        where: { tokenHash: string };
        create: {
          tokenHash: string;
          windowStartedAt: Date;
          reservationCount: number;
          nextRequestAt: Date;
        };
        update: Record<string, never>;
        select: {
          windowStartedAt: true;
          reservationCount: true;
          nextRequestAt: true;
          pendingReservationId: true;
          pendingStartedAt: true;
          invalidatedAt: true;
        };
      }): Promise<ReservationState>;
      findUnique(args: {
        where: { tokenHash: string };
        select: {
          pendingReservationId: true;
          lastReservationId: true;
          lastOutcome: true;
          invalidatedAt: true;
        };
      }): Promise<CompletionState | null>;
      update(args: {
        where: { tokenHash: string };
        data: {
          windowStartedAt?: Date;
          reservationCount?: number;
          nextRequestAt?: Date;
          pendingReservationId?: string | null;
          pendingStartedAt?: Date | null;
          lastReservationId?: string | null;
          lastOutcome?: GologinCloudRequestOutcome | null;
          lastCompletedAt?: Date | null;
          invalidatedAt?: Date;
        };
      }): Promise<unknown>;
    };
  }).gologinCloudRateLimit;
}

type GuardDatabase = {
  $transaction<R>(
    operation: (tx: Prisma.TransactionClient) => Promise<R>,
    options: { isolationLevel: Prisma.TransactionIsolationLevel },
  ): Promise<R>;
};

export interface ReserveCloudRequestInput {
  tokenHash: string;
  reservationId: string;
  now: Date;
}

export type ReserveCloudRequestResult =
  | { status: 'reserved'; reservedAt: Date }
  | { status: 'invalidated' }
  | {
      status: 'waiting';
      reason: 'OUTCOME_PENDING' | 'CADENCE' | 'WINDOW_LIMIT';
      retryAt: Date;
    };

export interface CompleteCloudRequestInput {
  tokenHash: string;
  reservationId: string;
  outcome: GologinCloudRequestOutcome;
  now: Date;
}

export interface GologinCloudGuardRepository {
  tryReserve(input: ReserveCloudRequestInput): Promise<ReserveCloudRequestResult>;
  complete(input: CompleteCloudRequestInput): Promise<void>;
}

export class GologinCloudReservationStateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GologinCloudReservationStateError';
  }
}

function isSerializableConflict(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034';
}

function laterDate(first: Date, second: Date): Date {
  return first.getTime() >= second.getTime() ? first : second;
}

export class PrismaGologinCloudGuardRepository implements GologinCloudGuardRepository {
  constructor(private readonly database: GuardDatabase = prisma) {}

  private async runSerializable<T>(
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    for (let attempt = 0; attempt < SERIALIZABLE_ATTEMPTS; attempt += 1) {
      try {
        return await this.database.$transaction(operation, {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        });
      } catch (error: unknown) {
        if (isSerializableConflict(error) && attempt + 1 < SERIALIZABLE_ATTEMPTS) continue;
        throw error;
      }
    }
    throw new Error('Serializable GoLogin Cloud guard transaction exhausted');
  }

  async tryReserve(input: ReserveCloudRequestInput): Promise<ReserveCloudRequestResult> {
    return this.runSerializable(async (tx) => {
      const state = await rateLimitDelegate(tx).upsert({
        where: { tokenHash: input.tokenHash },
        create: {
          tokenHash: input.tokenHash,
          windowStartedAt: input.now,
          reservationCount: 0,
          nextRequestAt: input.now,
        },
        update: {},
        select: {
          windowStartedAt: true,
          reservationCount: true,
          nextRequestAt: true,
          pendingReservationId: true,
          pendingStartedAt: true,
          invalidatedAt: true,
        },
      });

      if (state.invalidatedAt) return { status: 'invalidated' };
      if (state.pendingReservationId) {
        const pendingExpiresAt = state.pendingStartedAt
          ? new Date(state.pendingStartedAt.getTime() + PENDING_LEASE_MS)
          : new Date(input.now.getTime() + PENDING_POLL_MS);
        if (pendingExpiresAt.getTime() > input.now.getTime()) {
          return {
            status: 'waiting',
            reason: 'OUTCOME_PENDING',
            retryAt: pendingExpiresAt,
          };
        }

        await rateLimitDelegate(tx).update({
          where: { tokenHash: input.tokenHash },
          data: {
            pendingReservationId: null,
            pendingStartedAt: null,
          },
        });
      }

      const storedWindowEnd = new Date(state.windowStartedAt.getTime() + REQUEST_WINDOW_MS);
      const windowExpired = storedWindowEnd.getTime() <= input.now.getTime();
      const windowStartedAt = windowExpired ? input.now : state.windowStartedAt;
      const reservationCount = windowExpired ? 0 : state.reservationCount;
      const windowAvailableAt = reservationCount >= REQUEST_LIMIT
        ? new Date(windowStartedAt.getTime() + REQUEST_WINDOW_MS)
        : input.now;
      const availableAt = laterDate(state.nextRequestAt, windowAvailableAt);

      if (availableAt.getTime() > input.now.getTime()) {
        return {
          status: 'waiting',
          reason: reservationCount >= REQUEST_LIMIT ? 'WINDOW_LIMIT' : 'CADENCE',
          retryAt: availableAt,
        };
      }

      await rateLimitDelegate(tx).update({
        where: { tokenHash: input.tokenHash },
        data: {
          windowStartedAt,
          reservationCount: reservationCount + 1,
          nextRequestAt: new Date(input.now.getTime() + REQUEST_CADENCE_MS),
          pendingReservationId: input.reservationId,
          pendingStartedAt: input.now,
        },
      });

      return { status: 'reserved', reservedAt: input.now };
    });
  }

  async complete(input: CompleteCloudRequestInput): Promise<void> {
    await this.runSerializable(async (tx) => {
      const state = await rateLimitDelegate(tx).findUnique({
        where: { tokenHash: input.tokenHash },
        select: {
          pendingReservationId: true,
          lastReservationId: true,
          lastOutcome: true,
          invalidatedAt: true,
        },
      });

      if (!state) {
        throw new GologinCloudReservationStateError('GoLogin Cloud reservation state was not found');
      }
      if (state.lastReservationId === input.reservationId) {
        if (state.lastOutcome === input.outcome) return;
        throw new GologinCloudReservationStateError(
          'GoLogin Cloud reservation was already completed with a different outcome',
        );
      }
      if (state.pendingReservationId !== input.reservationId) {
        if (input.outcome === GologinCloudRequestOutcome.TOKEN_INVALIDATED && !state.invalidatedAt) {
          await rateLimitDelegate(tx).update({
            where: { tokenHash: input.tokenHash },
            data: {
              invalidatedAt: input.now,
              lastReservationId: input.reservationId,
              lastOutcome: input.outcome,
              lastCompletedAt: input.now,
            },
          });
          return;
        }
        return;
      }

      await rateLimitDelegate(tx).update({
        where: { tokenHash: input.tokenHash },
        data: {
          pendingReservationId: null,
          pendingStartedAt: null,
          lastReservationId: input.reservationId,
          lastOutcome: input.outcome,
          lastCompletedAt: input.now,
          ...(input.outcome === GologinCloudRequestOutcome.TOKEN_INVALIDATED
            ? { invalidatedAt: input.now }
            : {}),
        },
      });
    });
  }
}

export const gologinCloudGuardRepository = new PrismaGologinCloudGuardRepository();
