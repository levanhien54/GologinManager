import os from 'node:os';
import v8 from 'node:v8';
import { AnomalySeverity, AnomalyType, type ServerAnomaly } from '@prisma/client';
import { prisma } from '../database/prisma';
import { TelegramAlertService } from './telegram-alert.service';
import { SessionReaperService } from './session-reaper.service';
import { ProxyBenchmarkerService } from './proxy-benchmarker.service';

export interface DetectedAnomalyItem {
  type: AnomalyType;
  severity: AnomalySeverity;
  title: string;
  description: string;
  details: Record<string, unknown>;
}

export interface AnomalyScanResult {
  timestamp: string;
  detectedCount: number;
  criticalCount: number;
  warningCount: number;
  anomalies: DetectedAnomalyItem[];
}

export class AnomalyDetectorService {
  /**
   * Chạy quét phát hiện toàn diện 5 nhóm bất thường thời gian thực.
   */
  static async runComprehensiveScan(): Promise<AnomalyScanResult> {
    const detected: DetectedAnomalyItem[] = [];

    // 1. Quét Zombie Session Locks
    const zombieAnomalies = await this.scanZombieSessions();
    if (zombieAnomalies) detected.push(zombieAnomalies);

    // 2. Quét Tỷ Lệ Proxy Pool Chết / Đột Biến Lỗi
    const proxyAnomalies = await this.scanProxyPool();
    if (proxyAnomalies) detected.push(proxyAnomalies);

    // 3. Quét Nguy Cơ Vượt Trần Rate Limit GoLogin Cloud (30 req/min)
    const rateLimitAnomalies = await this.scanCloudRateLimit();
    if (rateLimitAnomalies) detected.push(rateLimitAnomalies);

    // 4. Quét Cookie & Checkpoint Tài Khoản Bất Thường
    const cookieAnomalies = await this.scanCookieAndAccountHealth();
    if (cookieAnomalies) detected.push(cookieAnomalies);

    // 5. Quét Tài Nguyên Máy Chủ & Event Loop / DB Latency
    const resourceAnomalies = await this.scanSystemResources();
    if (resourceAnomalies) detected.push(resourceAnomalies);

    // Ghi nhận vào Database và gửi cảnh báo nếu có sự cố
    for (const item of detected) {
      await this.persistOrUpdateAnomaly(item);
    }

    const criticalCount = detected.filter((a) => a.severity === AnomalySeverity.CRITICAL).length;
    const warningCount = detected.filter((a) => a.severity === AnomalySeverity.WARNING).length;

    return {
      timestamp: new Date().toISOString(),
      detectedCount: detected.length,
      criticalCount,
      warningCount,
      anomalies: detected,
    };
  }

  /**
   * 1. Phát hiện Zombie Session Locks (khóa phiên quá hạn hoặc không nhận heartbeat)
   */
  static async scanZombieSessions(): Promise<DetectedAnomalyItem | null> {
    try {
      const now = new Date();
      const overdueHeartbeatThreshold = new Date(Date.now() - 90 * 1000); // 90s trước

      const zombieLocks = await prisma.sessionLock.findMany({
        where: {
          OR: [
            { expiresAt: { lte: now } },
            { heartbeatAt: { lte: overdueHeartbeatThreshold } },
          ],
        },
        include: {
          profile: { select: { name: true } },
          user: { select: { username: true } },
        },
      });

      if (zombieLocks.length === 0) return null;

      const severity = zombieLocks.length >= 5 ? AnomalySeverity.CRITICAL : AnomalySeverity.WARNING;
      const title = `Phát hiện ${zombieLocks.length} khóa phiên chết (Zombie Locks)`;
      const description = `Có ${zombieLocks.length} profile đang bị khóa mà không nhận heartbeat hợp lệ quá 90 giây.`;

      return {
        type: AnomalyType.ZOMBIE_SESSION,
        severity,
        title,
        description,
        details: {
          count: zombieLocks.length,
          zombies: zombieLocks.map((z) => ({
            sessionId: z.sessionId,
            profileName: z.profile.name,
            username: z.user.username,
            clientId: z.clientId,
            lockedAt: z.lockedAt,
            heartbeatAt: z.heartbeatAt,
            expiresAt: z.expiresAt,
          })),
        },
      };
    } catch {
      return null;
    }
  }

  /**
   * 2. Phát hiện Tỷ Lệ Proxy Chết Đột Biến (Proxy Pool Degradation)
   */
  static async scanProxyPool(): Promise<DetectedAnomalyItem | null> {
    try {
      const [totalProxies, deadProxies] = await Promise.all([
        prisma.proxy.count(),
        prisma.proxy.count({ where: { status: 'DEAD' } }),
      ]);

      if (totalProxies < 5) return null; // Bỏ qua nếu proxy pool quá nhỏ

      const deadRatio = deadProxies / totalProxies;
      if (deadRatio < 0.20) return null; // Dưới 20% thì bình thường

      const severity = deadRatio >= 0.35 ? AnomalySeverity.CRITICAL : AnomalySeverity.WARNING;
      const deadPercent = (deadRatio * 100).toFixed(1);
      const title = `Cảnh báo tỷ lệ Proxy chết cao (${deadPercent}%)`;
      const description = `Có ${deadProxies} trên tổng số ${totalProxies} proxy trong pool đang ở trạng thái DEAD/Không kết nối.`;

      return {
        type: AnomalyType.PROXY_SPIKE,
        severity,
        title,
        description,
        details: {
          total: totalProxies,
          dead: deadProxies,
          active: totalProxies - deadProxies,
          deadRatioPercent: parseFloat(deadPercent),
        },
      };
    } catch {
      return null;
    }
  }

  /**
   * 3. Phát hiện Nguy Cơ Vượt Trần Rate Limit GoLogin Cloud (30 req/min)
   */
  static async scanCloudRateLimit(): Promise<DetectedAnomalyItem | null> {
    try {
      const rateLimits = await prisma.gologinCloudRateLimit.findMany({
        where: {
          OR: [
            { reservationCount: { gte: 25 } },
            { lastOutcome: 'TOKEN_INVALIDATED' },
          ],
        },
      });

      if (rateLimits.length === 0) return null;

      const tokenInvalidated = rateLimits.some((r) => r.lastOutcome === 'TOKEN_INVALIDATED');
      const maxReservation = Math.max(...rateLimits.map((r) => r.reservationCount));

      let severity: AnomalySeverity = AnomalySeverity.WARNING;
      let title = `Tần suất gọi GoLogin Cloud tiệm cận trần (${maxReservation}/30 req/phút)`;
      let description = 'Hệ thống đang tiêu thụ gần hết ngân sách 30 requests/phút lên GoLogin Cloud.';

      if (tokenInvalidated) {
        severity = AnomalySeverity.CRITICAL;
        title = 'Khóa bảo vệ: Phát hiện Token GoLogin Master bị lỗi hoặc hết hạn';
        description = 'GoLogin API trả về mã lỗi xác thực Token. Đã tự động kích hoạt bảo vệ chống spam request.';
      } else if (maxReservation >= 28) {
        severity = AnomalySeverity.CRITICAL;
      }

      return {
        type: AnomalyType.CLOUD_RATE_EXCEEDED,
        severity,
        title,
        description,
        details: {
          maxReservation,
          ceiling: 30,
          tokenInvalidated,
        },
      };
    } catch {
      return null;
    }
  }

  /**
   * 4. Phát hiện Cookie Die & Checkpoint Tài Khoản TikTok Hàng Loạt
   */
  static async scanCookieAndAccountHealth(): Promise<DetectedAnomalyItem | null> {
    try {
      const [dieCookieCount, checkpointKycCount, highViolationCount] = await Promise.all([
        prisma.profile.count({ where: { cookieStatus: 'DIE' } }),
        prisma.profile.count({ where: { kycStatus: 'CHECKPOINT' } }),
        prisma.profile.count({ where: { violationCount: { gte: 3 } } }),
      ]);

      const totalIssues = dieCookieCount + checkpointKycCount;
      if (totalIssues === 0 && highViolationCount === 0) return null;

      const severity = totalIssues >= 10 || highViolationCount >= 5 ? AnomalySeverity.CRITICAL : AnomalySeverity.WARNING;
      const title = `Phát hiện ${totalIssues} profile dính lỗi Cookie / Checkpoint`;
      const description = `Có ${dieCookieCount} profile hỏng cookie, ${checkpointKycCount} profile dính checkpoint, ${highViolationCount} profile có trên 3 gậy vi phạm.`;

      return {
        type: AnomalyType.COOKIE_CHECKPOINT_SURGE,
        severity,
        title,
        description,
        details: {
          dieCookieCount,
          checkpointKycCount,
          highViolationCount,
        },
      };
    } catch {
      return null;
    }
  }

  /**
   * 5. Phát hiện Quá Tải Tài Nguyên Hệ Thống & Trễ Cơ Sở Dữ Liệu
   */
  static async scanSystemResources(): Promise<DetectedAnomalyItem | null> {
    try {
      const totalMem = os.totalmem();
      const freeMem = os.freemem();
      const usedMem = totalMem - freeMem;
      const memPercent = totalMem > 0 ? Math.round((usedMem / totalMem) * 100) : 0;

      const heap = process.memoryUsage();
      const heapStats = v8.getHeapStatistics();
      const heapPercent = heapStats.heap_size_limit > 0 ? Math.round((heap.heapUsed / heapStats.heap_size_limit) * 100) : 0;

      // Đo độ trễ Database
      const start = performance.now();
      await prisma.$queryRaw`SELECT 1`;
      const dbLatencyMs = Math.round(performance.now() - start);

      const isHighMem = memPercent >= 90;
      const isHighHeap = heapPercent >= 85;
      const isHighDbLatency = dbLatencyMs >= 1500;

      if (!isHighMem && !isHighHeap && !isHighDbLatency) return null;

      const severity = AnomalySeverity.CRITICAL;
      const title = 'Cảnh báo máy chủ: Quá tải tài nguyên hoặc độ trễ Database cao';
      const description = `RAM: ${memPercent}%, Node Heap: ${heapPercent}%, DB Latency: ${dbLatencyMs}ms.`;

      return {
        type: AnomalyType.SYSTEM_RESOURCE_EXHAUSTED,
        severity,
        title,
        description,
        details: {
          memPercent,
          heapPercent,
          dbLatencyMs,
          totalMemMb: Math.round(totalMem / (1024 * 1024)),
          usedMemMb: Math.round(usedMem / (1024 * 1024)),
        },
      };
    } catch {
      return null;
    }
  }

  /**
   * Lưu hoặc cập nhật bản ghi bất thường vào Database, tránh spam trùng lặp.
   */
  static async persistOrUpdateAnomaly(item: DetectedAnomalyItem): Promise<void> {
    try {
      // Tìm xem có bất thường cùng loại chưa được xử lý trong vòng 30 phút qua không
      const existing = await prisma.serverAnomaly.findFirst({
        where: {
          type: item.type,
          resolved: false,
          createdAt: { gte: new Date(Date.now() - 30 * 60 * 1000) },
        },
      });

      if (existing) {
        // Cập nhật lại thông tin mới nhất
        await prisma.serverAnomaly.update({
          where: { id: existing.id },
          data: {
            title: item.title,
            description: item.description,
            severity: item.severity,
            details: item.details as unknown as object,
          },
        });
      } else {
        // Tạo mới
        await prisma.serverAnomaly.create({
          data: {
            type: item.type,
            severity: item.severity,
            title: item.title,
            description: item.description,
            details: item.details as unknown as object,
          },
        });

        // Nếu là lỗi CRITICAL, bắn thông báo Telegram
        if (item.severity === AnomalySeverity.CRITICAL) {
          const telegramMsg = [
            `🚨 <b>CẢNH BÁO BẤT THƯỜNG MÁY CHỦ [${item.severity}]</b>`,
            `━━━━━━━━━━━━━━━━━━━`,
            `📌 <b>Tiêu đề:</b> ${item.title}`,
            `📝 <b>Chi tiết:</b> ${item.description}`,
            `⏰ <b>Thời gian:</b> ${new Date().toLocaleString('vi-VN')}`,
          ].join('\n');
          void TelegramAlertService.sendMessage(telegramMsg);
        }
      }
    } catch (error) {
      console.warn('[AnomalyDetector] Persist anomaly failed:', error instanceof Error ? error.message : error);
    }
  }

  /**
   * Đánh dấu một sự cố bất thường đã được giải quyết.
   */
  static async resolveAnomaly(id: string): Promise<ServerAnomaly | null> {
    try {
      return await prisma.serverAnomaly.update({
        where: { id },
        data: {
          resolved: true,
          resolvedAt: new Date(),
        },
      });
    } catch {
      return null;
    }
  }

  /**
   * Kích hoạt hành động khắc phục nhanh 1-Click (Remediation).
   */
  static async executeRemedy(action: 'reap-zombies' | 'benchmark-proxies' | 'run-scan' | 'flush-outbox'): Promise<{ success: boolean; message: string; data?: unknown }> {
    switch (action) {
      case 'reap-zombies': {
        const result = await SessionReaperService.reapExpiredSessions();
        return {
          success: true,
          message: `Đã thu hồi thành công ${result.reapedCount} khóa phiên chết`,
          data: result,
        };
      }
      case 'benchmark-proxies': {
        const result = await ProxyBenchmarkerService.benchmarkAllProxies();
        return {
          success: true,
          message: `Đã hoàn tất kiểm tra ${result.totalChecked} proxy (${result.healthyCount} sống, ${result.deadCount} chết)`,
          data: result,
        };
      }
      case 'run-scan': {
        const scanResult = await this.runComprehensiveScan();
        return {
          success: true,
          message: `Đã hoàn thành quét: Phát hiện ${scanResult.detectedCount} cảnh báo (${scanResult.criticalCount} Critical, ${scanResult.warningCount} Warning)`,
          data: scanResult,
        };
      }
      case 'flush-outbox': {
        const { ProfileCloudSyncOutboxService } = await import('./profile-cloud-sync-outbox.service');
        const { quickAddJob } = await import('graphile-worker');
        const connectionString = process.env.DATABASE_URL;
        const outboxService = new ProfileCloudSyncOutboxService();
        let dispatched = 0;
        if (connectionString) {
          dispatched = await outboxService.dispatchPending((identifier, payload, spec) =>
            quickAddJob({ connectionString }, identifier, payload, spec),
          );
        }
        return {
          success: true,
          message: `Đã kích hoạt xả hàng đợi: Đẩy ${dispatched} tác vụ đồng bộ Cookie vào hàng đợi`,
          data: { dispatched },
        };
      }
      default:
        return { success: false, message: `Hành động không hợp lệ: ${action}` };
    }
  }
}
