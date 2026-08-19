import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const sdkMocks = vi.hoisted(() => ({
  checkBrowser: vi.fn(),
  getLatestBrowserVersion: vi.fn(),
}));

vi.mock('gologin', () => ({
  default: class MockGoLogin {
    getLatestBrowserVersion(): Promise<number> {
      return sdkMocks.getLatestBrowserVersion();
    }

    checkBrowser(version: number): Promise<void> {
      return sdkMocks.checkBrowser(version);
    }
  },
}));

import { OrbitaDownloaderService } from '../src/desktop/main/services/orbita-downloader';

interface MutableOrbitaDownloader {
  browserBaseDir: string;
}

const mutableDownloader = OrbitaDownloaderService as unknown as MutableOrbitaDownloader;
const originalBrowserBaseDir = mutableDownloader.browserBaseDir;
let testRoot = '';

function executableRelativePath(): string {
  if (process.platform === 'win32') return 'chrome.exe';
  if (process.platform === 'darwin') {
    return path.join('Orbita-Browser.app', 'Contents', 'MacOS', 'Orbita');
  }
  return 'chrome';
}

function executableHeader(): Buffer {
  if (process.platform === 'win32') return Buffer.from([0x4d, 0x5a, 0, 0]);
  if (process.platform === 'linux') return Buffer.from([0x7f, 0x45, 0x4c, 0x46]);
  return Buffer.from([0xfe, 0xed, 0xfa, 0xcf]);
}

function writeInstallation(version: number, header = executableHeader()): void {
  const executable = path.join(
    testRoot,
    `orbita-browser-${version}`,
    executableRelativePath(),
  );
  fs.mkdirSync(path.dirname(executable), { recursive: true });
  fs.writeFileSync(executable, header);
}

beforeEach(() => {
  testRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gologin-manager-orbita-test-'));
  mutableDownloader.browserBaseDir = testRoot;
  sdkMocks.getLatestBrowserVersion.mockReset().mockResolvedValue(999);
  sdkMocks.checkBrowser.mockReset().mockImplementation(async (version: number) => {
    writeInstallation(version);
  });
});

afterEach(() => {
  mutableDownloader.browserBaseDir = originalBrowserBaseDir;
  fs.rmSync(testRoot, { recursive: true, force: true });
  vi.clearAllMocks();
});

describe('OrbitaDownloaderService', () => {
  it('does not accept an empty or corrupt version directory as an installation', () => {
    fs.mkdirSync(path.join(testRoot, 'orbita-browser-999'));
    expect(OrbitaDownloaderService.isOrbitaInstalled()).toBe(false);

    writeInstallation(999, Buffer.from([0, 0, 0, 0]));
    expect(OrbitaDownloaderService.isOrbitaInstalled()).toBe(false);
  });

  it('accepts a versioned directory only when its platform executable is valid', () => {
    writeInstallation(999);
    expect(OrbitaDownloaderService.isOrbitaInstalled()).toBe(true);
  });

  it('uses the official SDK checker when the local executable is missing', async () => {
    fs.mkdirSync(path.join(testRoot, 'orbita-browser-999'));
    const progress: number[] = [];

    await expect(OrbitaDownloaderService.ensureOrbitaInstalled((value) => {
      progress.push(value);
    })).resolves.toBe(testRoot);

    expect(sdkMocks.getLatestBrowserVersion).toHaveBeenCalledOnce();
    expect(sdkMocks.checkBrowser).toHaveBeenCalledWith(999);
    expect(progress).toEqual([5, 100]);
    expect(OrbitaDownloaderService.isOrbitaInstalled()).toBe(true);
  });
});
