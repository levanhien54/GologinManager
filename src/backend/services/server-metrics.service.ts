import os from 'node:os';
import v8 from 'node:v8';
import { prisma } from '../database/prisma';

export interface MetricSnapshot {
  timestamp: string;
  cpuUsagePercent: number;
  memory: {
    totalMb: number;
    usedMb: number;
    freeMb: number;
    usagePercent: number;
    heapUsedMb: number;
    heapTotalMb: number;
  };
  eventLoopLagMs: number;
  activeSessions: number;
  outboxBacklog: number;
  dbLatencyMs: number;
  proxies: {
    total: number;
    active: number;
    healthRatio: number;
  };
}

export class ServerMetricsService {
  private static metricHistory: MetricSnapshot[] = [];
  private static readonly MAX_HISTORY_ITEMS = 60; // 60 data points

  /**
   * Thu thập snapshot chỉ số tài nguyên và hiệu năng máy chủ hiện tại.
   */
  static async collectCurrentMetrics(): Promise<MetricSnapshot> {
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedMem = Math.max(0, totalMem - freeMem);
    const heapStats = v8.getHeapStatistics();

    // 1. Đo độ trễ Database
    let dbLatencyMs: number;
    try {
      const dbStart = performance.now();
      await prisma.$queryRaw`SELECT 1`;
      dbLatencyMs = Math.round(performance.now() - dbStart);
    } catch {
      dbLatencyMs = -1; // DB unreachable
    }

    // 2. Thu thập dữ liệu phiên và hàng đợi
    const now = new Date();
    let activeSessions = 0;
    let outboxBacklog = 0;
    let totalProxies = 0;
    let activeProxies = 0;

    try {
      const [sessionsCount, outboxCount, proxyAll, proxyActive] = await Promise.all([
        prisma.sessionLock.count({ where: { expiresAt: { gt: now } } }),
        prisma.profileCloudSyncOutbox.count(),
        prisma.proxy.count(),
        prisma.proxy.count({ where: { status: 'ACTIVE' } }),
      ]);
      activeSessions = sessionsCount;
      outboxBacklog = outboxCount;
      totalProxies = proxyAll;
      activeProxies = proxyActive;
    } catch {
      // Fallback khi DB đang bận
    }

    // 3. Ước tính tải CPU dựa trên loadavg hoặc process.cpuUsage
    const loadAvg = os.loadavg()[0] || 0;
    const cpuCount = os.cpus().length || 1;
    const cpuUsagePercent = Math.min(100, Math.max(0, Math.round((loadAvg / cpuCount) * 100)));

    // 4. Đo Event Loop Lag nhanh
    const lagStart = performance.now();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const eventLoopLagMs = Math.max(0, Math.round(performance.now() - lagStart));

    const snapshot: MetricSnapshot = {
      timestamp: new Date().toISOString(),
      cpuUsagePercent,
      memory: {
        totalMb: Math.round(totalMem / (1024 * 1024)),
        usedMb: Math.round(usedMem / (1024 * 1024)),
        freeMb: Math.round(freeMem / (1024 * 1024)),
        usagePercent: totalMem > 0 ? Math.round((usedMem / totalMem) * 100) : 0,
        heapUsedMb: Math.round(process.memoryUsage().heapUsed / (1024 * 1024)),
        heapTotalMb: Math.round(heapStats.heap_size_limit / (1024 * 1024)),
      },
      eventLoopLagMs,
      activeSessions,
      outboxBacklog,
      dbLatencyMs,
      proxies: {
        total: totalProxies,
        active: activeProxies,
        healthRatio: totalProxies > 0 ? Math.round((activeProxies / totalProxies) * 100) : 100,
      },
    };

    this.metricHistory.push(snapshot);
    if (this.metricHistory.length > this.MAX_HISTORY_ITEMS) {
      this.metricHistory.shift();
    }

    return snapshot;
  }

  /**
   * Lấy toàn bộ lịch sử chuỗi thời gian (tối đa 60 snapshots).
   */
  static getHistory(): MetricSnapshot[] {
    return [...this.metricHistory];
  }

  /**
   * Xóa sạch lịch sử metrics (dùng cho tests).
   */
  static clearHistory(): void {
    this.metricHistory = [];
  }
}
