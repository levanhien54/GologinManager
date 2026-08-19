import { describe, it, expect, vi, beforeEach } from 'vitest';
import { UserRole, ProfileStatus } from '@prisma/client';
import { acquireSession } from '../src/backend/services/session-lock.service';

vi.mock('../src/backend/database/prisma', () => {
  const mockPrisma: any = {
    profile: {
      findUnique: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      count: vi.fn(),
    },
    user: {
      findUnique: vi.fn(),
    },
    auditLog: {
      create: vi.fn().mockResolvedValue({}),
    },
    sessionLock: {
      count: vi.fn().mockResolvedValue(0),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      create: vi.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'lock-1', ...data })),
      findUnique: vi.fn().mockResolvedValue(null),
    },
    profilePermission: {
      findUnique: vi.fn(),
    },
    $transaction: vi.fn(async (cb: any) => cb(mockPrisma)),
  };
  return { prisma: mockPrisma };
});

describe('🛡️ Enterprise RBAC Security V2.0 (Working Hours, Device ID, IP Whitelist, TTL, Quotas)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('1. Kiểm soát Khung Giờ Làm Việc (Time-Based Access Control)', () => {
    it('chặn nhân viên mở Profile khi ngoài khung giờ làm việc được chỉ định', async () => {
      const { prisma } = await import('../src/backend/database/prisma');
      (prisma.profile.findUnique as any).mockResolvedValue({
        id: 'prof-time-1',
        status: ProfileStatus.ACTIVE,
        proxy: null,
      });

      // User cấu hình ca làm việc 08:00 - 10:00 (Ví dụ ngoài giờ)
      (prisma.user.findUnique as any).mockResolvedValue({
        id: 'op-time-user',
        isActive: true,
        allowedHoursStart: '01:00',
        allowedHoursEnd: '02:00', // Đã qua khung giờ này
        allowedDays: [1, 2, 3, 4, 5, 6],
        maxConcurrentProfiles: 10,
        hardwareId: null,
        ipWhitelist: [],
      });

      (prisma.profilePermission.findUnique as any).mockResolvedValue({ canLaunch: true });

      await expect(
        acquireSession({
          profileId: 'prof-time-1',
          userId: 'op-time-user',
          role: UserRole.OPERATOR,
          clientId: 'client-1',
          sourceIp: '127.0.0.1',
        })
      ).rejects.toMatchObject({
        code: 'OUTSIDE_WORKING_HOURS',
        statusCode: 403,
      });
    });

    it('cho phép mở Profile khi nằm đúng trong khung giờ làm việc', async () => {
      const { prisma } = await import('../src/backend/database/prisma');
      (prisma.profile.findUnique as any).mockResolvedValue({
        id: 'prof-time-valid',
        status: ProfileStatus.ACTIVE,
        proxy: null,
      });

      // User cấu hình ca làm việc 00:00 - 23:59 (Bao trọn 24h)
      (prisma.user.findUnique as any).mockResolvedValue({
        id: 'op-time-valid-user',
        isActive: true,
        allowedHoursStart: '00:00',
        allowedHoursEnd: '23:59',
        allowedDays: [0, 1, 2, 3, 4, 5, 6],
        maxConcurrentProfiles: 10,
        hardwareId: null,
        ipWhitelist: [],
      });

      (prisma.profilePermission.findUnique as any).mockResolvedValue({ canLaunch: true });

      const session = await acquireSession({
        profileId: 'prof-time-valid',
        userId: 'op-time-valid-user',
        role: UserRole.OPERATOR,
        clientId: 'client-1',
        sourceIp: '127.0.0.1',
      });

      expect(session).toBeDefined();
      expect(session.sessionId).toBeDefined();
    });
  });

  describe('2. Khóa Phần Cứng Máy Tính (Machine Hardware ID Binding)', () => {
    it('chặn nhân viên đăng nhập trên máy tính lạ không khớp Hardware ID', async () => {
      const { prisma } = await import('../src/backend/database/prisma');
      (prisma.profile.findUnique as any).mockResolvedValue({
        id: 'prof-hw-1',
        status: ProfileStatus.ACTIVE,
        proxy: null,
      });

      (prisma.user.findUnique as any).mockResolvedValue({
        id: 'op-hw-user',
        isActive: true,
        hardwareId: 'OFFICE_PC_DESKTOP_9999',
        allowedHoursStart: null,
        allowedHoursEnd: null,
        allowedDays: [],
        ipWhitelist: [],
      });

      (prisma.profilePermission.findUnique as any).mockResolvedValue({ canLaunch: true });

      // Cố tình gửi clientId từ máy ở nhà 'HOME_LAPTOP_1234'
      await expect(
        acquireSession({
          profileId: 'prof-hw-1',
          userId: 'op-hw-user',
          role: UserRole.OPERATOR,
          clientId: 'HOME_LAPTOP_1234',
          sourceIp: '127.0.0.1',
        })
      ).rejects.toMatchObject({
        code: 'UNREGISTERED_DEVICE',
        statusCode: 403,
      });
    });

    it('cho phép mở Profile khi Machine ID khớp với máy công ty', async () => {
      const { prisma } = await import('../src/backend/database/prisma');
      (prisma.profile.findUnique as any).mockResolvedValue({
        id: 'prof-hw-ok',
        status: ProfileStatus.ACTIVE,
        proxy: null,
      });

      (prisma.user.findUnique as any).mockResolvedValue({
        id: 'op-hw-ok-user',
        isActive: true,
        hardwareId: 'OFFICE_PC_DESKTOP_9999',
        allowedHoursStart: null,
        allowedHoursEnd: null,
        allowedDays: [],
        ipWhitelist: [],
      });

      (prisma.profilePermission.findUnique as any).mockResolvedValue({ canLaunch: true });

      const session = await acquireSession({
        profileId: 'prof-hw-ok',
        userId: 'op-hw-ok-user',
        role: UserRole.OPERATOR,
        clientId: 'OFFICE_PC_DESKTOP_9999',
        sourceIp: '127.0.0.1',
      });

      expect(session).toBeDefined();
    });
  });

  describe('3. Giới hạn Dải IP Văn Phòng (IP Whitelist)', () => {
    it('chặn nhân viên mở Profile từ IP lạ ngoài văn phòng', async () => {
      const { prisma } = await import('../src/backend/database/prisma');
      (prisma.profile.findUnique as any).mockResolvedValue({
        id: 'prof-ip-1',
        status: ProfileStatus.ACTIVE,
        proxy: null,
      });

      (prisma.user.findUnique as any).mockResolvedValue({
        id: 'op-ip-user',
        isActive: true,
        ipWhitelist: ['103.145.2.88', '192.168.1.'],
        hardwareId: null,
        allowedHoursStart: null,
        allowedHoursEnd: null,
        allowedDays: [],
      });

      (prisma.profilePermission.findUnique as any).mockResolvedValue({ canLaunch: true });

      // Request từ IP nhà riêng 14.225.20.10
      await expect(
        acquireSession({
          profileId: 'prof-ip-1',
          userId: 'op-ip-user',
          role: UserRole.OPERATOR,
          clientId: 'client-1',
          sourceIp: '14.225.20.10',
        })
      ).rejects.toMatchObject({
        code: 'IP_NOT_ALLOWED',
        statusCode: 403,
      });
    });
  });

  describe('4. Cấp Quyền Tạm Thời Tự Động Hết Hạn (Temporary Permission TTL)', () => {
    it('chặn quyền truy cập khi thời hạn cấp phép tạm thời expiresAt đã trôi qua', async () => {
      const { prisma } = await import('../src/backend/database/prisma');
      (prisma.profile.findUnique as any).mockResolvedValue({
        id: 'prof-ttl-expired',
        status: ProfileStatus.ACTIVE,
        proxy: null,
      });

      (prisma.user.findUnique as any).mockResolvedValue({
        id: 'op-ttl-user',
        isActive: true,
        hardwareId: null,
        allowedHoursStart: null,
        allowedHoursEnd: null,
        allowedDays: [],
        ipWhitelist: [],
      });

      // Quyền tạm thời đã hết hạn 10 phút trước
      const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000);
      (prisma.profilePermission.findUnique as any).mockResolvedValue({
        canLaunch: true,
        expiresAt: tenMinutesAgo,
      });

      await expect(
        acquireSession({
          profileId: 'prof-ttl-expired',
          userId: 'op-ttl-user',
          role: UserRole.OPERATOR,
          clientId: 'client-1',
          sourceIp: '127.0.0.1',
        })
      ).rejects.toMatchObject({
        code: 'PERMISSION_EXPIRED',
        statusCode: 403,
      });
    });
  });

  describe('5. Hạn Mức Mở Đồng Thời (Concurrent Profile Quota)', () => {
    it('chặn khi nhân viên mở vượt quá số lượng maxConcurrentProfiles được cấp', async () => {
      const { prisma } = await import('../src/backend/database/prisma');
      (prisma.profile.findUnique as any).mockResolvedValue({
        id: 'prof-quota-test',
        status: ProfileStatus.ACTIVE,
        proxy: null,
      });

      // User có hạn mức 3 profile
      (prisma.user.findUnique as any).mockResolvedValue({
        id: 'op-quota-user',
        isActive: true,
        maxConcurrentProfiles: 3,
        hardwareId: null,
        allowedHoursStart: null,
        allowedHoursEnd: null,
        allowedDays: [],
        ipWhitelist: [],
      });

      (prisma.profilePermission.findUnique as any).mockResolvedValue({ canLaunch: true });

      // Giả lập hiện tại đang có đúng 3 profile đang mở
      (prisma.sessionLock.count as any).mockResolvedValue(3);

      await expect(
        acquireSession({
          profileId: 'prof-quota-test',
          userId: 'op-quota-user',
          role: UserRole.OPERATOR,
          clientId: 'client-1',
          sourceIp: '127.0.0.1',
        })
      ).rejects.toMatchObject({
        code: 'CONCURRENT_LAUNCH_QUOTA_EXCEEDED',
        statusCode: 429,
      });
    });
  });
});
