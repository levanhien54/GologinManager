import { Prisma, ProfileStatus } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { hashCookies } from '../src/backend/services/cookie-state.service';
import {
  SESSION_STOP_RECEIPT_RETENTION_DAYS,
  SessionStopError,
  SessionStopService,
  type FinalizeSessionStopInput,
} from '../src/backend/services/session-stop.service';

const capturedCookie = {
  name: 'sid',
  value: 'new-value',
  domain: '.example.com',
  path: '/',
  httpOnly: true,
  secure: true,
} as const;

const baseInput: FinalizeSessionStopInput = {
  stopRequestId: 'stop-request-1',
  sessionId: 'session-1',
  profileId: 'profile-1',
  userId: 'user-1',
  clientId: 'desktop-1',
  cookies: [capturedCookie],
  localStorage: { 'https://example.com': { token: 'value' } },
  durationSeconds: 42,
};

function createHarness() {
  const sessionStopReceipt = {
    findMany: vi.fn().mockResolvedValue([]),
    create: vi.fn().mockResolvedValue(undefined),
    deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
  };
  const sessionLock = {
    deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
    findUnique: vi.fn().mockResolvedValue(null),
  };
  const profile = {
    findUnique: vi.fn().mockResolvedValue({
      cachedCookies: [],
      cookieHash: hashCookies([]),
      lastSessionId: baseInput.sessionId,
      lastSessionUserId: baseInput.userId,
      lastSessionClientId: baseInput.clientId,
    }),
    update: vi.fn().mockResolvedValue(undefined),
    updateMany: vi.fn().mockResolvedValue({ count: 1 }),
  };
  const profileCloudSyncOutbox = {
    findUnique: vi.fn().mockResolvedValue(null),
    updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    upsert: vi.fn().mockResolvedValue(undefined),
  };
  const auditLog = {
    create: vi.fn().mockResolvedValue(undefined),
  };
  const transactionClient = {
    sessionStopReceipt,
    sessionLock,
    profile,
    profileCloudSyncOutbox,
    auditLog,
  };
  const executeTransaction = async (
    operation: (client: typeof transactionClient) => Promise<unknown>,
  ): Promise<unknown> => operation(transactionClient);
  const transaction = vi.fn(executeTransaction);
  const database = {
    $transaction: transaction,
    sessionStopReceipt,
    profileCloudSyncOutbox,
  } as unknown as ConstructorParameters<typeof SessionStopService>[0];
  const nudgeCookieSync = vi.fn().mockResolvedValue(true);
  const service = new SessionStopService(database, nudgeCookieSync);

  return {
    auditLog,
    nudgeCookieSync,
    profile,
    profileCloudSyncOutbox,
    service,
    sessionLock,
    sessionStopReceipt,
    transaction,
  };
}

function committedReceipt(
  sessionStopReceipt: ReturnType<typeof createHarness>['sessionStopReceipt'],
) {
  const createCall = sessionStopReceipt.create.mock.calls[0];
  if (!createCall) throw new Error('Expected a committed stop receipt');
  const data = createCall[0].data as Record<string, unknown>;
  return {
    stopRequestId: data.stopRequestId,
    sessionId: data.sessionId,
    profileId: data.profileId,
    userId: data.userId,
    clientId: data.clientId,
    payloadHash: data.payloadHash,
    cookiesChanged: data.cookiesChanged,
  };
}

describe('SessionStopService', () => {
  it('atomically releases an exact lease regardless of expiry and clears its lineage', async () => {
    const harness = createHarness();

    await expect(harness.service.finalize(baseInput)).resolves.toEqual({
      stopRequestId: baseInput.stopRequestId,
      disposition: 'committed',
      alreadyCommitted: false,
      cookiesChanged: true,
      cookieSyncPending: true,
      cookieSyncQueued: true,
    });

    expect(harness.transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    expect(harness.sessionLock.deleteMany).toHaveBeenCalledWith({
      where: {
        profileId: baseInput.profileId,
        sessionId: baseInput.sessionId,
        userId: baseInput.userId,
        clientId: baseInput.clientId,
      },
    });
    expect(harness.profile.update).toHaveBeenCalledWith({
      where: { id: baseInput.profileId },
      data: expect.objectContaining({
        cachedCookies: [capturedCookie],
        cookieHash: hashCookies([capturedCookie]),
        lastSessionId: null,
        lastSessionUserId: null,
        lastSessionClientId: null,
      }),
    });
    expect(harness.profile.updateMany).toHaveBeenCalledWith({
      where: {
        id: baseInput.profileId,
        status: ProfileStatus.LOCKED,
        sessionLock: { is: null },
      },
      data: { status: ProfileStatus.ACTIVE },
    });
    expect(harness.profileCloudSyncOutbox.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { profileId: baseInput.profileId },
        create: expect.objectContaining({
          profileId: baseInput.profileId,
          cookieHash: hashCookies([capturedCookie]),
        }),
      }),
    );
    expect(harness.sessionStopReceipt.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        stopRequestId: baseInput.stopRequestId,
        sessionId: baseInput.sessionId,
        payloadHash: expect.stringMatching(/^[a-f0-9]{64}$/),
        cookiesChanged: true,
      }),
    });
    expect(harness.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'STOP_SESSION',
        details: expect.objectContaining({
          stopRequestId: baseInput.stopRequestId,
          finalizedFrom: 'session_lock',
        }),
      }),
    });
  });

  it('finalizes after timeout cleanup only when the durable lineage still matches', async () => {
    const harness = createHarness();
    harness.sessionLock.deleteMany.mockResolvedValue({ count: 0 });

    await expect(harness.service.finalize(baseInput)).resolves.toMatchObject({
      disposition: 'committed',
      cookiesChanged: true,
    });

    expect(harness.profile.update).toHaveBeenCalledOnce();
    expect(harness.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        details: expect.objectContaining({ finalizedFrom: 'session_lineage' }),
      }),
    });
  });

  it('rejects late state when a newer active lock exists', async () => {
    const harness = createHarness();
    harness.sessionLock.deleteMany.mockResolvedValue({ count: 0 });
    harness.sessionLock.findUnique.mockResolvedValue({
      sessionId: 'session-new',
      userId: baseInput.userId,
      clientId: baseInput.clientId,
    });

    await expect(harness.service.finalize(baseInput)).rejects.toMatchObject({
      code: 'SESSION_NOT_OWNER',
      statusCode: 409,
    });

    expect(harness.profile.update).not.toHaveBeenCalled();
    expect(harness.sessionStopReceipt.create).not.toHaveBeenCalled();
  });

  it('rejects late state when a newer session replaced the retained lineage', async () => {
    const harness = createHarness();
    harness.sessionLock.deleteMany.mockResolvedValue({ count: 0 });
    harness.profile.findUnique.mockResolvedValue({
      cachedCookies: [],
      cookieHash: hashCookies([]),
      lastSessionId: 'session-new',
      lastSessionUserId: baseInput.userId,
      lastSessionClientId: baseInput.clientId,
    });

    await expect(harness.service.finalize(baseInput)).rejects.toMatchObject({
      code: 'SESSION_NOT_OWNER',
      statusCode: 409,
    });

    expect(harness.profile.update).not.toHaveBeenCalled();
    expect(harness.profileCloudSyncOutbox.upsert).not.toHaveBeenCalled();
    expect(harness.sessionStopReceipt.create).not.toHaveBeenCalled();
  });

  it('rejects late state after an explicit flow cleared the lineage', async () => {
    const harness = createHarness();
    harness.sessionLock.deleteMany.mockResolvedValue({ count: 0 });
    harness.profile.findUnique.mockResolvedValue({
      cachedCookies: [],
      cookieHash: hashCookies([]),
      lastSessionId: null,
      lastSessionUserId: null,
      lastSessionClientId: null,
    });

    await expect(harness.service.finalize(baseInput)).rejects.toMatchObject({
      code: 'SESSION_EXPIRED',
      statusCode: 404,
    });

    expect(harness.profile.update).not.toHaveBeenCalled();
  });

  it('returns already_committed for the same stopRequestId without repeating mutations', async () => {
    const harness = createHarness();
    await harness.service.finalize(baseInput);
    harness.sessionStopReceipt.findMany.mockResolvedValue([committedReceipt(harness.sessionStopReceipt)]);
    harness.profileCloudSyncOutbox.findUnique.mockResolvedValue({
      cookieHash: hashCookies([capturedCookie]),
    });

    await expect(harness.service.finalize(baseInput)).resolves.toMatchObject({
      stopRequestId: baseInput.stopRequestId,
      disposition: 'already_committed',
      alreadyCommitted: true,
      cookiesChanged: true,
      cookieSyncPending: true,
    });

    expect(harness.sessionLock.deleteMany).toHaveBeenCalledTimes(1);
    expect(harness.profile.update).toHaveBeenCalledTimes(1);
    expect(harness.sessionStopReceipt.create).toHaveBeenCalledTimes(1);
    expect(harness.auditLog.create).toHaveBeenCalledTimes(1);
  });

  it('returns the canonical receipt for the same sessionId with a new request id', async () => {
    const harness = createHarness();
    await harness.service.finalize(baseInput);
    harness.sessionStopReceipt.findMany.mockResolvedValue([committedReceipt(harness.sessionStopReceipt)]);

    await expect(harness.service.finalize({
      ...baseInput,
      stopRequestId: 'stop-request-after-response-loss',
    })).resolves.toMatchObject({
      stopRequestId: baseInput.stopRequestId,
      disposition: 'already_committed',
      alreadyCommitted: true,
    });

    expect(harness.sessionStopReceipt.create).toHaveBeenCalledTimes(1);
  });

  it('rejects a replay whose identity or normalized payload differs', async () => {
    const harness = createHarness();
    await harness.service.finalize(baseInput);
    harness.sessionStopReceipt.findMany.mockResolvedValue([committedReceipt(harness.sessionStopReceipt)]);

    await expect(harness.service.finalize({
      ...baseInput,
      durationSeconds: 43,
    })).rejects.toMatchObject({
      code: 'STOP_REPLAY_CONFLICT',
      statusCode: 409,
    });

    expect(harness.sessionLock.deleteMany).toHaveBeenCalledTimes(1);
  });

  it('rejects crossed request and session receipt keys', async () => {
    const harness = createHarness();
    await harness.service.finalize(baseInput);
    const receipt = committedReceipt(harness.sessionStopReceipt);
    harness.sessionStopReceipt.findMany.mockResolvedValue([
      receipt,
      {
        ...receipt,
        stopRequestId: 'foreign-stop-request',
        sessionId: 'foreign-session',
        profileId: 'foreign-profile',
      },
    ]);

    await expect(harness.service.finalize({
      ...baseInput,
      stopRequestId: 'foreign-stop-request',
    })).rejects.toBeInstanceOf(SessionStopError);
  });

  it('preserves and nudges an existing outbox row when cookies are unchanged', async () => {
    const harness = createHarness();
    const cookieHash = hashCookies([capturedCookie]);
    harness.profile.findUnique.mockResolvedValue({
      cachedCookies: [capturedCookie],
      cookieHash,
      lastSessionId: baseInput.sessionId,
      lastSessionUserId: baseInput.userId,
      lastSessionClientId: baseInput.clientId,
    });
    harness.profileCloudSyncOutbox.findUnique.mockResolvedValue({ cookieHash });

    await expect(harness.service.finalize(baseInput)).resolves.toMatchObject({
      cookiesChanged: false,
      cookieSyncPending: true,
      cookieSyncQueued: true,
    });

    expect(harness.profileCloudSyncOutbox.upsert).not.toHaveBeenCalled();
    expect(harness.profileCloudSyncOutbox.updateMany).toHaveBeenCalledWith({
      where: { profileId: baseInput.profileId, cookieHash },
      data: { requestedAt: expect.any(Date), enqueuedAt: null },
    });
    expect(harness.nudgeCookieSync).toHaveBeenCalledWith(baseInput.profileId, cookieHash);
  });

  it.each(['P2034', 'P2002'] as const)('retries a %s transaction race', async (code) => {
    const harness = createHarness();
    harness.transaction.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError(
      'concurrent stop race',
      { code, clientVersion: 'test' },
    ));

    await expect(harness.service.finalize(baseInput)).resolves.toMatchObject({
      disposition: 'committed',
    });

    expect(harness.transaction).toHaveBeenCalledTimes(2);
  });

  it('prunes only receipts older than the configured retention window', async () => {
    const harness = createHarness();
    const now = new Date('2026-08-15T12:00:00.000Z');
    harness.sessionStopReceipt.deleteMany.mockResolvedValue({ count: 7 });

    await expect(harness.service.pruneReceipts(now)).resolves.toBe(7);

    expect(SESSION_STOP_RECEIPT_RETENTION_DAYS).toBe(30);
    expect(harness.sessionStopReceipt.deleteMany).toHaveBeenCalledWith({
      where: { committedAt: { lt: new Date('2026-07-16T12:00:00.000Z') } },
    });
  });
});
