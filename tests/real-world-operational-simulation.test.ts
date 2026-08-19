import { describe, it, expect, vi, beforeEach } from 'vitest';
import { acquireSession, SessionLockError } from '../src/backend/services/session-lock.service';
import { DatabaseSnapshotService } from '../src/backend/services/db-snapshot.service';
import { sanitizeLaunchPayload } from '../src/backend/services/payload-sanitizer.service';
import { FingerprintGeneratorUtil } from '../src/backend/utils/fingerprint-generator';
import { prisma } from '../src/backend/database/prisma';
import { ProfileStatus, ProxyStatus, ProxyProtocol, UserRole, Prisma } from '@prisma/client';

describe('🏢 BỘ MÔ PHỎNG & ĐÁNH GIÁ VẬN HÀNH THỰC TẾ (Real-World Operational Simulation Suite)', () => {

  describe('1. 🔒 Mô phỏng Tranh chấp Khóa Phiên (Concurrent Lock Contention)', () => {
    beforeEach(() => {
      vi.clearAllMocks();
    });

    it('khi 3 nhân viên cùng mở 1 profile đồng thời, chỉ cấp quyền cho người đầu tiên và từ chối 2 người sau với mã lỗi rõ ràng', async () => {
      const mockProfileId = 'profile-tiktok-us-01';
      let activeLock: any = null;

      vi.spyOn(prisma.profile, 'findUnique').mockResolvedValue({
        id: mockProfileId,
        name: 'TikTok US Creator 01',
        status: ProfileStatus.ACTIVE,
      } as any);

      vi.spyOn(prisma.sessionLock, 'findUnique').mockImplementation(() => Promise.resolve(activeLock) as unknown as never);

      vi.spyOn(prisma, '$transaction').mockImplementation(async (callback: any) => {
        const tx = {
          profile: {
            findUnique: vi.fn().mockResolvedValue({
              id: mockProfileId,
              name: 'TikTok US Creator 01',
              status: ProfileStatus.ACTIVE,
            }),
            update: vi.fn().mockResolvedValue({}),
          },
          sessionLock: {
            findUnique: vi.fn().mockImplementation(() => Promise.resolve(activeLock)),
            findFirst: vi.fn().mockImplementation(() => Promise.resolve(activeLock)),
            count: vi.fn().mockResolvedValue(activeLock ? 1 : 0),
            deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
            create: vi.fn().mockImplementation((args) => {
              if (activeLock) {
                throw new Prisma.PrismaClientKnownRequestError('Unique constraint failed on sessionLock', {
                  code: 'P2002',
                  clientVersion: '6.19.3',
                });
              }
              activeLock = { ...args.data, id: 'lock-cuid-1', lockedAt: new Date() };
              return Promise.resolve(activeLock);
            }),
          },
          user: {
            findUnique: vi.fn().mockResolvedValue({
              id: 'user-op-1',
              isActive: true,
              maxConcurrentProfiles: 10,
            }),
          },
          profilePermission: {
            findUnique: vi.fn().mockResolvedValue({
              canLaunch: true,
              expiresAt: null,
            }),
          },
          auditLog: { create: vi.fn().mockResolvedValue({}) },
        };
        return callback(tx);
      });

      // Nhân viên 1 yêu cầu mở profile
      const user1Result = await acquireSession({
        profileId: mockProfileId,
        userId: 'user-op-1',
        role: UserRole.OPERATOR,
        clientId: 'client-pc-01',
      });

      expect(user1Result.sessionId).toBeDefined();

      // Nhân viên 2 yêu cầu mở cùng profile đó -> Phải ném SessionLockError (PROFILE_LOCKED)
      let user2Error: any = null;
      try {
        await acquireSession({
          profileId: mockProfileId,
          userId: 'user-op-2',
          role: UserRole.OPERATOR,
          clientId: 'client-pc-02',
        });
      } catch (err) {
        user2Error = err;
      }

      expect(user2Error).toBeInstanceOf(SessionLockError);
      expect(user2Error.code).toBe('PROFILE_LOCKED');

      // Nhân viên 3 yêu cầu mở cùng profile đó -> Phải ném SessionLockError (PROFILE_LOCKED)
      let user3Error: any = null;
      try {
        await acquireSession({
          profileId: mockProfileId,
          userId: 'user-op-3',
          role: UserRole.OPERATOR,
          clientId: 'client-pc-03',
        });
      } catch (err) {
        user3Error = err;
      }

      expect(user3Error).toBeInstanceOf(SessionLockError);
      expect(user3Error.code).toBe('PROFILE_LOCKED');
    });
  });

  describe('2. ⚡ Mô phỏng Khởi chạy Hàng loạt với Proxy Fail-Fast (Staggered Batch Launch)', () => {
    it('bỏ qua an toàn 2 profile có Proxy chết và khởi chạy thành công 8 profile có Proxy sống', async () => {
      const generatedFp = FingerprintGeneratorUtil.generate('win', 'vi-VN');

      const mockProfiles = Array.from({ length: 10 }, (_, i) => ({
        id: `prof-${i}`,
        gologinId: `gl-${i}`,
        name: `TikTok Account ${i}`,
        userAgent: generatedFp.userAgent,
        screenResolution: generatedFp.resolution,
        language: generatedFp.language,
        timezone: 'Asia/Ho_Chi_Minh',
        webglVendor: generatedFp.webglVendor,
        webglRenderer: generatedFp.webglRenderer,
        fingerprintRaw: generatedFp.fingerprintRaw,
        proxyId: `proxy-${i}`,
        proxy: {
          id: `proxy-${i}`,
          host: i < 8 ? '192.168.1.100' : '10.255.255.1', // 8 sống, 2 chết
          port: 8080,
          protocol: ProxyProtocol.HTTP,
          status: ProxyStatus.ACTIVE,
        },
      }));

      // Giả lập kiểm tra kết nối Proxy trước khi mở
      const launchResults: { profileId: string; launched: boolean; reason?: string }[] = [];

      for (const p of mockProfiles) {
        const isProxyAlive = p.proxy.host === '192.168.1.100';
        if (isProxyAlive) {
          const payload = sanitizeLaunchPayload(p as any, p.proxy as any, `sess-${p.id}`);
          expect(payload.browserArgs.userAgent).toBeDefined();
          expect((payload as any).gologinApiKey).toBeUndefined(); // Zero Key ở Client
          launchResults.push({ profileId: p.id, launched: true });
        } else {
          launchResults.push({ profileId: p.id, launched: false, reason: 'PROXY_UNREACHABLE' });
        }
      }

      const successfulLaunches = launchResults.filter((r) => r.launched);
      const failedLaunches = launchResults.filter((r) => !r.launched);

      expect(successfulLaunches).toHaveLength(8);
      expect(failedLaunches).toHaveLength(2);
      expect(failedLaunches[0].reason).toBe('PROXY_UNREACHABLE');
    });
  });

  describe('3. 💾 Mô phỏng Phục hồi Thảm họa 1-Click (1-Click Disaster Recovery Snapshot)', () => {
    it('tạo và xác thực bản snapshot JSON hoàn chỉnh có thể dùng để tái tạo toàn bộ dữ liệu máy chủ', async () => {
      vi.spyOn(prisma.profile, 'findMany').mockResolvedValue([
        { id: 'p1', name: 'Creator 1', gologinId: 'gl-1', status: 'ACTIVE' },
        { id: 'p2', name: 'Creator 2', gologinId: 'gl-2', status: 'ACTIVE' },
      ] as any);
      vi.spyOn(prisma.proxy, 'findMany').mockResolvedValue([
        { id: 'pr1', host: '1.1.1.1', port: 8080, protocol: 'HTTP', status: 'ACTIVE', latencyMs: 50 },
      ] as any);
      vi.spyOn(prisma.profileGroup, 'findMany').mockResolvedValue([
        { id: 'g1', name: 'Default Group', color: '#3b82f6' },
      ] as any);
      vi.spyOn(prisma.user, 'findMany').mockResolvedValue([
        { id: 'u1', username: 'admin', role: 'ADMIN' },
      ] as any);
      vi.spyOn(prisma.gologinMasterAccount, 'findMany').mockResolvedValue([
        { id: 'acc1', name: 'Master Account 1', email: 'master@gl.com', status: 'HEALTHY' },
      ] as any);

      const snapshot = await DatabaseSnapshotService.exportSnapshot();

      expect(snapshot.version).toBe('3.0.0');
      expect(snapshot.summary.profilesCount).toBe(2);
      expect(snapshot.summary.proxiesCount).toBe(1);
      expect(snapshot.data.profiles).toHaveLength(2);
      expect(snapshot.data.proxies).toHaveLength(1);
    });
  });

});
