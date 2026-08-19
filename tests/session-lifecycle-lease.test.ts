import axios, { type AxiosResponse } from 'axios';
import { FingerprintGenerator } from 'fingerprint-generator';
import type { Browser, Page } from 'puppeteer-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CleanLaunchPayload } from '../src/shared/types/session.types';

const serviceMocks = vi.hoisted(() => ({
  ensureOrbitaInstalled: vi.fn(),
  launchAndInject: vi.fn(),
  stopAllTrackedOrbitaProcesses: vi.fn(),
  hasPendingOrbitaForProfile: vi.fn(),
  refresh: vi.fn(),
  credentialOwner: vi.fn(),
  stageStop: vi.fn(),
  markStopReady: vi.fn(),
  deliverStop: vi.fn(),
  spoolAvailable: vi.fn(),
  spoolHasCapacity: vi.fn(),
  reserveStop: vi.fn(),
  updateStopReservation: vi.fn(),
  releaseStopReservation: vi.fn(),
  estimateStopBytes: vi.fn(),
  hasPendingProfile: vi.fn(),
  drainProfile: vi.fn(),
  executeAutomation: vi.fn(),
  removeCache: vi.fn(),
  logError: vi.fn(),
  logWarn: vi.fn(),
}));

vi.mock('node:fs/promises', () => ({
  default: { rm: serviceMocks.removeCache },
}));

vi.mock('../src/desktop/main/services/orbita-downloader', () => ({
  OrbitaDownloaderService: {
    ensureOrbitaInstalled: serviceMocks.ensureOrbitaInstalled,
  },
}));

vi.mock('../src/desktop/main/services/client-injector.service', () => ({
  ClientProfileInjectorService: {
    launchAndInject: serviceMocks.launchAndInject,
    stopAllTrackedOrbitaProcesses: serviceMocks.stopAllTrackedOrbitaProcesses,
    hasPendingOrbitaForProfile: serviceMocks.hasPendingOrbitaForProfile,
  },
}));

vi.mock('../src/desktop/main/services/gateway-auth.service', () => ({
  gatewayAuthService: {
    refresh: serviceMocks.refresh,
    getCredentialOwnerUserId: serviceMocks.credentialOwner,
  },
}));

vi.mock('../src/desktop/main/services/session-stop-spool.service', () => ({
  sessionStopSpoolService: {
    stage: serviceMocks.stageStop,
    markReady: serviceMocks.markStopReady,
    deliver: serviceMocks.deliverStop,
    isAvailable: serviceMocks.spoolAvailable,
    hasCapacity: serviceMocks.spoolHasCapacity,
    reserve: serviceMocks.reserveStop,
    updateReservation: serviceMocks.updateStopReservation,
    releaseReservation: serviceMocks.releaseStopReservation,
    estimateStageBytes: serviceMocks.estimateStopBytes,
    hasPendingProfile: serviceMocks.hasPendingProfile,
    drainProfile: serviceMocks.drainProfile,
  },
}));

vi.mock('../src/desktop/main/services/automation-executor.service', () => ({
  VisualAutomationExecutorService: { execute: serviceMocks.executeAutomation },
}));

vi.mock('../src/desktop/main/utils/logger', () => ({
  logger: {
    error: serviceMocks.logError,
    warn: serviceMocks.logWarn,
  },
}));

import { SessionLifecycleManager } from '../src/desktop/main/services/session-lifecycle.manager';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

interface BrowserHarness {
  browser: Browser;
  page: Page;
  browserClose: ReturnType<typeof vi.fn>;
  browserPages: ReturnType<typeof vi.fn>;
  cdpSend: ReturnType<typeof vi.fn>;
  closeProxyTunnel: ReturnType<typeof vi.fn>;
  stopOrbita: ReturnType<typeof vi.fn>;
}

const BASE_TIME = new Date('2026-08-14T00:00:00.000Z');
const testFingerprint = (
  new FingerprintGenerator().getFingerprint().fingerprint
) as unknown as CleanLaunchPayload['browserArgs']['fingerprint'];

function deferred<T>(): Deferred<T> {
  let resolvePromise: ((value: T) => void) | undefined;
  let rejectPromise: ((reason?: unknown) => void) | undefined;
  const promise = new Promise<T>((resolve, reject) => {
    resolvePromise = resolve;
    rejectPromise = reject;
  });
  return {
    promise,
    resolve: (value) => resolvePromise?.(value),
    reject: (reason) => rejectPromise?.(reason),
  };
}

function response<T>(data: T): AxiosResponse<T> {
  return { data } as AxiosResponse<T>;
}

function expiryAfter(milliseconds: number): string {
  return new Date(Date.now() + milliseconds).toISOString();
}

function ownershipError(status: 404 | 409): Error {
  return Object.assign(new Error(`HTTP ${status}`), {
    isAxiosError: true,
    response: { status, data: { error: 'SESSION_NOT_OWNER' } },
  });
}

function unauthorizedError(): Error {
  return Object.assign(new Error('HTTP 401'), {
    isAxiosError: true,
    response: { status: 401, data: { error: 'UNAUTHORIZED' } },
  });
}

function launchPayload(): CleanLaunchPayload {
  return {
    sessionId: 'session-1',
    profileId: 'profile-1',
    gologinProfileId: 'gologin-1',
    name: 'Lease test',
    browserArgs: {
      userAgent: testFingerprint.navigator.userAgent,
      windowSize: {
        width: testFingerprint.screen.width,
        height: testFingerprint.screen.height,
      },
      locale: testFingerprint.navigator.language,
      timezone: 'UTC',
      webrtcMode: 'disabled',
      webglVendor: testFingerprint.videoCard.vendor,
      webglRenderer: testFingerprint.videoCard.renderer,
      extraFlags: ['--webrtc-ip-handling-policy=disable_non_proxied_udp'],
      fingerprint: testFingerprint,
    },
    proxyConfig: { mode: 'direct', serverUrl: '' },
    cookies: [],
    localStorage: {},
  };
}

function createBrowserHarness(): BrowserHarness {
  const cdpSend = vi.fn().mockResolvedValue({ cookies: [] });
  const cdp = { send: cdpSend, detach: vi.fn().mockResolvedValue(undefined) };
  const page = {
    isClosed: vi.fn().mockReturnValue(false),
    createCDPSession: vi.fn().mockResolvedValue(cdp),
    evaluate: vi.fn().mockResolvedValue({ origin: 'https://example.test', values: {} }),
  } as unknown as Page;
  const browserClose = vi.fn().mockResolvedValue(undefined);
  const browserPages = vi.fn().mockResolvedValue([page]);
  const browser = {
    close: browserClose,
    pages: browserPages,
    on: vi.fn(),
  } as unknown as Browser;
  return {
    browser,
    page,
    browserClose,
    browserPages,
    cdpSend,
    closeProxyTunnel: vi.fn().mockResolvedValue(undefined),
    stopOrbita: vi.fn().mockResolvedValue(undefined),
  };
}

function launched(harness: BrowserHarness): {
  browser: Browser;
  page: Page;
  closeProxyTunnel: () => Promise<void>;
  stopOrbita: () => Promise<void>;
} {
  return {
    browser: harness.browser,
    page: harness.page,
    closeProxyTunnel: harness.closeProxyTunnel,
    stopOrbita: harness.stopOrbita,
  };
}

function mockGrantedSession(post: {
  mockResolvedValue: (value: unknown) => unknown;
}): void {
  post.mockResolvedValue(response({
    launchPayload: launchPayload(),
    expiresAt: expiryAfter(120_000),
  }));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(BASE_TIME);
  serviceMocks.ensureOrbitaInstalled.mockReset().mockResolvedValue(undefined);
  serviceMocks.launchAndInject.mockReset();
  serviceMocks.stopAllTrackedOrbitaProcesses.mockReset().mockResolvedValue(undefined);
  serviceMocks.hasPendingOrbitaForProfile.mockReset().mockReturnValue(false);
  serviceMocks.refresh.mockReset().mockResolvedValue({ accessToken: 'refreshed-token' });
  serviceMocks.credentialOwner.mockReset().mockReturnValue('user-1');
  serviceMocks.stageStop.mockReset().mockReturnValue({ id: 'stop-entry-1' });
  serviceMocks.markStopReady.mockReset().mockReturnValue({ id: 'stop-entry-1', ready: true });
  serviceMocks.deliverStop.mockReset().mockResolvedValue({
    entryId: 'stop-entry-1',
    outcome: 'delivered',
    attempts: 0,
  });
  serviceMocks.spoolAvailable.mockReset().mockReturnValue(true);
  serviceMocks.spoolHasCapacity.mockReset().mockReturnValue(true);
  serviceMocks.reserveStop.mockReset().mockReturnValue({
    id: '00000000-0000-4000-8000-000000000001',
    estimatedBytes: 64 * 1024,
  });
  serviceMocks.updateStopReservation.mockReset().mockImplementation(
    (reservationId: string, estimatedBytes: number) => ({ id: reservationId, estimatedBytes }),
  );
  serviceMocks.releaseStopReservation.mockReset().mockReturnValue(true);
  serviceMocks.estimateStopBytes.mockReset().mockReturnValue(4_096);
  serviceMocks.hasPendingProfile.mockReset().mockReturnValue(false);
  serviceMocks.drainProfile.mockReset().mockResolvedValue({
    processed: 0,
    delivered: 0,
    pending: 0,
    deadLettered: 0,
    skippedOwner: 0,
  });
  serviceMocks.executeAutomation.mockReset();
  serviceMocks.removeCache.mockReset().mockResolvedValue(undefined);
  serviceMocks.logError.mockReset();
  serviceMocks.logWarn.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('desktop profile lease lifecycle', () => {
  it('blocks Orbita before launch when encrypted stop recovery is unavailable', async () => {
    serviceMocks.spoolAvailable.mockReturnValue(false);
    const manager = new SessionLifecycleManager();

    await expect(manager.launchProfile('profile-1')).resolves.toEqual({
      success: false,
      message: expect.stringContaining('secure storage'),
    });
    expect(serviceMocks.ensureOrbitaInstalled).not.toHaveBeenCalled();
  });

  it('blocks relaunch while the same profile still has a tracked Orbita process', async () => {
    serviceMocks.hasPendingOrbitaForProfile.mockReturnValue(true);
    const manager = new SessionLifecycleManager();

    await expect(manager.launchProfile('profile-1')).resolves.toEqual({
      success: false,
      message: expect.stringContaining('still being terminated'),
    });
    expect(serviceMocks.hasPendingOrbitaForProfile).toHaveBeenCalledWith('profile-1');
    expect(serviceMocks.reserveStop).not.toHaveBeenCalled();
  });

  it('blocks Orbita before launch when encrypted stop recovery has no reserved capacity', async () => {
    serviceMocks.reserveStop.mockReturnValue(null);
    const manager = new SessionLifecycleManager();

    await expect(manager.launchProfile('profile-1')).resolves.toEqual({
      success: false,
      message: expect.stringContaining('capacity'),
    });
    expect(serviceMocks.reserveStop).toHaveBeenCalledWith(64 * 1024);
    expect(serviceMocks.refresh).not.toHaveBeenCalled();
    expect(serviceMocks.ensureOrbitaInstalled).not.toHaveBeenCalled();
  });

  it('aborts a granted lease when the sanitized state exceeds byte capacity', async () => {
    serviceMocks.updateStopReservation.mockReturnValue(null);
    serviceMocks.estimateStopBytes.mockReturnValue(7 * 1024 * 1024);
    const post = vi.spyOn(axios, 'post');
    mockGrantedSession(post);
    const manager = new SessionLifecycleManager();

    await expect(manager.launchProfile('profile-1')).rejects.toThrow('exceeds encrypted');

    expect(post).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('/profiles/profile-1/abort-session'),
      { sessionId: 'session-1', clientId: expect.stringMatching(/^Desktop-/) },
      { headers: { Authorization: 'Bearer refreshed-token' } },
    );
    expect(serviceMocks.launchAndInject).not.toHaveBeenCalled();
  });

  it('fails closed with the last reserved snapshot when captured state outgrows capacity', async () => {
    const post = vi.spyOn(axios, 'post');
    vi.spyOn(axios, 'put').mockResolvedValue(response({ expiresAt: expiryAfter(120_000) }));
    mockGrantedSession(post);
    const harness = createBrowserHarness();
    harness.cdpSend.mockResolvedValue({
      cookies: [{
        name: 'large',
        value: 'x'.repeat(16 * 1024),
        domain: 'example.test',
        path: '/',
        expires: -1,
        httpOnly: true,
        secure: true,
      }],
    });
    serviceMocks.launchAndInject.mockResolvedValue(launched(harness));
    serviceMocks.estimateStopBytes
      .mockReturnValueOnce(4_096)
      .mockReturnValue(7 * 1024 * 1024);
    serviceMocks.updateStopReservation
      .mockImplementationOnce((reservationId: string, estimatedBytes: number) => ({
        id: reservationId,
        estimatedBytes,
      }))
      .mockReturnValue(null);
    const manager = new SessionLifecycleManager();

    await manager.launchProfile('profile-1');
    await vi.advanceTimersByTimeAsync(30_000);
    await vi.waitFor(() => expect(harness.stopOrbita).toHaveBeenCalledOnce());

    expect(serviceMocks.stageStop).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({ cookies: [] }),
      }),
      '00000000-0000-4000-8000-000000000001',
    );
    expect(serviceMocks.updateStopReservation).toHaveBeenCalledTimes(2);
  });

  it('keeps an explicit stop open when final state cannot grow its reservation', async () => {
    const post = vi.spyOn(axios, 'post');
    vi.spyOn(axios, 'put').mockReturnValue(new Promise<AxiosResponse>(() => undefined));
    mockGrantedSession(post);
    const harness = createBrowserHarness();
    harness.cdpSend.mockResolvedValue({
      cookies: [{
        name: 'large',
        value: 'x'.repeat(16 * 1024),
        domain: 'example.test',
        path: '/',
        expires: -1,
        httpOnly: true,
        secure: true,
      }],
    });
    serviceMocks.launchAndInject.mockResolvedValue(launched(harness));
    serviceMocks.estimateStopBytes
      .mockReturnValueOnce(4_096)
      .mockReturnValue(7 * 1024 * 1024);
    serviceMocks.updateStopReservation
      .mockImplementationOnce((reservationId: string, estimatedBytes: number) => ({
        id: reservationId,
        estimatedBytes,
      }))
      .mockReturnValue(null);
    const manager = new SessionLifecycleManager();

    await manager.launchProfile('profile-1');
    await expect(manager.stopProfile('profile-1')).rejects.toThrow('exceeds encrypted');

    expect(serviceMocks.stageStop).not.toHaveBeenCalled();
    expect(harness.browserClose).not.toHaveBeenCalled();
    expect(harness.stopOrbita).not.toHaveBeenCalled();
  });

  it('retries pending final state and blocks relaunch while it remains queued', async () => {
    serviceMocks.hasPendingProfile.mockReturnValue(true);
    const manager = new SessionLifecycleManager();

    await expect(manager.launchProfile('profile-1')).resolves.toEqual({
      success: false,
      message: expect.stringContaining('Pending session state'),
    });
    expect(serviceMocks.drainProfile).toHaveBeenCalledWith('profile-1', 'refreshed-token');
    expect(serviceMocks.ensureOrbitaInstalled).not.toHaveBeenCalled();
  });

  it('starts renewal while Orbita launch is pending and never overlaps heartbeat requests', async () => {
    const post = vi.spyOn(axios, 'post');
    const put = vi.spyOn(axios, 'put');
    mockGrantedSession(post);
    const firstHeartbeat = deferred<AxiosResponse<{ expiresAt: string }>>();
    put
      .mockReturnValueOnce(firstHeartbeat.promise)
      .mockResolvedValue(response({ expiresAt: expiryAfter(180_000) }));
    const pendingLaunch = deferred<ReturnType<typeof launched>>();
    serviceMocks.launchAndInject.mockReturnValue(pendingLaunch.promise);
    const harness = createBrowserHarness();
    const manager = new SessionLifecycleManager();

    const launchRequest = manager.launchProfile('profile-1');
    await vi.advanceTimersByTimeAsync(0);

    expect(serviceMocks.launchAndInject).toHaveBeenCalledTimes(1);
    expect(serviceMocks.refresh).toHaveBeenCalledOnce();
    expect(post).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('/profiles/profile-1/start-session'),
      { clientId: expect.stringMatching(/^Desktop-/) },
      { headers: { Authorization: 'Bearer refreshed-token' } },
    );
    expect(put).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(30_000);
    expect(put).toHaveBeenCalledTimes(1);

    firstHeartbeat.resolve(response({ expiresAt: expiryAfter(180_000) }));
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(put).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(put).toHaveBeenCalledTimes(2);

    pendingLaunch.resolve(launched(harness));
    await expect(launchRequest).resolves.toEqual(expect.objectContaining({ success: true }));
    await manager.stopProfile('profile-1');
  });

  it('renews before state capture and a stuck capture cannot starve later renewals', async () => {
    const events: string[] = [];
    const post = vi.spyOn(axios, 'post');
    const put = vi.spyOn(axios, 'put').mockImplementation(async () => {
      events.push('renew');
      return response({ expiresAt: expiryAfter(120_000) });
    });
    mockGrantedSession(post);
    const harness = createBrowserHarness();
    const stuckCapture = deferred<Page[]>();
    harness.browserPages
      .mockImplementationOnce(() => {
        events.push('capture');
        return stuckCapture.promise;
      })
      .mockResolvedValue([harness.page]);
    serviceMocks.launchAndInject.mockResolvedValue(launched(harness));
    const manager = new SessionLifecycleManager();

    await manager.launchProfile('profile-1');
    await vi.advanceTimersByTimeAsync(0);
    expect(put).toHaveBeenCalledTimes(1);
    const firstCaptureIndex = events.indexOf('capture');
    expect(firstCaptureIndex).toBeGreaterThan(0);
    expect(events[firstCaptureIndex - 1]).toBe('renew');
    expect(harness.browserPages).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(30_000);
    expect(put).toHaveBeenCalledTimes(2);
    expect(harness.browserPages).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(30_000);
    expect(put).toHaveBeenCalledTimes(3);
    expect(harness.browserPages).toHaveBeenCalledTimes(1);

    stuckCapture.resolve([harness.page]);
    await vi.advanceTimersByTimeAsync(0);
    await manager.stopProfile('profile-1');
  });

  it.each([404, 409] as const)('closes local Orbita immediately when heartbeat returns HTTP %s', async (status) => {
    const post = vi.spyOn(axios, 'post');
    const put = vi.spyOn(axios, 'put');
    mockGrantedSession(post);
    put
      .mockResolvedValueOnce(response({ expiresAt: expiryAfter(120_000) }))
      .mockRejectedValueOnce(ownershipError(status));
    const harness = createBrowserHarness();
    serviceMocks.launchAndInject.mockResolvedValue(launched(harness));
    const manager = new SessionLifecycleManager();

    await manager.launchProfile('profile-1');
    await vi.advanceTimersByTimeAsync(30_000);

    expect(harness.browserClose).toHaveBeenCalledTimes(1);
    expect(harness.closeProxyTunnel).toHaveBeenCalledTimes(1);
    expect(harness.stopOrbita).toHaveBeenCalledTimes(1);
    expect(serviceMocks.stageStop).toHaveBeenCalledOnce();
    expect(serviceMocks.deliverStop).toHaveBeenCalledOnce();
    await expect(manager.stopProfile('profile-1')).resolves.toEqual(expect.objectContaining({ success: false }));
  });

  it('closes launch results that arrive after ownership was rejected', async () => {
    const post = vi.spyOn(axios, 'post');
    const put = vi.spyOn(axios, 'put').mockRejectedValue(ownershipError(409));
    mockGrantedSession(post);
    const pendingLaunch = deferred<ReturnType<typeof launched>>();
    serviceMocks.launchAndInject.mockReturnValue(pendingLaunch.promise);
    const harness = createBrowserHarness();
    const manager = new SessionLifecycleManager();

    const launchRequest = manager.launchProfile('profile-1');
    await vi.advanceTimersByTimeAsync(0);
    expect(put).toHaveBeenCalledTimes(1);

    pendingLaunch.resolve(launched(harness));
    await expect(launchRequest).rejects.toThrow('HTTP 409');
    expect(harness.browserClose).toHaveBeenCalledTimes(1);
    expect(harness.stopOrbita).toHaveBeenCalledTimes(1);
  });

  it('keeps a late launch tracked when Orbita death cannot yet be confirmed', async () => {
    const post = vi.spyOn(axios, 'post');
    vi.spyOn(axios, 'put').mockRejectedValue(ownershipError(409));
    mockGrantedSession(post);
    const pendingLaunch = deferred<ReturnType<typeof launched>>();
    serviceMocks.launchAndInject.mockReturnValue(pendingLaunch.promise);
    const harness = createBrowserHarness();
    harness.stopOrbita
      .mockRejectedValueOnce(new Error('process still alive'))
      .mockResolvedValueOnce(undefined);
    const manager = new SessionLifecycleManager();

    const launchRequest = manager.launchProfile('profile-1');
    await vi.advanceTimersByTimeAsync(0);
    pendingLaunch.resolve(launched(harness));

    await expect(launchRequest).rejects.toThrow('local cleanup is incomplete');
    expect(serviceMocks.stageStop).toHaveBeenCalledOnce();
    expect(serviceMocks.deliverStop).not.toHaveBeenCalled();

    await expect(manager.stopAll()).resolves.toBeUndefined();
    expect(harness.stopOrbita).toHaveBeenCalledTimes(2);
    expect(serviceMocks.stageStop).toHaveBeenCalledOnce();
    expect(serviceMocks.markStopReady).toHaveBeenCalledOnce();
    expect(serviceMocks.deliverStop).toHaveBeenCalledOnce();
  });

  it('fails closed after three transient errors, well before the 120 second lease TTL', async () => {
    const post = vi.spyOn(axios, 'post');
    const put = vi.spyOn(axios, 'put').mockRejectedValue(new Error('gateway offline'));
    mockGrantedSession(post);
    const harness = createBrowserHarness();
    serviceMocks.launchAndInject.mockResolvedValue(launched(harness));
    const manager = new SessionLifecycleManager();

    await manager.launchProfile('profile-1');
    expect(put).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(59_999);
    expect(put).toHaveBeenCalledTimes(2);
    expect(harness.stopOrbita).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(put).toHaveBeenCalledTimes(3);
    expect(harness.browserClose).toHaveBeenCalledTimes(1);
    expect(harness.stopOrbita).toHaveBeenCalledTimes(1);
  });

  it('retries fail-closed cleanup until Orbita death is confirmed', async () => {
    const post = vi.spyOn(axios, 'post');
    const put = vi.spyOn(axios, 'put');
    mockGrantedSession(post);
    put
      .mockResolvedValueOnce(response({ expiresAt: expiryAfter(120_000) }))
      .mockRejectedValueOnce(ownershipError(409));
    const harness = createBrowserHarness();
    harness.stopOrbita
      .mockRejectedValueOnce(new Error('process still alive'))
      .mockResolvedValueOnce(undefined);
    serviceMocks.launchAndInject.mockResolvedValue(launched(harness));
    const manager = new SessionLifecycleManager();

    await manager.launchProfile('profile-1');
    await vi.advanceTimersByTimeAsync(30_000);

    expect(harness.stopOrbita).toHaveBeenCalledOnce();
    expect(serviceMocks.markStopReady).not.toHaveBeenCalled();
    expect(serviceMocks.deliverStop).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(999);
    expect(harness.stopOrbita).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);

    expect(harness.stopOrbita).toHaveBeenCalledTimes(2);
    expect(serviceMocks.markStopReady).toHaveBeenCalledOnce();
    expect(serviceMocks.deliverStop).toHaveBeenCalledOnce();
  });

  it('retries Orbita termination even while fail-closed spool staging keeps failing', async () => {
    const post = vi.spyOn(axios, 'post');
    const put = vi.spyOn(axios, 'put');
    mockGrantedSession(post);
    put
      .mockResolvedValueOnce(response({ expiresAt: expiryAfter(120_000) }))
      .mockRejectedValueOnce(ownershipError(409));
    serviceMocks.stageStop.mockImplementation(() => {
      throw new Error('spool unavailable');
    });
    const harness = createBrowserHarness();
    harness.stopOrbita
      .mockRejectedValueOnce(new Error('process still alive'))
      .mockResolvedValueOnce(undefined);
    serviceMocks.launchAndInject.mockResolvedValue(launched(harness));
    const manager = new SessionLifecycleManager();

    await manager.launchProfile('profile-1');
    await vi.advanceTimersByTimeAsync(30_000);

    expect(serviceMocks.stageStop).toHaveBeenCalledOnce();
    expect(harness.stopOrbita).toHaveBeenCalledOnce();

    await vi.advanceTimersByTimeAsync(1_999);
    expect(harness.stopOrbita).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);

    expect(serviceMocks.stageStop).toHaveBeenCalledTimes(2);
    expect(harness.stopOrbita).toHaveBeenCalledTimes(2);
    await expect(manager.stopProfile('profile-1')).resolves.toEqual(
      expect.objectContaining({ success: false }),
    );
  });

  it('does not retry a session request with a token refreshed for a different owner', async () => {
    const post = vi.spyOn(axios, 'post');
    const put = vi.spyOn(axios, 'put');
    mockGrantedSession(post);
    put
      .mockResolvedValueOnce(response({ expiresAt: expiryAfter(120_000) }))
      .mockRejectedValueOnce(unauthorizedError());
    serviceMocks.refresh
      .mockResolvedValueOnce({ accessToken: 'owner-1-token' })
      .mockImplementationOnce(async () => {
        serviceMocks.credentialOwner.mockReturnValue('user-2');
        return { accessToken: 'owner-2-token' };
      });
    const harness = createBrowserHarness();
    serviceMocks.launchAndInject.mockResolvedValue(launched(harness));
    const manager = new SessionLifecycleManager();

    await manager.launchProfile('profile-1');
    await vi.advanceTimersByTimeAsync(30_000);

    expect(serviceMocks.refresh).toHaveBeenCalledTimes(2);
    expect(put).toHaveBeenCalledTimes(2);
    expect(put).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({
        headers: { Authorization: 'Bearer owner-2-token' },
      }),
    );
  });

  it('does not refresh a session after its credential owner has already changed', async () => {
    const post = vi.spyOn(axios, 'post');
    const put = vi.spyOn(axios, 'put');
    mockGrantedSession(post);
    put
      .mockResolvedValueOnce(response({ expiresAt: expiryAfter(120_000) }))
      .mockRejectedValueOnce(unauthorizedError());
    const harness = createBrowserHarness();
    serviceMocks.launchAndInject.mockResolvedValue(launched(harness));
    const manager = new SessionLifecycleManager();

    await manager.launchProfile('profile-1');
    serviceMocks.credentialOwner.mockReturnValue('user-2');
    await vi.advanceTimersByTimeAsync(30_000);

    expect(serviceMocks.refresh).toHaveBeenCalledOnce();
    expect(put).toHaveBeenCalledTimes(2);
  });

  it('uses the lease deadline to fail closed when a heartbeat never settles', async () => {
    const post = vi.spyOn(axios, 'post');
    const put = vi.spyOn(axios, 'put');
    mockGrantedSession(post);
    const stuckHeartbeat = deferred<AxiosResponse<{ expiresAt: string }>>();
    put.mockReturnValue(stuckHeartbeat.promise);
    const harness = createBrowserHarness();
    serviceMocks.launchAndInject.mockResolvedValue(launched(harness));
    const manager = new SessionLifecycleManager();

    await manager.launchProfile('profile-1');
    await vi.advanceTimersByTimeAsync(109_999);
    expect(harness.stopOrbita).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(harness.browserClose).toHaveBeenCalledTimes(1);
    expect(harness.stopOrbita).toHaveBeenCalledTimes(1);
    expect(Date.now() - BASE_TIME.getTime()).toBeLessThan(120_000);
  });

  it('continues Orbita cleanup when the Puppeteer close handshake stalls', async () => {
    const post = vi.spyOn(axios, 'post');
    vi.spyOn(axios, 'put').mockResolvedValue(response({ expiresAt: expiryAfter(120_000) }));
    mockGrantedSession(post);
    const harness = createBrowserHarness();
    harness.browserClose.mockReturnValue(new Promise<void>(() => undefined));
    serviceMocks.launchAndInject.mockResolvedValue(launched(harness));
    const manager = new SessionLifecycleManager();

    await manager.launchProfile('profile-1');
    const stopping = manager.stopProfile('profile-1');
    await vi.advanceTimersByTimeAsync(10_000);

    await expect(stopping).resolves.toEqual(expect.objectContaining({ success: true }));
    expect(harness.stopOrbita).toHaveBeenCalledOnce();
    expect(harness.closeProxyTunnel).toHaveBeenCalledOnce();
  });

  it('encrypts final state before cleanup and delivers the staged request afterward', async () => {
    const events: string[] = [];
    const post = vi.spyOn(axios, 'post');
    vi.spyOn(axios, 'put').mockResolvedValue(response({ expiresAt: expiryAfter(120_000) }));
    mockGrantedSession(post);
    const harness = createBrowserHarness();
    harness.browserClose.mockImplementation(async () => { events.push('browser-close'); });
    harness.stopOrbita.mockImplementation(async () => { events.push('orbita-stop'); });
    serviceMocks.stageStop.mockImplementation(() => {
      events.push('stage');
      return { id: 'stop-entry-1' };
    });
    serviceMocks.markStopReady.mockImplementation(() => {
      events.push('ready');
      return { id: 'stop-entry-1', ready: true };
    });
    serviceMocks.deliverStop.mockImplementation(async () => {
      events.push('deliver');
      return { entryId: 'stop-entry-1', outcome: 'delivered', attempts: 0 };
    });
    serviceMocks.launchAndInject.mockResolvedValue(launched(harness));
    const manager = new SessionLifecycleManager();

    await manager.launchProfile('profile-1');
    await manager.stopProfile('profile-1');

    expect(events).toEqual(['stage', 'browser-close', 'orbita-stop', 'ready', 'deliver']);
    expect(serviceMocks.stageStop).toHaveBeenCalledWith(
      {
        profileId: 'profile-1',
        ownerUserId: 'user-1',
        payload: expect.objectContaining({
          stopRequestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
          sessionId: 'session-1',
          clientId: expect.stringMatching(/^Desktop-/),
        }),
      },
      '00000000-0000-4000-8000-000000000001',
    );
    expect(serviceMocks.deliverStop).toHaveBeenCalledWith('stop-entry-1', 'refreshed-token');
  });

  it.each([
    ['credential removal', null],
    ['account switch', 'user-2'],
  ] as const)('keeps the immutable session owner after %s', async (_label, currentOwner) => {
    const post = vi.spyOn(axios, 'post');
    vi.spyOn(axios, 'put').mockResolvedValue(response({ expiresAt: expiryAfter(120_000) }));
    mockGrantedSession(post);
    const harness = createBrowserHarness();
    serviceMocks.launchAndInject.mockResolvedValue(launched(harness));
    serviceMocks.deliverStop.mockResolvedValue({
      entryId: 'stop-entry-1',
      outcome: 'owner-mismatch',
      attempts: 0,
    });
    const manager = new SessionLifecycleManager();

    await manager.launchProfile('profile-1');
    serviceMocks.credentialOwner.mockReturnValue(currentOwner);

    await expect(manager.stopProfile('profile-1')).resolves.toEqual(
      expect.objectContaining({ success: true }),
    );
    expect(serviceMocks.stageStop).toHaveBeenCalledWith(
      expect.objectContaining({
        profileId: 'profile-1',
        ownerUserId: 'user-1',
      }),
      '00000000-0000-4000-8000-000000000001',
    );
    expect(harness.stopOrbita).toHaveBeenCalledOnce();
  });

  it('does not unlock remotely until Orbita death is confirmed and reuses the staged request', async () => {
    const post = vi.spyOn(axios, 'post');
    vi.spyOn(axios, 'put').mockResolvedValue(response({ expiresAt: expiryAfter(120_000) }));
    mockGrantedSession(post);
    const harness = createBrowserHarness();
    harness.stopOrbita
      .mockRejectedValueOnce(new Error('process still alive'))
      .mockResolvedValueOnce(undefined);
    serviceMocks.launchAndInject.mockResolvedValue(launched(harness));
    const manager = new SessionLifecycleManager();

    await manager.launchProfile('profile-1');
    await expect(manager.stopProfile('profile-1')).rejects.toThrow('Orbita stop failed');

    expect(serviceMocks.stageStop).toHaveBeenCalledOnce();
    expect(serviceMocks.markStopReady).not.toHaveBeenCalled();
    expect(serviceMocks.deliverStop).not.toHaveBeenCalled();

    await expect(manager.stopProfile('profile-1')).resolves.toEqual(
      expect.objectContaining({ success: true }),
    );
    expect(serviceMocks.stageStop).toHaveBeenCalledOnce();
    expect(harness.stopOrbita).toHaveBeenCalledTimes(2);
    expect(serviceMocks.markStopReady).toHaveBeenCalledOnce();
    expect(serviceMocks.deliverStop).toHaveBeenCalledOnce();
  });

  it('reports a terminal Gateway rejection after stopping Orbita locally', async () => {
    const post = vi.spyOn(axios, 'post');
    vi.spyOn(axios, 'put').mockResolvedValue(response({ expiresAt: expiryAfter(120_000) }));
    mockGrantedSession(post);
    const harness = createBrowserHarness();
    serviceMocks.launchAndInject.mockResolvedValue(launched(harness));
    serviceMocks.deliverStop.mockResolvedValue({
      entryId: 'stop-entry-1',
      outcome: 'dead-letter',
      attempts: 1,
    });
    const manager = new SessionLifecycleManager();

    await manager.launchProfile('profile-1');

    await expect(manager.stopProfile('profile-1')).resolves.toEqual({
      success: false,
      message: expect.stringContaining('rejected'),
    });
    expect(serviceMocks.markStopReady).toHaveBeenCalledOnce();
    expect(harness.stopOrbita).toHaveBeenCalledOnce();
  });

  it('keeps renewing the lease until the first staged delivery settles', async () => {
    const post = vi.spyOn(axios, 'post');
    const put = vi.spyOn(axios, 'put').mockResolvedValue(
      response({ expiresAt: expiryAfter(120_000) }),
    );
    mockGrantedSession(post);
    const harness = createBrowserHarness();
    serviceMocks.launchAndInject.mockResolvedValue(launched(harness));
    const pendingDelivery = deferred<{
      entryId: string;
      outcome: 'delivered';
      attempts: number;
    }>();
    serviceMocks.deliverStop.mockReturnValue(pendingDelivery.promise);
    const manager = new SessionLifecycleManager();

    await manager.launchProfile('profile-1');
    await vi.advanceTimersByTimeAsync(0);
    expect(put).toHaveBeenCalledTimes(1);

    const stopping = manager.stopProfile('profile-1');
    await vi.advanceTimersByTimeAsync(30_000);
    expect(serviceMocks.deliverStop).toHaveBeenCalledOnce();
    expect(put).toHaveBeenCalledTimes(2);

    pendingDelivery.resolve({ entryId: 'stop-entry-1', outcome: 'delivered', attempts: 0 });
    await stopping;
    await vi.advanceTimersByTimeAsync(30_000);
    expect(put).toHaveBeenCalledTimes(2);
  });

  it('waits for an in-flight launch and then durably stops the resulting session', async () => {
    const post = vi.spyOn(axios, 'post');
    vi.spyOn(axios, 'put').mockResolvedValue(response({ expiresAt: expiryAfter(120_000) }));
    mockGrantedSession(post);
    const pendingLaunch = deferred<ReturnType<typeof launched>>();
    serviceMocks.launchAndInject.mockReturnValue(pendingLaunch.promise);
    const harness = createBrowserHarness();
    const manager = new SessionLifecycleManager();

    const launching = manager.launchProfile('profile-1');
    await vi.advanceTimersByTimeAsync(0);
    let stopAllSettled = false;
    const stopping = manager.stopAll().then(() => { stopAllSettled = true; });
    await vi.advanceTimersByTimeAsync(0);
    expect(stopAllSettled).toBe(false);

    pendingLaunch.resolve(launched(harness));
    await launching;
    await stopping;

    expect(serviceMocks.stageStop).toHaveBeenCalledOnce();
    expect(serviceMocks.deliverStop).toHaveBeenCalledOnce();
    expect(harness.stopOrbita).toHaveBeenCalledOnce();
  });

  it('blocks account shutdown while a globally tracked Orbita exit is unconfirmed', async () => {
    serviceMocks.stopAllTrackedOrbitaProcesses.mockRejectedValue(
      new Error('orphan process still alive'),
    );
    const manager = new SessionLifecycleManager();

    await expect(manager.stopAll()).rejects.toThrow('orphan process still alive');
    expect(serviceMocks.stopAllTrackedOrbitaProcesses).toHaveBeenCalledOnce();
  });

  it('rejects account shutdown when final state cannot be staged', async () => {
    const post = vi.spyOn(axios, 'post');
    vi.spyOn(axios, 'put').mockResolvedValue(response({ expiresAt: expiryAfter(120_000) }));
    mockGrantedSession(post);
    const harness = createBrowserHarness();
    serviceMocks.launchAndInject.mockResolvedValue(launched(harness));
    serviceMocks.stageStop.mockImplementation(() => {
      throw new Error('spool full');
    });
    const manager = new SessionLifecycleManager();

    await manager.launchProfile('profile-1');

    await expect(manager.stopAll()).rejects.toThrow('could not be durably stopped');
    expect(harness.browserClose).not.toHaveBeenCalled();
    expect(harness.stopOrbita).not.toHaveBeenCalled();
  });
});
