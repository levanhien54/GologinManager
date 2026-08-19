import GoLogin from 'gologin';
import fs from 'fs';
import path from 'path';
import os from 'os';

interface BrowserDownloadAdapter extends GoLogin {
  getLatestBrowserVersion(): Promise<number>;
  checkBrowser(majorVersion: number): Promise<void>;
}

function executableRelativePath(): string {
  if (process.platform === 'win32') return 'chrome.exe';
  if (process.platform === 'darwin') {
    return path.join('Orbita-Browser.app', 'Contents', 'MacOS', 'Orbita');
  }
  return 'chrome';
}

function hasExecutableSignature(executablePath: string): boolean {
  let descriptor: number | undefined;
  try {
    const stat = fs.lstatSync(executablePath);
    if (!stat.isFile() || stat.size < 4) return false;

    descriptor = fs.openSync(executablePath, 'r');
    const header = Buffer.alloc(4);
    if (fs.readSync(descriptor, header, 0, header.length, 0) !== header.length) return false;

    if (process.platform === 'win32') return header[0] === 0x4d && header[1] === 0x5a;
    if (process.platform === 'linux') {
      return header[0] === 0x7f && header[1] === 0x45 && header[2] === 0x4c && header[3] === 0x46;
    }
    const magic = header.readUInt32BE(0);
    return [0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe, 0xcafebabe, 0xbebafeca]
      .includes(magic);
  } catch {
    return false;
  } finally {
    if (descriptor !== undefined) fs.closeSync(descriptor);
  }
}

export class OrbitaDownloaderService {
  private static browserBaseDir = path.join(os.homedir(), '.gologin', 'browser');

  static isOrbitaInstalled(): boolean {
    if (!fs.existsSync(this.browserBaseDir)) return false;
    try {
      return fs.readdirSync(this.browserBaseDir, { withFileTypes: true }).some((entry) => {
        if (!entry.isDirectory() || !/^orbita-browser-\d+$/.test(entry.name)) return false;
        return hasExecutableSignature(path.join(
          this.browserBaseDir,
          entry.name,
          executableRelativePath(),
        ));
      });
    } catch {
      return false;
    }
  }

  /** Uses the SDK's browser checker, which owns download URL and integrity logic. */
  static async ensureOrbitaInstalled(onProgress?: (percent: number) => void): Promise<string> {
    if (this.isOrbitaInstalled()) return this.browserBaseDir;

    const adapter = new GoLogin({ autoUpdateBrowser: true }) as BrowserDownloadAdapter;
    onProgress?.(5);
    const majorVersion = await adapter.getLatestBrowserVersion();
    if (!Number.isInteger(majorVersion) || majorVersion <= 0) {
      throw new Error('GoLogin returned an invalid Orbita browser version');
    }
    await adapter.checkBrowser(majorVersion);
    onProgress?.(100);

    if (!this.isOrbitaInstalled()) {
      throw new Error('Orbita download completed without an installed browser directory');
    }
    return this.browserBaseDir;
  }

  /** Locates and returns the path to the newest installed Orbita browser binary. */
  static async getOrbitaExecutablePath(): Promise<string> {
    if (!this.isOrbitaInstalled()) {
      await this.ensureOrbitaInstalled();
    }

    const entries = fs.readdirSync(this.browserBaseDir, { withFileTypes: true });
    const candidates = entries
      .filter((e) => e.isDirectory() && /^orbita-browser-\d+$/.test(e.name))
      .map((e) => {
        const match = e.name.match(/^orbita-browser-(\d+)$/);
        const version = match ? parseInt(match[1], 10) : 0;
        const exePath = path.join(this.browserBaseDir, e.name, executableRelativePath());
        return { name: e.name, version, exePath };
      })
      .filter((item) => hasExecutableSignature(item.exePath))
      .sort((a, b) => b.version - a.version);

    if (candidates.length === 0) {
      throw new Error('No valid Orbita browser executable found on the system');
    }

    return candidates[0].exePath;
  }
}

