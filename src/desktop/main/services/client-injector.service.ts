import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ChildProcess } from 'node:child_process';
import puppeteerCore, { Browser, Page, type CDPSession, type Target } from 'puppeteer-core';
import { addExtra } from 'puppeteer-extra';
import StealthPlugin from 'puppeteer-extra-plugin-stealth';
import { FingerprintInjector } from 'fingerprint-injector';
import type { Fingerprint } from 'fingerprint-generator';
import { ProxyTunnelService } from './proxy-tunnel.service';
import { TikTokPassiveSniffingService } from './tiktok-passive-sniffing.service';
import { OrbitaProcessLauncher, type OrbitaSpawnResult } from './orbita-process-launcher';
import { logger } from '../utils/logger';
import type { CleanLaunchPayload } from '@shared/types/session.types';

const puppeteer = addExtra(puppeteerCore);
puppeteer.use(StealthPlugin());

const ORBITA_START_TIMEOUT_MS = 90_000;
const ORBITA_STOP_TIMEOUT_MS = 10_000;
const CDP_CONNECT_TIMEOUT_MS = 20_000;
const CDP_INITIALIZATION_TIMEOUT_MS = 30_000;
const BROWSER_CLOSE_TIMEOUT_MS = 5_000;
const TARGET_INITIALIZATION_TIMEOUT_MS = 15_000;

async function withDeadline<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timeout: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timeout = setTimeout(() => reject(new Error(message)), timeoutMs);
  });
  try {
    return await Promise.race([promise, deadline]);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

interface TrackedOrbitaProcess {
  profileId: string;
  child: ChildProcess;
  sessionTempDir: string;
  exitPromise: Promise<void>;
  confirmExit: () => void;
  finalizationPromise?: Promise<void>;
  persistentCleanupPromise?: Promise<void>;
}

const trackedOrbitaProcesses = new Map<ChildProcess, TrackedOrbitaProcess>();
const knownOrbitaProcesses = new WeakMap<ChildProcess, TrackedOrbitaProcess>();
const pendingOrbitaStartups = new Map<Promise<void>, string>();
const pendingOrbitaFinalizations = new Set<Promise<void>>();

function processHasExited(child: ChildProcess): boolean {
  return child.exitCode !== null || child.signalCode !== null;
}

function trackOrbitaProcess(
  profileId: string,
  child: ChildProcess,
  sessionTempDir: string,
): TrackedOrbitaProcess {
  const existing = knownOrbitaProcesses.get(child);
  if (existing) return existing;

  let resolveExit: () => void = () => undefined;
  const exitPromise = new Promise<void>((resolve) => {
    resolveExit = resolve;
  });
  const tracked: TrackedOrbitaProcess = {
    profileId,
    child,
    sessionTempDir,
    exitPromise,
    confirmExit: () => undefined,
  };
  let exitConfirmed = false;
  const onError = (): void => {
    logger.error('Tracked Orbita process emitted an error before exit confirmation', {
      failure: 'TRACKED_PROCESS_ERROR',
    });
    if (processHasExited(child)) tracked.confirmExit();
  };
  const onExit = (): void => tracked.confirmExit();
  tracked.confirmExit = (): void => {
    if (exitConfirmed) return;
    exitConfirmed = true;
    child.off('exit', onExit);
    child.off('error', onError);
    trackedOrbitaProcesses.delete(child);
    void finalizeTrackedProcess(tracked);
    resolveExit();
  };

  knownOrbitaProcesses.set(child, tracked);
  trackedOrbitaProcesses.set(child, tracked);
  child.once('exit', onExit);
  child.once('error', onError);
  if (processHasExited(child)) tracked.confirmExit();
  return tracked;
}

function requestProcessTermination(tracked: TrackedOrbitaProcess): void {
  OrbitaProcessLauncher.terminateProcess(tracked.child);
}

async function waitForTrackedProcessExit(
  tracked: TrackedOrbitaProcess,
  timeoutMs?: number,
): Promise<void> {
  if (processHasExited(tracked.child)) tracked.confirmExit();
  if (timeoutMs === undefined) {
    await tracked.exitPromise;
    return;
  }
  await withDeadline(
    tracked.exitPromise,
    timeoutMs,
    'Orbita process exit was not confirmed',
  );
}

function finalizeTrackedProcess(tracked: TrackedOrbitaProcess): Promise<void> {
  if (!tracked.finalizationPromise) {
    const finalization = (async () => {
      await fs.rm(tracked.sessionTempDir, { recursive: true, force: true }).catch(() => {
        logger.warn('Orbita session workspace cleanup failed', {
          failure: 'SESSION_WORKSPACE_CLEANUP_FAILED',
        });
      });
    })().finally(() => {
      pendingOrbitaFinalizations.delete(finalization);
    });
    tracked.finalizationPromise = finalization;
    pendingOrbitaFinalizations.add(finalization);
  }
  return tracked.finalizationPromise;
}

async function stopTrackedProcess(
  tracked: TrackedOrbitaProcess,
  timeoutMs: number,
): Promise<void> {
  requestProcessTermination(tracked);
  await waitForTrackedProcessExit(tracked, timeoutMs);
  await finalizeTrackedProcess(tracked);
}

function retainCleanupUntilProcessExit(tracked: TrackedOrbitaProcess): Promise<void> {
  if (!tracked.persistentCleanupPromise) {
    tracked.persistentCleanupPromise = (async () => {
      requestProcessTermination(tracked);
      await waitForTrackedProcessExit(tracked);
      await finalizeTrackedProcess(tracked);
    })();
  }
  return tracked.persistentCleanupPromise;
}

function canonicalHttpOrigin(value: string): string {
  try {
    const parsed = new URL(value);
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.origin !== value) {
      throw new Error('invalid origin');
    }
    return parsed.origin;
  } catch {
    throw new Error('Stored localStorage contains an invalid HTTP origin');
  }
}

async function preloadLocalStorage(
  cdp: CDPSession,
  snapshot: Record<string, Record<string, string>>,
): Promise<void> {
  const origins = Object.entries(snapshot)
    .map(([origin, values]) => [canonicalHttpOrigin(origin), values] as const)
    .sort(([left], [right]) => left.localeCompare(right));
  if (origins.length === 0) return;

  await cdp.send('DOMStorage.enable');
  try {
    for (const [securityOrigin, values] of origins) {
      const storageId = { securityOrigin, isLocalStorage: true };
      await cdp.send('DOMStorage.clear', { storageId });
      const sortedValues = Object.entries(values)
        .sort(([left], [right]) => left.localeCompare(right));
      for (const [key, value] of sortedValues) {
        await cdp.send('DOMStorage.setDOMStorageItem', {
          storageId,
          key,
          value,
        });
      }
    }
  } finally {
    await cdp.send('DOMStorage.disable').catch(() => undefined);
  }
}

export class ClientProfileInjectorService {
  private static fingerprintInjector = new FingerprintInjector();

  static async launchAndInject(payload: CleanLaunchPayload): Promise<{
    browser: Browser;
    page: Page;
    closeProxyTunnel: (() => Promise<void>) | null;
    stopOrbita: () => Promise<void>;
  }> {
    const { browserArgs, proxyConfig, cookies, localStorage } = payload;
    const sessionTempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gologin-manager-'));
    let browser: Browser | undefined;
    let closeTunnel: (() => Promise<void>) | null = null;
    let trackedProcess: TrackedOrbitaProcess | undefined;
    let stopPromise: Promise<void> | undefined;
    let spawnPromise: Promise<OrbitaSpawnResult> | undefined;
    let startResultReceived = false;
    let retainObservedProcessUntilExit = false;

    const stopOrbita = (): Promise<void> => {
      if (!stopPromise) {
        const stopAttempt = (async () => {
          if (!trackedProcess) throw new Error('Orbita process handle is unavailable');
          await stopTrackedProcess(trackedProcess, ORBITA_STOP_TIMEOUT_MS);
        })();
        stopPromise = stopAttempt;
        void stopAttempt.catch(() => {
          if (stopPromise === stopAttempt) stopPromise = undefined;
        });
      }
      return stopPromise;
    };

    try {
      const tunnel = await ProxyTunnelService.createLocalTunnel(proxyConfig);
      closeTunnel = tunnel.closeTunnel;

      spawnPromise = OrbitaProcessLauncher.launch({
        profileId: payload.profileId,
        gologinProfileId: payload.gologinProfileId,
        browserArgs,
        proxyArg: tunnel.localProxyArg,
        chromiumProxyHost: tunnel.chromiumProxyHost,
        sessionTempDir,
      });

      const observedStartup = spawnPromise.then(
        () => undefined,
        () => undefined,
      ).finally(() => {
        pendingOrbitaStartups.delete(observedStartup);
      });
      pendingOrbitaStartups.set(observedStartup, payload.profileId);
      void observedStartup;

      const launchResult = await withDeadline(
        spawnPromise,
        ORBITA_START_TIMEOUT_MS,
        'Orbita startup timed out',
      );
      startResultReceived = true;

      if (!launchResult.wsUrl) {
        throw new Error('Orbita did not expose a WebSocket debugger URL');
      }

      trackedProcess = trackOrbitaProcess(
        payload.profileId,
        launchResult.child,
        sessionTempDir,
      );

      if (retainObservedProcessUntilExit) {
        void retainCleanupUntilProcessExit(trackedProcess);
      }

      const connectionPromise = puppeteer.connect({
        browserWSEndpoint: launchResult.wsUrl,
        defaultViewport: null,
        protocolTimeout: CDP_INITIALIZATION_TIMEOUT_MS,
      }) as Promise<Browser>;
      const connectedBrowser = await withDeadline(
        connectionPromise,
        CDP_CONNECT_TIMEOUT_MS,
        'Orbita CDP connection timed out',
      );
      browser = connectedBrowser;

      const fingerprint = {
        fingerprint: browserArgs.fingerprint as unknown as Fingerprint,
        headers: {
          'user-agent': browserArgs.userAgent,
          'accept-language': browserArgs.locale,
        },
      };
      const initializedPages = new WeakMap<Page, Promise<void>>();
      const initializePage = (targetPage: Page): Promise<void> => {
        const existing = initializedPages.get(targetPage);
        if (existing) return existing;

        const initialization = (async () => {
          await TikTokPassiveSniffingService.attachSniffer(targetPage, payload.profileId);
          await this.fingerprintInjector.attachFingerprintToPuppeteer(targetPage, fingerprint);
          await targetPage.reload({
            waitUntil: 'domcontentloaded',
            timeout: TARGET_INITIALIZATION_TIMEOUT_MS,
          });
        })();
        initializedPages.set(targetPage, initialization);
        return initialization;
      };

      const page = await withDeadline((async () => {
        const initialPages = await connectedBrowser.pages();
        const primaryPage = initialPages[0] ?? await connectedBrowser.newPage();
        const cdp = await primaryPage.createCDPSession();

        await cdp.send('Network.clearBrowserCookies');
        if (cookies.length > 0) {
          await cdp.send('Network.setCookies', { cookies });
        }
        // Hydrate once at the storage layer so later reloads preserve session mutations.
        await preloadLocalStorage(cdp, localStorage ?? {});

        connectedBrowser.on('targetcreated', (target: Target) => {
          void (async () => {
            const targetPage = await target.page();
            if (!targetPage) return;
            try {
              await withDeadline(
                initializePage(targetPage),
                TARGET_INITIALIZATION_TIMEOUT_MS,
                'New browser page initialization timed out',
              );
            } catch {
              await withDeadline(
                targetPage.close(),
                BROWSER_CLOSE_TIMEOUT_MS,
                'New browser page close timed out',
              ).catch(() => undefined);
            }
          })().catch(() => undefined);
        });

        const currentPages = await connectedBrowser.pages();
        const pagesToInitialize = [...new Set<Page>([primaryPage, ...currentPages])];
        await Promise.all(pagesToInitialize.map(initializePage));
        return primaryPage;
      })(), CDP_INITIALIZATION_TIMEOUT_MS, 'Orbita CDP initialization timed out');

      return {
        browser: connectedBrowser,
        page,
        closeProxyTunnel: closeTunnel,
        stopOrbita,
      };
    } catch (error: unknown) {
      let releaseInitialCleanup: (() => void) | undefined;
      if (spawnPromise && !startResultReceived) {
        let releaseCleanupBarrier: () => void = () => undefined;
        const initialCleanupFinished = new Promise<void>((resolve) => {
          releaseCleanupBarrier = resolve;
        });
        releaseInitialCleanup = releaseCleanupBarrier;
        const pendingSpawn = spawnPromise;

        void pendingSpawn.then(async (spawnResult) => {
          await initialCleanupFinished;
          if (!spawnResult.child.pid) {
            logger.error('Late Direct Orbita startup did not expose an Orbita process handle', {
              failure: 'LATE_PROCESS_HANDLE_MISSING',
            });
            return;
          }
          const lateTrackedProcess = trackOrbitaProcess(
            payload.profileId,
            spawnResult.child,
            sessionTempDir,
          );
          await retainCleanupUntilProcessExit(lateTrackedProcess);
        }).catch(() => undefined);
      }

      try {
        if (browser) {
          await withDeadline(
            browser.close(),
            BROWSER_CLOSE_TIMEOUT_MS,
            'Browser close timed out',
          ).catch(() => undefined);
        }
        await stopOrbita().catch(() => {
          retainObservedProcessUntilExit = true;
          if (trackedProcess) {
            void retainCleanupUntilProcessExit(trackedProcess);
          }
          logger.error('Orbita cleanup remains pending after launch failure', {
            failure: 'LAUNCH_FAILURE_PROCESS_EXIT_UNCONFIRMED',
          });
        });
        if (closeTunnel) {
          await withDeadline(
            closeTunnel(),
            ORBITA_STOP_TIMEOUT_MS,
            'Proxy tunnel close timed out',
          ).catch(() => undefined);
        }
      } finally {
        releaseInitialCleanup?.();
      }
      throw error;
    }
  }

  static async stopAllTrackedOrbitaProcesses(): Promise<void> {
    const failures: unknown[] = [];
    while (trackedOrbitaProcesses.size > 0) {
      const trackedProcesses = [...trackedOrbitaProcesses.values()];
      const results = await Promise.allSettled(
        trackedProcesses.map((tracked) => stopTrackedProcess(tracked, ORBITA_STOP_TIMEOUT_MS)),
      );
      failures.push(...results
        .filter((result): result is PromiseRejectedResult => result.status === 'rejected')
        .map((result) => result.reason as unknown));
      if (failures.length > 0) break;
    }
    if (pendingOrbitaStartups.size > 0) {
      failures.push(new Error('One or more Orbita startups have not settled'));
    }
    const finalizationResults = await Promise.allSettled([...pendingOrbitaFinalizations]);
    failures.push(...finalizationResults
      .filter((result): result is PromiseRejectedResult => result.status === 'rejected')
      .map((result) => result.reason as unknown));
    if (failures.length > 0) {
      throw new AggregateError(failures, 'One or more Orbita process exits were not confirmed');
    }
  }

  static hasPendingOrbitaForProfile(profileId: string): boolean {
    return [...trackedOrbitaProcesses.values()].some(
      (tracked) => tracked.profileId === profileId,
    ) || [...pendingOrbitaStartups.values()].some(
      (pendingProfileId) => pendingProfileId === profileId,
    );
  }
}
