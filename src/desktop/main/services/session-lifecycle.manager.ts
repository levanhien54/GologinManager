import axios, { isAxiosError, type AxiosResponse } from 'axios';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import { performance } from 'node:perf_hooks';
import type { Browser, Page, Protocol } from 'puppeteer-core';
import { ClientProfileInjectorService } from './client-injector.service';
import { OrbitaDownloaderService } from './orbita-downloader';
import type { CleanLaunchPayload, CookieItem, StopSessionPayload } from '@shared/types/session.types';
import { gatewayAuthService } from './gateway-auth.service';
import { sessionStopSpoolService } from './session-stop-spool.service';
import { DiskCacheCleanerService, type CacheCleanResult } from './disk-cache-cleaner.service';
import { ProxyHealthCheckerService } from './proxy-health-checker.service';
import { logger } from '../utils/logger';

type FinalizeProfileOutcome = 'delivered' | 'queued' | 'dead-letter';

interface ActiveSession {
  browser: Browser;
  page: Page;
  closeProxyTunnel: (() => Promise<void>) | null;
  stopOrbita: () => Promise<void>;
  lease: SessionLease;
  ownerUserId: string;
  stopRequestId: string;
  stopSpoolReservationId: string;
  gologinProfileId: string;
  cookies: CookieItem[];
  localStorage: Record<string, Record<string, string>>;
  startedAtMonotonicMs: number;
  captureInFlight?: Promise<void>;
  stagedStopEntryId?: string;
  closing?: Promise<FinalizeProfileOutcome>;
  failClosedRetryTimer?: NodeJS.Timeout;
  failClosedRetryAttempt?: number;
}

interface SessionLease {
  sessionId: string;
  ownerUserId: string;
  accessToken?: string;
  expiresAt: number;
  nextHeartbeatAt: number;
  consecutiveHeartbeatFailures: number;
  stopped: boolean;
  failureReason?: string;
  heartbeatTimer?: NodeJS.Timeout;
  heartbeatInFlight?: Promise<void>;
  expiryTimer?: NodeJS.Timeout;
}

interface StartSessionResponse {
  launchPayload: CleanLaunchPayload;
  expiresAt?: string;
}

interface HeartbeatSessionResponse {
  expiresAt?: string;
}
const PROFILE_HEARTBEAT_INTERVAL_MS = 30_000;
const PROFILE_HEARTBEAT_TIMEOUT_MS = 10_000;
const PROFILE_LEASE_FALLBACK_TTL_MS = 120_000;
const PROFILE_LEASE_SAFETY_MARGIN_MS = 10_000;
const PROFILE_HEARTBEAT_FAILURE_LIMIT = 3;
const FINAL_STATE_CAPTURE_TIMEOUT_MS = 5_000;
const CLEANUP_STEP_TIMEOUT_MS = 10_000;
const FAIL_CLOSED_RETRY_BASE_MS = 1_000;
const FAIL_CLOSED_RETRY_MAX_MS = 30_000;
const MAX_RECORDED_SESSION_SECONDS = 7 * 24 * 60 * 60;
const MIN_STOP_SPOOL_RESERVATION_BYTES = 64 * 1024;

class StopSpoolReservationCapacityError extends Error {
  constructor() {
    super('Captured profile state exceeds encrypted stop recovery capacity');
    this.name = 'StopSpoolReservationCapacityError';
  }
}

function parseLeaseExpiry(value: unknown): number | undefined {
  if (typeof value !== 'string' && typeof value !== 'number' && !(value instanceof Date)) {
    return undefined;
  }
  const timestamp = new Date(value).getTime();
  return Number.isFinite(timestamp) ? timestamp : undefined;
}

function sessionDurationSeconds(startedAtMonotonicMs: number): number {
  const elapsed = Math.floor((performance.now() - startedAtMonotonicMs) / 1_000);
  return Math.min(MAX_RECORDED_SESSION_SECONDS, Math.max(0, elapsed));
}

function cookieFromCdp(cookie: Protocol.Network.Cookie): CookieItem {
  const sameSite = cookie.sameSite === 'Strict' || cookie.sameSite === 'Lax' || cookie.sameSite === 'None'
    ? cookie.sameSite
    : undefined;
  return {
    name: cookie.name,
    value: cookie.value,
    domain: cookie.domain,
    path: cookie.path || '/',
    ...(cookie.expires >= 0 ? { expires: cookie.expires } : {}),
    httpOnly: cookie.httpOnly,
    secure: cookie.secure,
    ...(sameSite ? { sameSite } : {}),
  };
}

function errorMessage(error: unknown): string {
  if (isAxiosError<{ message?: string; error?: string }>(error)) {
    const responseMessage = error.response?.data?.message;
    const responseError = error.response?.data?.error;
    if (typeof responseMessage === 'string') return responseMessage;
    if (typeof responseError === 'string') return responseError;
    return error.message;
  }
  return error instanceof Error ? error.message : 'Unexpected error';
}

async function runCleanupStep<T>(label: string, action: () => Promise<T>): Promise<void> {
  let timeout: NodeJS.Timeout | undefined;
  const deadline = new Promise<void>((_resolve, reject) => {
    timeout = setTimeout(
      () => reject(new Error(`${label} timed out`)),
      CLEANUP_STEP_TIMEOUT_MS,
    );
  });
  try {
    await Promise.race([action(), deadline]);
  } catch (error: unknown) {
    logger.warn('[Lifecycle] Cleanup step failed', {
      step: label,
      error: errorMessage(error),
    });
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

async function runRequiredCleanupStep<T>(label: string, action: () => Promise<T>): Promise<T> {
  let timeout: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timeout = setTimeout(
      () => reject(new Error(`${label} timed out`)),
      CLEANUP_STEP_TIMEOUT_MS,
    );
  });
  try {
    return await Promise.race([action(), deadline]);
  } catch (error: unknown) {
    throw new Error(`${label} failed: ${errorMessage(error)}`, { cause: error });
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

export class SessionLifecycleManager {
  private readonly activeSessions = new Map<string, ActiveSession>();
  private readonly sessionLeases = new Map<string, SessionLease>();
  private readonly launchesInFlight = new Map<string, Promise<{ success: boolean; message: string }>>();
  private readonly gatewayUrl = process.env.VITE_API_GATEWAY_URL || 'http://localhost:4000/api/v1';
  private readonly clientId = `Desktop-${os.hostname()}`;
  private launchesSuspended = false;

  suspendLaunches(): void {
    this.launchesSuspended = true;
  }

  resumeLaunches(): void {
    this.launchesSuspended = false;
  }

  private assertCredentialOwner(expectedOwnerUserId: string): void {
    if (gatewayAuthService.getCredentialOwnerUserId() !== expectedOwnerUserId) {
      throw new Error('Authenticated user changed while a profile session was active');
    }
  }

  async launchProfile(profileId: string): Promise<{ success: boolean; message: string }> {
    if (this.launchesSuspended) {
      return { success: false, message: 'Profile launches are paused during account shutdown' };
    }
    if (
      this.launchesInFlight.has(profileId)
      || this.activeSessions.has(profileId)
      || this.sessionLeases.has(profileId)
    ) {
      return { success: false, message: 'Profile is already launching or running on this workstation' };
    }
    if (ClientProfileInjectorService.hasPendingOrbitaForProfile(profileId)) {
      return {
        success: false,
        message: 'A previous Orbita process for this profile is still being terminated',
      };
    }
    if (!sessionStopSpoolService.isAvailable()) {
      return {
        success: false,
        message: 'OS secure storage is unavailable; profile launch was blocked',
      };
    }
    const stopSpoolReservation = sessionStopSpoolService.reserve(MIN_STOP_SPOOL_RESERVATION_BYTES);
    if (!stopSpoolReservation) {
      return {
        success: false,
        message: 'Encrypted stop recovery capacity is unavailable; profile launch was blocked',
      };
    }

    const launch = this.performLaunchProfile(profileId, stopSpoolReservation.id);
    this.launchesInFlight.set(profileId, launch);
    try {
      return await launch;
    } finally {
      if (this.launchesInFlight.get(profileId) === launch) {
        this.launchesInFlight.delete(profileId);
      }
      if (!this.activeSessions.has(profileId) && !this.sessionLeases.has(profileId)) {
        sessionStopSpoolService.releaseReservation(stopSpoolReservation.id);
      }
    }
  }

  private async performLaunchProfile(
    profileId: string,
    stopSpoolReservationId: string,
  ): Promise<{ success: boolean; message: string }> {
    if (this.activeSessions.has(profileId) || this.sessionLeases.has(profileId)) {
      return { success: false, message: 'Profile đang chạy trên máy này' };
    }

    const ownerUserId = gatewayAuthService.getCredentialOwnerUserId();
    if (!ownerUserId) {
      return {
        success: false,
        message: 'Sign in again before launching a profile',
      };
    }
    this.assertCredentialOwner(ownerUserId);
    let accessToken = (await gatewayAuthService.refresh()).accessToken;
    this.assertCredentialOwner(ownerUserId);
    if (sessionStopSpoolService.hasPendingProfile(profileId)) {
      try {
        await sessionStopSpoolService.drainProfile(profileId, accessToken);
      } catch (error: unknown) {
        logger.warn('[Lifecycle] Pending state retry failed', {
          profileId,
          error: errorMessage(error),
        });
      }
      if (sessionStopSpoolService.hasPendingProfile(profileId)) {
        return {
          success: false,
          message: 'Pending session state could not be delivered; profile launch was blocked',
        };
      }
    }

    await OrbitaDownloaderService.ensureOrbitaInstalled();
    let response: AxiosResponse<StartSessionResponse>;
    try {
      response = await axios.post<StartSessionResponse>(
        `${this.gatewayUrl}/profiles/${profileId}/start-session`,
        { clientId: this.clientId },
        { headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {} },
      );
    } catch (error: unknown) {
      if (!isAxiosError(error) || error.response?.status !== 401) throw error;
      this.assertCredentialOwner(ownerUserId);
      const refreshedAccessToken = (await gatewayAuthService.refresh()).accessToken;
      this.assertCredentialOwner(ownerUserId);
      accessToken = refreshedAccessToken;
      response = await axios.post<StartSessionResponse>(
        `${this.gatewayUrl}/profiles/${profileId}/start-session`,
        { clientId: this.clientId },
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );
    }
    const launchPayload = response.data.launchPayload;

    const abortGrantedSession = async (): Promise<void> => {
      await axios.post(
        `${this.gatewayUrl}/profiles/${profileId}/abort-session`,
        { sessionId: launchPayload.sessionId, clientId: this.clientId },
        { headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {} },
      ).catch(() => undefined);
    };

    // 1. Kiểm tra tình trạng Proxy trước khi mở (Pre-Launch Proxy Health Ping)
    const proxyHealth = await ProxyHealthCheckerService.checkProxyHealth(launchPayload.proxyConfig);
    if (!proxyHealth.isAlive) {
      await abortGrantedSession();
      throw new Error(`Proxy gián đoạn hoặc không thể kết nối: ${proxyHealth.error || 'Proxy Timeout'}`);
    }

    // 2. Dọn dẹp cache rác (GPUCache, Code Cache, ShaderCache) ngay trước khi nhận lease & mở Orbita
    await DiskCacheCleanerService.purgeProfileCache(launchPayload.gologinProfileId).catch((error: unknown) => {
      logger.warn('[Lifecycle] Pre-launch cache purge warning', {
        profileId,
        error: errorMessage(error),
      });
    });
    if (gatewayAuthService.getCredentialOwnerUserId() !== ownerUserId) {
      await abortGrantedSession();
      throw new Error('Authenticated user changed while the profile lease was being acquired');
    }
    const stopRequestId = randomUUID();
    let estimatedStopBytes: number;
    try {
      estimatedStopBytes = sessionStopSpoolService.estimateStageBytes({
        profileId,
        ownerUserId,
        payload: {
          stopRequestId,
          sessionId: launchPayload.sessionId,
          clientId: this.clientId,
          cookies: launchPayload.cookies,
          localStorage: launchPayload.localStorage ?? {},
          durationSeconds: MAX_RECORDED_SESSION_SECONDS,
        } satisfies StopSessionPayload,
      });
    } catch (error: unknown) {
      await abortGrantedSession();
      throw new Error(`Initial profile state cannot be durably spooled: ${errorMessage(error)}`, { cause: error });
    }
    const requiredStopBytes = Math.max(MIN_STOP_SPOOL_RESERVATION_BYTES, estimatedStopBytes);
    if (!sessionStopSpoolService.updateReservation(stopSpoolReservationId, requiredStopBytes)) {
      await abortGrantedSession();
      throw new Error('Initial profile state exceeds encrypted stop recovery capacity');
    }

    const grantedAt = Date.now();
    const lease: SessionLease = {
      sessionId: launchPayload.sessionId,
      ownerUserId,
      accessToken,
      expiresAt: parseLeaseExpiry(response.data.expiresAt) ?? grantedAt + PROFILE_LEASE_FALLBACK_TTL_MS,
      nextHeartbeatAt: grantedAt,
      consecutiveHeartbeatFailures: 0,
      stopped: false,
    };
    this.sessionLeases.set(profileId, lease);
    this.startHeartbeat(profileId, lease);

    let launched: Awaited<ReturnType<typeof ClientProfileInjectorService.launchAndInject>>;
    try {
      launched = await ClientProfileInjectorService.launchAndInject(launchPayload);
    } catch (error: unknown) {
      if (!lease.stopped) {
        this.stopHeartbeat(lease);
        await abortGrantedSession();
      }
      if (this.sessionLeases.get(profileId) === lease) this.sessionLeases.delete(profileId);
      throw error;
    }

    if (lease.stopped) {
      const lostLeaseSession: ActiveSession = {
        ...launched,
        lease,
        ownerUserId,
        stopRequestId,
        stopSpoolReservationId,
        gologinProfileId: launchPayload.gologinProfileId,
        cookies: launchPayload.cookies,
        localStorage: launchPayload.localStorage ?? {},
        startedAtMonotonicMs: performance.now(),
      };
      this.activeSessions.set(profileId, lostLeaseSession);
      try {
        await this.finalizeProfile(profileId, true, true);
      } catch (cleanupError: unknown) {
        throw new Error(
          `${lease.failureReason ?? 'Profile session lease was lost during browser launch'}; `
          + `local cleanup is incomplete: ${errorMessage(cleanupError)}`,
          { cause: cleanupError },
        );
      }
      throw new Error(lease.failureReason ?? 'Profile session lease was lost during browser launch');
    }

    const session: ActiveSession = {
      ...launched,
      lease,
      ownerUserId,
      stopRequestId,
      stopSpoolReservationId,
      gologinProfileId: launchPayload.gologinProfileId,
      cookies: launchPayload.cookies,
      localStorage: launchPayload.localStorage ?? {},
      startedAtMonotonicMs: performance.now(),
    };
    this.activeSessions.set(profileId, session);

    launched.browser.on('disconnected', () => {
      void this.finalizeProfile(profileId, false).catch((error: unknown) => {
        logger.error('[Lifecycle] Unable to spool disconnected profile state', {
          profileId,
          error: errorMessage(error),
        });
      });
    });

    return { success: true, message: 'Khởi chạy profile thành công' };
  }

  private startHeartbeat(profileId: string, lease: SessionLease): void {
    this.scheduleLeaseDeadline(profileId, lease);
    this.runHeartbeatTick(profileId, lease);
  }

  private runHeartbeatTick(profileId: string, lease: SessionLease): void {
    if (lease.stopped || lease.heartbeatInFlight) return;
    lease.nextHeartbeatAt += PROFILE_HEARTBEAT_INTERVAL_MS;

    const heartbeat = this.performHeartbeatTick(profileId, lease);
    lease.heartbeatInFlight = heartbeat;
    void heartbeat
      .finally(() => {
        if (lease.heartbeatInFlight === heartbeat) lease.heartbeatInFlight = undefined;
        if (!lease.stopped) this.scheduleNextHeartbeat(profileId, lease);
      })
      .catch((error: unknown) => {
        logger.error('[Lifecycle] Unexpected heartbeat failure', {
          profileId,
          error: errorMessage(error),
        });
        void this.failClosed(profileId, lease, 'Unexpected profile heartbeat failure');
      });
  }

  private scheduleNextHeartbeat(profileId: string, lease: SessionLease): void {
    if (lease.stopped || lease.heartbeatTimer) return;

    const now = Date.now();
    if (lease.nextHeartbeatAt <= now) {
      const missedIntervals = Math.floor(
        (now - lease.nextHeartbeatAt) / PROFILE_HEARTBEAT_INTERVAL_MS,
      ) + 1;
      lease.nextHeartbeatAt += missedIntervals * PROFILE_HEARTBEAT_INTERVAL_MS;
    }
    lease.heartbeatTimer = setTimeout(() => {
      lease.heartbeatTimer = undefined;
      this.runHeartbeatTick(profileId, lease);
    }, lease.nextHeartbeatAt - now);
  }

  private async performHeartbeatTick(profileId: string, lease: SessionLease): Promise<void> {
    try {
      const response = await this.withSessionAccessToken(lease, (accessToken) => axios.put<HeartbeatSessionResponse>(
        `${this.gatewayUrl}/profiles/${profileId}/heartbeat`,
        { sessionId: lease.sessionId, clientId: this.clientId },
        {
          headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
          timeout: PROFILE_HEARTBEAT_TIMEOUT_MS,
        },
      ));
      if (lease.stopped) return;

      lease.consecutiveHeartbeatFailures = 0;
      const renewedExpiry = parseLeaseExpiry(response.data.expiresAt);
      if (renewedExpiry !== undefined) {
        lease.expiresAt = renewedExpiry;
        this.scheduleLeaseDeadline(profileId, lease);
      }

      const session = this.activeSessions.get(profileId);
      if (session?.lease === lease && !session.closing) this.startStateCapture(profileId, session);
    } catch (error: unknown) {
      if (lease.stopped) return;
      const status = isAxiosError(error) ? error.response?.status : undefined;
      if (status === 404 || status === 409) {
        await this.failClosed(
          profileId,
          lease,
          `Gateway rejected profile session ownership with HTTP ${status}`,
        );
        return;
      }

      lease.consecutiveHeartbeatFailures += 1;
      logger.warn('[Lifecycle] Heartbeat failed', {
        profileId,
        consecutiveFailures: lease.consecutiveHeartbeatFailures,
        failureLimit: PROFILE_HEARTBEAT_FAILURE_LIMIT,
        error: errorMessage(error),
      });
      if (lease.consecutiveHeartbeatFailures >= PROFILE_HEARTBEAT_FAILURE_LIMIT) {
        await this.failClosed(
          profileId,
          lease,
          `${PROFILE_HEARTBEAT_FAILURE_LIMIT} consecutive profile heartbeat failures`,
        );
      }
    }
  }

  private scheduleLeaseDeadline(profileId: string, lease: SessionLease): void {
    if (lease.expiryTimer) clearTimeout(lease.expiryTimer);
    if (lease.stopped) return;

    const deadline = Math.max(0, lease.expiresAt - Date.now() - PROFILE_LEASE_SAFETY_MARGIN_MS);
    lease.expiryTimer = setTimeout(() => {
      lease.expiryTimer = undefined;
      void this.failClosed(profileId, lease, 'Profile lease renewal deadline elapsed');
    }, deadline);
  }

  private stopHeartbeat(lease: SessionLease): void {
    lease.stopped = true;
    if (lease.heartbeatTimer) clearTimeout(lease.heartbeatTimer);
    if (lease.expiryTimer) clearTimeout(lease.expiryTimer);
    lease.heartbeatTimer = undefined;
    lease.expiryTimer = undefined;
  }

  private async withSessionAccessToken<T>(
    session: { accessToken?: string; ownerUserId: string; stopped?: boolean },
    operation: (accessToken?: string) => Promise<T>,
  ): Promise<T> {
    if (session.stopped) throw new Error('Profile session lease is stopped');
    try {
      return await operation(session.accessToken);
    } catch (error: unknown) {
      if (!isAxiosError(error) || error.response?.status !== 401) throw error;
      this.assertCredentialOwner(session.ownerUserId);
      const refreshedAccessToken = (await gatewayAuthService.refresh()).accessToken;
      this.assertCredentialOwner(session.ownerUserId);
      if (session.stopped) throw new Error('Profile session lease is stopped', { cause: error });
      session.accessToken = refreshedAccessToken;
      return operation(session.accessToken);
    }
  }

  private ownershipPayload(session: ActiveSession, profileId: string): {
    profileId: string;
    sessionId: string;
    clientId: string;
  } {
    return {
      profileId,
      sessionId: session.lease.sessionId,
      clientId: this.clientId,
    };
  }

  private async captureState(profileId: string, session: ActiveSession): Promise<void> {
    const pages = await session.browser.pages();
    const livePages = pages.filter((page) => !page.isClosed());
    const primaryPage = livePages[0] ?? session.page;
    if (!primaryPage || primaryPage.isClosed()) throw new Error('No live page is available');

    const cdp = await primaryPage.createCDPSession();
    try {
      const cookieResult = await cdp.send('Network.getCookies');
      const cookies = cookieResult.cookies.map(cookieFromCdp);

      const localStorageByOrigin: Record<string, Record<string, string>> = {};
    for (const page of livePages) {
      try {
        const snapshot = await page.evaluate(() => ({
          origin: window.location.origin,
          values: Object.fromEntries(Object.entries(window.localStorage)),
        }));
        if (snapshot.origin.startsWith('http://') || snapshot.origin.startsWith('https://')) {
          localStorageByOrigin[snapshot.origin] = snapshot.values;
        }
      } catch {
        // Restricted pages such as chrome:// cannot expose localStorage.
      }
    }
    const localStorage = {
      ...session.localStorage,
      ...localStorageByOrigin,
    };
    const estimatedBytes = sessionStopSpoolService.estimateStageBytes({
      profileId,
      ownerUserId: session.ownerUserId,
      payload: {
        stopRequestId: session.stopRequestId,
        sessionId: session.lease.sessionId,
        clientId: this.clientId,
        cookies,
        localStorage,
        durationSeconds: MAX_RECORDED_SESSION_SECONDS,
      } satisfies StopSessionPayload,
    });
      const requiredBytes = Math.max(MIN_STOP_SPOOL_RESERVATION_BYTES, estimatedBytes);
      if (!sessionStopSpoolService.updateReservation(session.stopSpoolReservationId, requiredBytes)) {
        throw new StopSpoolReservationCapacityError();
      }
      session.cookies = cookies;
      session.localStorage = localStorage;
    } finally {
      await cdp.detach().catch(() => {});
    }
  }

  private startStateCapture(profileId: string, session: ActiveSession): Promise<void> {
    if (session.captureInFlight) return session.captureInFlight;

    const capture = this.captureState(profileId, session);
    session.captureInFlight = capture;
    void capture.catch((error: unknown) => {
      if (
        error instanceof StopSpoolReservationCapacityError
        && !session.closing
        && !session.lease.stopped
      ) {
        void this.failClosed(profileId, session.lease, error.message);
        return;
      }
      logger.warn('[Lifecycle] Profile state capture failed', {
        profileId,
        error: errorMessage(error),
      });
    }).finally(() => {
      if (session.captureInFlight === capture) session.captureInFlight = undefined;
    });
    return capture;
  }

  private async captureFinalState(profileId: string, session: ActiveSession): Promise<void> {
    const capture = this.startStateCapture(profileId, session);
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(resolve, FINAL_STATE_CAPTURE_TIMEOUT_MS);
      void capture.then(
        () => {
          clearTimeout(timeout);
          resolve();
        },
        (error: unknown) => {
          clearTimeout(timeout);
          if (error instanceof StopSpoolReservationCapacityError) {
            reject(error);
            return;
          }
          resolve();
        },
      );
    });
  }

  private scheduleFailClosedRetry(
    profileId: string,
    session: ActiveSession,
    reason: string,
  ): void {
    if (session.failClosedRetryTimer || this.activeSessions.get(profileId) !== session) return;
    const attempt = (session.failClosedRetryAttempt ?? 0) + 1;
    session.failClosedRetryAttempt = attempt;
    const retryDelay = Math.min(
      FAIL_CLOSED_RETRY_MAX_MS,
      FAIL_CLOSED_RETRY_BASE_MS * 2 ** Math.min(attempt - 1, 5),
    );
    session.failClosedRetryTimer = setTimeout(() => {
      session.failClosedRetryTimer = undefined;
      if (this.activeSessions.get(profileId) !== session) return;
      void this.retryFailClosedCleanup(profileId, session, reason).catch((error: unknown) => {
        logger.error('[Lifecycle] Fail-closed retry failed unexpectedly', {
          profileId,
          error: errorMessage(error),
        });
        this.scheduleFailClosedRetry(profileId, session, reason);
      });
    }, retryDelay);
    logger.warn('[Lifecycle] Scheduled fail-closed retry', {
      profileId,
      reason,
      attempt,
      retryDelay,
    });
  }

  private async retryFailClosedCleanup(
    profileId: string,
    session: ActiveSession,
    reason: string,
  ): Promise<void> {
    try {
      await this.finalizeProfile(profileId, true, true);
    } catch (error: unknown) {
      logger.error('[Lifecycle] Fail-closed durable finalization retry failed', {
        profileId,
        error: errorMessage(error),
      });
      if (this.activeSessions.get(profileId) !== session) return;

      if (session.stagedStopEntryId) {
        this.scheduleFailClosedRetry(profileId, session, reason);
        return;
      }

      await this.stopFailClosedSessionWithoutSpool(profileId, session, reason);
    }
  }

  private async stopFailClosedSessionWithoutSpool(
    profileId: string,
    session: ActiveSession,
    reason: string,
  ): Promise<void> {
    if (this.activeSessions.get(profileId) !== session) return;
    if (session.failClosedRetryTimer) clearTimeout(session.failClosedRetryTimer);
    session.failClosedRetryTimer = undefined;

    await runCleanupStep('Browser close', () => session.browser.close());
    try {
      await runRequiredCleanupStep('Orbita stop', session.stopOrbita);
    } catch (stopError: unknown) {
      logger.error('[Lifecycle] Orbita death remains unconfirmed', {
        profileId,
        error: errorMessage(stopError),
      });
      this.scheduleFailClosedRetry(profileId, session, reason);
      return;
    }
    if (session.closeProxyTunnel) await runCleanupStep('Proxy tunnel close', session.closeProxyTunnel);
    if (session.failClosedRetryTimer) clearTimeout(session.failClosedRetryTimer);
    session.failClosedRetryTimer = undefined;
    this.activeSessions.delete(profileId);
    sessionStopSpoolService.releaseReservation(session.stopSpoolReservationId);
    await DiskCacheCleanerService.purgeProfileCache(session.gologinProfileId).catch((error: unknown) => {
      logger.warn('[Lifecycle] Cache cleanup failed during fail-closed', {
        profileId,
        error: errorMessage(error),
      });
    });
    if (this.sessionLeases.get(profileId) === session.lease) this.sessionLeases.delete(profileId);
  }

  private async failClosed(profileId: string, lease: SessionLease, reason: string): Promise<void> {
    if (this.sessionLeases.get(profileId) !== lease || lease.stopped) return;

    lease.failureReason = reason;
    this.stopHeartbeat(lease);
    logger.warn('[Lifecycle] Closing local profile', { profileId, reason });

    const session = this.activeSessions.get(profileId);
    if (!session || session.lease !== lease) return;
    if (session.closing) {
      await session.closing;
      return;
    }

    try {
      await this.finalizeProfile(profileId, true, true);
      return;
    } catch (error: unknown) {
      logger.error('[Lifecycle] Unable to spool fail-closed state', {
        profileId,
        error: errorMessage(error),
      });

      // A staged entry must remain associated with the local session until
      // Orbita death can be confirmed and the entry can be marked ready.
      if (session.stagedStopEntryId) {
        this.scheduleFailClosedRetry(profileId, session, reason);
        return;
      }
      await this.stopFailClosedSessionWithoutSpool(profileId, session, reason);
    }
  }

  private async finalizeProfile(
    profileId: string,
    closeBrowser: boolean,
    allowStaleFinalState = false,
  ): Promise<FinalizeProfileOutcome> {
    const session = this.activeSessions.get(profileId);
    if (!session) return 'delivered';
    if (session.closing) return session.closing;
    if (session.failClosedRetryTimer) clearTimeout(session.failClosedRetryTimer);
    session.failClosedRetryTimer = undefined;

    const closing = (async (): Promise<FinalizeProfileOutcome> => {
      if (!session.stagedStopEntryId) {
        if (closeBrowser) {
          try {
            await this.captureFinalState(profileId, session);
          } catch (error: unknown) {
            if (!allowStaleFinalState || !(error instanceof StopSpoolReservationCapacityError)) {
              throw error;
            }
            logger.warn('[Lifecycle] Using the last reserved state during fail-closed cleanup', {
              profileId,
              error: error.message,
            });
          }
        }

        const stopPayload: StopSessionPayload = {
          stopRequestId: session.stopRequestId,
          sessionId: session.lease.sessionId,
          clientId: this.clientId,
          cookies: session.cookies,
          localStorage: session.localStorage,
          durationSeconds: sessionDurationSeconds(session.startedAtMonotonicMs),
        };
        const staged = sessionStopSpoolService.stage(
          {
            profileId,
            ownerUserId: session.ownerUserId,
            payload: stopPayload,
          },
          session.stopSpoolReservationId,
        );
        session.stagedStopEntryId = staged.id;
      }
      const stagedStopEntryId = session.stagedStopEntryId;

      if (closeBrowser) await runCleanupStep('Browser close', () => session.browser.close());

      await runRequiredCleanupStep('Orbita stop', session.stopOrbita);
      if (session.closeProxyTunnel) await runCleanupStep('Proxy tunnel close', session.closeProxyTunnel);

      const readyEntry = sessionStopSpoolService.markReady(stagedStopEntryId);
      if (!readyEntry?.ready) {
        throw new Error('Final profile state could not be marked ready for delivery');
      }

      let outcome: FinalizeProfileOutcome = 'queued';
      try {
        const delivery = await sessionStopSpoolService.deliver(
          stagedStopEntryId,
          session.lease.accessToken,
        );
        if (delivery.outcome === 'delivered' || delivery.outcome === 'not-found') {
          outcome = 'delivered';
        } else if (delivery.outcome === 'dead-letter') {
          outcome = 'dead-letter';
          logger.error('[Lifecycle] Final state was rejected', { profileId });
        } else {
          logger.warn('[Lifecycle] Final state remains queued', {
            profileId,
            outcome: delivery.outcome,
          });
        }
      } catch (error: unknown) {
        logger.warn('[Lifecycle] Final state delivery failed and remains queued', {
          profileId,
          error: errorMessage(error),
        });
      }

      this.stopHeartbeat(session.lease);
      if (session.failClosedRetryTimer) clearTimeout(session.failClosedRetryTimer);
      session.failClosedRetryTimer = undefined;
      this.activeSessions.delete(profileId);
      sessionStopSpoolService.releaseReservation(session.stopSpoolReservationId);
      if (this.sessionLeases.get(profileId) === session.lease) this.sessionLeases.delete(profileId);
      await DiskCacheCleanerService.purgeProfileCache(session.gologinProfileId).catch((error: unknown) => {
        logger.warn('[Lifecycle] Auto cache cleanup failed after session stop', {
          profileId,
          error: errorMessage(error),
        });
      });
      return outcome;
    })();
    session.closing = closing;
    try {
      return await closing;
    } catch (error: unknown) {
      if (this.activeSessions.get(profileId) === session && session.closing === closing) {
        session.closing = undefined;
      }
      if (session.lease.stopped) {
        this.scheduleFailClosedRetry(
          profileId,
          session,
          session.lease.failureReason ?? 'Profile lease was lost',
        );
      }
      throw error;
    }
  }

  async stopProfile(profileId: string): Promise<{ success: boolean; message: string }> {
    if (!this.activeSessions.has(profileId)) {
      return { success: false, message: 'Profile không chạy trên máy này' };
    }
    const outcome = await this.finalizeProfile(profileId, true);
    if (outcome === 'dead-letter') {
      return {
        success: false,
        message: 'Profile stopped locally, but the final state was rejected by the Gateway',
      };
    }
    if (outcome === 'queued') {
      return {
        success: true,
        message: 'Profile stopped locally; final state is encrypted and queued for retry',
      };
    }
    return { success: true, message: 'Đã dừng profile thành công' };
  }

  async stopAll(): Promise<void> {
    const launchesWereSuspended = this.launchesSuspended;
    this.launchesSuspended = true;
    try {
      await Promise.allSettled([...this.launchesInFlight.values()]);
      if ([...this.sessionLeases.keys()].some((profileId) => !this.activeSessions.has(profileId))) {
        throw new Error('A profile launch did not settle its session lease');
      }

      const shutdowns = [...this.activeSessions.keys()].map((profileId) => this.finalizeProfile(profileId, true));
      const results = await Promise.allSettled(shutdowns);
      if (results.some((result) => result.status === 'rejected')) {
        throw new Error('One or more profile sessions could not be durably stopped');
      }
      await ClientProfileInjectorService.stopAllTrackedOrbitaProcesses();
    } finally {
      if (!launchesWereSuspended) this.launchesSuspended = false;
    }
  }

  async clearProfileCache(gologinProfileId: string): Promise<CacheCleanResult> {
    if ([...this.activeSessions.values()].some((session) => session.gologinProfileId === gologinProfileId)) {
      throw new Error('Cannot clear cache while the profile is running');
    }
    return DiskCacheCleanerService.purgeProfileCache(gologinProfileId);
  }

  async purgeAllInactiveProfilesCache(allGologinProfileIds: string[]): Promise<CacheCleanResult> {
    const activeGologinIds = [...this.activeSessions.values()].map((session) => session.gologinProfileId);
    return DiskCacheCleanerService.purgeAllInactiveProfilesCache(allGologinProfileIds, activeGologinIds);
  }

  getActiveSessionsMap(): Map<string, ActiveSession> {
    return this.activeSessions;
  }
}

export const sessionLifecycleManager = new SessionLifecycleManager();
