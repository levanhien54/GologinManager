import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import express from 'express';
import http from 'http';
import { UserRole, AnomalySeverity, AnomalyType } from '@prisma/client';
import { telemetryRouter } from '../src/backend/routes/telemetry.routes';
import { prisma } from '../src/backend/database/prisma';

// Mock auth and rbac middleware for testing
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

vi.mock('../src/backend/middleware/auth.guard', () => ({
  authGuard: (req: any, _res: any, next: any) => {
    req.user = { id: 'test-user-id', role: UserRole.OPERATOR };
    next();
  },
}));

describe('📡 TELEMETRY & SERVER HUB ENDPOINTS (/api/v1/telemetry)', () => {
  let app: express.Application;
  let server: http.Server;
  let baseUrl: string;

  beforeEach(async () => {
    app = express();
    app.use(express.json());
    app.use('/api/v1/telemetry', telemetryRouter);

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const address = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${address.port}/api/v1/telemetry`;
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

  describe('1. Kiểm Tra Phân Quyền RBAC', () => {
    it('Chặn người dùng OPERATOR truy cập telemetry overview với 403 Forbidden', async () => {
      const res = await fetch(baseUrl, {
        headers: { 'x-test-role': UserRole.OPERATOR },
      });
      expect(res.status).toBe(403);
    });

    it('Cho phép vai trò ADMIN truy cập telemetry overview với 200 OK', async () => {
      vi.spyOn(prisma, '$queryRaw').mockResolvedValueOnce([{ '?column?': 1 }]);
      vi.spyOn(prisma.sessionLock, 'count').mockResolvedValueOnce(2);
      vi.spyOn(prisma.profileCloudSyncOutbox, 'count').mockResolvedValueOnce(0);
      vi.spyOn(prisma.proxy, 'count').mockResolvedValue(10);
      vi.spyOn(prisma.profile, 'count').mockResolvedValueOnce(50);
      vi.spyOn(prisma.gologinMasterAccount, 'findMany').mockResolvedValueOnce([]);
      vi.spyOn(prisma.serverAnomaly, 'count').mockResolvedValue(0);
      vi.spyOn(prisma.workerNodeHeartbeat, 'findMany').mockResolvedValueOnce([]);

      const res = await fetch(baseUrl, {
        headers: { 'x-test-role': UserRole.ADMIN },
      });
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(data.success).toBe(true);
      expect(data.system).toBeDefined();
      expect(data.workload.totalProfiles).toBe(50);
    });
  });

  describe('2. Endpoint Chuỗi Thời Gian Metrics (/metrics-history)', () => {
    it('Trả về lịch sử chuỗi thời gian cho vai trò ADMIN', async () => {
      const res = await fetch(`${baseUrl}/metrics-history`, {
        headers: { 'x-test-role': UserRole.ADMIN },
      });
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(data.success).toBe(true);
      expect(Array.isArray(data.data)).toBe(true);
    });
  });

  describe('3. Endpoint Cảnh Báo Bất Thường (/anomalies)', () => {
    it('Lấy danh sách bất thường phát hiện được', async () => {
      vi.spyOn(prisma.serverAnomaly, 'findMany').mockResolvedValueOnce([
        {
          id: 'anom-1',
          type: AnomalyType.ZOMBIE_SESSION,
          severity: AnomalySeverity.WARNING,
          title: 'Khóa phiên chết',
          description: 'Heartbeat timeout',
          details: { count: 1 },
          resolved: false,
          resolvedAt: null,
          createdAt: new Date(),
        },
      ]);

      const res = await fetch(`${baseUrl}/anomalies?resolved=false`, {
        headers: { 'x-test-role': UserRole.ADMIN },
      });
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(data.success).toBe(true);
      expect(data.data.length).toBe(1);
      expect(data.data[0].type).toBe(AnomalyType.ZOMBIE_SESSION);
    });

    it('Đánh dấu giải quyết sự cố bất thường (/anomalies/:id/resolve)', async () => {
      vi.spyOn(prisma.serverAnomaly, 'update').mockResolvedValueOnce({
        id: 'anom-1',
        type: AnomalyType.ZOMBIE_SESSION,
        severity: AnomalySeverity.WARNING,
        title: 'Khóa phiên chết',
        description: 'Heartbeat timeout',
        details: null,
        resolved: true,
        resolvedAt: new Date(),
        createdAt: new Date(),
      });

      const res = await fetch(`${baseUrl}/anomalies/anom-1/resolve`, {
        method: 'POST',
        headers: { 'x-test-role': UserRole.ADMIN },
      });
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(data.success).toBe(true);
      expect(data.data.resolved).toBe(true);
    });
  });

  describe('4. Chế Độ Bảo Trì (/maintenance-mode)', () => {
    it('Public GET chỉ trả về availability signal, không lộ reason/details', async () => {
      vi.spyOn(prisma.serverSetting, 'findUnique').mockResolvedValueOnce({
        key: 'maintenance_mode',
        value: { enabled: true, reason: 'Internal migration details', updatedAt: 'private-timestamp' },
        updatedAt: new Date(),
      });

      const res = await fetch(`${baseUrl}/maintenance-mode`);
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(data.maintenanceMode).toBe(true);
      expect(data.details).toBeUndefined();
      expect(data.reason).toBeUndefined();
    });

    it('Đọc và bật/tắt chế độ bảo trì an toàn', async () => {
      vi.spyOn(prisma.serverSetting, 'upsert').mockResolvedValueOnce({
        key: 'maintenance_mode',
        value: { enabled: true, reason: 'Upgrade v3.0' },
        updatedAt: new Date(),
      });

      const res = await fetch(`${baseUrl}/maintenance-mode`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-test-role': UserRole.ADMIN,
        },
        body: JSON.stringify({ enabled: true, reason: 'Upgrade v3.0' }),
      });
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(data.success).toBe(true);
      expect(data.maintenanceMode).toBe(true);
    });
  });

  describe('5. Tích Hợp Uptime Kuma Push Monitor (/uptime-kuma/push)', () => {
    it('Trả về HTTP 200 OK khi hạ tầng máy chủ ổn định', async () => {
      vi.spyOn(prisma, '$queryRaw').mockResolvedValueOnce([{ '?column?': 1 }]);

      const res = await fetch(`${baseUrl}/uptime-kuma/push`);
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(data.status).toBe('ok');
    });

    it('HARDENING: Không lộ chi tiết internal metrics trong trường hợp degraded', async () => {
      vi.spyOn(prisma, '$queryRaw').mockResolvedValueOnce([{ '?column?': 1 }]);
      vi.spyOn(prisma.sessionLock, 'count').mockResolvedValueOnce(999);
      vi.spyOn(prisma.profileCloudSyncOutbox, 'count').mockResolvedValueOnce(9999);
      vi.spyOn(prisma.proxy, 'count').mockResolvedValue(500);

      const res = await fetch(`${baseUrl}/uptime-kuma/push`);
      const data = await res.json();

      // Public endpoint không được trả về metrics chi tiết như activeSessions, outboxBacklog, gologinAccounts
      expect(data.activeSessions).toBeUndefined();
      expect(data.outboxBacklog).toBeUndefined();
      expect(data.gologinAccounts).toBeUndefined();
      expect(data.workload).toBeUndefined();
      expect(data.system?.cpuUsagePercent).toBeUndefined();
    });
  });

  describe('6. Nhịp Tim Máy Trạm (/worker-nodes/heartbeat)', () => {
    it('Tiếp nhận heartbeat từ Desktop Worker Client hợp lệ', async () => {
      vi.spyOn(prisma.workerNodeHeartbeat, 'upsert').mockResolvedValueOnce({} as any);

      const res = await fetch(`${baseUrl}/worker-nodes/heartbeat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: 'desktop-client-01',
          hardwareId: 'HWID-TEST',
          clientVersion: 'v3.0.0',
          activeSessions: 2,
        }),
      });
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(data.success).toBe(true);
    });

    it('HARDENING: Từ chối payload thiếu clientId bắt buộc', async () => {
      const res = await fetch(`${baseUrl}/worker-nodes/heartbeat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hardwareId: 'HWID-MISSING-CLIENT',
          activeSessions: 5,
        }),
      });
      const data = await res.json();

      expect(res.status).toBe(400);
      expect(data.success).toBe(false);
      expect(data.error).toBe('Invalid heartbeat payload');
    });

    it('HARDENING: Từ chối clientId vượt quá giới hạn 200 ký tự', async () => {
      const res = await fetch(`${baseUrl}/worker-nodes/heartbeat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: 'x'.repeat(201),
          activeSessions: 1,
        }),
      });
      const data = await res.json();

      expect(res.status).toBe(400);
      expect(data.success).toBe(false);
    });

    it('HARDENING: Từ chối activeSessions âm hoặc vượt quá giới hạn', async () => {
      const res = await fetch(`${baseUrl}/worker-nodes/heartbeat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: 'test-client',
          activeSessions: 100001, // Vượt quá max 100000
        }),
      });
      const data = await res.json();

      expect(res.status).toBe(400);
      expect(data.success).toBe(false);
    });

    it('HARDENING: Từ chối payload có field không cho phép (strict mode)', async () => {
      const res = await fetch(`${baseUrl}/worker-nodes/heartbeat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: 'test-client',
          maliciousField: 'injection-attempt',
        }),
      });
      const data = await res.json();

      expect(res.status).toBe(400);
      expect(data.success).toBe(false);
    });
  });

  describe('7. HARDENING: Validation cho POST /maintenance-mode', () => {
    it('Từ chối payload thiếu enabled field bắt buộc', async () => {
      const res = await fetch(`${baseUrl}/maintenance-mode`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-test-role': UserRole.ADMIN,
        },
        body: JSON.stringify({ reason: 'Missing enabled flag' }),
      });
      const data = await res.json();

      expect(res.status).toBe(400);
      expect(data.success).toBe(false);
    });

    it('Từ chối reason vượt quá giới hạn 1000 ký tự', async () => {
      const res = await fetch(`${baseUrl}/maintenance-mode`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-test-role': UserRole.ADMIN,
        },
        body: JSON.stringify({
          enabled: true,
          reason: 'x'.repeat(1001),
        }),
      });
      const data = await res.json();

      expect(res.status).toBe(400);
      expect(data.success).toBe(false);
    });
  });
});
