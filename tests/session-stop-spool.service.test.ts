import { beforeEach, describe, expect, it, vi } from 'vitest';

const defaultModuleMocks = vi.hoisted(() => ({
  entries: [] as unknown[],
}));

vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (plaintext: string) => Buffer.from(plaintext, 'utf8'),
    decryptString: (encrypted: Buffer) => encrypted.toString('utf8'),
  },
}));

vi.mock('electron-store', () => ({
  default: class MockStore {
    get(): unknown[] {
      return defaultModuleMocks.entries;
    }

    set(_key: string, value: unknown[]): void {
      defaultModuleMocks.entries = value;
    }
  },
}));

vi.mock('../src/desktop/main/utils/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn() },
}));

vi.mock('../src/desktop/main/services/gateway-auth.service', () => ({
  gatewayAuthService: {
    baseUrl: 'https://gateway.example.test/api/v1',
    getCredentialOwnerUserId: () => 'owner-1',
    refresh: vi.fn(async () => ({ accessToken: 'default-access' })),
  },
}));

import {
  SESSION_STOP_REQUEST_TIMEOUT_MS,
  SESSION_STOP_SPOOL_MAX_BYTES,
  SESSION_STOP_SPOOL_MAX_ENTRIES,
  SessionStopSpoolService,
  type SessionStopSpoolDependencies,
  type SessionStopSpoolEncryption,
  type SessionStopSpoolPersistence,
} from '../src/desktop/main/services/session-stop-spool.service';

interface Harness {
  authOwner: { value: string | null };
  delay: ReturnType<typeof vi.fn>;
  httpPost: ReturnType<typeof vi.fn>;
  logInfo: ReturnType<typeof vi.fn>;
  logWarn: ReturnType<typeof vi.fn>;
  refresh: ReturnType<typeof vi.fn>;
  service: SessionStopSpoolService;
  setStored: (value: unknown) => void;
  stored: () => unknown;
}

function xorEncryption(): SessionStopSpoolEncryption {
  const transform = (input: Buffer): Buffer => Buffer.from(input.map((value) => value ^ 0x6d));
  return {
    isEncryptionAvailable: () => true,
    encryptString: (plaintext) => transform(Buffer.from(plaintext, 'utf8')),
    decryptString: (encrypted) => transform(encrypted).toString('utf8'),
  };
}

function createHarness(encryption: SessionStopSpoolEncryption = xorEncryption()): Harness {
  let entries: unknown = [];
  let id = 0;
  const persistence: SessionStopSpoolPersistence = {
    readEntries: () => entries,
    writeEntries: (nextEntries) => {
      entries = nextEntries.map((entry) => ({ ...entry }));
    },
  };
  const authOwner = { value: 'owner-1' as string | null };
  const refresh = vi.fn(async () => ({ accessToken: 'access-refreshed' }));
  const httpPost = vi.fn(async () => undefined);
  const delay = vi.fn(async () => undefined);
  const logInfo = vi.fn();
  const logWarn = vi.fn();
  const dependencies: SessionStopSpoolDependencies = {
    persistence,
    encryption,
    http: { post: httpPost },
    auth: {
      getCredentialOwnerUserId: () => authOwner.value,
      refresh,
    },
    baseUrl: 'https://gateway.example.test/api/v1',
    now: () => new Date('2026-08-15T00:00:00.000Z'),
    newId: () => {
      id += 1;
      return `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`;
    },
    delay,
    log: { info: logInfo, warn: logWarn },
  };
  return {
    authOwner,
    delay,
    httpPost,
    logInfo,
    logWarn,
    refresh,
    service: new SessionStopSpoolService(dependencies),
    setStored: (value) => {
      entries = value;
    },
    stored: () => entries,
  };
}

function stopPayload(suffix = '1') {
  return {
    stopRequestId: `stop-request-${suffix}`,
    sessionId: `session-${suffix}`,
    clientId: 'desktop-client',
    cookies: [{
      name: 'session-cookie',
      value: `cookie-secret-${suffix}`,
      domain: '.example.test',
      path: '/',
      httpOnly: true,
      secure: true,
    }],
    localStorage: { 'https://example.test': { secret: `storage-secret-${suffix}` } },
    durationSeconds: 60,
  };
}

function axiosFailure(status?: number, message = 'request failed'): Error {
  return Object.assign(new Error(message), {
    isAxiosError: true,
    ...(status === undefined ? {} : { response: { status, data: { message } } }),
  });
}

function records(value: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(value)) throw new Error('Expected spool records');
  return value.map((entry) => {
    if (typeof entry !== 'object' || entry === null) throw new Error('Expected a spool record');
    return entry as Record<string, unknown>;
  });
}

function stageReady(harness: Harness, profileId: string, suffix = '1') {
  const staged = harness.service.stage({
    profileId,
    ownerUserId: 'owner-1',
    payload: stopPayload(suffix),
  });
  const ready = harness.service.markReady(staged.id);
  if (!ready) throw new Error('Expected staged stop entry to become delivery-ready');
  return staged;
}

beforeEach(() => {
  defaultModuleMocks.entries = [];
});

describe('SessionStopSpoolService', () => {
  it('reports whether durable OS-backed encryption is available before launch', () => {
    expect(createHarness().service.isAvailable()).toBe(true);
    expect(createHarness({
      ...xorEncryption(),
      isEncryptionAvailable: () => false,
    }).service.isAvailable()).toBe(false);
  });

  it('estimates the exact encrypted entry size without writing to the spool', () => {
    const harness = createHarness();
    const input = {
      profileId: 'profile-1',
      ownerUserId: 'owner-1',
      payload: stopPayload(),
    };

    const estimatedBytes = harness.service.estimateStageBytes(input);

    expect(estimatedBytes).toBeGreaterThan(0);
    expect(harness.stored()).toEqual([]);
    expect(harness.service.stage(input).encryptedBytes).toBe(estimatedBytes);
  });

  it('updates byte reservations atomically as captured state grows', () => {
    const harness = createHarness();
    const smallInput = {
      profileId: 'profile-1',
      ownerUserId: 'owner-1',
      payload: stopPayload('small'),
    };
    const largeInput = {
      ...smallInput,
      payload: {
        ...stopPayload('large'),
        localStorage: {
          'https://example.test': { secret: 'x'.repeat(16 * 1024) },
        },
      },
    };
    const smallBytes = harness.service.estimateStageBytes(smallInput);
    const largeBytes = harness.service.estimateStageBytes(largeInput);
    expect(largeBytes).toBeGreaterThan(smallBytes);

    const profileReservation = harness.service.reserve(smallBytes);
    expect(profileReservation).not.toBeNull();
    if (!profileReservation) throw new Error('Expected profile reservation');
    const blocker = harness.service.reserve(SESSION_STOP_SPOOL_MAX_BYTES - smallBytes);
    expect(blocker).not.toBeNull();
    if (!blocker) throw new Error('Expected blocker reservation');

    expect(harness.service.updateReservation(profileReservation.id, largeBytes)).toBeNull();
    expect(() => harness.service.stage(smallInput)).toThrowError(
      expect.objectContaining({ code: 'SPOOL_LIMIT_EXCEEDED' }),
    );

    expect(harness.service.releaseReservation(blocker.id)).toBe(true);
    expect(harness.service.updateReservation(profileReservation.id, largeBytes)).toEqual({
      id: profileReservation.id,
      estimatedBytes: largeBytes,
    });
    const staged = harness.service.stage(largeInput, profileReservation.id);
    expect(staged.encryptedBytes).toBe(largeBytes);
    expect(harness.service.releaseReservation(profileReservation.id)).toBe(false);
  });

  it('does not let an under-reserved stage consume bytes promised to another session', () => {
    const harness = createHarness();
    const input = {
      profileId: 'profile-1',
      ownerUserId: 'owner-1',
      payload: stopPayload(),
    };
    const actualBytes = harness.service.estimateStageBytes(input);
    const staleReservation = harness.service.reserve(1);
    expect(staleReservation).not.toBeNull();
    if (!staleReservation) throw new Error('Expected stale reservation');
    const competingReservation = harness.service.reserve(
      SESSION_STOP_SPOOL_MAX_BYTES - actualBytes + 1,
    );
    expect(competingReservation).not.toBeNull();
    if (!competingReservation) throw new Error('Expected competing reservation');

    expect(() => harness.service.stage(input, staleReservation.id)).toThrowError(
      expect.objectContaining({ code: 'RESERVATION_EXCEEDED' }),
    );
    expect(harness.service.releaseReservation(competingReservation.id)).toBe(true);
    expect(() => harness.service.stage(input, staleReservation.id)).toThrowError(
      expect.objectContaining({ code: 'RESERVATION_EXCEEDED' }),
    );
    expect(harness.service.updateReservation(staleReservation.id, actualBytes)).toEqual({
      id: staleReservation.id,
      estimatedBytes: actualBytes,
    });
    expect(harness.service.stage(input, staleReservation.id)).toMatchObject({
      encryptedBytes: actualBytes,
      ready: false,
    });
  });

  it('reserves entry slots and rejects missing reservation tokens safely', () => {
    const harness = createHarness();
    const reservations = Array.from(
      { length: SESSION_STOP_SPOOL_MAX_ENTRIES },
      () => harness.service.reserve(),
    );
    expect(reservations.every((reservation) => reservation !== null)).toBe(true);
    expect(harness.service.reserve()).toBeNull();
    expect(harness.service.hasCapacity()).toBe(false);

    const missingReservationId = '00000000-0000-4000-8000-999999999999';
    expect(() => harness.service.stage({
      profileId: 'profile-1',
      ownerUserId: 'owner-1',
      payload: stopPayload(),
    }, missingReservationId)).toThrowError(
      expect.objectContaining({ code: 'RESERVATION_NOT_FOUND' }),
    );
  });

  it('stores only metadata and an encrypted owner-bound payload without tokens', () => {
    const harness = createHarness();
    const input = {
      profileId: 'profile-1',
      ownerUserId: 'owner-1',
      payload: stopPayload(),
      accessToken: 'must-not-be-stored',
      refreshToken: 'must-also-not-be-stored',
    };

    const staged = harness.service.stage(input);
    const serialized = JSON.stringify(harness.stored());

    expect(staged).toMatchObject({ state: 'pending', ready: false, attempts: 0 });
    expect(serialized).not.toContain('profile-1');
    expect(serialized).not.toContain('stop-request-1');
    expect(serialized).not.toContain('session-1');
    expect(serialized).not.toContain('owner-1');
    expect(serialized).not.toContain('cookie-secret-1');
    expect(serialized).not.toContain('storage-secret-1');
    expect(serialized).not.toContain('must-not-be-stored');
    expect(serialized).not.toContain('must-also-not-be-stored');
    expect(harness.service.hasPendingProfile('profile-1')).toBe(true);
  });

  it('keeps a crash-before-ready entry blocking but never sends it', async () => {
    const harness = createHarness();
    const staged = harness.service.stage({
      profileId: 'profile-1',
      ownerUserId: 'owner-1',
      payload: stopPayload(),
    });

    await expect(harness.service.deliver(staged.id, 'access-current')).resolves.toEqual({
      entryId: staged.id,
      outcome: 'not-ready',
      attempts: 0,
    });
    await expect(harness.service.drain('access-current')).resolves.toEqual({
      processed: 1,
      delivered: 0,
      pending: 1,
      deadLettered: 0,
      skippedOwner: 0,
    });
    await expect(harness.service.drainProfile('profile-1', 'access-current')).resolves.toEqual({
      processed: 1,
      delivered: 0,
      pending: 1,
      deadLettered: 0,
      skippedOwner: 0,
    });

    expect(harness.httpPost).not.toHaveBeenCalled();
    expect(harness.service.hasPendingProfile('profile-1')).toBe(true);
  });

  it('delivers only after markReady atomically changes plaintext phase metadata', async () => {
    const harness = createHarness();
    const staged = harness.service.stage({
      profileId: 'profile-1',
      ownerUserId: 'owner-1',
      payload: stopPayload(),
    });
    const before = records(harness.stored())[0];

    expect(harness.service.markReady(staged.id)).toMatchObject({
      id: staged.id,
      state: 'pending',
      ready: true,
    });
    const after = records(harness.stored())[0];
    expect(after?.ciphertext).toBe(before?.ciphertext);

    await expect(harness.service.deliver(staged.id, 'access-current')).resolves.toMatchObject({
      outcome: 'delivered',
    });
    expect(harness.httpPost).toHaveBeenCalledOnce();
    expect(harness.service.hasPendingProfile('profile-1')).toBe(false);
  });

  it('fails capacity preflight safely for unavailable, over-limit, and corrupt stores', () => {
    const harness = createHarness();
    expect(harness.service.hasCapacity()).toBe(true);
    expect(harness.service.hasCapacity(SESSION_STOP_SPOOL_MAX_ENTRIES + 1)).toBe(false);
    expect(harness.service.hasCapacity(1, SESSION_STOP_SPOOL_MAX_BYTES + 1)).toBe(false);
    expect(harness.service.hasCapacity(-1)).toBe(false);

    const unavailable = createHarness({
      ...xorEncryption(),
      isEncryptionAvailable: () => false,
    });
    expect(unavailable.service.hasCapacity()).toBe(false);

    harness.service.stage({
      profileId: 'profile-1',
      ownerUserId: 'owner-1',
      payload: stopPayload(),
    });
    const entry = records(harness.stored())[0];
    if (!entry || typeof entry.encryptedBytes !== 'number') throw new Error('Expected encrypted byte metadata');
    harness.setStored([{ ...entry, encryptedBytes: entry.encryptedBytes + 1 }]);
    expect(harness.service.hasCapacity()).toBe(false);
  });

  it('refuses plaintext fallback and enforces count and byte quotas', () => {
    const unavailable = createHarness({
      ...xorEncryption(),
      isEncryptionAvailable: () => false,
    });
    expect(() => unavailable.service.stage({
      profileId: 'profile-1',
      ownerUserId: 'owner-1',
      payload: stopPayload(),
    })).toThrowError(expect.objectContaining({ code: 'ENCRYPTION_UNAVAILABLE' }));

    const countLimited = createHarness();
    for (let index = 0; index < SESSION_STOP_SPOOL_MAX_ENTRIES; index += 1) {
      countLimited.service.stage({
        profileId: `profile-${index}`,
        ownerUserId: 'owner-1',
        payload: stopPayload(String(index)),
      });
    }
    expect(countLimited.service.hasCapacity()).toBe(false);
    expect(() => countLimited.service.stage({
      profileId: 'profile-overflow',
      ownerUserId: 'owner-1',
      payload: stopPayload('overflow'),
    })).toThrowError(expect.objectContaining({ code: 'SPOOL_LIMIT_EXCEEDED' }));

    const byteLimited = createHarness({
      isEncryptionAvailable: () => true,
      encryptString: () => Buffer.alloc(SESSION_STOP_SPOOL_MAX_BYTES, 0x61),
      decryptString: () => '',
    });
    expect(() => byteLimited.service.stage({
      profileId: 'profile-large',
      ownerUserId: 'owner-1',
      payload: stopPayload('large'),
    })).toThrowError(expect.objectContaining({ code: 'SPOOL_LIMIT_EXCEEDED' }));
  });

  it.each([undefined, 429, 500, 503])(
    'retries transient status %s with a timeout and keeps the encrypted entry pending',
    async (status) => {
      const harness = createHarness();
      const staged = stageReady(harness, 'profile-1');
      harness.httpPost.mockRejectedValue(axiosFailure(status, 'cookie-secret-1 must stay private'));

      await expect(harness.service.deliver(staged.id, 'access-current')).resolves.toMatchObject({
        outcome: 'pending',
        attempts: 3,
        failure: 'HTTP_TRANSIENT',
      });

      expect(harness.httpPost).toHaveBeenCalledTimes(3);
      expect(harness.delay).toHaveBeenCalledTimes(2);
      expect(harness.httpPost.mock.calls[0]?.[2]).toEqual({
        timeout: SESSION_STOP_REQUEST_TIMEOUT_MS,
        headers: { Authorization: 'Bearer access-current' },
      });
      expect(harness.service.hasPendingProfile('profile-1')).toBe(true);
      const serializedLogs = JSON.stringify(harness.logWarn.mock.calls);
      expect(serializedLogs).not.toContain('profile-1');
      expect(serializedLogs).not.toContain('session-1');
      expect(serializedLogs).not.toContain('cookie-secret-1');
      expect(serializedLogs).not.toContain('access-current');
    },
  );

  it('refreshes exactly once after a 401 and never persists either access token', async () => {
    const harness = createHarness();
    const staged = stageReady(harness, 'profile-1');
    harness.httpPost
      .mockRejectedValueOnce(axiosFailure(401))
      .mockResolvedValueOnce(undefined);

    await expect(harness.service.deliver(staged.id, 'access-expired')).resolves.toMatchObject({
      outcome: 'delivered',
      attempts: 1,
    });

    expect(harness.refresh).toHaveBeenCalledOnce();
    expect(harness.httpPost).toHaveBeenCalledTimes(2);
    expect(harness.httpPost.mock.calls[0]?.[2]).toMatchObject({
      headers: { Authorization: 'Bearer access-expired' },
    });
    expect(harness.httpPost.mock.calls[1]?.[2]).toMatchObject({
      headers: { Authorization: 'Bearer access-refreshed' },
    });
    expect(JSON.stringify(harness.stored())).not.toContain('access-expired');
    expect(JSON.stringify(harness.stored())).not.toContain('access-refreshed');
    expect(harness.service.hasPendingProfile('profile-1')).toBe(false);
  });

  it('stops a 401 retry without dead-lettering when the credential owner rotates during refresh', async () => {
    const harness = createHarness();
    const staged = stageReady(harness, 'profile-1');
    harness.httpPost.mockRejectedValueOnce(axiosFailure(401));
    harness.refresh.mockImplementationOnce(async () => {
      harness.authOwner.value = 'owner-2';
      return { accessToken: 'other-owner-access' };
    });

    await expect(harness.service.deliver(staged.id, 'access-expired')).resolves.toMatchObject({
      outcome: 'owner-mismatch',
      attempts: 1,
    });

    expect(harness.httpPost).toHaveBeenCalledOnce();
    expect(harness.refresh).toHaveBeenCalledOnce();
    expect(records(harness.stored())[0]).toMatchObject({
      state: 'pending',
      ready: true,
    });
    expect(JSON.stringify(harness.stored())).not.toContain('other-owner-access');
    expect(harness.service.hasPendingProfile('profile-1')).toBe(false);
    harness.authOwner.value = 'owner-1';
    expect(harness.service.hasPendingProfile('profile-1')).toBe(true);
  });

  it.each([400, 403, 404, 409, 422])(
    'moves terminal HTTP %s failures to dead letter',
    async (status) => {
      const harness = createHarness();
      const staged = stageReady(harness, `profile-${status}`, String(status));
      harness.httpPost.mockRejectedValue(axiosFailure(status));

      await expect(harness.service.deliver(staged.id, 'access-current')).resolves.toMatchObject({
        outcome: 'dead-letter',
        attempts: 1,
        httpStatus: status,
        failure: 'HTTP_TERMINAL',
      });

      expect(harness.httpPost).toHaveBeenCalledOnce();
      expect(harness.service.hasPendingProfile(`profile-${status}`)).toBe(false);
      expect(records(harness.stored())[0]).toMatchObject({ state: 'dead-letter', lastHttpStatus: status });
    },
  );

  it('does not deliver an entry while another credential owner is active', async () => {
    const harness = createHarness();
    const staged = stageReady(harness, 'profile-1');
    harness.authOwner.value = 'owner-2';

    await expect(harness.service.deliver(staged.id, 'other-access')).resolves.toMatchObject({
      outcome: 'owner-mismatch',
      attempts: 0,
    });

    expect(harness.httpPost).not.toHaveBeenCalled();
    expect(harness.refresh).not.toHaveBeenCalled();
    expect(harness.service.hasPendingProfile('profile-1')).toBe(false);
    harness.authOwner.value = 'owner-1';
    expect(harness.service.hasPendingProfile('profile-1')).toBe(true);
  });

  it('coalesces concurrent drains and reuses one refreshed access token', async () => {
    const harness = createHarness();
    stageReady(harness, 'profile-1', '1');
    stageReady(harness, 'profile-2', '2');

    let releaseFirst: (() => void) | undefined;
    const firstRequest = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    harness.httpPost
      .mockReturnValueOnce(firstRequest)
      .mockResolvedValueOnce(undefined);

    const firstDrain = harness.service.drain();
    const secondDrain = harness.service.drain();
    await vi.waitFor(() => expect(harness.httpPost).toHaveBeenCalledOnce());
    releaseFirst?.();

    await expect(firstDrain).resolves.toEqual({
      processed: 2,
      delivered: 2,
      pending: 0,
      deadLettered: 0,
      skippedOwner: 0,
    });
    await expect(secondDrain).resolves.toEqual({
      processed: 2,
      delivered: 2,
      pending: 0,
      deadLettered: 0,
      skippedOwner: 0,
    });
    expect(harness.refresh).toHaveBeenCalledOnce();
    expect(harness.httpPost).toHaveBeenCalledTimes(2);
  });

  it('drains only the requested profile for the active credential owner', async () => {
    const harness = createHarness();
    stageReady(harness, 'profile-1', '1');
    stageReady(harness, 'profile-2', '2');

    await expect(harness.service.drainProfile('profile-2', 'access-current')).resolves.toEqual({
      processed: 1,
      delivered: 1,
      pending: 0,
      deadLettered: 0,
      skippedOwner: 0,
    });

    expect(harness.httpPost).toHaveBeenCalledOnce();
    expect(harness.httpPost.mock.calls[0]?.[0]).toContain('/profiles/profile-2/stop-session');
    expect(harness.service.hasPendingProfile('profile-1')).toBe(true);
    expect(harness.service.hasPendingProfile('profile-2')).toBe(false);
  });
});
