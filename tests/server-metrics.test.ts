import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ServerMetricsService } from '../src/backend/services/server-metrics.service';
import { prisma } from '../src/backend/database/prisma';

describe('📊 DỊCH VỤ THU THẬP METRICS MÁY CHỦ (Server Metrics Service)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    ServerMetricsService.clearHistory();
  });

  it('1. Thu thập snapshot metrics đầy đủ CPU, RAM, Disk, DB Latency', async () => {
    vi.spyOn(prisma, '$queryRaw').mockResolvedValueOnce([{ '?column?': 1 }]);
    vi.spyOn(prisma.sessionLock, 'count').mockResolvedValueOnce(5);
    vi.spyOn(prisma.profileCloudSyncOutbox, 'count').mockResolvedValueOnce(2);
    vi.spyOn(prisma.proxy, 'count')
      .mockResolvedValueOnce(20) // total
      .mockResolvedValueOnce(18); // active

    const snapshot = await ServerMetricsService.collectCurrentMetrics();

    expect(snapshot).toBeDefined();
    expect(snapshot.timestamp).toBeDefined();
    expect(snapshot.memory.totalMb).toBeGreaterThan(0);
    expect(snapshot.memory.usedMb).toBeGreaterThanOrEqual(0);
    expect(snapshot.memory.heapUsedMb).toBeGreaterThan(0);
    expect(snapshot.activeSessions).toBe(5);
    expect(snapshot.outboxBacklog).toBe(2);
    expect(snapshot.proxies.total).toBe(20);
    expect(snapshot.proxies.active).toBe(18);
    expect(snapshot.proxies.healthRatio).toBe(90);
    expect(snapshot.dbLatencyMs).toBeGreaterThanOrEqual(0);
  });

  it('2. Lưu trữ chuỗi thời gian (Rolling Buffer) tối đa 60 snapshots', async () => {
    vi.spyOn(prisma, '$queryRaw').mockResolvedValue([{ '?column?': 1 }]);
    vi.spyOn(prisma.sessionLock, 'count').mockResolvedValue(0);
    vi.spyOn(prisma.profileCloudSyncOutbox, 'count').mockResolvedValue(0);
    vi.spyOn(prisma.proxy, 'count').mockResolvedValue(0);

    // Thu thập 65 lần liên tiếp
    for (let i = 0; i < 65; i++) {
      await ServerMetricsService.collectCurrentMetrics();
    }

    const history = ServerMetricsService.getHistory();
    expect(history.length).toBe(60); // Chỉ giữ tối đa 60 điểm gần nhất
  });

  it('3. Xử lý an toàn khi Database tạm thời không phản hồi', async () => {
    vi.spyOn(prisma, '$queryRaw').mockRejectedValueOnce(new Error('Connection timeout'));
    vi.spyOn(prisma.sessionLock, 'count').mockRejectedValueOnce(new Error('DB busy'));

    const snapshot = await ServerMetricsService.collectCurrentMetrics();
    expect(snapshot).toBeDefined();
    expect(snapshot.dbLatencyMs).toBe(-1); // Đánh dấu DB unreachable
    expect(snapshot.activeSessions).toBe(0);
  });
});
