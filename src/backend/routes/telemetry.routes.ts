import { Router } from 'express';
import os from 'node:os';
import { workerHeartbeatSchema, maintenanceModeSchema } from '../../shared/schemas/telemetry.schema';
import { prisma } from '../database/prisma';
import { DatabaseSnapshotService } from '../services/db-snapshot.service';
import { ProxyBenchmarkerService } from '../services/proxy-benchmarker.service';
import { SessionReaperService } from '../services/session-reaper.service';
import { ServerMetricsService } from '../services/server-metrics.service';
import { AnomalyDetectorService } from '../services/anomaly-detector.service';
import { WorkerClusterService } from '../services/worker-cluster.service';
import { AnomalySeverity, AnomalyType, UserRole } from '@prisma/client';
import { rbacGuard } from '../middleware/rbac.guard';
import { authGuard } from '../middleware/auth.guard';

export const telemetryRouter = Router();

// GET /api/v1/telemetry/uptime-kuma/push - Public Push Monitor Heartbeat (Uptime Kuma Integration)
telemetryRouter.get('/uptime-kuma/push', async (_req, res) => {
  try {
    const snapshot = await ServerMetricsService.collectCurrentMetrics();
    const isHealthy = snapshot.dbLatencyMs >= 0 && snapshot.memory.usagePercent < 95;
    if (isHealthy) {
      return res.json({
        status: 'ok',
        msg: 'GologinManager Control Plane Healthy',
        ping: snapshot.dbLatencyMs,
      });
    }
    return res.status(503).json({
      status: 'degraded',
      msg: 'Server resources or database degraded',
    });
  } catch (error) {
    return res.status(500).json({
      status: 'error',
      msg: error instanceof Error ? error.message : 'Telemetry failure',
    });
  }
});

// POST /api/v1/telemetry/worker-nodes/heartbeat - Worker Client Heartbeat Ingestion
telemetryRouter.post('/worker-nodes/heartbeat', authGuard, async (req, res) => {
  try {
    const validation = workerHeartbeatSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({ success: false, error: 'Invalid heartbeat payload' });
    }

    const { clientId, hardwareId, clientVersion, activeSessions } = validation.data;
    const ipAddress = req.ip || req.socket.remoteAddress || 'unknown';
    await WorkerClusterService.upsertHeartbeat({
      clientId,
      ipAddress,
      hardwareId,
      clientVersion,
      activeSessions,
    });

    return res.json({ success: true, timestamp: new Date().toISOString() });
  } catch (error: unknown) {
    return res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Heartbeat failed',
    });
  }
});

// ─── ADMIN-ONLY TELEMETRY & OPERATIONS ──────────────────────────────────────────

// GET /api/v1/telemetry & /overview - Giám sát toàn diện tài nguyên và hiệu năng
telemetryRouter.get('/', rbacGuard([UserRole.ADMIN]), async (_req, res) => {
  try {
    const metrics = await ServerMetricsService.collectCurrentMetrics();
    const now = new Date();

    const [
      totalProfiles,
      activeSessionsCount,
      outboxBacklogCount,
      gologinAccounts,
      unresolvedAnomaliesCount,
      criticalAnomaliesCount,
      workerNodes,
    ] = await Promise.all([
      prisma.profile.count(),
      prisma.sessionLock.count({ where: { expiresAt: { gt: now } } }),
      prisma.profileCloudSyncOutbox.count(),
      prisma.gologinMasterAccount.findMany({
        select: { id: true, name: true, currentProfileCount: true, maxProfilesQuota: true, status: true, isActive: true, dailyLaunchCount: true },
      }),
      prisma.serverAnomaly.count({ where: { resolved: false } }),
      prisma.serverAnomaly.count({ where: { resolved: false, severity: AnomalySeverity.CRITICAL } }),
      WorkerClusterService.listWorkerNodes(),
    ]);

    const activeWorkersCount = workerNodes.filter((w) => w.status === 'ONLINE').length;

    res.json({
      success: true,
      timestamp: new Date().toISOString(),
      system: {
        platform: process.platform,
        uptimeSeconds: Math.round(process.uptime()),
        cpuCount: os.cpus().length,
        cpuUsagePercent: metrics.cpuUsagePercent,
        memory: metrics.memory,
        eventLoopLagMs: metrics.eventLoopLagMs,
        dbLatencyMs: metrics.dbLatencyMs,
      },
      workload: {
        activeSessionLocks: activeSessionsCount,
        outboxQueueBacklog: outboxBacklogCount,
        totalProfiles,
        proxyPool: metrics.proxies,
        gologinAccounts,
        workers: {
          total: workerNodes.length,
          active: activeWorkersCount,
        },
      },
      anomalies: {
        unresolvedTotal: unresolvedAnomaliesCount,
        criticalTotal: criticalAnomaliesCount,
      },
    });
  } catch (error: unknown) {
    console.error('[Telemetry] summary failed', error instanceof Error ? error.message : 'Unknown error');
    res.status(500).json({
      success: false,
      error: 'INTERNAL_SERVER_ERROR',
      message: error instanceof Error ? error.message : 'Unexpected server error',
    });
  }
});

// GET /api/v1/telemetry/metrics-history - Lấy chuỗi dữ liệu thời gian thực 60 phút
telemetryRouter.get('/metrics-history', rbacGuard([UserRole.ADMIN]), async (_req, res) => {
  try {
    const history = ServerMetricsService.getHistory();
    // Nếu buffer rỗng, lấy ngay 1 mẫu
    if (history.length === 0) {
      const current = await ServerMetricsService.collectCurrentMetrics();
      return res.json({ success: true, data: [current] });
    }
    return res.json({ success: true, data: history });
  } catch (error: unknown) {
    return res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to retrieve metrics history',
    });
  }
});

// GET /api/v1/telemetry/anomalies - Danh sách bất thường phát hiện được
telemetryRouter.get('/anomalies', rbacGuard([UserRole.ADMIN]), async (req, res) => {
  try {
    const { resolved, severity, type, limit } = req.query as {
      resolved?: string;
      severity?: AnomalySeverity;
      type?: AnomalyType;
      limit?: string;
    };

    const where: {
      resolved?: boolean;
      severity?: AnomalySeverity;
      type?: AnomalyType;
    } = {};

    if (resolved !== undefined && resolved !== '') {
      where.resolved = resolved === 'true';
    }
    if (severity) {
      where.severity = severity;
    }
    if (type) {
      where.type = type;
    }

    const take = limit ? Math.min(100, Math.max(1, parseInt(limit, 10))) : 50;

    const anomalies = await prisma.serverAnomaly.findMany({
      where,
      orderBy: [{ resolved: 'asc' }, { createdAt: 'desc' }],
      take,
    });

    res.json({
      success: true,
      count: anomalies.length,
      data: anomalies,
    });
  } catch (error: unknown) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to retrieve anomalies',
    });
  }
});

// POST /api/v1/telemetry/anomalies/:id/resolve - Đánh dấu giải quyết sự cố
telemetryRouter.post('/anomalies/:id/resolve', rbacGuard([UserRole.ADMIN]), async (req, res) => {
  try {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    if (!id) {
      return res.status(400).json({ success: false, error: 'id is required' });
    }
    const resolvedItem = await AnomalyDetectorService.resolveAnomaly(id);
    if (!resolvedItem) {
      return res.status(404).json({ success: false, error: 'Anomaly not found or already resolved' });
    }
    return res.json({ success: true, data: resolvedItem });
  } catch (error: unknown) {
    return res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Resolve anomaly failed',
    });
  }
});

// POST /api/v1/telemetry/anomalies/run-check - Kích hoạt quét bất thường thủ công
telemetryRouter.post('/anomalies/run-check', rbacGuard([UserRole.ADMIN]), async (_req, res) => {
  try {
    const result = await AnomalyDetectorService.runComprehensiveScan();
    res.json({
      success: true,
      result,
    });
  } catch (error: unknown) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Anomaly scan failed',
    });
  }
});

// GET /api/v1/telemetry/worker-nodes - Danh sách toàn bộ các máy trạm kết nối
telemetryRouter.get('/worker-nodes', rbacGuard([UserRole.ADMIN]), async (_req, res) => {
  try {
    const nodes = await WorkerClusterService.listWorkerNodes();
    res.json({
      success: true,
      count: nodes.length,
      data: nodes,
    });
  } catch (error: unknown) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to list worker nodes',
    });
  }
});

// DELETE /api/v1/telemetry/worker-nodes/:clientId - Xóa máy trạm khỏi theo dõi
telemetryRouter.delete('/worker-nodes/:clientId', rbacGuard([UserRole.ADMIN]), async (req, res) => {
  try {
    const clientId = Array.isArray(req.params.clientId) ? req.params.clientId[0] : req.params.clientId;
    if (!clientId) {
      return res.status(400).json({ success: false, error: 'clientId is required' });
    }
    const deleted = await WorkerClusterService.removeWorkerNode(clientId);
    res.json({ success: deleted });
  } catch (error: unknown) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Remove worker node failed',
    });
  }
});

// GET /api/v1/telemetry/maintenance-mode - Kiểm tra trạng thái bảo trì
telemetryRouter.get('/maintenance-mode', async (_req, res) => {
  try {
    const setting = await prisma.serverSetting.findUnique({
      where: { key: 'maintenance_mode' },
    });
    const isMaintenance = setting?.value === true || (typeof setting?.value === 'object' && (setting?.value as Record<string, unknown>)?.enabled === true);
    res.json({
      success: true,
      maintenanceMode: Boolean(isMaintenance),
    });
  } catch {
    res.json({ success: true, maintenanceMode: false });
  }
});

// POST /api/v1/telemetry/maintenance-mode - Bật/tắt chế độ bảo trì
telemetryRouter.post('/maintenance-mode', rbacGuard([UserRole.ADMIN]), async (req, res) => {
  try {
    const validation = maintenanceModeSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({ success: false, error: 'Invalid maintenance mode payload' });
    }
    const { enabled, reason } = validation.data;
    const value = {
      enabled,
      reason: reason || 'Scheduled system maintenance and upgrade',
      updatedAt: new Date().toISOString(),
    };

    await prisma.serverSetting.upsert({
      where: { key: 'maintenance_mode' },
      update: { value },
      create: { key: 'maintenance_mode', value },
    });

    res.json({
      success: true,
      maintenanceMode: Boolean(enabled),
      value,
    });
  } catch (error: unknown) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Toggle maintenance mode failed',
    });
  }
});

// POST /api/v1/telemetry/remedy/:action - Kích hoạt hành động khắc phục 1-Click
telemetryRouter.post('/remedy/:action', rbacGuard([UserRole.ADMIN]), async (req, res) => {
  try {
    const rawAction = Array.isArray(req.params.action) ? req.params.action[0] : req.params.action;
    const action = rawAction as 'reap-zombies' | 'benchmark-proxies' | 'run-scan';
    const result = await AnomalyDetectorService.executeRemedy(action);
    res.json(result);
  } catch (error: unknown) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Remedy execution failed',
    });
  }
});

// POST /api/v1/telemetry/reap-sessions - Kích hoạt thu hồi các session chết thủ công
telemetryRouter.post('/reap-sessions', rbacGuard([UserRole.ADMIN]), async (_req, res) => {
  try {
    const result = await SessionReaperService.reapExpiredSessions();
    res.json({
      success: true,
      result,
    });
  } catch (error: unknown) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
});

// POST /api/v1/telemetry/benchmark-proxies - Kích hoạt kiểm tra toàn bộ proxy thủ công
telemetryRouter.post('/benchmark-proxies', rbacGuard([UserRole.ADMIN]), async (_req, res) => {
  try {
    const result = await ProxyBenchmarkerService.benchmarkAllProxies();
    res.json({
      success: true,
      result,
    });
  } catch (error: unknown) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
});

// GET /api/v1/telemetry/snapshot - Tải bản sao lưu cấu hình toàn diện (JSON Database Snapshot)
telemetryRouter.get('/snapshot', rbacGuard([UserRole.ADMIN]), async (_req, res) => {
  try {
    const snapshot = await DatabaseSnapshotService.exportSnapshot();
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="gologinmanager-snapshot-${Date.now()}.json"`);
    res.json(snapshot);
  } catch (error: unknown) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
});
