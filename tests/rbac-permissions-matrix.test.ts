import { describe, it, expect, vi, beforeEach } from 'vitest';
import { UserRole, ProfileStatus } from '@prisma/client';
import { acquireSession } from '../src/backend/services/session-lock.service';
import { TikTokProfileService, ProfileActionError } from '../src/backend/services/tiktok-profile.service';

vi.mock('../src/backend/database/prisma', () => {
  const mockPrisma: any = {
    profile: {
      findUnique: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      count: vi.fn(),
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

describe('🔐 Ma Trận Phân Quyền RBAC Toàn Diện (ADMIN, MANAGER, OPERATOR, VIEWER)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('1. Quyền Khởi Chạy Profile (Profile Launch Authority)', () => {
    it('ADMIN & MANAGER: Có toàn quyền mở bất kỳ Profile nào (kể cả khi profile đang LOCKED/Frozen)', async () => {
      const { prisma } = await import('../src/backend/database/prisma');
      (prisma.profile.findUnique as any).mockResolvedValue({
        id: 'prof-test-1',
        status: ProfileStatus.LOCKED,
        proxy: null,
      });

      // Admin launch
      const adminSession = await acquireSession({
        profileId: 'prof-test-1',
        userId: 'admin-user',
        role: UserRole.ADMIN,
        clientId: 'admin-client',
        sourceIp: '127.0.0.1',
      });
      expect(adminSession).toBeDefined();
      expect(adminSession.sessionId).toBeDefined();

      // Manager launch
      const managerSession = await acquireSession({
        profileId: 'prof-test-1',
        userId: 'manager-user',
        role: UserRole.MANAGER,
        clientId: 'manager-client',
        sourceIp: '127.0.0.1',
      });
      expect(managerSession).toBeDefined();
      expect(managerSession.sessionId).toBeDefined();
    });

    it('OPERATOR: Chỉ được mở profile ACTIVE được giao quyền, BỊ CHẶN 100% khi profile bị Đóng Băng (LOCKED)', async () => {
      const { prisma } = await import('../src/backend/database/prisma');

      // 1. Khi Profile ACTIVE và có quyền -> Mở thành công
      (prisma.profile.findUnique as any).mockResolvedValue({
        id: 'prof-active-1',
        status: ProfileStatus.ACTIVE,
        proxy: null,
      });
      (prisma.profilePermission.findUnique as any).mockResolvedValue({ canLaunch: true });

      const opSession = await acquireSession({
        profileId: 'prof-active-1',
        userId: 'operator-user',
        role: UserRole.OPERATOR,
        clientId: 'op-client',
        sourceIp: '127.0.0.1',
      });
      expect(opSession).toBeDefined();

      // 2. Khi Profile bị Admin ĐÓNG BĂNG (LOCKED) -> BỊ CHẶN 403 PROFILE_FROZEN
      (prisma.profile.findUnique as any).mockResolvedValue({
        id: 'prof-frozen-1',
        status: ProfileStatus.LOCKED,
        proxy: null,
      });

      await expect(
        acquireSession({
          profileId: 'prof-frozen-1',
          userId: 'operator-user',
          role: UserRole.OPERATOR,
          clientId: 'op-client',
          sourceIp: '127.0.0.1',
        })
      ).rejects.toMatchObject({
        code: 'PROFILE_FROZEN',
        statusCode: 403,
      });

      // 3. Khi Profile không được cấp quyền phân bổ -> BỊ CHẶN 403 PROFILE_FORBIDDEN
      (prisma.profile.findUnique as any).mockResolvedValue({
        id: 'prof-unassigned',
        status: ProfileStatus.ACTIVE,
        proxy: null,
      });
      (prisma.profilePermission.findUnique as any).mockResolvedValue(null);

      await expect(
        acquireSession({
          profileId: 'prof-unassigned',
          userId: 'operator-user',
          role: UserRole.OPERATOR,
          clientId: 'op-client',
          sourceIp: '127.0.0.1',
        })
      ).rejects.toMatchObject({
        code: 'PROFILE_FORBIDDEN',
        statusCode: 403,
      });
    });

    it('VIEWER: BỊ CHẶN 100% không thể mở bất kỳ profile nào', async () => {
      const { prisma } = await import('../src/backend/database/prisma');
      (prisma.profile.findUnique as any).mockResolvedValue({
        id: 'prof-any',
        status: ProfileStatus.ACTIVE,
        proxy: null,
      });

      await expect(
        acquireSession({
          profileId: 'prof-any',
          userId: 'viewer-user',
          role: UserRole.VIEWER,
          clientId: 'viewer-client',
          sourceIp: '127.0.0.1',
        })
      ).rejects.toMatchObject({
        code: 'PROFILE_FORBIDDEN',
        statusCode: 403,
      });
    });
  });

  describe('2. Quyền Quản Trị Vân Tay & Đóng Băng (Admin & Manager Exclusive Tools)', () => {
    it('ADMIN & MANAGER: Được phép Re-Fingerprint và Đóng Băng/Mở Khóa', async () => {
      const { prisma } = await import('../src/backend/database/prisma');
      (prisma.profile.findUnique as any).mockResolvedValue({
        id: 'prof-admin-action',
        sessionLock: null,
      });
      (prisma.profile.update as any).mockResolvedValue({
        id: 'prof-admin-action',
        status: 'LOCKED',
      });

      // Freeze profile
      const freezeRes = await TikTokProfileService.freezeProfile('prof-admin-action', 'admin-1');
      expect(freezeRes.success).toBe(true);
      expect(freezeRes.status).toBe('LOCKED');

      // Unfreeze profile
      (prisma.profile.update as any).mockResolvedValue({
        id: 'prof-admin-action',
        status: 'ACTIVE',
      });
      const unfreezeRes = await TikTokProfileService.unfreezeProfile('prof-admin-action', 'manager-1');
      expect(unfreezeRes.success).toBe(true);
      expect(unfreezeRes.status).toBe('ACTIVE');
    });

    it('Không cho phép Re-Fingerprint khi profile đang có người mở (Session Locked)', async () => {
      const { prisma } = await import('../src/backend/database/prisma');
      // Giả lập profile đang có người chạy (có sessionLock)
      (prisma.profile.findUnique as any).mockResolvedValue({
        id: 'prof-in-use',
        sessionLock: { id: 'lock-active', expiresAt: new Date(Date.now() + 60000) },
      });

      await expect(
        TikTokProfileService.reFingerprint('prof-in-use', 'admin-1', 'win')
      ).rejects.toThrow(ProfileActionError);
    });
  });
});
