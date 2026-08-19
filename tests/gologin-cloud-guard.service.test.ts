import { Prisma, type PrismaClient } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import {
  DistributedGologinCloudGuard,
  GologinCloudTokenInvalidatedError,
  hashGologinCloudToken,
} from '../src/backend/services/gologin-cloud-guard.service';
import {
  GologinCloudRequestOutcome,
  PrismaGologinCloudGuardRepository,
} from '../src/backend/repositories/gologin-cloud-guard.repository';

interface GuardRow {
  tokenHash: string;
  windowStartedAt: Date;
  reservationCount: number;
  nextRequestAt: Date;
  pendingReservationId: string | null;
  pendingStartedAt: Date | null;
  lastReservationId: string | null;
  lastOutcome: GologinCloudRequestOutcome | null;
  lastCompletedAt: Date | null;
  invalidatedAt: Date | null;
}

interface GuardUpsertInput {
  where: { tokenHash: string };
  create: {
    tokenHash: string;
    windowStartedAt: Date;
    reservationCount?: number;
    nextRequestAt?: Date;
  };
}

interface GuardFindUniqueInput {
  where: { tokenHash: string };
}

interface GuardUpdateInput {
  where: { tokenHash: string };
  data: Partial<GuardRow>;
}

type TransactionOperation = (tx: Prisma.TransactionClient) => Promise<unknown>;

function createDatabaseHarness() {
  const rows = new Map<string, GuardRow>();
  const gologinCloudRateLimit = {
    upsert: vi.fn(async (args: GuardUpsertInput) => {
      const existing = rows.get(args.where.tokenHash);
      if (existing) return { ...existing };
      const created: GuardRow = {
        tokenHash: args.create.tokenHash,
        windowStartedAt: args.create.windowStartedAt,
        reservationCount: args.create.reservationCount ?? 0,
        nextRequestAt: args.create.nextRequestAt ?? args.create.windowStartedAt,
        pendingReservationId: null,
        pendingStartedAt: null,
        lastReservationId: null,
        lastOutcome: null,
        lastCompletedAt: null,
        invalidatedAt: null,
      };
      rows.set(created.tokenHash, created);
      return { ...created };
    }),
    findUnique: vi.fn(async (args: GuardFindUniqueInput & { select?: Record<string, true> }) => {
      const existing = rows.get(args.where.tokenHash);
      return existing ? { ...existing } : null;
    }),
    update: vi.fn(async (args: GuardUpdateInput) => {
      const row = rows.get(args.where.tokenHash);
      if (!row) throw new Error('Missing guard row');
      Object.assign(row, args.data);
      return { ...row };
    }),
  };
  const tx = { gologinCloudRateLimit } as unknown as Prisma.TransactionClient;
  const transaction = vi.fn(async (operation: TransactionOperation, _options?: { isolationLevel?: Prisma.TransactionIsolationLevel }) => operation(tx));
  const database = { $transaction: transaction } as unknown as Pick<PrismaClient, '$transaction'>;

  return { database, rows, transaction };
}

function serializationConflict(): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError('write conflict', {
    code: 'P2034',
    clientVersion: '6.19.3',
  });
}

describe('DistributedGologinCloudGuard', () => {
  it('reclaims stale pending reservations without reducing consumed budget', async () => {
    const { database, rows } = createDatabaseHarness();
    let nowMs = Date.parse('2026-08-15T00:00:00.000Z');
    const clock = () => new Date(nowMs);
    const sleep = vi.fn(async (delayMs: number) => {
      nowMs += delayMs;
    });
    const repo = new PrismaGologinCloudGuardRepository(database);
    const guard = new DistributedGologinCloudGuard(repo, clock, sleep);
    const token = 'stale-pending-token';
    const tokenHash = hashGologinCloudToken(token);

    const firstReservation = await guard.reserve(token);
    expect(rows.get(tokenHash)).toMatchObject({
      reservationCount: 1,
      pendingReservationId: firstReservation.reservationId,
    });

    nowMs += 45_001;
    const reclaimedReservation = await guard.reserve(token);

    expect(reclaimedReservation.reservationId).not.toBe(firstReservation.reservationId);
    expect(rows.get(tokenHash)).toMatchObject({
      reservationCount: 2,
      pendingReservationId: reclaimedReservation.reservationId,
    });
    expect(sleep).not.toHaveBeenCalled();
  });

  it('treats late completion after reclaim as a safe no-op', async () => {
    const { database, rows } = createDatabaseHarness();
    let nowMs = Date.parse('2026-08-15T00:00:00.000Z');
    const clock = () => new Date(nowMs);
    const sleep = vi.fn(async (delayMs: number) => {
      nowMs += delayMs;
    });
    const repo = new PrismaGologinCloudGuardRepository(database);
    const guard = new DistributedGologinCloudGuard(repo, clock, sleep);
    const token = 'late-completion-token';
    const tokenHash = hashGologinCloudToken(token);

    const firstReservation = await guard.reserve(token);
    nowMs += 45_001;
    const secondReservation = await guard.reserve(token);
    const snapshotBeforeLateComplete = rows.get(tokenHash);

    await guard.complete(firstReservation, GologinCloudRequestOutcome.SUCCEEDED);

    expect(rows.get(tokenHash)).toEqual(snapshotBeforeLateComplete);
    await guard.complete(secondReservation, GologinCloudRequestOutcome.SUCCEEDED);
    expect(rows.get(tokenHash)).toMatchObject({
      pendingReservationId: null,
      lastReservationId: secondReservation.reservationId,
      lastOutcome: GologinCloudRequestOutcome.SUCCEEDED,
    });
  });

  it('persists late TOKEN_INVALIDATED completion after reclaim', async () => {
    const { database, rows } = createDatabaseHarness();
    let nowMs = Date.parse('2026-08-15T00:00:00.000Z');
    const clock = () => new Date(nowMs);
    const sleep = vi.fn(async (delayMs: number) => {
      nowMs += delayMs;
    });
    const repo = new PrismaGologinCloudGuardRepository(database);
    const guard = new DistributedGologinCloudGuard(repo, clock, sleep);
    const token = 'late-invalidated-token';
    const tokenHash = hashGologinCloudToken(token);

    const firstReservation = await guard.reserve(token);
    nowMs += 45_001;
    const secondReservation = await guard.reserve(token);

    await guard.complete(firstReservation, GologinCloudRequestOutcome.TOKEN_INVALIDATED);

    expect(rows.get(tokenHash)).toMatchObject({
      pendingReservationId: secondReservation.reservationId,
      invalidatedAt: new Date(nowMs),
      lastReservationId: firstReservation.reservationId,
      lastOutcome: GologinCloudRequestOutcome.TOKEN_INVALIDATED,
    });
  });
  it('shares a maximum of 30 reservations and waits for the next window', async () => {
    const { database, rows, transaction } = createDatabaseHarness();
    let nowMs = Date.parse('2026-08-15T00:00:00.000Z');
    const clock = () => new Date(nowMs);
    const sleep = vi.fn(async (delayMs: number) => {
      nowMs += delayMs;
    });
    const repo = new PrismaGologinCloudGuardRepository(database);
    const firstGateway = new DistributedGologinCloudGuard(repo, clock, sleep);
    const secondGateway = new DistributedGologinCloudGuard(repo, clock, sleep);
    const token = 'distributed-master-token';

    for (let index = 0; index < 15; index += 1) {
      const res1 = await firstGateway.reserve(token);
      await firstGateway.complete(res1, GologinCloudRequestOutcome.SUCCEEDED);
      nowMs += 2_000;
      const res2 = await secondGateway.reserve(token);
      await secondGateway.complete(res2, GologinCloudRequestOutcome.SUCCEEDED);
      if (index < 14) {
        nowMs += 2_000;
      }
    }

    const tokenHash = hashGologinCloudToken(token);
    expect(rows.get(tokenHash)?.reservationCount).toBe(30);
    expect(sleep).not.toHaveBeenCalled();

    nowMs = Date.parse('2026-08-15T00:00:59.000Z');
    const res31 = await secondGateway.reserve(token);
    await secondGateway.complete(res31, GologinCloudRequestOutcome.SUCCEEDED);

    expect(sleep).toHaveBeenCalledOnce();
    expect(sleep).toHaveBeenCalledWith(1_000);
    expect(rows.get(tokenHash)).toMatchObject({
      reservationCount: 1,
      windowStartedAt: new Date('2026-08-15T00:01:00.000Z'),
    });
    for (const call of transaction.mock.calls) {
      expect(call.at(1)).toEqual({ isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    }
  });

  it('persists the 429 circuit by hash and lets a rotated token start cleanly', async () => {
    const { database, rows } = createDatabaseHarness();
    const now = new Date('2026-08-15T00:00:00.000Z');
    const token = 'plaintext-token-must-not-be-stored';
    const tokenHash = hashGologinCloudToken(token);
    const repo = new PrismaGologinCloudGuardRepository(database);
    const firstGateway = new DistributedGologinCloudGuard(repo, () => now);

    const reservation = await firstGateway.reserve(token);
    await firstGateway.complete(reservation, GologinCloudRequestOutcome.TOKEN_INVALIDATED);

    expect([...rows.keys()]).toEqual([tokenHash]);
    expect(JSON.stringify([...rows.entries()])).not.toContain(token);
    expect(rows.get(tokenHash)?.invalidatedAt).toEqual(now);

    const restartedGateway = new DistributedGologinCloudGuard(repo, () => now);
    await expect(restartedGateway.reserve(token)).rejects.toBeInstanceOf(
      GologinCloudTokenInvalidatedError,
    );
    const rotatedReservation = await restartedGateway.reserve('rotated-master-token');
    expect(rotatedReservation.tokenHash).toBe(hashGologinCloudToken('rotated-master-token'));
  });

  it('retries P2034 conflicts up to the bounded Serializable attempt limit', async () => {
    const conflict = serializationConflict();
    const transaction = vi.fn().mockRejectedValue(conflict);
    const database = { $transaction: transaction } as unknown as Pick<PrismaClient, '$transaction'>;
    const repo = new PrismaGologinCloudGuardRepository(database);
    const guard = new DistributedGologinCloudGuard(repo);

    await expect(guard.reserve('conflicted-token')).rejects.toBe(conflict);

    expect(transaction).toHaveBeenCalledTimes(5);
    for (const call of transaction.mock.calls) {
      expect(call.at(1)).toEqual({ isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    }
  });
});
