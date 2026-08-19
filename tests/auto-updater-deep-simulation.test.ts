import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import EventEmitter from 'node:events';
import { AutoUpdaterService } from '../src/desktop/main/services/auto-updater.service';
import { compareSemVer, type CheckUpdateResult } from '../src/shared/types/updater.types';

// Mock electron modules
vi.mock('electron', () => {
  const fakeWebContents = {
    send: vi.fn(),
  };
  const fakeWindow = {
    isDestroyed: () => false,
    webContents: fakeWebContents,
  };
  return {
    app: {
      isPackaged: true,
      getVersion: () => '1.0.0',
      getPath: (name: string) => (name === 'temp' ? path.join(process.cwd(), 'temp-test-updater') : ''),
      quit: vi.fn(),
    },
    BrowserWindow: {
      getAllWindows: () => [fakeWindow],
    },
    ipcMain: {
      handle: vi.fn(),
    },
  };
});

// Mock axios
vi.mock('axios', () => {
  return {
    default: vi.fn((config: any) => {
      // Mock streaming download
      if (config && config.responseType === 'stream') {
        const stream = new EventEmitter() as any;
        stream.pipe = vi.fn((writer: any) => {
          setTimeout(() => {
            stream.emit('data', Buffer.from('dummy-chunk-1'));
            stream.emit('data', Buffer.from('dummy-chunk-2'));
            writer.emit('finish');
          }, 10);
          return writer;
        });

        return Promise.resolve({
          headers: { 'content-length': '1048576' }, // 1 MB
          data: stream,
        });
      }
      return Promise.reject(new Error('Unknown request'));
    }),
    isAxiosError: () => false,
  };
});

describe('🚀 KIỂM THỬ CHUYÊN SÂU CHỨC NĂNG CẬP NHẬT TỰ ĐỘNG (Auto-Updater Deep Lifecycle Simulation)', () => {
  const tempDir = path.join(process.cwd(), 'temp-test-updater');

  beforeEach(() => {
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }
  });

  afterEach(() => {
    if (fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('1. Kiểm tra trạng thái ban đầu của AutoUpdaterService là IDLE', () => {
    const service = AutoUpdaterService.getInstance();
    const status = service.getStatus();

    expect(status.status).toBe('IDLE');
    expect(status.currentVersion).toBe('1.0.0');
    expect(status.updateInfo).toBeNull();
    expect(status.downloadProgress).toBeNull();
  });

  it('2. So sánh phiên bản SemVer hoạt động chính xác với mọi trường hợp', () => {
    // Phiên bản mới hơn
    expect(compareSemVer('1.1.0', '1.0.0')).toBe(1);
    expect(compareSemVer('2.0.0', '1.9.9')).toBe(1);
    expect(compareSemVer('1.0.1', '1.0.0')).toBe(1);

    // Phiên bản bằng nhau
    expect(compareSemVer('1.0.0', '1.0.0')).toBe(0);

    // Phiên bản cũ hơn
    expect(compareSemVer('1.0.0', '1.1.0')).toBe(-1);
    expect(compareSemVer('0.9.9', '1.0.0')).toBe(-1);
  });

  it('3. Mô phỏng quy trình kiểm tra cập nhật và nhận diện bản phát hành mới', async () => {
    const service = AutoUpdaterService.getInstance();
    const axios = (await import('axios')).default as any;

    const mockUpdateResult: CheckUpdateResult = {
      hasUpdate: true,
      currentVersion: '1.0.0',
      latestVersion: '1.1.0',
      releaseNotes: ['Cải tiến hiệu năng', 'Bổ sung Auto-Updater'],
      downloadUrl: '/api/v1/releases/download/GologinManager-Setup-1.1.0.exe',
      fileName: 'GologinManager-Setup-1.1.0.exe',
      mandatory: false,
    };

    axios.get = vi.fn().mockResolvedValue({
      data: {
        success: true,
        data: mockUpdateResult,
      },
    });

    const result = await service.checkForUpdates('http://127.0.0.1:4000/api/v1');

    expect(result).toBeDefined();
    expect(result?.hasUpdate).toBe(true);
    expect(result?.latestVersion).toBe('1.1.0');

    const status = service.getStatus();
    expect(status.status).toBe('AVAILABLE');
    expect(status.updateInfo?.latestVersion).toBe('1.1.0');
  });

  it('4. Mô phỏng tải tệp cập nhật dạng luồng (Stream) và cập nhật tiến độ (Progress)', async () => {
    const service = AutoUpdaterService.getInstance();

    // Giả lập đã có update info từ bước trước
    const statusBefore = service.getStatus();
    expect(statusBefore.updateInfo).toBeDefined();

    const downloadRes = await service.startDownload('http://127.0.0.1:4000/api/v1');

    expect(downloadRes.success).toBe(true);
    expect(downloadRes.filePath).toBeDefined();

    const statusAfter = service.getStatus();
    expect(statusAfter.status).toBe('DOWNLOADED');
    expect(statusAfter.downloadedFilePath).toBe(downloadRes.filePath);
  });

  it('5. Xử lý an toàn khi không thể kết nối máy chủ cập nhật (Error Graceful Degradation)', async () => {
    const service = AutoUpdaterService.getInstance();
    const axios = (await import('axios')).default as any;

    axios.get = vi.fn().mockRejectedValue(new Error('Network connection timeout'));

    const result = await service.checkForUpdates('http://invalid-gateway:9999');

    expect(result).toBeNull();
    const status = service.getStatus();
    expect(status.status).toBe('ERROR');
    expect(status.errorMessage).toContain('Network connection timeout');
  });
});
