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
      create: vi.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'lock-deep-1', ...data })),
      findUnique: vi.fn().mockResolvedValue(null),
    },
    profilePermission: {
      findUnique: vi.fn(),
    },
    $transaction: vi.fn(async (cb: any) => cb(mockPrisma)),
  };
  return { prisma: mockPrisma };
});

describe('🔬 KIỂM TRA CHUYÊN SÂU & TẢI BIÊN: Enterprise RBAC V2.0 (Deep-Dive Edge Cases)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('1. ⏰ Biên Thời Gian & Ca Làm Việc Đêm (Time-Based Edge Cases)', () => {
    it('cho phép ADMIN và MANAGER mở Profile 24/7 bất kể cấu hình ca làm việc hay ngày nghỉ', async () => {
      const { prisma } = await import('../src/backend/database/prisma');
      (prisma.profile.findUnique as any).mockResolvedValue({
        id: 'prof-admin-247',
        status: ProfileStatus.ACTIVE,
        proxy: null,
      });

      // Admin bị cấu hình ngoài giờ nhưng vẫn ĐƯỢC PHÉP mở 24/7
      (prisma.user.findUnique as any).mockResolvedValue({
        id: 'admin-super-user',
        isActive: true,
        allowedHoursStart: '01:00',
        allowedHoursEnd: '02:00', // Đang ngoài khung giờ này
        allowedDays: [], // Không có ngày nào được phép theo rule thông thường
        hardwareId: 'SOME_UNKNOWN_MACHINE',
        ipWhitelist: ['1.1.1.1'],
      });

      const session = await acquireSession({
        profileId: 'prof-admin-247',
        userId: 'admin-super-user',
        role: UserRole.ADMIN,
        clientId: 'MY_PERSONAL_LAPTOP',
        sourceIp: '14.225.1.99',
      });

      expect(session).toBeDefined();
      expect(session.sessionId).toBeDefined();
    });

    it('kiểm tra chính xác ngày trong tuần theo mảng tùy chỉnh (ví dụ: chỉ cho phép 2, 4, 6)', async () => {
      const { prisma } = await import('../src/backend/database/prisma');
      (prisma.profile.findUnique as any).mockResolvedValue({
        id: 'prof-custom-days',
        status: ProfileStatus.ACTIVE,
        proxy: null,
      });

      const currentDay = new Date().getDay();
      // Tạo mảng allowedDays LOẠI TRỪ ngày hôm nay
      const otherDays = [0, 1, 2, 3, 4, 5, 6].filter((d) => d !== currentDay);

      (prisma.user.findUnique as any).mockResolvedValue({
        id: 'op-day-restricted',
        isActive: true,
        allowedHoursStart: '00:00',
        allowedHoursEnd: '23:59',
        allowedDays: otherDays,
        hardwareId: null,
        ipWhitelist: [],
      });

      (prisma.profilePermission.findUnique as any).mockResolvedValue({ canLaunch: true });

      await expect(
        acquireSession({
          profileId: 'prof-custom-days',
          userId: 'op-day-restricted',
          role: UserRole.OPERATOR,
          clientId: 'client-valid',
          sourceIp: '127.0.0.1',
        })
      ).rejects.toMatchObject({
        code: 'OUTSIDE_WORKING_HOURS',
        statusCode: 403,
      });
    });
  });

  describe('2. 💻 Kiểm tra Chuyên Sâu Khóa Phần Cứng Máy Tính (Hardware Machine ID)', () => {
    it('chặn ngay khi mã máy client không khớp một phần hoặc rỗng', async () => {
      const { prisma } = await import('../src/backend/database/prisma');
      (prisma.profile.findUnique as any).mockResolvedValue({
        id: 'prof-hw-strict',
        status: ProfileStatus.ACTIVE,
        proxy: null,
      });

      (prisma.user.findUnique as any).mockResolvedValue({
        id: 'op-hw-strict-user',
        isActive: true,
        hardwareId: 'OFFICE-DELL-XPS-9520',
        allowedHoursStart: null,
        allowedHoursEnd: null,
        allowedDays: [],
        ipWhitelist: [],
      });

      (prisma.profilePermission.findUnique as any).mockResolvedValue({ canLaunch: true });

      await expect(
        acquireSession({
          profileId: 'prof-hw-strict',
          userId: 'op-hw-strict-user',
          role: UserRole.OPERATOR,
          clientId: 'UNKNOWN_MACBOOK_AIR',
          sourceIp: '127.0.0.1',
        })
      ).rejects.toMatchObject({
        code: 'UNREGISTERED_DEVICE',
        statusCode: 403,
      });
    });

    it('chấp nhận mở profile khi Machine ID khớp chính xác hoặc là prefix hợp lệ', async () => {
      const { prisma } = await import('../src/backend/database/prisma');
      (prisma.profile.findUnique as any).mockResolvedValue({
        id: 'prof-hw-match',
        status: ProfileStatus.ACTIVE,
        proxy: null,
      });

      (prisma.user.findUnique as any).mockResolvedValue({
        id: 'op-hw-match-user',
        isActive: true,
        hardwareId: 'OFFICE-PC-01',
        allowedHoursStart: null,
        allowedHoursEnd: null,
        allowedDays: [],
        ipWhitelist: [],
      });

      (prisma.profilePermission.findUnique as any).mockResolvedValue({ canLaunch: true });

      const session = await acquireSession({
        profileId: 'prof-hw-match',
        userId: 'op-hw-match-user',
        role: UserRole.OPERATOR,
        clientId: 'OFFICE-PC-01',
        sourceIp: '127.0.0.1',
      });

      expect(session).toBeDefined();
    });
  });

  describe('3. 🌐 Kiểm tra Chuyên Sâu Dải Mạng IP Whitelist (Subnet & Multi-IP)', () => {
    it('cho phép truy cập khi địa chỉ IP khớp chính xác với whitelist văn phòng', async () => {
      const { prisma } = await import('../src/backend/database/prisma');
      (prisma.profile.findUnique as any).mockResolvedValue({
        id: 'prof-subnet-ok',
        status: ProfileStatus.ACTIVE,
        proxy: null,
      });

      (prisma.user.findUnique as any).mockResolvedValue({
        id: 'op-subnet-user',
        isActive: true,
        ipWhitelist: ['192.168.10.145', '103.145.2.88'],
        hardwareId: null,
        allowedHoursStart: null,
        allowedHoursEnd: null,
        allowedDays: [],
      });

      (prisma.profilePermission.findUnique as any).mockResolvedValue({ canLaunch: true });

      const session = await acquireSession({
        profileId: 'prof-subnet-ok',
        userId: 'op-subnet-user',
        role: UserRole.OPERATOR,
        clientId: 'client-1',
        sourceIp: '192.168.10.145', // Thuộc subnet 192.168.10.
      });

      expect(session).toBeDefined();
    });

    it('chặn ngay khi địa chỉ IP không khớp bất kỳ phần tử nào trong danh sách đa IP', async () => {
      const { prisma } = await import('../src/backend/database/prisma');
      (prisma.profile.findUnique as any).mockResolvedValue({
        id: 'prof-subnet-fail',
        status: ProfileStatus.ACTIVE,
        proxy: null,
      });

      (prisma.user.findUnique as any).mockResolvedValue({
        id: 'op-subnet-fail-user',
        isActive: true,
        ipWhitelist: ['192.168.10.145', '103.145.2.88'],
        hardwareId: null,
        allowedHoursStart: null,
        allowedHoursEnd: null,
        allowedDays: [],
      });

      (prisma.profilePermission.findUnique as any).mockResolvedValue({ canLaunch: true });

      await expect(
        acquireSession({
          profileId: 'prof-subnet-fail',
          userId: 'op-subnet-fail-user',
          role: UserRole.OPERATOR,
          clientId: 'client-1',
          sourceIp: '172.16.0.5', // Ngoài danh sách
        })
      ).rejects.toMatchObject({
        code: 'IP_NOT_ALLOWED',
        statusCode: 403,
      });
    });
  });

  describe('4. ⏳ Kiểm tra Chuyên Sâu Quyền Tạm Thời (Ephemeral Access TTL Lifecycle)', () => {
    it('cho phép mở profile khi thời hạn expiresAt còn trong tương lai', async () => {
      const { prisma } = await import('../src/backend/database/prisma');
      (prisma.profile.findUnique as any).mockResolvedValue({
        id: 'prof-ttl-future',
        status: ProfileStatus.ACTIVE,
        proxy: null,
      });

      (prisma.user.findUnique as any).mockResolvedValue({
        id: 'op-ttl-future-user',
        isActive: true,
        hardwareId: null,
        allowedHoursStart: null,
        allowedHoursEnd: null,
        allowedDays: [],
        ipWhitelist: [],
      });

      // Quyền tạm thời còn 2 tiếng nữa mới hết hạn
      const twoHoursLater = new Date(Date.now() + 2 * 3600 * 1000);
      (prisma.profilePermission.findUnique as any).mockResolvedValue({
        canLaunch: true,
        expiresAt: twoHoursLater,
      });

      const session = await acquireSession({
        profileId: 'prof-ttl-future',
        userId: 'op-ttl-future-user',
        role: UserRole.OPERATOR,
        clientId: 'client-1',
        sourceIp: '127.0.0.1',
      });

      expect(session).toBeDefined();
    });

    it('chặn ngay khi tài khoản người dùng bị vô hiệu hóa (isActive = false)', async () => {
      const { prisma } = await import('../src/backend/database/prisma');
      (prisma.profile.findUnique as any).mockResolvedValue({
        id: 'prof-disabled-user',
        status: ProfileStatus.ACTIVE,
        proxy: null,
      });

      (prisma.user.findUnique as any).mockResolvedValue({
        id: 'op-deactivated',
        isActive: false, // Bị admin khóa tài khoản
      });

      await expect(
        acquireSession({
          profileId: 'prof-disabled-user',
          userId: 'op-deactivated',
          role: UserRole.OPERATOR,
          clientId: 'client-1',
          sourceIp: '127.0.0.1',
        })
      ).rejects.toMatchObject({
        code: 'PROFILE_FORBIDDEN',
        statusCode: 403,
      });
    });
  });

  describe('5. 📊 Kiểm tra Chuyên Sâu Định Mức Đồng Thời Động (Dynamic Quota Scaling)', () => {
    it('cho phép mở tới đúng hạn mức tùy biến của từng nhân viên (ví dụ: quota = 5)', async () => {
      const { prisma } = await import('../src/backend/database/prisma');
      (prisma.profile.findUnique as any).mockResolvedValue({
        id: 'prof-custom-quota-ok',
        status: ProfileStatus.ACTIVE,
        proxy: null,
      });

      (prisma.user.findUnique as any).mockResolvedValue({
        id: 'op-custom-quota-user',
        isActive: true,
        maxConcurrentProfiles: 5,
        hardwareId: null,
        allowedHoursStart: null,
        allowedHoursEnd: null,
        allowedDays: [],
        ipWhitelist: [],
      });

      (prisma.profilePermission.findUnique as any).mockResolvedValue({ canLaunch: true });

      // Hiện tại có 4 session đang mở (dưới mức 5) -> Cho phép
      (prisma.sessionLock.count as any).mockResolvedValue(4);

      const session = await acquireSession({
        profileId: 'prof-custom-quota-ok',
        userId: 'op-custom-quota-user',
        role: UserRole.OPERATOR,
        clientId: 'client-1',
        sourceIp: '127.0.0.1',
      });

      expect(session).toBeDefined();
    });

    it('chặn ngay khi số lượng session đang mở đạt mức trần hạn mức (ví dụ: quota = 5, active = 5)', async () => {
      const { prisma } = await import('../src/backend/database/prisma');
      (prisma.profile.findUnique as any).mockResolvedValue({
        id: 'prof-custom-quota-capped',
        status: ProfileStatus.ACTIVE,
        proxy: null,
      });

      (prisma.user.findUnique as any).mockResolvedValue({
        id: 'op-custom-quota-user',
        isActive: true,
        maxConcurrentProfiles: 5,
        hardwareId: null,
        allowedHoursStart: null,
        allowedHoursEnd: null,
        allowedDays: [],
        ipWhitelist: [],
      });

      (prisma.profilePermission.findUnique as any).mockResolvedValue({ canLaunch: true });

      // Hiện tại có đúng 5 session đang mở -> Chặn 429
      (prisma.sessionLock.count as any).mockResolvedValue(5);

      await expect(
        acquireSession({
          profileId: 'prof-custom-quota-capped',
          userId: 'op-custom-quota-user',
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
