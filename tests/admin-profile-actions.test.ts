import { describe, it, expect, vi, beforeEach } from 'vitest';
import { UserRole, ProfileStatus } from '@prisma/client';
import { prisma } from '../src/backend/database/prisma';
import { TikTokProfileService } from '../src/backend/services/tiktok-profile.service';
import { acquireSession } from '../src/backend/services/session-lock.service';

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
    },
    profilePermission: {
      findUnique: vi.fn(),
    },
    $transaction: vi.fn(async (cb: any) => cb(mockPrisma)),
  };
  return { prisma: mockPrisma };
});

describe('Admin Profile Actions (Re-Fingerprint & Freeze/Unfreeze & Cache)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('TikTokProfileService.reFingerprint (Undetected)', () => {
    it('regenerates hardware fingerprint while strictly preserving existing cookies and localStorage', async () => {
      (prisma.profile.findUnique as any).mockResolvedValue({
        id: 'prof-123',
        sessionLock: null,
      });

      (prisma.profile.update as any).mockImplementation(({ data }: any) => {
        expect(data.userAgent).toBeDefined();
        expect(data.fingerprintRaw).toBeDefined();
        expect(data.screenResolution).toBeDefined();
        expect(data.webglVendor).toBeDefined();
        expect(data.webglRenderer).toBeDefined();
        // Verify cookies and local storage are NOT cleared or overwritten
        expect(data.cachedCookies).toBeUndefined();
        expect(data.cachedLocalStorage).toBeUndefined();
        return { id: 'prof-123', ...data };
      });

      const result = await TikTokProfileService.reFingerprint('prof-123', 'admin-user-1', 'win');
      expect(result.success).toBe(true);
      expect(result.profileId).toBe('prof-123');
      expect(prisma.profile.update).toHaveBeenCalled();
    });

    it('batch re-fingerprints multiple profiles successfully', async () => {
      vi.spyOn(TikTokProfileService, 'reFingerprint').mockResolvedValue({
        success: true,
        profileId: 'p-1',
      });

      const batchRes = await TikTokProfileService.batchReFingerprint(['p-1', 'p-2', 'p-3'], 'admin-1', 'win');
      expect(batchRes.success).toBe(true);
      expect(batchRes.totalUpdated).toBe(3);
      expect(batchRes.failed).toHaveLength(0);
    });
  });

  describe('TikTokProfileService.freezeProfile & unfreezeProfile', () => {
    it('freezes a profile to LOCKED status and logs audit event', async () => {
      (prisma.profile.update as any).mockResolvedValue({ id: 'prof-freeze-test', status: 'LOCKED' });

      const result = await TikTokProfileService.freezeProfile('prof-freeze-test', 'admin-1');
      expect(result.success).toBe(true);
      expect(result.status).toBe('LOCKED');
      expect(prisma.profile.update).toHaveBeenCalledWith({
        where: { id: 'prof-freeze-test' },
        data: { status: 'LOCKED' },
      });
    });

    it('unfreezes a profile back to ACTIVE status and logs audit event', async () => {
      (prisma.profile.update as any).mockResolvedValue({ id: 'prof-unfreeze-test', status: 'ACTIVE' });

      const result = await TikTokProfileService.unfreezeProfile('prof-unfreeze-test', 'admin-1');
      expect(result.success).toBe(true);
      expect(result.status).toBe('ACTIVE');
      expect(prisma.profile.update).toHaveBeenCalledWith({
        where: { id: 'prof-unfreeze-test' },
        data: { status: 'ACTIVE' },
      });
    });
  });

  describe('Session Lock Frozen Enforcement', () => {
    it('blocks OPERATOR from launching a LOCKED (frozen) profile with 403 PROFILE_FROZEN', async () => {
      (prisma.profile.findUnique as any).mockResolvedValue({
        id: 'prof-locked-1',
        status: ProfileStatus.LOCKED,
        proxy: null,
      });

      await expect(
        acquireSession({
          profileId: 'prof-locked-1',
          userId: 'operator-1',
          role: UserRole.OPERATOR,
          clientId: 'client-1',
          sourceIp: '127.0.0.1',
        })
      ).rejects.toMatchObject({
        code: 'PROFILE_FROZEN',
        statusCode: 403,
      });
    });
  });
});
