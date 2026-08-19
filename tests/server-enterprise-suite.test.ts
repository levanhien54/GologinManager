import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SessionReaperService } from '../src/backend/services/session-reaper.service';
import { ProxyBenchmarkerService } from '../src/backend/services/proxy-benchmarker.service';
import { DatabaseSnapshotService } from '../src/backend/services/db-snapshot.service';
import * as proxyCronWorker from '../src/backend/jobs/proxy-cron.worker';
import { prisma } from '../src/backend/database/prisma';

describe('🏢 BỘ KIỂM THỬ MÁY CHỦ ENTERPRISE V3.0 (Server Enterprise Suite)', () => {

  describe('1. 🧹 Automated Session Reaper Daemon (Tự động thu hồi khóa phiên chết)', () => {
    beforeEach(() => {
      vi.clearAllMocks();
    });

    it('tự động phát hiện và thu hồi các SessionLock có heartbeat > 90s và ghi Audit Log', async () => {
      const mockExpiredLocks = [
        {
          id: 'lock-1',
          sessionId: 'sess-dead-1',
          profileId: 'prof-1',
          userId: 'user-1',
          clientId: 'client-1',
          heartbeatAt: new Date(Date.now() - 120000), // 120s trước
        },
      ];

      vi.spyOn(prisma.sessionLock, 'findMany').mockResolvedValue(mockExpiredLocks as any);
      vi.spyOn(prisma.automationTask, 'updateMany').mockResolvedValue({ count: 0 } as any);
      vi.spyOn(prisma, '$transaction').mockImplementation(async (callback: any) => {
        return callback({
          sessionLock: {
            findFirst: vi.fn().mockResolvedValue({ id: 'lock-1' }),
            deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
            findUnique: vi.fn().mockResolvedValue(null),
          },
          profile: {
            updateMany: vi.fn().mockResolvedValue({ count: 1 }),
          },
          auditLog: { create: vi.fn().mockResolvedValue({}) },
        });
      });

      const result = await SessionReaperService.reapExpiredSessions();

      expect(result.reapedCount).toBe(1);
      expect(result.reapedSessionIds).toContain('sess-dead-1');
    });

    it('không thu hồi nếu các phiên đều có heartbeat hợp lệ', async () => {
      vi.spyOn(prisma.sessionLock, 'findMany').mockResolvedValue([]);
      vi.spyOn(prisma.automationTask, 'updateMany').mockResolvedValue({ count: 0 } as any);

      const result = await SessionReaperService.reapExpiredSessions();

      expect(result.reapedCount).toBe(0);
      expect(result.reapedSessionIds).toEqual([]);
    });
  });

  describe('2. ⚡ Proxy Benchmarker Service (Kiểm thử độ trễ & tự động gắn cờ Proxy)', () => {
    it('đo độ trễ và cập nhật trạng thái ACTIVE / ERROR cho toàn bộ danh sách Proxy', async () => {
      const healthCheckSpy = vi.spyOn(proxyCronWorker, 'runProxyHealthCheck').mockResolvedValue({
        total: 2,
        activeCount: 1,
        deadCount: 1,
        failedCount: 0,
      });

      const result = await ProxyBenchmarkerService.benchmarkAllProxies();

      expect(result.totalChecked).toBe(2);
      expect(result.healthyCount).toBe(1);
      expect(result.deadCount).toBe(1);
      expect(healthCheckSpy).toHaveBeenCalledOnce();
    });
  });

  describe('3. 💾 Database Snapshot & Backup Service (Sao lưu toàn diện cấu hình)', () => {
    it('tạo bản snapshot JSON đầy đủ các bảng Profiles, Proxies, Groups, Users, Accounts', async () => {
      vi.spyOn(prisma.profile, 'findMany').mockResolvedValue([{ id: 'p1', name: 'Profile 1' }] as any);
      vi.spyOn(prisma.proxy, 'findMany').mockResolvedValue([{ id: 'pr1', host: '1.1.1.1' }] as any);
      vi.spyOn(prisma.profileGroup, 'findMany').mockResolvedValue([{ id: 'g1', name: 'Group 1' }] as any);
      vi.spyOn(prisma.user, 'findMany').mockResolvedValue([{ id: 'u1', username: 'admin' }] as any);
      vi.spyOn(prisma.gologinMasterAccount, 'findMany').mockResolvedValue([{ id: 'a1', name: 'Master 1' }] as any);

      const snapshot = await DatabaseSnapshotService.exportSnapshot();

      expect(snapshot).toBeDefined();
      expect(snapshot.version).toBe('3.0.0');
      expect(snapshot.summary.profilesCount).toBe(1);
      expect(snapshot.summary.proxiesCount).toBe(1);
      expect(snapshot.summary.groupsCount).toBe(1);
      expect(snapshot.summary.usersCount).toBe(1);
      expect(snapshot.summary.gologinAccountsCount).toBe(1);
      expect(snapshot.data.profiles).toHaveLength(1);
    });
  });

});
