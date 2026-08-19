import { prisma } from '../database/prisma';

export interface WorkerHeartbeatInput {
  clientId: string;
  ipAddress?: string;
  hardwareId?: string;
  clientVersion?: string;
  activeSessions?: number;
}

export interface WorkerNodeInfo {
  id: string;
  clientId: string;
  ipAddress: string | null;
  hardwareId: string | null;
  clientVersion: string | null;
  activeSessions: number;
  lastSeenAt: Date;
  status: 'ONLINE' | 'STALE' | 'OFFLINE';
}

export class WorkerClusterService {
  /**
   * Cập nhật hoặc đăng ký mới nhịp tim (Heartbeat) của một Worker Desktop Node.
   */
  static async upsertHeartbeat(input: WorkerHeartbeatInput): Promise<void> {
    if (!input.clientId) return;

    await prisma.workerNodeHeartbeat.upsert({
      where: { clientId: input.clientId },
      update: {
        ipAddress: input.ipAddress,
        hardwareId: input.hardwareId,
        clientVersion: input.clientVersion,
        activeSessions: input.activeSessions ?? 0,
        lastSeenAt: new Date(),
      },
      create: {
        clientId: input.clientId,
        ipAddress: input.ipAddress,
        hardwareId: input.hardwareId,
        clientVersion: input.clientVersion,
        activeSessions: input.activeSessions ?? 0,
        lastSeenAt: new Date(),
      },
    });
  }

  /**
   * Liệt kê danh sách toàn bộ các Worker Nodes cùng trạng thái kết nối.
   */
  static async listWorkerNodes(): Promise<WorkerNodeInfo[]> {
    const nodes = await prisma.workerNodeHeartbeat.findMany({
      orderBy: { lastSeenAt: 'desc' },
    });

    const now = Date.now();
    const TWO_MINUTES_MS = 2 * 60 * 1000;
    const TEN_MINUTES_MS = 10 * 60 * 1000;

    return nodes.map((node) => {
      const elapsed = now - new Date(node.lastSeenAt).getTime();
      let status: 'ONLINE' | 'STALE' | 'OFFLINE' = 'OFFLINE';
      if (elapsed <= TWO_MINUTES_MS) {
        status = 'ONLINE';
      } else if (elapsed <= TEN_MINUTES_MS) {
        status = 'STALE';
      }

      return {
        id: node.id,
        clientId: node.clientId,
        ipAddress: node.ipAddress,
        hardwareId: node.hardwareId,
        clientVersion: node.clientVersion,
        activeSessions: node.activeSessions,
        lastSeenAt: node.lastSeenAt,
        status,
      };
    });
  }

  /**
   * Xóa một Worker Node khỏi danh sách theo dõi.
   */
  static async removeWorkerNode(clientId: string): Promise<boolean> {
    try {
      await prisma.workerNodeHeartbeat.delete({
        where: { clientId },
      });
      return true;
    } catch {
      return false;
    }
  }
}
