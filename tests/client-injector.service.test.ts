import fs from 'node:fs/promises';
import { FingerprintGenerator } from 'fingerprint-generator';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CleanLaunchPayload } from '../src/shared/types/session.types';
import type { OrbitaLaunchOptions, OrbitaSpawnResult } from '../src/desktop/main/services/orbita-process-launcher';

vi.mock('electron', () => ({
  BrowserWindow: {
    getAllWindows: () => [],
  },
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (plaintext: string) => Buffer.from(plaintext, 'utf8'),
    decryptString: (encrypted: Buffer) => encrypted.toString('utf8'),
  },
}));

vi.mock('electron-store', () => ({
  default: class MockStore {
    get() {
      return {};
    }
    set() {}
  },
}));

const serviceMocks = vi.hoisted(() => ({
  connect: vi.fn(),
  launchOptions: undefined as OrbitaLaunchOptions | undefined,
  emitProcessExit: vi.fn(),
  terminateProcess: vi.fn(),
  processSpawned: undefined as unknown,
  launch: vi.fn(),
  use: vi.fn(),
}));

vi.mock('../src/desktop/main/services/orbita-process-launcher', () => ({
  OrbitaProcessLauncher: {
    launch: (options: OrbitaLaunchOptions): Promise<OrbitaSpawnResult> => {
      serviceMocks.launchOptions = options;
      return serviceMocks.launch(options);
    },
    terminateProcess: (child: unknown) => {
      serviceMocks.terminateProcess(child);
    },
  },
}));

vi.mock('puppeteer-core', () => ({ default: {} }));
vi.mock('puppeteer-extra', () => ({
  addExtra: () => ({
    connect: serviceMocks.connect,
    use: serviceMocks.use,
  }),
}));
vi.mock('puppeteer-extra-plugin-stealth', () => ({ default: () => ({}) }));

import { ClientProfileInjectorService } from '../src/desktop/main/services/client-injector.service';
import { ProxyTunnelService } from '../src/desktop/main/services/proxy-tunnel.service';

const testFingerprint = (
  new FingerprintGenerator().getFingerprint().fingerprint
) as unknown as CleanLaunchPayload['browserArgs']['fingerprint'];

function payload(): CleanLaunchPayload {
  return {
    sessionId: 'session-1',
    profileId: 'profile-1',
    gologinProfileId: 'cloud-profile-1',
    name: 'Test profile',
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
    cookies: [{
      name: 'sid',
      value: 'value',
      domain: '.example.com',
      path: '/',
      httpOnly: true,
      secure: true,
    }],
    localStorage: {},
  };
}

let tempDir: string | undefined;

function makePage(events: string[] = [], cdpSend = vi.fn().mockImplementation(
  async (command: string) => {
    events.push(`cdp:${command}`);
    return {};
  },
)) {
  const injectorCdpSend = vi.fn().mockImplementation(async (command: string) => {
    events.push(`injector-cdp:${command}`);
    return {};
  });
  const page = {
    browser: vi.fn(() => ({ version: vi.fn().mockResolvedValue('Chrome/135.0.0.0') })),
    close: vi.fn().mockImplementation(async () => {
      events.push('page:close');
    }),
    createCDPSession: vi.fn().mockResolvedValue({ send: cdpSend }),
    emulateMediaFeatures: vi.fn().mockImplementation(async () => {
      events.push('fingerprint:media');
    }),
    evaluateOnNewDocument: vi.fn().mockImplementation(async () => {
      events.push('fingerprint:script');
    }),
    reload: vi.fn().mockImplementation(async () => {
      events.push('page:reload');
      return null;
    }),
    setExtraHTTPHeaders: vi.fn().mockImplementation(async () => {
      events.push('fingerprint:headers');
    }),
    setUserAgent: vi.fn().mockImplementation(async () => {
      events.push('fingerprint:user-agent');
    }),
    target: vi.fn(() => ({
      createCDPSession: vi.fn().mockResolvedValue({ send: injectorCdpSend }),
    })),
  };
  return { cdpSend, events, injectorCdpSend, page };
}

function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
} {
  let resolvePromise: (value: T) => void = () => undefined;
  let rejectPromise: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((resolve, reject) => {
    resolvePromise = resolve;
    rejectPromise = reject;
  });
  return { promise, resolve: resolvePromise, reject: rejectPromise };
}

beforeEach(() => {
  serviceMocks.launchOptions = undefined;
  const exitListeners = new Set<() => void>();
  const processSpawned = {
    pid: 1234,
    exitCode: null as number | null,
    signalCode: null as NodeJS.Signals | null,
    once: vi.fn((event: string, listener: () => void) => {
      if (event === 'exit') exitListeners.add(listener);
      return processSpawned;
    }),
    off: vi.fn((event: string, listener: () => void) => {
      if (event === 'exit') exitListeners.delete(listener);
      return processSpawned;
    }),
  };
  serviceMocks.processSpawned = processSpawned;
  serviceMocks.emitProcessExit.mockReset().mockImplementation(() => {
    processSpawned.exitCode = 0;
    for (const listener of [...exitListeners]) listener();
  });
  serviceMocks.terminateProcess.mockReset().mockImplementation(() => {
    serviceMocks.emitProcessExit();
  });
  serviceMocks.launch.mockReset().mockImplementation((opts: OrbitaLaunchOptions) => {
    return Promise.resolve({
      child: serviceMocks.processSpawned,
      wsUrl: 'ws://orbita.test',
      sessionTempDir: opts.sessionTempDir,
      executablePath: 'C:\\fake\\chrome.exe',
    });
  });
  serviceMocks.connect.mockReset();
});

afterEach(async () => {
  if (tempDir) await fs.rm(tempDir, { recursive: true, force: true });
  tempDir = undefined;
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('ClientProfileInjectorService', () => {
  it('hydrates Gateway state before a single fingerprinted document reload', async () => {
    const { cdpSend, events, page } = makePage();
    const browser = {
      close: vi.fn().mockResolvedValue(undefined),
      newPage: vi.fn().mockResolvedValue(page),
      on: vi.fn(),
      pages: vi.fn().mockResolvedValue([page]),
    };
    serviceMocks.connect.mockResolvedValue(browser);

    const launchPayload = payload();
    launchPayload.localStorage = {
      'https://example.test': { second: '2', first: '1' },
    };
    const launched = await ClientProfileInjectorService.launchAndInject(launchPayload);
    const options = serviceMocks.launchOptions!;
    tempDir = options.sessionTempDir;

    expect(options.profileId).toBe('profile-1');
    expect(options.proxyArg).toBe('--no-proxy-server');
    expect(options.chromiumProxyHost).toBeNull();
    expect(cdpSend).toHaveBeenNthCalledWith(1, 'Network.clearBrowserCookies');
    expect(cdpSend).toHaveBeenNthCalledWith(2, 'Network.setCookies', {
      cookies: launchPayload.cookies,
    });
    const storageId = { securityOrigin: 'https://example.test', isLocalStorage: true };
    expect(cdpSend).toHaveBeenNthCalledWith(3, 'DOMStorage.enable');
    expect(cdpSend).toHaveBeenNthCalledWith(4, 'DOMStorage.clear', { storageId });
    expect(cdpSend).toHaveBeenNthCalledWith(5, 'DOMStorage.setDOMStorageItem', {
      storageId,
      key: 'first',
      value: '1',
    });
    expect(cdpSend).toHaveBeenNthCalledWith(6, 'DOMStorage.setDOMStorageItem', {
      storageId,
      key: 'second',
      value: '2',
    });
    expect(cdpSend).toHaveBeenNthCalledWith(7, 'DOMStorage.disable');
    expect(page.evaluateOnNewDocument).toHaveBeenCalledOnce();
    expect(String(page.evaluateOnNewDocument.mock.calls[0]?.[0])).not.toContain(
      'https://example.test',
    );
    expect(page.reload).toHaveBeenCalledOnce();
    expect(events.indexOf('cdp:DOMStorage.disable')).toBeLessThan(
      events.indexOf('fingerprint:user-agent'),
    );
    expect(events.indexOf('fingerprint:script')).toBeLessThan(events.indexOf('page:reload'));
    await expect(fs.access(tempDir)).resolves.toBeUndefined();

    await Promise.all([launched.stopOrbita(), launched.stopOrbita()]);

    expect(serviceMocks.terminateProcess).toHaveBeenCalledOnce();
    await expect(fs.access(tempDir)).rejects.toThrow();
  });

  it('appends an authoritative resolver rule for the effective network proxy host', async () => {
    const { page } = makePage();
    serviceMocks.connect.mockResolvedValue({
      close: vi.fn().mockResolvedValue(undefined),
      newPage: vi.fn().mockResolvedValue(page),
      on: vi.fn(),
      pages: vi.fn().mockResolvedValue([page]),
    });
    const proxiedPayload = payload();
    proxiedPayload.proxyConfig = {
      mode: 'http',
      serverUrl: 'http://proxy.test:8080',
    };

    const launched = await ClientProfileInjectorService.launchAndInject(proxiedPayload);
    const options = serviceMocks.launchOptions!;
    tempDir = options.sessionTempDir;

    expect(options.proxyArg).toBe('--proxy-server=http://proxy.test:8080');
    expect(options.chromiumProxyHost).toBe('proxy.test');
    await launched.stopOrbita();
  });

  it('excludes the local proxy-chain endpoint rather than the upstream host', async () => {
    const { page } = makePage();
    serviceMocks.connect.mockResolvedValue({
      close: vi.fn().mockResolvedValue(undefined),
      newPage: vi.fn().mockResolvedValue(page),
      on: vi.fn(),
      pages: vi.fn().mockResolvedValue([page]),
    });
    vi.spyOn(ProxyTunnelService, 'createLocalTunnel').mockResolvedValue({
      localProxyArg: '--proxy-server=http://127.0.0.1:45678',
      chromiumProxyHost: '127.0.0.1',
      closeTunnel: null,
    });
    const proxiedPayload = payload();
    proxiedPayload.proxyConfig = {
      mode: 'http',
      serverUrl: 'http://proxy.test:8080',
      auth: { username: 'proxy-user', password: 'proxy-password' },
    };

    const launched = await ClientProfileInjectorService.launchAndInject(proxiedPayload);
    const options = serviceMocks.launchOptions!;
    tempDir = options.sessionTempDir;

    expect(options.proxyArg).toBe('--proxy-server=http://127.0.0.1:45678');
    expect(options.chromiumProxyHost).toBe('127.0.0.1');
    await launched.stopOrbita();
  });

  it('kills Orbita and removes its workspace when CDP connection fails', async () => {
    serviceMocks.connect.mockRejectedValue(new Error('CDP unavailable'));

    await expect(ClientProfileInjectorService.launchAndInject(payload())).rejects.toThrow(
      'CDP unavailable',
    );
    const options = serviceMocks.launchOptions!;
    tempDir = options.sessionTempDir;

    expect(serviceMocks.terminateProcess).toHaveBeenCalledOnce();
    await expect(fs.access(tempDir)).rejects.toThrow();
  });

  it('retains a failed-launch process globally until a later stop confirms exit', async () => {
    vi.useFakeTimers();
    try {
      serviceMocks.connect.mockRejectedValue(new Error('CDP unavailable'));
      serviceMocks.terminateProcess.mockReset();

      const launching = ClientProfileInjectorService.launchAndInject(payload());
      const launchOutcome = launching.then(
        () => undefined,
        (error: unknown) => error,
      );
      await vi.waitFor(() => expect(serviceMocks.connect).toHaveBeenCalledOnce());
      const options = serviceMocks.launchOptions!;
      tempDir = options.sessionTempDir;

      await vi.advanceTimersByTimeAsync(10_000);
      const error = await launchOutcome;
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toBe('CDP unavailable');
      expect(serviceMocks.terminateProcess).toHaveBeenCalledTimes(2);
      await expect(fs.access(tempDir)).resolves.toBeUndefined();
      expect(ClientProfileInjectorService.hasPendingOrbitaForProfile('profile-1')).toBe(true);
      expect(ClientProfileInjectorService.hasPendingOrbitaForProfile('profile-2')).toBe(false);

      serviceMocks.terminateProcess.mockImplementation(() => {
        serviceMocks.emitProcessExit();
      });
      await expect(
        ClientProfileInjectorService.stopAllTrackedOrbitaProcesses(),
      ).resolves.toBeUndefined();

      expect(serviceMocks.terminateProcess).toHaveBeenCalledTimes(3);
      await expect(fs.access(tempDir)).rejects.toThrow();
      expect(ClientProfileInjectorService.hasPendingOrbitaForProfile('profile-1')).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('injects Gateway state into every existing page and newly-created targets', async () => {
    const firstPage = makePage().page;
    const secondPage = makePage().page;
    const newPage = makePage().page;
    let targetCreated: ((target: { page: () => Promise<typeof newPage> }) => void) | undefined;
    serviceMocks.connect.mockResolvedValue({
      close: vi.fn().mockResolvedValue(undefined),
      newPage: vi.fn().mockResolvedValue(firstPage),
      on: vi.fn().mockImplementation((event: string, listener: typeof targetCreated) => {
        if (event === 'targetcreated') targetCreated = listener;
      }),
      pages: vi.fn().mockResolvedValue([firstPage, secondPage]),
    });

    const launched = await ClientProfileInjectorService.launchAndInject(payload());
    const options = serviceMocks.launchOptions!;
    tempDir = options.sessionTempDir;

    expect(firstPage.setUserAgent).toHaveBeenCalledOnce();
    expect(secondPage.setUserAgent).toHaveBeenCalledOnce();
    expect(firstPage.evaluateOnNewDocument).toHaveBeenCalledOnce();
    expect(firstPage.reload).toHaveBeenCalledOnce();

    targetCreated?.({ page: vi.fn().mockResolvedValue(newPage) });
    await vi.waitFor(() => expect(newPage.setUserAgent).toHaveBeenCalledOnce());
    expect(newPage.evaluateOnNewDocument).toHaveBeenCalledOnce();
    expect(newPage.reload).toHaveBeenCalledOnce();

    await launched.stopOrbita();
  });

  it('treats confirmed process exit as authoritative when shutdown coordinator completes', async () => {
    vi.useFakeTimers();
    try {
      const { page } = makePage();
      serviceMocks.connect.mockResolvedValue({
        close: vi.fn().mockResolvedValue(undefined),
        newPage: vi.fn().mockResolvedValue(page),
        on: vi.fn(),
        pages: vi.fn().mockResolvedValue([page]),
      });

      const launched = await ClientProfileInjectorService.launchAndInject(payload());
      const options = serviceMocks.launchOptions!;
      tempDir = options.sessionTempDir;

      const stopping = launched.stopOrbita();
      await vi.advanceTimersByTimeAsync(10_000);

      await expect(stopping).resolves.toBeUndefined();
      expect(serviceMocks.terminateProcess).toHaveBeenCalledOnce();
      await expect(fs.access(tempDir)).rejects.toThrow();
    } finally {
      vi.useRealTimers();
    }
  });

  it('rejects an unconfirmed process exit and allows a later stop retry', async () => {
    vi.useFakeTimers();
    try {
      const { page } = makePage();
      serviceMocks.connect.mockResolvedValue({
        close: vi.fn().mockResolvedValue(undefined),
        newPage: vi.fn().mockResolvedValue(page),
        on: vi.fn(),
        pages: vi.fn().mockResolvedValue([page]),
      });
      serviceMocks.terminateProcess.mockReset();

      const launched = await ClientProfileInjectorService.launchAndInject(payload());
      const options = serviceMocks.launchOptions!;
      tempDir = options.sessionTempDir;
      const processSpawned = serviceMocks.processSpawned as {
        exitCode: number | null;
      };

      const firstStop = launched.stopOrbita();
      await vi.advanceTimersByTimeAsync(10_000);
      await expect(firstStop).rejects.toThrow('process exit was not confirmed');
      await expect(fs.access(tempDir)).resolves.toBeUndefined();

      processSpawned.exitCode = 0;
      await expect(launched.stopOrbita()).resolves.toBeUndefined();
      expect(serviceMocks.terminateProcess).toHaveBeenCalledTimes(2);
      await expect(fs.access(tempDir)).rejects.toThrow();
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps late startup cleanup pending until the process actually exits', async () => {
    vi.useFakeTimers();
    try {
      const pendingStart = deferred<OrbitaSpawnResult>();
      const lateProcess = serviceMocks.processSpawned;
      serviceMocks.terminateProcess.mockReset();
      serviceMocks.launch.mockReturnValue(pendingStart.promise);

      const launching = ClientProfileInjectorService.launchAndInject(payload());
      const launchOutcome = launching.then(
        () => undefined,
        (error: unknown) => error,
      );
      await vi.waitFor(() => expect(serviceMocks.launch).toHaveBeenCalledOnce());
      const options = serviceMocks.launchOptions!;
      tempDir = options.sessionTempDir;

      await vi.advanceTimersByTimeAsync(90_000);
      const error = await launchOutcome;
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toBe('Orbita startup timed out');
      expect(serviceMocks.terminateProcess).not.toHaveBeenCalled();
      await expect(ClientProfileInjectorService.stopAllTrackedOrbitaProcesses())
        .rejects.toThrow('process exits were not confirmed');

      pendingStart.resolve({
        child: lateProcess as unknown as import('node:child_process').ChildProcess,
        wsUrl: 'ws://orbita.test',
        sessionTempDir: tempDir,
        executablePath: 'C:\\fake\\chrome.exe',
      });
      await vi.waitFor(() => expect(serviceMocks.terminateProcess).toHaveBeenCalledOnce());
      await vi.advanceTimersByTimeAsync(20_000);
      await expect(fs.access(tempDir)).resolves.toBeUndefined();

      serviceMocks.emitProcessExit();
      expect(serviceMocks.connect).not.toHaveBeenCalled();
      await expect(ClientProfileInjectorService.stopAllTrackedOrbitaProcesses())
        .resolves.toBeUndefined();
      await expect(fs.access(tempDir)).rejects.toThrow();
    } finally {
      vi.useRealTimers();
    }
  });

  it('continues Orbita and tunnel cleanup when browser close stalls', async () => {
    vi.useFakeTimers();
    try {
      const cdpSend = vi.fn().mockRejectedValue(new Error('cookie injection failed'));
      const { page } = makePage([], cdpSend);
      const browserClose = vi.fn().mockReturnValue(new Promise<void>(() => undefined));
      serviceMocks.connect.mockResolvedValue({
        close: browserClose,
        newPage: vi.fn().mockResolvedValue(page),
        on: vi.fn(),
        pages: vi.fn().mockResolvedValue([page]),
      });
      const closeTunnel = vi.fn().mockResolvedValue(undefined);
      vi.spyOn(ProxyTunnelService, 'createLocalTunnel').mockResolvedValue({
        localProxyArg: '--proxy-server=http://127.0.0.1:45678',
        chromiumProxyHost: '127.0.0.1',
        closeTunnel,
      });

      const launching = ClientProfileInjectorService.launchAndInject(payload());
      const launchOutcome = launching.then(
        () => undefined,
        (error: unknown) => error,
      );
      await vi.waitFor(() => expect(browserClose).toHaveBeenCalledOnce());
      const options = serviceMocks.launchOptions!;
      tempDir = options.sessionTempDir;

      await vi.advanceTimersByTimeAsync(5_000);
      const error = await launchOutcome;
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toBe('cookie injection failed');
      expect(serviceMocks.terminateProcess).toHaveBeenCalledOnce();
      expect(closeTunnel).toHaveBeenCalledOnce();
      await expect(fs.access(tempDir)).rejects.toThrow();
    } finally {
      vi.useRealTimers();
    }
  });

  it('bounds a stalled CDP connection and cleans the workspace', async () => {
    vi.useFakeTimers();
    try {
      serviceMocks.connect.mockReturnValue(new Promise<void>(() => undefined));
      const launching = ClientProfileInjectorService.launchAndInject(payload());
      const launchOutcome = launching.then(
        () => undefined,
        (error: unknown) => error,
      );
      await vi.waitFor(() => expect(serviceMocks.connect).toHaveBeenCalledOnce());
      const options = serviceMocks.launchOptions!;
      tempDir = options.sessionTempDir;

      await vi.advanceTimersByTimeAsync(20_000);
      const error = await launchOutcome;
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toBe('Orbita CDP connection timed out');
      expect(serviceMocks.terminateProcess).toHaveBeenCalledOnce();
      await expect(fs.access(tempDir)).rejects.toThrow();
    } finally {
      vi.useRealTimers();
    }
  });
});
