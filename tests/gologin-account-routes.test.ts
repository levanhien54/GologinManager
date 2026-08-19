import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import express from 'express';
import http from 'http';
import { UserRole, GologinAccountStatus } from '@prisma/client';
import { gologinAccountRouter } from '../src/backend/routes/gologin-account.routes';
import { gologinAccountPoolService } from '../src/backend/services/gologin-account-pool.service';

// Mock auth middleware for testing
vi.mock('../src/backend/middleware/rbac.guard', () => ({
  rbacGuard: (allowedRoles: UserRole[]) => (req: any, res: any, next: any) => {
    const role = req.headers['x-test-role'] as UserRole;
    if (!role || !allowedRoles.includes(role)) {
      return res.status(403).json({ error: 'FORBIDDEN', message: 'Access denied' });
    }
    req.user = { id: 'test-admin-id', role };
    next();
  },
}));

describe('GoLogin Master Accounts API Endpoints (/api/v1/gologin-accounts)', () => {
  let app: express.Application;
  let server: http.Server;
  let baseUrl: string;

  beforeEach(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/v1/gologin-accounts', gologinAccountRouter);

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const address = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${address.port}/api/v1/gologin-accounts`;
        resolve();
      });
    });

    vi.clearAllMocks();
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  });

  describe('RBAC Security Check', () => {
    it('blocks OPERATOR role with 403 Forbidden', async () => {
      const res = await fetch(baseUrl, {
        headers: { 'x-test-role': UserRole.OPERATOR },
      });
      const data = await res.json();

      expect(res.status).toBe(403);
      expect(data.error).toBe('FORBIDDEN');
    });

    it('blocks VIEWER role with 403 Forbidden', async () => {
      const res = await fetch(baseUrl, {
        headers: { 'x-test-role': UserRole.VIEWER },
      });

      expect(res.status).toBe(403);
    });

    it('allows ADMIN role with 200 OK', async () => {
      vi.spyOn(gologinAccountPoolService, 'listAccounts').mockResolvedValue([
        {
          id: 'acc-1',
          name: 'Master Key #1',
          email: 'admin1@gologin.com',
          status: GologinAccountStatus.HEALTHY,
          isActive: true,
          maxProfilesQuota: 1000,
          currentProfileCount: 50,
          dailyLaunchCount: 12,
          lastUsedAt: new Date(),
          rateLimitResetAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          maskedApiKey: 'gl_1...9999',
        },
      ]);

      const res = await fetch(baseUrl, {
        headers: { 'x-test-role': UserRole.ADMIN },
      });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body.data).toHaveLength(1);
      expect(body.data[0].name).toBe('Master Key #1');
      expect(body.data[0].maskedApiKey).toBe('gl_1...9999');
    });
  });

  describe('POST /api/v1/gologin-accounts (Create Account)', () => {
    it('validates schema and creates new GoLogin account', async () => {
      vi.spyOn(gologinAccountPoolService, 'createAccount').mockResolvedValue({
        id: 'acc-new',
        name: 'Scale Plan Account',
        email: 'scale@gologin.com',
        encryptedApiKey: 'iv:tag:enc',
        status: GologinAccountStatus.HEALTHY,
        isActive: true,
        maxProfilesQuota: 2000,
        currentProfileCount: 0,
        dailyLaunchCount: 0,
        lastUsedAt: null,
        rateLimitResetAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any);

      const res = await fetch(baseUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-test-role': UserRole.ADMIN,
        },
        body: JSON.stringify({
          name: 'Scale Plan Account',
          email: 'scale@gologin.com',
          apiKey: 'valid_gologin_api_key_long_enough',
          maxProfilesQuota: 2000,
        }),
      });
      const body = await res.json();

      expect(res.status).toBe(201);
      expect(body.data.id).toBe('acc-new');
      expect(body.data.name).toBe('Scale Plan Account');
    });

    it('rejects invalid payload (short API key / invalid email)', async () => {
      const res = await fetch(baseUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-test-role': UserRole.ADMIN,
        },
        body: JSON.stringify({
          name: '',
          email: 'not-an-email',
          apiKey: 'short',
        }),
      });
      const body = await res.json();

      expect(res.status).toBe(400);
      expect(body.error).toBe('VALIDATION_ERROR');
    });
  });

  describe('POST /api/v1/gologin-accounts/:id/test (Healthcheck)', () => {
    it('executes real-time verification and returns success profile count', async () => {
      vi.spyOn(gologinAccountPoolService, 'verifyAccount').mockResolvedValue({
        valid: true,
        profileCount: 42,
        message: 'Kết nối GoLogin Cloud thành công!',
      });

      const res = await fetch(`${baseUrl}/acc-1/test`, {
        method: 'POST',
        headers: { 'x-test-role': UserRole.ADMIN },
      });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body.valid).toBe(true);
      expect(body.profileCount).toBe(42);
    });
  });

  describe('DELETE /api/v1/gologin-accounts/:id', () => {
    it('deletes account successfully when no profiles attached', async () => {
      vi.spyOn(gologinAccountPoolService, 'deleteAccount').mockResolvedValue({ success: true });

      const res = await fetch(`${baseUrl}/acc-1`, {
        method: 'DELETE',
        headers: { 'x-test-role': UserRole.ADMIN },
      });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body.message).toContain('thành công');
    });
  });
});
