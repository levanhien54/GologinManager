import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import express from 'express';
import type { Server } from 'node:http';
import jwt from 'jsonwebtoken';
import { UserRole } from '@prisma/client';
import { releaseRouter } from '../src/backend/routes/release.routes';
import { compareSemVer } from '../src/shared/types/updater.types';

vi.mock('../src/backend/database/prisma', () => ({
  prisma: {
    user: {
      findUnique: vi.fn().mockResolvedValue({
        id: 'admin-1',
        email: 'admin@gologin.com',
        role: UserRole.ADMIN,
        isActive: true,
      }),
    },
  },
}));

describe('🚀 Bộ Cập Nhật Tự Động Desktop (Enterprise Auto-Updater)', () => {
  describe('1. SemVer Version Comparison Engine', () => {
    it('nhận diện chính xác phiên bản mới hơn, cũ hơn và bằng nhau', () => {
      expect(compareSemVer('1.1.0', '1.0.0')).toBe(1);
      expect(compareSemVer('1.0.0', '1.1.0')).toBe(-1);
      expect(compareSemVer('1.0.0', '1.0.0')).toBe(0);
      expect(compareSemVer('v2.0.0', '1.9.9')).toBe(1);
      expect(compareSemVer('1.10.0', '1.9.0')).toBe(1);
      expect(compareSemVer('1.0.5', '1.0.4')).toBe(1);
      expect(compareSemVer('1.0.0-beta', '1.0.0')).toBe(0);
    });
  });

  describe('2. Backend Release Distribution Routes', () => {
    let app: express.Express;
    let server: Server;
    let baseUrl: string;

    beforeEach(async () => {
      app = express();
      app.use(express.json());
      app.use('/api/v1/releases', releaseRouter);

      server = await new Promise<Server>((resolve) => {
        const s = app.listen(0, '127.0.0.1', () => resolve(s));
      });
      const addr = server.address();
      if (typeof addr === 'object' && addr !== null) {
        baseUrl = `http://127.0.0.1:${addr.port}/api/v1/releases`;
      }
    });

    afterEach(async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    });

    it('GET /latest trả về manifest phiên bản mới nhất', async () => {
      const res = await fetch(`${baseUrl}/latest`);
      expect(res.status).toBe(200);
      const data = (await res.json()) as { success: boolean; data: { version: string; releaseNotes: string[] } };
      expect(data.success).toBe(true);
      expect(data.data.version).toBeDefined();
      expect(data.data.releaseNotes.length).toBeGreaterThan(0);
    });

    it('GET /check-update nhận diện đúng khi có bản cập nhật mới', async () => {
      const res = await fetch(`${baseUrl}/check-update?currentVersion=1.0.0`);
      expect(res.status).toBe(200);
      const data = (await res.json()) as {
        success: boolean;
        data: { hasUpdate: boolean; currentVersion: string; latestVersion: string };
      };
      expect(data.success).toBe(true);
      expect(data.data.hasUpdate).toBe(true);
      expect(data.data.currentVersion).toBe('1.0.0');
    });

    it('GET /check-update nhận diện đúng khi app đã ở phiên bản mới nhất', async () => {
      const res = await fetch(`${baseUrl}/check-update?currentVersion=1.1.0`);
      expect(res.status).toBe(200);
      const data = (await res.json()) as {
        success: boolean;
        data: { hasUpdate: boolean };
      };
      expect(data.success).toBe(true);
      expect(data.data.hasUpdate).toBe(false);
    });

    it('POST /publish cho phép ADMIN phát hành bản cập nhật mới', async () => {
      const secret = process.env.JWT_ACCESS_SECRET || 'test-only-jwt_access_secret-0123456789abcdef';
      const adminToken = jwt.sign(
        {
          sub: 'admin-1',
          userId: 'admin-1',
          email: 'admin@gologin.com',
          role: 'ADMIN',
          tokenType: 'access',
        },
        secret,
        {
          algorithm: 'HS256',
          expiresIn: '1h',
          issuer: 'gologin-manager-gateway',
          audience: 'gologin-manager-client',
        },
      );

      const res = await fetch(`${baseUrl}/publish`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          version: '1.2.0',
          downloadUrl: '/api/v1/releases/download/GologinManager-Setup-1.2.0.exe',
          fileName: 'GologinManager-Setup-1.2.0.exe',
          releaseNotes: ['Tính năng tự động hóa kịch bản nâng cao'],
          mandatory: false,
        }),
      });

      expect(res.status).toBe(200);
      const data = (await res.json()) as { success: boolean; data: { version: string } };
      expect(data.success).toBe(true);
      expect(data.data.version).toBe('1.2.0');

      // Check that check-update now reflects the new version
      const checkRes = await fetch(`${baseUrl}/check-update?currentVersion=1.1.0`);
      const checkData = (await checkRes.json()) as { data: { hasUpdate: boolean; latestVersion: string } };
      expect(checkData.data.hasUpdate).toBe(true);
      expect(checkData.data.latestVersion).toBe('1.2.0');
    });
  });
});
