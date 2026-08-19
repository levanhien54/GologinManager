import { cleanupStaleSessions, reclaimExpiredAutomationClaims } from './session-lock.service';

export interface ReapResult {
  reapedCount: number;
  reapedSessionIds: string[];
  reapedTasksCount?: number;
}

export class SessionReaperService {
  private static timer: NodeJS.Timeout | null = null;
  private static isReaping = false;

  /**
   * Khởi chạy Daemon dọn dẹp khóa phiên chết (chạy mỗi intervalMs, mặc định 60s).
   */
  static start(intervalMs = 60000): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.reapExpiredSessions().catch((error: unknown) => {
        console.error('[SessionReaper] Interval reap failed:', error instanceof Error ? error.message : String(error));
      });
    }, intervalMs);
    console.log(`[SessionReaper] Daemon dọn dẹp khóa phiên đã khởi chạy (chu kỳ ${intervalMs / 1000}s)`);
  }

  /**
   * Dừng Daemon khi Server shutdown.
   */
  static stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
      console.log('[SessionReaper] Daemon dọn dẹp khóa phiên đã dừng');
    }
  }

  /**
   * Dọn dẹp các lease đã hết hạn bằng authoritative cleanup path.
   */
  static async reapExpiredSessions(): Promise<ReapResult> {
    if (this.isReaping) {
      return { reapedCount: 0, reapedSessionIds: [] };
    }
    this.isReaping = true;

    try {
      const now = new Date();
      const cleanup = await cleanupStaleSessions(now);
      const reapedCount = cleanup.count;
      const reapedSessionIds = cleanup.sessionIds;

      if (reapedCount > 0) {
        console.log(`[SessionReaper] Đã tự động thu hồi ${reapedCount} khóa phiên chết`, {
          sessionIds: reapedSessionIds,
        });
      }

      // Reap expired automation task claims via single source of truth
      const reclaimed = await reclaimExpiredAutomationClaims(now);

      if (reclaimed.count > 0) {
        console.log(`[SessionReaper] Reclaimed ${reclaimed.count} expired automation tasks`);
      }

      return { reapedCount, reapedSessionIds, reapedTasksCount: reclaimed.count };
    } finally {
      this.isReaping = false;
    }
  }
}
