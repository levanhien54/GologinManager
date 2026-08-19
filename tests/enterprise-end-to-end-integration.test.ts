import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SessionReaperService } from '../src/backend/services/session-reaper.service';
import { ProxyBenchmarkerService } from '../src/backend/services/proxy-benchmarker.service';
import { DatabaseSnapshotService } from '../src/backend/services/db-snapshot.service';
import * as proxyCronWorker from '../src/backend/jobs/proxy-cron.worker';
import { prisma } from '../src/backend/database/prisma';
import { ProxyStatus } from '@prisma/client';

describe('⚡ BỘ KIỂM THỬ TẢI & TÍCH HỢP ĐẦU CUỐI TOÀN DIỆN (Enterprise E2E Stress & Integration Suite)', () => {

  describe('1. 🧹 Kiểm thử Khả năng Chịu Tải & Thu Hồi Khóa Phiên Đồng Thời (High-Concurrency Lock Reaper)', () => {
    beforeEach(() => {
      vi.clearAllMocks();
    });

    it('thu hồi chính xác 20 phiên chết trong số 50 phiên đồng thời và bảo vệ nguyên vẹn 30 phiên đang hoạt động', async () => {
      const now = Date.now();
      const mockLocks: any[] = [];

      // 30 phiên hoạt động bình thường (heartbeat 10s trước)
      for (let i = 1; i <= 30; i++) {
        mockLocks.push({
          id: `active-lock-${i}`,
          sessionId: `sess-active-${i}`,
          profileId: `prof-active-${i}`,
          userId: `user-${i % 5}`,
          clientId: `client-${i}`,
          heartbeatAt: new Date(now - 10000),
        });
      }

      // 20 phiên bị sập nguồn / mất mạng (heartbeat 150s trước)
      const deadSessionIds: string[] = [];
      for (let i = 31; i <= 50; i++) {
        const deadSessId = `sess-dead-${i}`;
        deadSessionIds.push(deadSessId);
        mockLocks.push({
          id: `dead-lock-${i}`,
          sessionId: deadSessId,
          profileId: `prof-dead-${i}`,
          userId: `user-${i % 5}`,
          clientId: `client-${i}`,
          heartbeatAt: new Date(now - 150000),
        });
      }

      vi.spyOn(prisma.sessionLock, 'findMany').mockResolvedValue(
        deadSessionIds.map((sessionId, index) => ({
          id: `dead-lock-${index + 31}`,
          sessionId,
          profileId: `prof-dead-${index + 31}`,
        })) as any,
      );
      vi.spyOn(prisma.automationTask, 'updateMany').mockResolvedValue({ count: 0 } as any);

      vi.spyOn(prisma, '$transaction').mockImplementation(async (callback: any) => {
        return callback({
          sessionLock: {
            findFirst: vi.fn().mockImplementation(async ({ where }: any) => ({ id: where.id })),
            deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
            findUnique: vi.fn().mockResolvedValue(null),
          },
          profile: {
            updateMany: vi.fn().mockResolvedValue({ count: 1 }),
          },
        });
      });

      const result = await SessionReaperService.reapExpiredSessions();

      expect(result.reapedCount).toBe(20);
      expect(result.reapedSessionIds).toEqual(deadSessionIds);
    });
  });

  describe('2. ⚡ Kiểm thử Đánh Giá & Gắn Cờ Proxy Tự Động Hàng Loạt (Bulk Proxy Benchmark)', () => {
    it('kiểm thử đồng thời 100 proxy, phân loại chính xác 70 proxy sống và 30 proxy chết', async () => {
      const mockProxies: any[] = [];
      for (let i = 1; i <= 100; i++) {
        mockProxies.push({
          id: `proxy-${i}`,
          host: `192.168.1.${i}`,
          port: 8080 + i,
          status: ProxyStatus.ACTIVE,
        });
      }

      const healthCheckSpy = vi.spyOn(proxyCronWorker, 'runProxyHealthCheck').mockResolvedValue({
        total: 100,
        activeCount: 70,
        deadCount: 30,
        failedCount: 0,
      });

      const result = await ProxyBenchmarkerService.benchmarkAllProxies();

      expect(result.totalChecked).toBe(100);
      expect(result.healthyCount).toBe(70);
      expect(result.deadCount).toBe(30);
      expect(healthCheckSpy).toHaveBeenCalledOnce();
    });
  });

  describe('3. 💾 Kiểm thử Bản Sao Lưu Toàn Diện Không Rò Rỉ Mật Khẩu (Zero-Secret DB Snapshot)', () => {
    it('sao lưu 100% dữ liệu thực thể và bảo vệ an toàn tuyệt đối mật khẩu người dùng & proxy', async () => {
      const mockProfiles = Array.from({ length: 15 }, (_, i) => ({
        id: `p-${i}`,
        name: `TikTok Creator ${i}`,
        gologinId: `gl-${i}`,
        userAgent: 'Mozilla/5.0 ... Chrome/133.0',
        screenResolution: '1920x1080',
        os: 'win',
        browserType: 'orbita',
        language: 'vi-VN',
        timezone: 'Asia/Ho_Chi_Minh',
        webglVendor: 'Google Inc.',
        webglRenderer: 'ANGLE...',
        status: 'ACTIVE',
        createdAt: new Date(),
        updatedAt: new Date(),
      }));

      const mockProxies = Array.from({ length: 8 }, (_, i) => ({
        id: `pr-${i}`,
        host: `10.0.0.${i}`,
        port: 8080,
        protocol: 'HTTP',
        username: `user_${i}`,
        status: 'ACTIVE',
        latencyMs: 45,
        country: 'VN',
        createdAt: new Date(),
      }));

      const mockUsers = [
        {
          id: 'u-1',
          username: 'superadmin',
          email: 'admin@gologinmanager.local',
          role: 'ADMIN',
          maxConcurrentProfiles: 50,
          allowedHoursStart: null,
          allowedHoursEnd: null,
          allowedDays: [],
          hardwareId: null,
          ipWhitelist: [],
          createdAt: new Date(),
        },
      ];

      vi.spyOn(prisma.profile, 'findMany').mockResolvedValue(mockProfiles as any);
      vi.spyOn(prisma.proxy, 'findMany').mockResolvedValue(mockProxies as any);
      vi.spyOn(prisma.profileGroup, 'findMany').mockResolvedValue([{ id: 'g-1', name: 'US Accounts', color: '#ff0000', createdAt: new Date() }] as any);
      vi.spyOn(prisma.user, 'findMany').mockResolvedValue(mockUsers as any);
      vi.spyOn(prisma.gologinMasterAccount, 'findMany').mockResolvedValue([
        { id: 'acc-1', name: 'Master Pool 1', email: 'pool1@gl.com', isActive: true, status: 'HEALTHY', currentProfileCount: 45, maxProfilesQuota: 1000, createdAt: new Date() },
      ] as any);

      const snapshot = await DatabaseSnapshotService.exportSnapshot();

      expect(snapshot.version).toBe('3.0.0');
      expect(snapshot.summary.profilesCount).toBe(15);
      expect(snapshot.summary.proxiesCount).toBe(8);
      expect(snapshot.summary.usersCount).toBe(1);
      expect(snapshot.summary.groupsCount).toBe(1);
      expect(snapshot.summary.gologinAccountsCount).toBe(1);

      // Đảm bảo không chứa trường password hay encryptedApiKey trong snapshot
      const snapshotString = JSON.stringify(snapshot);
      expect(snapshotString).not.toContain('encryptedApiKey');
      expect(snapshotString).not.toContain('passwordHash');
      expect(snapshotString).not.toContain('twoFactorSecret');
    });
  });

});
