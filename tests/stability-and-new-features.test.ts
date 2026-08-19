import { describe, it, expect, vi, beforeEach } from 'vitest';
import { UserRole, ProfileStatus } from '@prisma/client';
import { FingerprintGeneratorUtil } from '../src/backend/utils/fingerprint-generator';
import { TikTokProfileService } from '../src/backend/services/tiktok-profile.service';
import { acquireSession, SessionLockError } from '../src/backend/services/session-lock.service';
import { DiskCacheCleanerService } from '../src/desktop/main/services/disk-cache-cleaner.service';
import fs from 'fs';
import path from 'path';
import os from 'os';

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

describe('⚡ Hệ Thống Kiểm Thử Ổn Định & Tính Năng Mới (Stability & Stress Test)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('1. Kiểm thử Tính Toàn Vẹn & Đa Dạng Vân Tay (Re-Fingerprint Stability)', () => {
    it('sinh 25 vân tay ngẫu nhiên liên tiếp hợp lệ cấu trúc Chrome và đa dạng phần cứng', () => {
      const userAgents = new Set<string>();
      const webglRenderers = new Set<string>();
      const osList: Array<'win' | 'mac' | 'lin'> = ['win', 'mac', 'lin'];

      for (let i = 0; i < 25; i++) {
        const osChoice = osList[i % osList.length];
        const fp = FingerprintGeneratorUtil.generate(osChoice, 'vi-VN');

        expect(fp.userAgent).toContain('Mozilla/5.0');
        expect(fp.userAgent).toContain('Chrome');
        expect(fp.resolution).toMatch(/^\d+x\d+$/);
        expect(fp.webglVendor).toBeDefined();
        expect(fp.webglRenderer).toBeDefined();
        expect(fp.hardwareConcurrency).toBeGreaterThanOrEqual(2);
        expect(fp.deviceMemory).toBeGreaterThanOrEqual(0);

        userAgents.add(fp.userAgent);
        webglRenderers.add(fp.webglRenderer);
      }

      // Đảm bảo sinh ra nhiều User-Agent và WebGL Renderer khác nhau cho các OS
      expect(userAgents.size).toBeGreaterThan(1);
      expect(webglRenderers.size).toBeGreaterThan(1);
    });

    it('bảo toàn 100% Cookie và dữ liệu phiên khi Re-Fingerprint tải cao', async () => {
      const initialCookies = [
        { name: 'sessionid', value: 'tiktok_auth_secret_token_123', domain: '.tiktok.com', path: '/' },
        { name: 'tt_chain_token', value: 'chain_token_xyz', domain: '.tiktok.com', path: '/' },
      ];

      let savedData: any = null;
      const { prisma } = await import('../src/backend/database/prisma');
      (prisma.profile.findUnique as any).mockResolvedValue({
        id: 'prof-stability-1',
        sessionLock: null,
        cachedCookies: initialCookies,
      });

      (prisma.profile.update as any).mockImplementation(({ data }: any) => {
        savedData = data;
        return { id: 'prof-stability-1', ...data, cachedCookies: initialCookies };
      });

      const res = await TikTokProfileService.reFingerprint('prof-stability-1', 'admin-1', 'win');
      expect(res.success).toBe(true);

      // Xác minh tuyệt đối không ghi đè trường cachedCookies
      expect(savedData.cachedCookies).toBeUndefined();
      expect(savedData.cachedLocalStorage).toBeUndefined();
      expect(savedData.userAgent).toBeDefined();
    });
  });

  describe('2. Kiểm thử Chặn Nhân Viên Khi Profile Bị Đóng Băng (Lockout Concurrency)', () => {
    it('chặn đồng thời 50 yêu cầu mở profile từ nhân viên khi profile ở trạng thái LOCKED', async () => {
      const { prisma } = await import('../src/backend/database/prisma');
      (prisma.profile.findUnique as any).mockResolvedValue({
        id: 'prof-frozen-stress',
        status: ProfileStatus.LOCKED,
        proxy: null,
      });

      const concurrentAttempts = Array.from({ length: 50 }, (_, idx) =>
        acquireSession({
          profileId: 'prof-frozen-stress',
          userId: `operator-${idx}`,
          role: UserRole.OPERATOR,
          clientId: `client-${idx}`,
          sourceIp: '127.0.0.1',
        }).catch((err) => err)
      );

      const results = await Promise.all(concurrentAttempts);

      // Tất cả 50 request đều phải bị chặn 100% với lỗi PROFILE_FROZEN
      results.forEach((res) => {
        expect(res).toBeInstanceOf(SessionLockError);
        expect(res.code).toBe('PROFILE_FROZEN');
        expect(res.statusCode).toBe(403);
      });
    });

    it('cho phép mở lại ngay lập tức sau khi Admin mở khóa (Unfreeze)', async () => {
      const { prisma } = await import('../src/backend/database/prisma');
      // 1. Giả lập Admin bấm Unfreeze
      (prisma.profile.update as any).mockResolvedValue({
        id: 'prof-frozen-stress',
        status: ProfileStatus.ACTIVE,
      });
      const unfreezeRes = await TikTokProfileService.unfreezeProfile('prof-frozen-stress', 'admin-1');
      expect(unfreezeRes.status).toBe('ACTIVE');

      // 2. Operator gọi acquireSession thành công
      (prisma.profile.findUnique as any).mockResolvedValue({
        id: 'prof-frozen-stress',
        status: ProfileStatus.ACTIVE,
        proxy: null,
      });
      (prisma.profilePermission.findUnique as any).mockResolvedValue({ canLaunch: true });

      const acquireResult = await acquireSession({
        profileId: 'prof-frozen-stress',
        userId: 'operator-1',
        role: UserRole.OPERATOR,
        clientId: 'client-1',
        sourceIp: '127.0.0.1',
      });

      expect(acquireResult).toBeDefined();
      expect(acquireResult.sessionId).toBeDefined();
    });
  });

  describe('3. Kiểm thử Tốc Độ & Độ Ổn Định Dọn Rác Cache Ổ Cứng (Cache Cleaner Safety)', () => {
    it('xóa sạch 100% file cache rác và bảo vệ an toàn toàn bộ file Cookies/Preferences', async () => {
      const profileId = 'test_profile_stress_xyz';
      const profileDir = path.join(os.tmpdir(), `gologin_profile_${profileId}`);
      const defaultDir = path.join(profileDir, 'Default');

      // Tạo các thư mục rác (cần xóa)
      const codeCacheDir = path.join(defaultDir, 'Code Cache');
      const gpuCacheDir = path.join(defaultDir, 'GPUCache');
      const serviceWorkerDir = path.join(defaultDir, 'Service Worker');
      fs.mkdirSync(codeCacheDir, { recursive: true });
      fs.mkdirSync(gpuCacheDir, { recursive: true });
      fs.mkdirSync(serviceWorkerDir, { recursive: true });
      fs.writeFileSync(path.join(codeCacheDir, 'cached_script.js'), 'console.log("cached data");'.repeat(100));
      fs.writeFileSync(path.join(gpuCacheDir, 'shader.bin'), 'GPU SHADER BLOB'.repeat(50));

      // Tạo các tệp quan trọng (bắt buộc phải giữ)
      const cookieFile = path.join(defaultDir, 'Cookies');
      const networkCookieFile = path.join(defaultDir, 'Network', 'Cookies');
      fs.mkdirSync(path.dirname(networkCookieFile), { recursive: true });
      fs.writeFileSync(cookieFile, 'CRITICAL_COOKIE_SQLITE_DATA');
      fs.writeFileSync(networkCookieFile, 'CRITICAL_NETWORK_COOKIE_DATA');

      // Thực thi dọn rác
      const res = await DiskCacheCleanerService.purgeProfileCache(profileId);

      expect(res.success).toBe(true);
      expect(res.bytesFreed).toBeGreaterThan(0);

      // Xác nhận thư mục rác đã bị xóa sạch
      expect(fs.existsSync(codeCacheDir)).toBe(false);
      expect(fs.existsSync(gpuCacheDir)).toBe(false);

      // Xác nhận tệp Cookie quan trọng còn nguyên vẹn 100%
      expect(fs.existsSync(cookieFile)).toBe(true);
      expect(fs.readFileSync(cookieFile, 'utf8')).toBe('CRITICAL_COOKIE_SQLITE_DATA');
      expect(fs.existsSync(networkCookieFile)).toBe(true);
      expect(fs.readFileSync(networkCookieFile, 'utf8')).toBe('CRITICAL_NETWORK_COOKIE_DATA');

      // Dọn dẹp temp
      fs.rmSync(profileDir, { recursive: true, force: true });
    });
  });
});
