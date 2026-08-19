import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import express from 'express';
import http from 'http';
import { UserRole } from '@prisma/client';
import { profileRouter } from '../src/backend/routes/profile.routes';
import { prisma } from '../src/backend/database/prisma';

vi.mock('../src/backend/database/prisma', () => {
  const mockPrisma: any = {
    profile: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    proxy: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
    },
    profileGroup: {
      findUnique: vi.fn(),
    },
    auditLog: {
      create: vi.fn().mockResolvedValue({ id: 'audit-1' }),
    },
    $transaction: vi.fn(async (cb: any) => cb(mockPrisma)),
  };
  return { prisma: mockPrisma };
});

describe('Batch Operations & Cookie API Routes', () => {
  let app: express.Express;
  let server: http.Server;
  let baseUrl: string;

  beforeEach(async () => {
    vi.clearAllMocks();
    app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      (req as any).user = { userId: 'admin-1', username: 'admin', role: UserRole.ADMIN };
      next();
    });
    app.use('/api/v1/profiles', profileRouter);

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const address = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${address.port}/api/v1/profiles`;
        resolve();
      });
    });
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  });

  describe('GET /api/v1/profiles/:id/cookies', () => {
    it('returns sanitized cached cookies for a profile', async () => {
      (prisma.profile.findUnique as any).mockResolvedValue({
        id: 'p-1',
        name: 'Profile 1',
        cachedCookies: [
          { name: 'sessionid', value: 'secret123', domain: '.tiktok.com', path: '/', secure: true },
        ],
        cookieStatus: 'LIVE',
      });

      const res = await fetch(`${baseUrl}/p-1/cookies`);
      const body = await res.json() as any;

      expect(res.status).toBe(200);
      expect(body.success).toBe(true);
      expect(body.profileId).toBe('p-1');
      expect(body.cookies.length).toBe(1);
      expect(body.cookies[0].name).toBe('sessionid');
    });

    it('returns 404 if profile does not exist', async () => {
      (prisma.profile.findUnique as any).mockResolvedValue(null);

      const res = await fetch(`${baseUrl}/p-not-found/cookies`);
      const body = await res.json() as any;

      expect(res.status).toBe(404);
      expect(body.error).toBe('PROFILE_NOT_FOUND');
    });
  });

  describe('POST /api/v1/profiles/batch-assign-proxy', () => {
    it('assigns specific proxy to multiple profiles', async () => {
      (prisma.proxy.findUnique as any).mockResolvedValue({ id: 'proxy-1', host: '1.2.3.4' });
      (prisma.profile.updateMany as any).mockResolvedValue({ count: 3 });

      const res = await fetch(`${baseUrl}/batch-assign-proxy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profileIds: ['p-1', 'p-2', 'p-3'],
          proxyId: 'proxy-1',
        }),
      });
      const body = await res.json() as any;

      expect(res.status).toBe(200);
      expect(body.success).toBe(true);
      expect(body.updatedCount).toBe(3);
      expect(prisma.profile.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['p-1', 'p-2', 'p-3'] } },
        data: { proxyId: 'proxy-1' },
      });
    });

    it('auto assigns proxies from pool round-robin', async () => {
      (prisma.proxy.findMany as any).mockResolvedValue([
        { id: 'proxy-live-1' },
        { id: 'proxy-live-2' },
      ]);
      (prisma.profile.update as any).mockResolvedValue({});

      const res = await fetch(`${baseUrl}/batch-assign-proxy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profileIds: ['p-1', 'p-2', 'p-3'],
          autoAssignFromPool: true,
        }),
      });
      const body = await res.json() as any;

      expect(res.status).toBe(200);
      expect(body.success).toBe(true);
      expect(body.updatedCount).toBe(3);
      expect(prisma.profile.update).toHaveBeenCalledTimes(3);
    });
  });

  describe('POST /api/v1/profiles/batch-assign-group', () => {
    it('assigns group to multiple profiles', async () => {
      (prisma.profileGroup.findUnique as any).mockResolvedValue({ id: 'group-1', name: 'US Creators' });
      (prisma.profile.updateMany as any).mockResolvedValue({ count: 2 });

      const res = await fetch(`${baseUrl}/batch-assign-group`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profileIds: ['p-1', 'p-2'],
          groupId: 'group-1',
        }),
      });
      const body = await res.json() as any;

      expect(res.status).toBe(200);
      expect(body.success).toBe(true);
      expect(body.updatedCount).toBe(2);
    });
  });

  describe('POST /api/v1/profiles/batch-update-tags', () => {
    it('adds tags to multiple profiles without duplicates', async () => {
      (prisma.profile.findMany as any).mockResolvedValue([
        { id: 'p-1', tags: ['tagA'] },
        { id: 'p-2', tags: ['tagB', 'tagC'] },
      ]);
      (prisma.profile.update as any).mockResolvedValue({});

      const res = await fetch(`${baseUrl}/batch-update-tags`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profileIds: ['p-1', 'p-2'],
          tags: ['tagA', 'newTag'],
          mode: 'ADD',
        }),
      });
      const body = await res.json() as any;

      expect(res.status).toBe(200);
      expect(body.success).toBe(true);
      expect(body.updatedCount).toBe(2);
      expect(prisma.profile.update).toHaveBeenCalledWith({
        where: { id: 'p-1' },
        data: { tags: ['tagA', 'newTag'] },
      });
    });
  });
});
