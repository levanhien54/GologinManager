import type { Page } from 'puppeteer-core';
import { logger } from '../utils/logger';

export interface SessionSnapshot {
  profileId: string;
  timestamp: string;
  base64Thumbnail: string;
  url: string;
  title: string;
}

export class SessionActivityAuditorService {
  /**
   * Chụp ảnh thumbnail nhanh của một profile đang mở qua CDP.
   */
  static async captureSnapshot(profileId: string, page: Page): Promise<SessionSnapshot | null> {
    try {
      const cdp = await page.createCDPSession();

      const { data } = (await cdp.send('Page.captureScreenshot', {
        format: 'webp',
        quality: 40,
        clip: {
          x: 0,
          y: 0,
          width: 800,
          height: 600,
          scale: 0.5,
        },
      })) as { data: string };

      const url = page.url();
      const title = await page.title().catch(() => '');

      await cdp.detach().catch(() => {});

      return {
        profileId,
        timestamp: new Date().toISOString(),
        base64Thumbnail: `data:image/webp;base64,${data}`,
        url,
        title,
      };
    } catch (err: unknown) {
      logger.warn('[ActivityAuditor] Không thể chụp thumbnail snapshot', {
        profileId,
        error: err instanceof Error ? err.message : String(err),
      });
      return null;
    }
  }

  /**
   * Quét và chụp toàn bộ các phiên đang hoạt động trên Worker.
   */
  static async auditAllSessions(
    activeSessions: Map<string, { page: Page }>,
  ): Promise<SessionSnapshot[]> {
    const snapshots: SessionSnapshot[] = [];

    await Promise.allSettled(
      Array.from(activeSessions.entries()).map(async ([profileId, session]) => {
        const snapshot = await this.captureSnapshot(profileId, session.page);
        if (snapshot) {
          snapshots.push(snapshot);
        }
      }),
    );

    return snapshots;
  }
}
