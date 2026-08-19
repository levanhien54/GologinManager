import type { Page, CDPSession } from 'puppeteer-core';
import { logger } from '../utils/logger';

export interface SyncStatus {
  isActive: boolean;
  masterProfileId: string | null;
  slaveProfileIds: string[];
  totalActionsMirrored: number;
}

export class BrowserSynchronizerService {
  private masterProfileId: string | null = null;
  private masterPage: Page | null = null;
  private slaveProfileIds = new Set<string>();
  private masterCdp: CDPSession | null = null;
  private slaveCdps = new Map<string, CDPSession>();
  private isSynchronizing = false;
  private totalActionsMirrored = 0;

  private static readonly masterListenerInstaller = () => {
    interface WindowWithSync extends Window {
      __onMasterUserAction?: (action: {
        type: string;
        x?: number;
        y?: number;
        button?: string;
        scrollX?: number;
        scrollY?: number;
        key?: string;
        code?: string;
      }) => void;
      __gologinMasterSyncInstalled?: boolean;
    }

    const win = window as WindowWithSync;

    try {
      if (win.__onMasterUserAction) {
        Object.defineProperty(window, '__onMasterUserAction', {
          enumerable: false,
          configurable: false,
        });
      }
    } catch {
      // Property already defined
    }

    if (win.__gologinMasterSyncInstalled) {
      return;
    }
    win.__gologinMasterSyncInstalled = true;

    window.addEventListener('click', (e) => {
      win.__onMasterUserAction?.({
        type: 'click',
        x: e.clientX,
        y: e.clientY,
        button: e.button === 0 ? 'left' : e.button === 2 ? 'right' : 'middle',
      });
    }, true);

    window.addEventListener('scroll', () => {
      win.__onMasterUserAction?.({
        type: 'scroll',
        scrollX: window.scrollX,
        scrollY: window.scrollY,
      });
    }, { passive: true });

    window.addEventListener('keydown', (e) => {
      win.__onMasterUserAction?.({
        type: 'keydown',
        key: e.key,
        code: e.code,
      });
    }, true);
  };

  /**
   * Thiết lập Profile chính (Master) để lắng nghe thao tác chuột/phím/cuộn.
   */
  async setMaster(
    profileId: string,
    masterPage: Page,
    slaveSessions: Map<string, Page>,
    targetSlaveIds?: string[],
  ): Promise<SyncStatus> {
    await this.stop();

    this.masterProfileId = profileId;
    this.masterPage = masterPage;
    this.slaveProfileIds.clear();

    try {
      this.masterCdp = await masterPage.createCDPSession();

      // Kết nối CDP session tới các Slave Pages (theo danh sách chỉ định nếu có)
      for (const [slaveId, slavePage] of slaveSessions.entries()) {
        if (slaveId !== profileId) {
          if (targetSlaveIds && !targetSlaveIds.includes(slaveId)) {
            continue;
          }
          try {
            const slaveCdp = await slavePage.createCDPSession();
            this.slaveCdps.set(slaveId, slaveCdp);
            this.slaveProfileIds.add(slaveId);
          } catch {
            logger.warn('[Synchronizer] Không thể kết nối slave CDP', { slaveId });
          }
        }
      }

      // Kích hoạt lắng nghe input và page events trên Master
      await this.masterCdp.send('Input.setIgnoreInputEvents', { ignore: false });

      // Inject listener trên Master Page để bắt Mouse Click, Scroll, Key Input
      await masterPage.exposeFunction('__onMasterUserAction', (action: {
        type: string;
        x?: number;
        y?: number;
        button?: 'left' | 'right' | 'middle';
        scrollX?: number;
        scrollY?: number;
        key?: string;
        code?: string;
      }) => {
        this.broadcastAction(action);
      }).catch(() => {
        // Function may already be exposed
      });

      const installMasterListeners = BrowserSynchronizerService.masterListenerInstaller;
      await masterPage.evaluateOnNewDocument(installMasterListeners);
      if (typeof (masterPage as Page & { evaluate?: unknown }).evaluate === 'function') {
        await masterPage.evaluate(installMasterListeners);
      }

      this.isSynchronizing = true;
      logger.info('[Synchronizer] Đã kích hoạt đồng bộ thao tác (Anti-Detect Stealth Enabled)', {
        masterProfileId: profileId,
        slavesCount: this.slaveProfileIds.size,
      });
    } catch (error: unknown) {
      logger.error('[Synchronizer] Thiết lập Master thất bại', {
        error: error instanceof Error ? error.message : String(error),
      });
      await this.stop();
    }

    return this.getStatus();
  }

  /**
   * Phát tán điều hướng URL đồng loạt tới Master và tất cả Slave Profiles.
   */
  async broadcastUrl(rawUrl: string): Promise<{ success: boolean; navigatedCount: number }> {
    const formattedUrl = rawUrl.startsWith('http://') || rawUrl.startsWith('https://')
      ? rawUrl
      : `https://${rawUrl}`;

    let count = 0;

    // Navigate Master
    if (this.masterCdp) {
      try {
        await this.masterCdp.send('Page.navigate', { url: formattedUrl });
        count++;
      } catch {
        logger.warn('[Synchronizer] Lỗi khi điều hướng Master');
      }
    }

    // Navigate Slaves with small jitter
    for (const [slaveId, slaveCdp] of this.slaveCdps.entries()) {
      const delay = Math.floor(Math.random() * 50) + 10;
      setTimeout(async () => {
        if (!this.isSynchronizing) return;
        try {
          await slaveCdp.send('Page.navigate', { url: formattedUrl });
        } catch {
          logger.warn('[Synchronizer] Lỗi khi điều hướng slave', { slaveId });
        }
      }, delay);
      count++;
    }

    this.totalActionsMirrored++;
    return { success: true, navigatedCount: count };
  }

  /**
   * Gõ văn bản / từ khóa đồng loạt vào ô đang focus trên Master và các Slaves.
   */
  async broadcastText(text: string): Promise<{ success: boolean; insertedCount: number }> {
    let count = 0;

    if (this.masterCdp) {
      try {
        await this.masterCdp.send('Input.insertText', { text });
        count++;
      } catch {
        logger.warn('[Synchronizer] Lỗi khi gõ chữ trên Master');
      }
    }

    for (const [slaveId, slaveCdp] of this.slaveCdps.entries()) {
      const delay = Math.floor(Math.random() * 30) + 5;
      setTimeout(async () => {
        if (!this.isSynchronizing) return;
        try {
          await slaveCdp.send('Input.insertText', { text });
        } catch {
          logger.warn('[Synchronizer] Lỗi khi gõ chữ trên slave', { slaveId });
        }
      }, delay);
      count++;
    }

    this.totalActionsMirrored++;
    return { success: true, insertedCount: count };
  }

  /**
   * Cuộn trang đồng loạt lên hoặc xuống trên Master và tất cả Slaves.
   */
  async broadcastScroll(deltaY: number): Promise<{ success: boolean; scrolledCount: number }> {
    let count = 0;

    if (this.masterCdp) {
      try {
        await this.masterCdp.send('Runtime.evaluate', {
          expression: `window.scrollBy({ top: ${deltaY}, behavior: 'smooth' })`,
        });
        count++;
      } catch {
        logger.warn('[Synchronizer] Lỗi khi cuộn Master');
      }
    }

    for (const [slaveId, slaveCdp] of this.slaveCdps.entries()) {
      const delay = Math.floor(Math.random() * 30) + 5;
      const jitterDeltaY = deltaY + (Math.floor(Math.random() * 11) - 5);
      setTimeout(async () => {
        if (!this.isSynchronizing) return;
        try {
          await slaveCdp.send('Runtime.evaluate', {
            expression: `window.scrollBy({ top: ${jitterDeltaY}, behavior: 'smooth' })`,
          });
        } catch {
          logger.warn('[Synchronizer] Lỗi khi cuộn slave', { slaveId });
        }
      }, delay);
      count++;
    }

    this.totalActionsMirrored++;
    return { success: true, scrolledCount: count };
  }

  /**
   * Tải lại trang (F5 Reload) đồng loạt trên Master và tất cả Slaves.
   */
  async reloadAll(): Promise<{ success: boolean; reloadedCount: number }> {
    let count = 0;

    if (this.masterCdp) {
      try {
        await this.masterCdp.send('Page.reload', {});
        count++;
      } catch {
        logger.warn('[Synchronizer] Lỗi khi tải lại Master');
      }
    }

    for (const [slaveId, slaveCdp] of this.slaveCdps.entries()) {
      const delay = Math.floor(Math.random() * 50) + 10;
      setTimeout(async () => {
        if (!this.isSynchronizing) return;
        try {
          await slaveCdp.send('Page.reload', {});
        } catch {
          logger.warn('[Synchronizer] Lỗi khi tải lại slave', { slaveId });
        }
      }, delay);
      count++;
    }

    this.totalActionsMirrored++;
    return { success: true, reloadedCount: count };
  }

  /**
   * Phát tán hành động tới các cửa sổ phụ với Random Human Jitter (5 - 25ms delay & ±2px tọa độ)
   */
  private async broadcastAction(action: {
    type: string;
    x?: number;
    y?: number;
    button?: 'left' | 'right' | 'middle';
    scrollX?: number;
    scrollY?: number;
    key?: string;
    code?: string;
    url?: string;
  }): Promise<void> {
    if (!this.isSynchronizing || this.slaveCdps.size === 0) return;

    this.totalActionsMirrored++;

    for (const [slaveId, slaveCdp] of this.slaveCdps.entries()) {
      const timeJitterMs = Math.floor(Math.random() * 20) + 5; // 5ms - 25ms độ trễ ngẫu nhiên
      const coordJitterX = typeof action.x === 'number' ? action.x + (Math.floor(Math.random() * 5) - 2) : undefined;
      const coordJitterY = typeof action.y === 'number' ? action.y + (Math.floor(Math.random() * 5) - 2) : undefined;
      const scrollJitterY = typeof action.scrollY === 'number' ? Math.max(0, action.scrollY + (Math.floor(Math.random() * 7) - 3)) : undefined;

      setTimeout(async () => {
        if (!this.isSynchronizing) return;
        try {
          if (action.type === 'click' && typeof coordJitterX === 'number' && typeof coordJitterY === 'number') {
            await slaveCdp.send('Input.dispatchMouseEvent', {
              type: 'mousePressed',
              x: coordJitterX,
              y: coordJitterY,
              button: action.button || 'left',
              clickCount: 1,
            });
            await slaveCdp.send('Input.dispatchMouseEvent', {
              type: 'mouseReleased',
              x: coordJitterX,
              y: coordJitterY,
              button: action.button || 'left',
              clickCount: 1,
            });
          } else if (action.type === 'scroll' && typeof action.scrollX === 'number' && typeof scrollJitterY === 'number') {
            await slaveCdp.send('Runtime.evaluate', {
              expression: `window.scrollTo({ left: ${action.scrollX}, top: ${scrollJitterY}, behavior: 'smooth' })`,
            });
          } else if (action.type === 'keydown' && action.key) {
            await slaveCdp.send('Input.dispatchKeyEvent', {
              type: 'keyDown',
              key: action.key,
              code: action.code,
            });
            await slaveCdp.send('Input.dispatchKeyEvent', {
              type: 'keyUp',
              key: action.key,
              code: action.code,
            });
          }
        } catch {
          logger.warn('[Synchronizer] Lỗi khi gửi lệnh tới slave', { slaveId });
        }
      }, timeJitterMs);
    }
  }

  /**
   * Dừng toàn bộ hoạt động đồng bộ.
   */
  async stop(): Promise<SyncStatus> {
    this.isSynchronizing = false;
    this.masterProfileId = null;
    this.masterPage = null;
    this.slaveProfileIds.clear();

    const allDetachPromises: Promise<void>[] = [];

    if (this.masterCdp) {
      allDetachPromises.push(this.masterCdp.detach().catch(() => {}));
      this.masterCdp = null;
    }

    const slaveSnapshot = Array.from(this.slaveCdps.values());
    this.slaveCdps.clear();
    for (const slaveCdp of slaveSnapshot) {
      allDetachPromises.push(slaveCdp.detach().catch(() => {}));
    }

    await Promise.allSettled(allDetachPromises);

    return this.getStatus();
  }

  getStatus(): SyncStatus {
    return {
      isActive: this.isSynchronizing,
      masterProfileId: this.masterProfileId,
      slaveProfileIds: Array.from(this.slaveProfileIds),
      totalActionsMirrored: this.totalActionsMirrored,
    };
  }
}

export const browserSynchronizerService = new BrowserSynchronizerService();
