import { spawn, execSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { OrbitaDownloaderService } from './orbita-downloader';
import { logger } from '../utils/logger';
import type { CleanLaunchPayload } from '@shared/types/session.types';

const DEVTOOLS_DISCOVERY_TIMEOUT_MS = 30_000;
const POLLING_INTERVAL_MS = 100;

export interface OrbitaLaunchOptions {
  profileId: string;
  gologinProfileId: string;
  browserArgs: CleanLaunchPayload['browserArgs'];
  proxyArg?: string;
  chromiumProxyHost?: string | null;
  sessionTempDir: string;
}

export interface OrbitaSpawnResult {
  child: ChildProcess;
  wsUrl: string;
  sessionTempDir: string;
  executablePath: string;
}

function chromiumResolverRule(proxyHost: string | null | undefined): string {
  if (!proxyHost) return '--host-resolver-rules=EXCLUDE *';
  return `--host-resolver-rules="MAP * 0.0.0.0 , EXCLUDE ${proxyHost}"`;
}

export class OrbitaProcessLauncher {
  static async launch(options: OrbitaLaunchOptions): Promise<OrbitaSpawnResult> {
    const { browserArgs, proxyArg, chromiumProxyHost, sessionTempDir } = options;
    const executablePath = await OrbitaDownloaderService.getOrbitaExecutablePath();

    const flags: string[] = [
      '--remote-debugging-port=0',
      `--user-data-dir=${sessionTempDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--password-store=basic',
      '--use-mock-keychain',
      '--disable-blink-features=AutomationControlled',
      '--webrtc-ip-handling-policy=disable_non_proxied_udp',
      `--user-agent=${browserArgs.userAgent}`,
      `--window-size=${browserArgs.windowSize.width},${browserArgs.windowSize.height}`,
      `--tz=${browserArgs.timezone}`,
      `--lang=${browserArgs.locale}`,
      ...(browserArgs.extraFlags || []),
    ];

    if (proxyArg) {
      flags.push(proxyArg);
    }
    if (chromiumProxyHost !== undefined) {
      flags.push(chromiumResolverRule(chromiumProxyHost));
    }

    const filteredFlags = flags.filter(Boolean);

    logger.info('Spawning Direct Orbita process', {
      executablePath,
      profileId: options.profileId,
      sessionTempDir,
      flagsCount: filteredFlags.length,
    });

    const child = spawn(executablePath, filteredFlags, {
      detached: false,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: false,
    });

    if (!child.pid) {
      throw new Error('Failed to spawn Orbita browser process');
    }

    // Capture stderr to aid in debugging and fast discovery
    let stderrWsUrl: string | null = null;
    child.stderr?.on('data', (data: Buffer) => {
      const text = data.toString();
      const match = text.match(/DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[^\s]+)/);
      if (match) {
        stderrWsUrl = match[1];
      }
    });

    // Wait for DevTools endpoint to become available
    const wsUrl = await this.waitForWsEndpoint(child, sessionTempDir, () => stderrWsUrl);

    return {
      child,
      wsUrl,
      sessionTempDir,
      executablePath,
    };
  }

  private static async waitForWsEndpoint(
    child: ChildProcess,
    sessionTempDir: string,
    getStderrWsUrl: () => string | null,
  ): Promise<string> {
    const startTime = Date.now();
    const activePortFile = path.join(sessionTempDir, 'DevToolsActivePort');

    while (Date.now() - startTime < DEVTOOLS_DISCOVERY_TIMEOUT_MS) {
      if (child.exitCode !== null || child.signalCode !== null) {
        throw new Error(`Orbita process exited prematurely with code ${child.exitCode ?? child.signalCode}`);
      }

      // Check stderr discovery
      const stderrUrl = getStderrWsUrl();
      if (stderrUrl) {
        return stderrUrl;
      }

      // Check DevToolsActivePort file
      try {
        const content = await fs.readFile(activePortFile, 'utf8');
        const lines = content.trim().split(/\r?\n/);
        if (lines.length >= 2 && lines[0]) {
          const port = parseInt(lines[0], 10);
          const browserPath = lines[1].trim();
          if (port > 0) {
            return `ws://127.0.0.1:${port}${browserPath.startsWith('/') ? browserPath : `/${browserPath}`}`;
          }
        }
      } catch {
        // File not created yet
      }

      await new Promise((resolve) => setTimeout(resolve, POLLING_INTERVAL_MS));
    }

    throw new Error(`Orbita DevTools discovery timed out after ${DEVTOOLS_DISCOVERY_TIMEOUT_MS}ms`);
  }

  static terminateProcess(child: ChildProcess): void {
    if (child.exitCode !== null || child.signalCode !== null) return;
    try {
      if (process.platform === 'win32' && child.pid) {
        try {
          execSync(`taskkill /F /T /PID ${child.pid}`, { stdio: 'ignore' });
        } catch {
          child.kill('SIGKILL');
        }
      } else {
        child.kill('SIGTERM');
        setTimeout(() => {
          if (child.exitCode === null && child.signalCode === null) {
            child.kill('SIGKILL');
          }
        }, 2000).unref();
      }
    } catch {
      try {
        child.kill();
      } catch {
        // Process might already be dead
      }
    }
  }
}
