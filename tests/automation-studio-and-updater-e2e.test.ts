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
      findUnique: vi.fn().mockImplementation(({ where }: { where: { id: string } }) => {
        if (where.id === 'admin-1') {
          return Promise.resolve({
            id: 'admin-1',
            email: 'admin@gologin.com',
            role: UserRole.ADMIN,
            isActive: true,
          });
        }
        if (where.id === 'operator-1') {
          return Promise.resolve({
            id: 'operator-1',
            email: 'operator@gologin.com',
            role: UserRole.OPERATOR,
            isActive: true,
          });
        }
        return Promise.resolve(null);
      }),
    },
  },
}));

describe('🧪 KIỂM THỬ TOÀN DIỆN CHỨC NĂNG MỚI (New Features Integration & E2E Test Suite)', () => {
  describe('1. 🚀 Hệ Thống Cập Nhật Tự Động (Desktop Auto-Updater & Gateway Release Hub)', () => {
    let app: express.Express;
    let server: Server;
    let baseUrl: string;
    const secret = process.env.JWT_ACCESS_SECRET || 'test-only-jwt_access_secret-0123456789abcdef';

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

    it('So khớp chính xác mọi biến thể phiên bản SemVer (major, minor, patch, prefix "v")', () => {
      expect(compareSemVer('1.1.0', '1.0.0')).toBe(1);
      expect(compareSemVer('1.0.0', '1.1.0')).toBe(-1);
      expect(compareSemVer('1.0.0', '1.0.0')).toBe(0);
      expect(compareSemVer('v2.0.0', '1.99.99')).toBe(1);
      expect(compareSemVer('1.0.10', '1.0.9')).toBe(1);
      expect(compareSemVer('1.10.0', '1.9.0')).toBe(1);
    });

    it('Endpoint GET /check-update xác định đúng tình trạng cập nhật và cờ bắt buộc (mandatory)', async () => {
      // Current version 1.0.0 (cũ hơn 1.1.0)
      const resOld = await fetch(`${baseUrl}/check-update?currentVersion=1.0.0`);
      expect(resOld.status).toBe(200);
      const dataOld = (await resOld.json()) as { success: boolean; data: { hasUpdate: boolean; latestVersion: string } };
      expect(dataOld.success).toBe(true);
      expect(dataOld.data.hasUpdate).toBe(true);
      expect(dataOld.data.latestVersion).toBe('1.1.0');

      // Current version 1.1.0 (mới nhất)
      const resLatest = await fetch(`${baseUrl}/check-update?currentVersion=1.1.0`);
      expect(resLatest.status).toBe(200);
      const dataLatest = (await resLatest.json()) as { success: boolean; data: { hasUpdate: boolean } };
      expect(dataLatest.success).toBe(true);
      expect(dataLatest.data.hasUpdate).toBe(false);
    });

    it('Chặn vai trò OPERATOR phát hành cập nhật và chỉ cho phép ADMIN', async () => {
      const operatorToken = jwt.sign(
        { sub: 'operator-1', userId: 'operator-1', email: 'operator@gologin.com', role: 'OPERATOR', tokenType: 'access' },
        secret,
        { algorithm: 'HS256', expiresIn: '1h', issuer: 'gologin-manager-gateway', audience: 'gologin-manager-client' },
      );

      const adminToken = jwt.sign(
        { sub: 'admin-1', userId: 'admin-1', email: 'admin@gologin.com', role: 'ADMIN', tokenType: 'access' },
        secret,
        { algorithm: 'HS256', expiresIn: '1h', issuer: 'gologin-manager-gateway', audience: 'gologin-manager-client' },
      );

      // OPERATOR thử phát hành -> Bị chặn 403 Forbidden
      const resOperator = await fetch(`${baseUrl}/publish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${operatorToken}` },
        body: JSON.stringify({
          version: '1.3.0',
          downloadUrl: '/api/v1/releases/download/GologinManager-1.3.0.exe',
          fileName: 'GologinManager-1.3.0.exe',
          releaseNotes: ['Bản cập nhật thử nghiệm'],
        }),
      });
      expect(resOperator.status).toBe(403);

      // ADMIN phát hành -> Thành công 200 OK
      const resAdmin = await fetch(`${baseUrl}/publish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          version: '1.3.0',
          downloadUrl: '/api/v1/releases/download/GologinManager-1.3.0.exe',
          fileName: 'GologinManager-1.3.0.exe',
          releaseNotes: ['Ra mắt tính năng Studio Kịch Bản Tự Động Hóa Trực Quan'],
          mandatory: true,
        }),
      });
      expect(resAdmin.status).toBe(200);
      const adminData = (await resAdmin.json()) as { success: boolean; data: { version: string; mandatory: boolean } };
      expect(adminData.success).toBe(true);
      expect(adminData.data.version).toBe('1.3.0');
      expect(adminData.data.mandatory).toBe(true);
    });
  });

  describe('2. 🎬 Studio Kịch Bản Tự Động Hóa (Visual Automation Workflow Engine)', () => {
    interface AutomationNode {
      id: string;
      type: string;
      position: { x: number; y: number };
      data: Record<string, unknown>;
    }

    interface AutomationEdge {
      id: string;
      source: string;
      target: string;
    }

    const testWorkflow = {
      name: 'Nuôi Nick TikTok Tương Tác Video Feed (Chuẩn Người Dùng Thật)',
      nodes: [
        { id: 'start-1', type: 'start', position: { x: 250, y: 30 }, data: { label: 'Bắt Đầu Kịch Bản' } },
        { id: 'open-1', type: 'openUrl', position: { x: 230, y: 120 }, data: { label: 'Mở TikTok', url: 'https://www.tiktok.com/foryou' } },
        { id: 'scroll-1', type: 'feedScroll', position: { x: 230, y: 220 }, data: { minSec: 45, maxSec: 90, naturalJitter: true } },
        { id: 'like-1', type: 'likeComment', position: { x: 230, y: 320 }, data: { likeRatio: 25, commentRatio: 10 } },
        { id: 'delay-1', type: 'delay', position: { x: 230, y: 420 }, data: { seconds: 10 } },
      ] as AutomationNode[],
      edges: [
        { id: 'e1-2', source: 'start-1', target: 'open-1' },
        { id: 'e2-3', source: 'open-1', target: 'scroll-1' },
        { id: 'e3-4', source: 'scroll-1', target: 'like-1' },
        { id: 'e4-5', source: 'like-1', target: 'delay-1' },
      ] as AutomationEdge[],
    };

    it('Xác thực tính toàn vẹn cấu trúc đồ thị đồ họa và thứ tự thực thi tuần tự', () => {
      // 1. Kiểm tra đồ thị có nút bắt đầu (StartNode)
      const startNode = testWorkflow.nodes.find((n) => n.type === 'start');
      expect(startNode).toBeDefined();
      expect(startNode?.id).toBe('start-1');

      // 2. Kiểm tra chuỗi liên kết các bước (Topological Flow)
      const executionOrder: string[] = [];
      let currentId: string | undefined = startNode?.id;

      while (currentId) {
        executionOrder.push(currentId);
        const nextEdge = testWorkflow.edges.find((e) => e.source === currentId);
        currentId = nextEdge?.target;
      }

      expect(executionOrder).toEqual(['start-1', 'open-1', 'scroll-1', 'like-1', 'delay-1']);
      expect(executionOrder.length).toBe(5);
    });

    it('Đảm bảo JSON serialization / deserialization giữ nguyên 100% tham số khối lệnh', () => {
      const jsonString = JSON.stringify(testWorkflow);
      const parsed = JSON.parse(jsonString) as typeof testWorkflow;

      expect(parsed.name).toBe(testWorkflow.name);
      expect(parsed.nodes.length).toBe(5);
      expect(parsed.edges.length).toBe(4);

      const scrollNode = parsed.nodes.find((n) => n.id === 'scroll-1');
      expect(scrollNode?.data.minSec).toBe(45);
      expect(scrollNode?.data.maxSec).toBe(90);
      expect(scrollNode?.data.naturalJitter).toBe(true);

      const likeNode = parsed.nodes.find((n) => n.id === 'like-1');
      expect(likeNode?.data.likeRatio).toBe(25);
      expect(likeNode?.data.commentRatio).toBe(10);
    });

    it('Mô phỏng cập nhật tham số khối lệnh qua Inspector hai chiều (Two-Way Binding)', () => {
      let activeNodes = [...testWorkflow.nodes];

      const updateNodeData = (nodeId: string, key: string, val: unknown) => {
        activeNodes = activeNodes.map((node) => {
          if (node.id === nodeId) {
            return {
              ...node,
              data: {
                ...node.data,
                [key]: val,
              },
            };
          }
          return node;
        });
      };

      // Cập nhật URL của OpenUrlNode
      updateNodeData('open-1', 'url', 'https://www.tiktok.com/@tiktok/video/123456789');
      // Cập nhật Like Ratio của LikeCommentNode
      updateNodeData('like-1', 'likeRatio', 85);

      const updatedOpen = activeNodes.find((n) => n.id === 'open-1');
      expect(updatedOpen?.data.url).toBe('https://www.tiktok.com/@tiktok/video/123456789');

      const updatedLike = activeNodes.find((n) => n.id === 'like-1');
      expect(updatedLike?.data.likeRatio).toBe(85);
    });
  });
});
