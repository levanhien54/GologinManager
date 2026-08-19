import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { logger } from '../utils/logger';

export interface ZombieCleanResult {
  killedProcessCount: number;
  cleanedTempDirsCount: number;
  bytesFreed: number;
}

export class ZombieProcessCleanerService {
  /**
   * Quét và dọn dẹp các tiến trình Orbita/Chrome mồ côi khi khởi động app.
   * SAFE: Only cleans temp directories. Process termination is handled by ClientProfileInjectorService.stopAllTrackedOrbitaProcesses()
   * which only terminates processes with explicit app ownership evidence.
   */
  static async cleanupStartupZombies(): Promise<ZombieCleanResult> {
    const killedProcessCount = 0;
    let cleanedTempDirsCount = 0;
    const bytesFreed = 0;

    // Process termination is ownership-safe and handled by ClientProfileInjectorService.stopAllTrackedOrbitaProcesses()
    // which maintains trackedOrbitaProcesses registry with profileId + sessionTempDir evidence.
    // We do not perform image-wide taskkill here as it would violate ownership safety.

    // 2. Quét workspace tạm do chính ứng dụng tạo qua ClientProfileInjectorService.
    try {
      const tmpDir = os.tmpdir();
      const entries = await fs.readdir(tmpDir, { withFileTypes: true }).catch(() => []);

      for (const entry of entries) {
        if (
          entry.isDirectory() &&
          (entry.name.startsWith('gologin-temp-') || entry.name.startsWith('gologin-manager-'))
        ) {
          const targetPath = path.join(tmpDir, entry.name);
          try {
            await fs.rm(targetPath, { recursive: true, force: true });
            cleanedTempDirsCount++;
          } catch {
            // Thư mục có thể đang bị khóa bởi tiến trình khác, bỏ qua an toàn
          }
        }
      }

      if (cleanedTempDirsCount > 0) {
        logger.info('[ZombieCleaner] Đã dọn dẹp thư mục tạm mồ côi', { cleanedTempDirsCount });
      }
    } catch (err: unknown) {
      logger.warn('[ZombieCleaner] Lỗi khi dọn thư mục tạm', {
        error: err instanceof Error ? err.message : String(err),
      });
    }

    return {
      killedProcessCount,
      cleanedTempDirsCount,
      bytesFreed,
    };
  }
}
