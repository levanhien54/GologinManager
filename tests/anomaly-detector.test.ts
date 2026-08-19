import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AnomalyDetectorService } from '../src/backend/services/anomaly-detector.service';
import { SessionReaperService } from '../src/backend/services/session-reaper.service';
import { ProxyBenchmarkerService } from '../src/backend/services/proxy-benchmarker.service';
import { AnomalySeverity, AnomalyType } from '@prisma/client';
import { prisma } from '../src/backend/database/prisma';

describe('🛡️ ĐỘNG CƠ PHÁT HIỆN BẤT THƯỜNG THỜI GIAN THỰC (Real-time Anomaly Detector)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('1. Phát hiện Zombie Session Locks khi khóa quá hạn hoặc mất heartbeat > 90s', async () => {
    vi.spyOn(prisma.sessionLock, 'findMany').mockResolvedValueOnce([
      {
        id: 'lock-1',
        sessionId: 'sess-dead-1',
        profileId: 'prof-1',
        userId: 'user-1',
        clientId: 'worker-node-1',
        lockedAt: new Date(Date.now() - 3600 * 1000),
        heartbeatAt: new Date(Date.now() - 150 * 1000), // Mất heartbeat 150s
        expiresAt: new Date(Date.now() - 60 * 1000),
        ipAddress: '127.0.0.1',
        profile: { name: 'TikTok Shop Profile 1' },
        user: { username: 'operator1' },
      } as any,
    ]);

    const anomaly = await AnomalyDetectorService.scanZombieSessions();
    expect(anomaly).not.toBeNull();
    expect(anomaly?.type).toBe(AnomalyType.ZOMBIE_SESSION);
    expect(anomaly?.severity).toBe(AnomalySeverity.WARNING);
    expect(anomaly?.title).toContain('1 khóa phiên chết');
    expect(anomaly?.details.count).toBe(1);
  });

  it('2. Báo động CRITICAL khi có từ 5 khóa phiên chết trở lên', async () => {
    const fakeZombies = Array.from({ length: 6 }, (_, i) => ({
      id: `lock-${i}`,
      sessionId: `sess-dead-${i}`,
      profileId: `prof-${i}`,
      userId: `user-${i}`,
      clientId: `worker-node-${i}`,
      lockedAt: new Date(Date.now() - 3600 * 1000),
      heartbeatAt: new Date(Date.now() - 150 * 1000),
      expiresAt: new Date(Date.now() - 60 * 1000),
      profile: { name: `Profile ${i}` },
      user: { username: `user${i}` },
    }));

    vi.spyOn(prisma.sessionLock, 'findMany').mockResolvedValueOnce(fakeZombies as any);

    const anomaly = await AnomalyDetectorService.scanZombieSessions();
    expect(anomaly).not.toBeNull();
    expect(anomaly?.severity).toBe(AnomalySeverity.CRITICAL);
    expect(anomaly?.details.count).toBe(6);
  });

  it('3. Phát hiện Tỷ lệ Proxy Chết Đột Biến (PROXY_SPIKE)', async () => {
    // 10 proxy, 3 proxy chết (30% chết -> WARNING)
    vi.spyOn(prisma.proxy, 'count')
      .mockResolvedValueOnce(10) // total
      .mockResolvedValueOnce(3); // dead

    const anomaly = await AnomalyDetectorService.scanProxyPool();
    expect(anomaly).not.toBeNull();
    expect(anomaly?.type).toBe(AnomalyType.PROXY_SPIKE);
    expect(anomaly?.severity).toBe(AnomalySeverity.WARNING);
    expect(anomaly?.details.deadRatioPercent).toBe(30);
  });

  it('4. Báo động CRITICAL khi tỷ lệ Proxy chết vượt quá 35%', async () => {
    // 20 proxy, 10 proxy chết (50% chết -> CRITICAL)
    vi.spyOn(prisma.proxy, 'count')
      .mockResolvedValueOnce(20)
      .mockResolvedValueOnce(10);

    const anomaly = await AnomalyDetectorService.scanProxyPool();
    expect(anomaly).not.toBeNull();
    expect(anomaly?.severity).toBe(AnomalySeverity.CRITICAL);
  });

  it('5. Cảnh báo Nguy cơ Chạm Trần Rate Limit GoLogin Cloud (CLOUD_RATE_EXCEEDED)', async () => {
    vi.spyOn(prisma.gologinCloudRateLimit, 'findMany').mockResolvedValueOnce([
      {
        tokenHash: 'hash-abc',
        reservationCount: 27,
        lastOutcome: 'SUCCEEDED',
        windowStartedAt: new Date(),
        nextRequestAt: new Date(),
        pendingReservationId: null,
        pendingStartedAt: null,
        lastReservationId: null,
        lastCompletedAt: null,
        invalidatedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any,
    ]);

    const anomaly = await AnomalyDetectorService.scanCloudRateLimit();
    expect(anomaly).not.toBeNull();
    expect(anomaly?.type).toBe(AnomalyType.CLOUD_RATE_EXCEEDED);
    expect(anomaly?.details.maxReservation).toBe(27);
  });

  it('6. Báo động CRITICAL khi Token Master GoLogin bị Invalidated', async () => {
    vi.spyOn(prisma.gologinCloudRateLimit, 'findMany').mockResolvedValueOnce([
      {
        tokenHash: 'hash-xyz',
        reservationCount: 5,
        lastOutcome: 'TOKEN_INVALIDATED',
        windowStartedAt: new Date(),
        nextRequestAt: new Date(),
        pendingReservationId: null,
        pendingStartedAt: null,
        lastReservationId: null,
        lastCompletedAt: null,
        invalidatedAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any,
    ]);

    const anomaly = await AnomalyDetectorService.scanCloudRateLimit();
    expect(anomaly).not.toBeNull();
    expect(anomaly?.severity).toBe(AnomalySeverity.CRITICAL);
    expect(anomaly?.title).toContain('Token GoLogin Master bị lỗi');
  });

  it('7. Quét phát hiện Cookie DIE & Checkpoint tài khoản', async () => {
    vi.spyOn(prisma.profile, 'count')
      .mockResolvedValueOnce(3) // cookieStatus: 'DIE'
      .mockResolvedValueOnce(2) // kycStatus: 'CHECKPOINT'
      .mockResolvedValueOnce(1); // violationCount >= 3

    const anomaly = await AnomalyDetectorService.scanCookieAndAccountHealth();
    expect(anomaly).not.toBeNull();
    expect(anomaly?.type).toBe(AnomalyType.COOKIE_CHECKPOINT_SURGE);
    expect(anomaly?.details.dieCookieCount).toBe(3);
    expect(anomaly?.details.checkpointKycCount).toBe(2);
  });

  it('8. Thực thi hành động khắc phục nhanh 1-Click (1-Click Remediation)', async () => {
    vi.spyOn(SessionReaperService, 'reapExpiredSessions').mockResolvedValueOnce({
      reapedCount: 3,
      reapedSessionIds: ['sess-1', 'sess-2', 'sess-3'],
    });

    vi.spyOn(ProxyBenchmarkerService, 'benchmarkAllProxies').mockResolvedValueOnce({
      totalChecked: 15,
      healthyCount: 12,
      deadCount: 3,
    });

    // 1. reap-zombies
    const reapResult = await AnomalyDetectorService.executeRemedy('reap-zombies');
    expect(reapResult.success).toBe(true);
    expect(reapResult.message).toContain('3 khóa phiên chết');

    // 2. benchmark-proxies
    const benchResult = await AnomalyDetectorService.executeRemedy('benchmark-proxies');
    expect(benchResult.success).toBe(true);
    expect(benchResult.message).toContain('15 proxy');
    expect(benchResult.message).toContain('12 sống');

    // 3. invalid action
    const invalidResult = await AnomalyDetectorService.executeRemedy('unknown' as any);
    expect(invalidResult.success).toBe(false);
  });

  it('9. Đánh dấu giải quyết sự cố bất thường (Resolve Anomaly)', async () => {
    const fakeUpdated = {
      id: 'anom-1',
      type: AnomalyType.ZOMBIE_SESSION,
      severity: AnomalySeverity.WARNING,
      title: 'Test Anomaly',
      description: 'Desc',
      details: null,
      resolved: true,
      resolvedAt: new Date(),
      createdAt: new Date(),
    };

    vi.spyOn(prisma.serverAnomaly, 'update').mockResolvedValueOnce(fakeUpdated);

    const result = await AnomalyDetectorService.resolveAnomaly('anom-1');
    expect(result).not.toBeNull();
    expect(result?.resolved).toBe(true);
  });
});
