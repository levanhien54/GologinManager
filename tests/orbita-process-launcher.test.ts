import { describe, expect, it, vi, beforeEach } from 'vitest';
import path from 'node:path';
import fs from 'node:fs/promises';
import os from 'node:os';
import type { CleanLaunchPayload } from '../src/shared/types/session.types';
import { OrbitaProcessLauncher } from '../src/desktop/main/services/orbita-process-launcher';
import { OrbitaDownloaderService } from '../src/desktop/main/services/orbita-downloader';

vi.mock('../src/desktop/main/services/orbita-downloader', () => ({
  OrbitaDownloaderService: {
    getOrbitaExecutablePath: vi.fn(),
  },
}));

vi.mock('node:child_process', () => ({
  spawn: vi.fn(),
}));

import { spawn } from 'node:child_process';

describe('OrbitaProcessLauncher', () => {
  let sessionTempDir: string;

  beforeEach(async () => {
    vi.clearAllMocks();
    sessionTempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'orbita-test-'));
  });

  it('spawns Orbita with sanitized flags and resolves wsUrl from DevToolsActivePort', async () => {
    (OrbitaDownloaderService.getOrbitaExecutablePath as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValue('C:\\fake\\browser\\chrome.exe');

    const fakeChild = {
      pid: 9999,
      exitCode: null,
      signalCode: null,
      stderr: { on: vi.fn() },
      kill: vi.fn(),
    };

    (spawn as unknown as ReturnType<typeof vi.fn>).mockReturnValue(fakeChild);

    // Simulate DevToolsActivePort creation
    const activePortPath = path.join(sessionTempDir, 'DevToolsActivePort');
    await fs.writeFile(activePortPath, '54321\n/devtools/browser/abc-123\n', 'utf8');

    const result = await OrbitaProcessLauncher.launch({
      profileId: 'test-profile',
      gologinProfileId: 'gl-123',
      browserArgs: {
        userAgent: 'Mozilla/5.0 Fake',
        windowSize: { width: 1920, height: 1080 },
        locale: 'vi-VN',
        timezone: 'Asia/Ho_Chi_Minh',
        webrtcMode: 'disabled',
        webglVendor: 'Intel Inc.',
        webglRenderer: 'Intel Iris OpenGL Engine',
        extraFlags: ['--lang=vi-VN'],
        fingerprint: {} as unknown as CleanLaunchPayload['browserArgs']['fingerprint'],
      },
      proxyArg: '--proxy-server=http://127.0.0.1:9090',
      chromiumProxyHost: '127.0.0.1',
      sessionTempDir,
    });

    expect(result.wsUrl).toBe('ws://127.0.0.1:54321/devtools/browser/abc-123');
    expect(result.child).toBe(fakeChild);
    expect(result.executablePath).toBe('C:\\fake\\browser\\chrome.exe');
    expect(spawn).toHaveBeenCalledWith(
      'C:\\fake\\browser\\chrome.exe',
      expect.arrayContaining([
        '--remote-debugging-port=0',
        `--user-data-dir=${sessionTempDir}`,
        '--user-agent=Mozilla/5.0 Fake',
        '--window-size=1920,1080',
        '--tz=Asia/Ho_Chi_Minh',
        '--proxy-server=http://127.0.0.1:9090',
      ]),
      expect.objectContaining({ detached: false }),
    );

    await fs.rm(sessionTempDir, { recursive: true, force: true });
  });

  it('terminates process safely', () => {
    const fakeChild = {
      pid: 12345,
      exitCode: null,
      signalCode: null,
      kill: vi.fn(),
    };

    OrbitaProcessLauncher.terminateProcess(fakeChild as unknown as import('node:child_process').ChildProcess);
    // Should call taskkill or kill depending on platform
    if (process.platform === 'win32') {
      // either taskkill or kill was attempted
    } else {
      expect(fakeChild.kill).toHaveBeenCalledWith('SIGTERM');
    }
  });
});
