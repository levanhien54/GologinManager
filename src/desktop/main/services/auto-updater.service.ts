import { app, BrowserWindow } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import axios from 'axios';
import { logger } from '../utils/logger';
import {
  type CheckUpdateResult,
  type UpdateDownloadProgress,
  type UpdaterState,
} from '@shared/types/updater.types';

export class AutoUpdaterService {
  private static instance: AutoUpdaterService;
  private state: UpdaterState = {
    status: 'IDLE',
    currentVersion: app.isPackaged ? app.getVersion() : '1.0.0',
    updateInfo: null,
    downloadProgress: null,
    downloadedFilePath: null,
    errorMessage: null,
  };
  private abortController: AbortController | null = null;

  public static getInstance(): AutoUpdaterService {
    if (!AutoUpdaterService.instance) {
      AutoUpdaterService.instance = new AutoUpdaterService();
    }
    return AutoUpdaterService.instance;
  }

  public getStatus(): UpdaterState {
    return { ...this.state };
  }

  private broadcastStatus(): void {
    const windows = BrowserWindow.getAllWindows();
    for (const win of windows) {
      if (!win.isDestroyed()) {
        win.webContents.send('updater:statusChanged', this.state);
      }
    }
  }

  private broadcastProgress(progress: UpdateDownloadProgress): void {
    const windows = BrowserWindow.getAllWindows();
    for (const win of windows) {
      if (!win.isDestroyed()) {
        win.webContents.send('updater:downloadProgress', progress);
      }
    }
  }

  /**
   * Kiểm tra bản cập nhật mới từ Gateway Server
   */
  public async checkForUpdates(gatewayBaseUrl?: string): Promise<CheckUpdateResult | null> {
    const baseUrl = (
      gatewayBaseUrl ||
      process.env.VITE_API_GATEWAY_URL ||
      'http://localhost:4000/api/v1'
    ).replace(/\/$/, '');

    this.state.status = 'CHECKING';
    this.state.errorMessage = null;
    this.broadcastStatus();

    try {
      const currentVer = app.isPackaged ? app.getVersion() : '1.0.0';
      const url = `${baseUrl}/releases/check-update?currentVersion=${encodeURIComponent(currentVer)}`;
      
      const response = await axios.get<{ success: boolean; data: CheckUpdateResult }>(url, {
        timeout: 10000,
      });

      if (response.data?.success && response.data.data) {
        const updateInfo = response.data.data;
        this.state.updateInfo = updateInfo;
        this.state.status = updateInfo.hasUpdate ? 'AVAILABLE' : 'NOT_AVAILABLE';
        this.broadcastStatus();

        logger.info('[AutoUpdater] Kiểm tra cập nhật hoàn tất', {
          currentVersion: currentVer,
          hasUpdate: updateInfo.hasUpdate,
          latestVersion: updateInfo.latestVersion,
        });

        return updateInfo;
      }

      throw new Error('Dữ liệu phản hồi kiểm tra cập nhật không hợp lệ');
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Không thể kết nối máy chủ cập nhật';
      this.state.status = 'ERROR';
      this.state.errorMessage = msg;
      this.broadcastStatus();

      logger.warn('[AutoUpdater] Lỗi khi kiểm tra cập nhật', { error: msg });
      return null;
    }
  }

  /**
   * Tải gói cài đặt cập nhật từ Gateway Server về máy trạm
   */
  public async startDownload(gatewayBaseUrl?: string): Promise<{ success: boolean; filePath?: string; error?: string }> {
    if (!this.state.updateInfo) {
      return { success: false, error: 'Chưa có thông tin bản cập nhật để tải' };
    }

    if (this.state.status === 'DOWNLOADING') {
      return { success: false, error: 'Đang trong quá trình tải bản cập nhật' };
    }

    const info = this.state.updateInfo;
    const baseUrl = (
      gatewayBaseUrl ||
      process.env.VITE_API_GATEWAY_URL ||
      'http://localhost:4000/api/v1'
    ).replace(/\/$/, '');

    // Chuẩn hóa download URL
    let fullDownloadUrl = info.downloadUrl;
    if (!fullDownloadUrl.startsWith('http://') && !fullDownloadUrl.startsWith('https://')) {
      fullDownloadUrl = `${baseUrl.replace(/\/api\/v1$/, '')}${fullDownloadUrl.startsWith('/') ? '' : '/'}${fullDownloadUrl}`;
    }

    const tempDir = app.getPath('temp');
    const targetFilePath = path.join(tempDir, info.fileName || `GologinManager-Setup-${info.latestVersion}.exe`);

    this.state.status = 'DOWNLOADING';
    this.state.downloadProgress = {
      bytesDownloaded: 0,
      totalBytes: 0,
      percent: 0,
      speedBps: 0,
      formattedSpeed: '0 KB/s',
    };
    this.broadcastStatus();

    this.abortController = new AbortController();

    try {
      const response = await axios({
        method: 'GET',
        url: fullDownloadUrl,
        responseType: 'stream',
        signal: this.abortController.signal,
        timeout: 120000,
      });

      const rawLength = response.headers['content-length'];
      const totalBytes =
        typeof rawLength === 'string' || typeof rawLength === 'number'
          ? parseInt(String(rawLength), 10) || 0
          : 0;
      let downloadedBytes = 0;
      let lastTime = Date.now();
      let lastDownloaded = 0;

      const writer = fs.createWriteStream(targetFilePath);

      return await new Promise((resolve) => {
        response.data.on('data', (chunk: Buffer) => {
          downloadedBytes += chunk.length;
          const now = Date.now();
          const timeDiff = (now - lastTime) / 1000;

          if (timeDiff >= 0.5 || downloadedBytes === totalBytes) {
            const bytesSinceLast = downloadedBytes - lastDownloaded;
            const speedBps = timeDiff > 0 ? bytesSinceLast / timeDiff : 0;
            const formattedSpeed =
              speedBps > 1024 * 1024
                ? `${(speedBps / (1024 * 1024)).toFixed(1)} MB/s`
                : `${(speedBps / 1024).toFixed(0)} KB/s`;

            const percent = totalBytes > 0 ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100)) : 0;

            const progress: UpdateDownloadProgress = {
              bytesDownloaded: downloadedBytes,
              totalBytes,
              percent,
              speedBps,
              formattedSpeed,
            };

            this.state.downloadProgress = progress;
            this.broadcastProgress(progress);

            lastTime = now;
            lastDownloaded = downloadedBytes;
          }
        });

        response.data.pipe(writer);

        writer.on('finish', () => {
          writer.close();
          this.state.status = 'DOWNLOADED';
          this.state.downloadedFilePath = targetFilePath;
          this.broadcastStatus();
          logger.info('[AutoUpdater] Tải bản cập nhật hoàn tất', { targetFilePath });
          resolve({ success: true, filePath: targetFilePath });
        });

        writer.on('error', (err) => {
          fs.unlink(targetFilePath, () => undefined);
          this.state.status = 'ERROR';
          this.state.errorMessage = err.message;
          this.broadcastStatus();
          resolve({ success: false, error: err.message });
        });
      });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Tải bản cập nhật thất bại';
      this.state.status = 'ERROR';
      this.state.errorMessage = msg;
      this.broadcastStatus();
      return { success: false, error: msg };
    }
  }

  /**
   * Khởi chạy cài đặt và khởi động lại ứng dụng
   */
  public installAndRestart(): boolean {
    if (!this.state.downloadedFilePath || !fs.existsSync(this.state.downloadedFilePath)) {
      logger.warn('[AutoUpdater] Không tìm thấy tệp cài đặt để thực thi');
      return false;
    }

    const installerPath = this.state.downloadedFilePath;
    logger.info('[AutoUpdater] Khởi chạy bộ cài đặt', { installerPath });

    try {
      if (process.platform === 'win32') {
        spawn(installerPath, ['--updated'], {
          detached: true,
          stdio: 'ignore',
        }).unref();
      } else {
        spawn('open', [installerPath], {
          detached: true,
          stdio: 'ignore',
        }).unref();
      }

      setTimeout(() => {
        app.quit();
      }, 500);

      return true;
    } catch (err) {
      logger.error('[AutoUpdater] Không thể khởi chạy file cài đặt', { error: err });
      return false;
    }
  }
}

export const autoUpdaterService = AutoUpdaterService.getInstance();
