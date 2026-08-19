import os from 'node:os';
import type { Page } from 'puppeteer-core';
import { logger } from '../utils/logger';

export interface ResourceMetrics {
  totalMemMb: number;
  freeMemMb: number;
  usedMemMb: number;
  memUsagePercent: number;
  cpuCount: number;
  isHighLoad: boolean;
}

export class ResourceThrottlerService {
  private throttledPages = new Set<Page>();
  private intervalTimer: NodeJS.Timeout | null = null;
  private isShieldActive = true;

  /**
   * Đọc số liệu phần cứng hiện tại của Worker.
   */
  static getMetrics(): ResourceMetrics {
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedMem = totalMem - freeMem;
    const memUsagePercent = Math.round((usedMem / totalMem) * 100);

    return {
      totalMemMb: Math.round(totalMem / (1024 * 1024)),
      freeMemMb: Math.round(freeMem / (1024 * 1024)),
      usedMemMb: Math.round(usedMem / (1024 * 1024)),
      memUsagePercent,
      cpuCount: os.cpus().length,
      isHighLoad: memUsagePercent > 85,
    };
  }

  /**
   * Đưa một Page không hoạt động về trạng thái tiết kiệm tài nguyên (Throttle / Freeze).
   */
  static async throttlePage(page: Page): Promise<void> {
    try {
      const cdp = await page.createCDPSession();

      // 1. Đóng băng vòng đời web (Freeze background tabs)
      await cdp.send('Page.setWebLifecycleState', { state: 'frozen' }).catch(() => {});

      // 2. Tắt âm thanh để giảm tiêu tốn DSP/Audio CPU
      await cdp.send('Emulation.setIdleOverride', {
        isUserActive: false,
        isScreenUnlocked: true,
      }).catch(() => {});

      // 3. Tắt CPU profiling & animation
      await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: false }).catch(() => {});

      await cdp.detach().catch(() => {});
    } catch (err: unknown) {
      logger.warn('[ResourceThrottler] Không thể throttle page', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  /**
   * Đánh thức một Page trở lại trạng thái hoạt động bình thường (Unfreeze / Active).
   */
  static async unthrottlePage(page: Page): Promise<void> {
    try {
      const cdp = await page.createCDPSession();
      await cdp.send('Page.setWebLifecycleState', { state: 'active' }).catch(() => {});
      await cdp.send('Emulation.setIdleOverride', {
        isUserActive: true,
        isScreenUnlocked: true,
      }).catch(() => {});
      await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
      await cdp.detach().catch(() => {});
    } catch (err: unknown) {
      logger.warn('[ResourceThrottler] Không thể unthrottle page', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  /**
   * Tự động quét và tối ưu hóa toàn bộ các session đang mở trên Worker.
   */
  static async optimizeAllSessions(
    activeSessions: Map<string, { page: Page }>,
    activeProfileId?: string,
  ): Promise<{ optimizedCount: number; metrics: ResourceMetrics }> {
    let optimizedCount = 0;

    for (const [profileId, session] of activeSessions.entries()) {
      if (profileId !== activeProfileId) {
        await this.throttlePage(session.page);
        optimizedCount++;
      } else {
        await this.unthrottlePage(session.page);
      }
    }

    return {
      optimizedCount,
      metrics: this.getMetrics(),
    };
  }
}
