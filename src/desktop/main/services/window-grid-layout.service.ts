import type { Browser, Page } from 'puppeteer-core';
import { logger } from '../utils/logger';

export interface DisplayBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface WindowSlot {
  profileId: string;
  left: number;
  top: number;
  width: number;
  height: number;
}

export type GridLayoutMode = 'auto' | '2x2' | '2x3' | '3x3' | '4x4' | 'cascade';

export class WindowGridLayoutService {
  /**
   * Tính toán danh sách vị trí cửa sổ dựa trên số lượng profile, kích thước màn hình và chế độ bố cục.
   */
  static calculateGridSlots(
    profileIds: string[],
    display: DisplayBounds = { x: 0, y: 0, width: 1920, height: 1040 },
    mode: GridLayoutMode = 'auto',
    margin = 5,
  ): WindowSlot[] {
    const count = profileIds.length;
    if (count === 0) return [];

    let cols = 1;
    let rows = 1;

    if (mode === '2x2') {
      cols = 2;
      rows = 2;
    } else if (mode === '2x3') {
      cols = 3;
      rows = 2;
    } else if (mode === '3x3') {
      cols = 3;
      rows = 3;
    } else if (mode === '4x4') {
      cols = 4;
      rows = 4;
    } else if (mode === 'cascade') {
      const cascadeOffset = 35;
      const windowWidth = Math.max(600, Math.floor(display.width * 0.65));
      const windowHeight = Math.max(500, Math.floor(display.height * 0.7));

      return profileIds.map((profileId, index) => ({
        profileId,
        left: display.x + (index * cascadeOffset) % (display.width - windowWidth),
        top: display.y + (index * cascadeOffset) % (display.height - windowHeight),
        width: windowWidth,
        height: windowHeight,
      }));
    } else {
      // Chế độ Auto-Fit: Tự động tính tỷ lệ hàng x cột tối ưu nhất cho số lượng profile
      if (count === 1) {
        cols = 1;
        rows = 1;
      } else if (count === 2) {
        cols = 2;
        rows = 1;
      } else if (count <= 4) {
        cols = 2;
        rows = 2;
      } else if (count <= 6) {
        cols = 3;
        rows = 2;
      } else if (count <= 9) {
        cols = 3;
        rows = 3;
      } else if (count <= 12) {
        cols = 4;
        rows = 3;
      } else if (count <= 16) {
        cols = 4;
        rows = 4;
      } else if (count <= 20) {
        cols = 5;
        rows = 4;
      } else {
        cols = Math.ceil(Math.sqrt(count * (display.width / display.height)));
        rows = Math.ceil(count / cols);
      }
    }

    const availableWidth = display.width - margin * (cols + 1);
    const availableHeight = display.height - margin * (rows + 1);

    const slotWidth = Math.floor(availableWidth / cols);
    const slotHeight = Math.floor(availableHeight / rows);

    return profileIds.map((profileId, index) => {
      const colIndex = index % cols;
      const rowIndex = Math.floor(index / cols) % rows;

      return {
        profileId,
        left: display.x + margin + colIndex * (slotWidth + margin),
        top: display.y + margin + rowIndex * (slotHeight + margin),
        width: slotWidth,
        height: slotHeight,
      };
    });
  }

  /**
   * Áp dụng bố cục cửa sổ trực tiếp tới các tiến trình Orbita đang chạy qua CDP.
   */
  static async applyLayout(
    activeSessions: Map<string, { browser: Browser; page: Page }>,
    display: DisplayBounds = { x: 0, y: 0, width: 1920, height: 1040 },
    mode: GridLayoutMode = 'auto',
  ): Promise<{ success: boolean; arrangedCount: number }> {
    const profileIds = Array.from(activeSessions.keys());
    if (profileIds.length === 0) {
      return { success: true, arrangedCount: 0 };
    }

    const slots = this.calculateGridSlots(profileIds, display, mode);

    const results = await Promise.allSettled(
      slots.map(async (slot): Promise<boolean> => {
        const session = activeSessions.get(slot.profileId);
        if (!session) return false;

        let cdp: Awaited<ReturnType<Page['createCDPSession']>> | null = null;
        try {
          cdp = await session.page.createCDPSession();
          const { windowId } = (await cdp.send('Browser.getWindowForTarget')) as { windowId: number };
          if (typeof windowId !== 'number') return false;
          await cdp.send('Browser.setWindowBounds', {
            windowId,
            bounds: {
              left: slot.left,
              top: slot.top,
              width: slot.width,
              height: slot.height,
              windowState: 'normal',
            },
          });
          return true;
        } catch (error: unknown) {
          logger.warn('[WindowGrid] Không thể đặt vị trí cửa sổ cho profile', {
            profileId: slot.profileId,
            error: error instanceof Error ? error.message : String(error),
          });
          return false;
        } finally {
          if (cdp) await cdp.detach().catch(() => {});
        }
      }),
    );

    const arrangedCount = results.filter(
      (result): result is PromiseFulfilledResult<boolean> => result.status === 'fulfilled' && result.value,
    ).length;
    return { success: true, arrangedCount };
  }

  /**
   * Thu nhỏ toàn bộ cửa sổ profile đang mở.
   */
  static async minimizeAll(
    activeSessions: Map<string, { browser: Browser; page: Page }>,
  ): Promise<{ success: boolean; minimizedCount: number }> {
    let minimizedCount = 0;

    await Promise.allSettled(
      Array.from(activeSessions.entries()).map(async ([profileId, session]) => {
        try {
          const cdp = await session.page.createCDPSession();
          const { windowId } = (await cdp.send('Browser.getWindowForTarget')) as { windowId: number };
          if (typeof windowId === 'number') {
            await cdp.send('Browser.setWindowBounds', {
              windowId,
              bounds: { windowState: 'minimized' },
            });
            minimizedCount++;
          }
          await cdp.detach();
        } catch {
          logger.warn('[WindowGrid] Không thể thu nhỏ cửa sổ', { profileId });
        }
      }),
    );

    return { success: true, minimizedCount };
  }
}
