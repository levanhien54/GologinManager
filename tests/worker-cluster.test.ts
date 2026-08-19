import { describe, it, expect, vi, beforeEach } from 'vitest';
import { WorkerClusterService } from '../src/backend/services/worker-cluster.service';
import { prisma } from '../src/backend/database/prisma';

describe('🖥️ DỊCH VỤ QUẢN LÝ CỤM MÁY TRẠM (Worker Cluster Service)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('1. Ghi nhận nhịp tim Heartbeat của máy trạm', async () => {
    const upsertSpy = vi.spyOn(prisma.workerNodeHeartbeat, 'upsert').mockResolvedValueOnce({
      id: 'node-1',
      clientId: 'worker-desktop-01',
      ipAddress: '192.168.1.50',
      hardwareId: 'HWID-ABC-123',
      clientVersion: 'v3.0.0',
      activeSessions: 3,
      lastSeenAt: new Date(),
      createdAt: new Date(),
    });

    await WorkerClusterService.upsertHeartbeat({
      clientId: 'worker-desktop-01',
      ipAddress: '192.168.1.50',
      hardwareId: 'HWID-ABC-123',
      clientVersion: 'v3.0.0',
      activeSessions: 3,
    });

    expect(upsertSpy).toHaveBeenCalledTimes(1);
    expect(upsertSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { clientId: 'worker-desktop-01' },
      })
    );
  });

  it('2. Phân loại trạng thái ONLINE, STALE, OFFLINE theo thời gian nhịp tim', async () => {
    const now = Date.now();
    vi.spyOn(prisma.workerNodeHeartbeat, 'findMany').mockResolvedValueOnce([
      {
        id: 'node-online',
        clientId: 'worker-01',
        ipAddress: '192.168.1.10',
        hardwareId: 'HWID-1',
        clientVersion: 'v3.0.0',
        activeSessions: 4,
        lastSeenAt: new Date(now - 30 * 1000), // 30s trước -> ONLINE
        createdAt: new Date(),
      },
      {
        id: 'node-stale',
        clientId: 'worker-02',
        ipAddress: '192.168.1.11',
        hardwareId: 'HWID-2',
        clientVersion: 'v3.0.0',
        activeSessions: 0,
        lastSeenAt: new Date(now - 4 * 60 * 1000), // 4 phút trước -> STALE
        createdAt: new Date(),
      },
      {
        id: 'node-offline',
        clientId: 'worker-03',
        ipAddress: '192.168.1.12',
        hardwareId: 'HWID-3',
        clientVersion: 'v3.0.0',
        activeSessions: 0,
        lastSeenAt: new Date(now - 15 * 60 * 1000), // 15 phút trước -> OFFLINE
        createdAt: new Date(),
      },
    ]);

    const list = await WorkerClusterService.listWorkerNodes();
    expect(list.length).toBe(3);
    expect(list.find((n) => n.clientId === 'worker-01')?.status).toBe('ONLINE');
    expect(list.find((n) => n.clientId === 'worker-02')?.status).toBe('STALE');
    expect(list.find((n) => n.clientId === 'worker-03')?.status).toBe('OFFLINE');
  });

  it('3. Xóa máy trạm khỏi danh sách theo dõi', async () => {
    vi.spyOn(prisma.workerNodeHeartbeat, 'delete').mockResolvedValueOnce({} as any);

    const deleted = await WorkerClusterService.removeWorkerNode('worker-03');
    expect(deleted).toBe(true);
  });
});
