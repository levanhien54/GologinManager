import React, { useState, useEffect, useMemo, useCallback } from 'react';
import axios from 'axios';
import { toast } from 'sonner';
import {
  Server,
  Cpu,
  Activity,
  CheckCircle2,
  RefreshCw,
  Shield,
  ShieldAlert,
  HardDrive,
  Database,
  Radio,
  Trash2,
  Power,
  Download,
  Layers,
  Play,
  Monitor,
  Workflow,
  Wrench,
  Check,
  Globe,
} from 'lucide-react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';

interface AnomalyItem {
  id: string;
  type: 'ZOMBIE_SESSION' | 'PROXY_SPIKE' | 'CLOUD_RATE_EXCEEDED' | 'COOKIE_CHECKPOINT_SURGE' | 'SYSTEM_RESOURCE_EXHAUSTED' | 'SECURITY_MISMATCH';
  severity: 'CRITICAL' | 'WARNING' | 'INFO';
  title: string;
  description: string;
  details?: Record<string, unknown> | null;
  resolved: boolean;
  resolvedAt?: string | null;
  createdAt: string;
}

interface WorkerNode {
  id: string;
  clientId: string;
  ipAddress: string | null;
  hardwareId: string | null;
  clientVersion: string | null;
  activeSessions: number;
  lastSeenAt: string;
  status: 'ONLINE' | 'STALE' | 'OFFLINE';
}

interface MetricPoint {
  timestamp: string;
  cpuUsagePercent: number;
  memory: {
    totalMb: number;
    usedMb: number;
    freeMb: number;
    usagePercent: number;
    heapUsedMb: number;
    heapTotalMb: number;
  };
  eventLoopLagMs: number;
  activeSessions: number;
  outboxBacklog: number;
  dbLatencyMs: number;
  proxies?: {
    total: number;
    active: number;
    healthRatio: number;
  };
}

interface TelemetryOverview {
  system: {
    platform: string;
    uptimeSeconds: number;
    cpuCount: number;
    cpuUsagePercent: number;
    memory: {
      totalMb: number;
      usedMb: number;
      freeMb: number;
      usagePercent: number;
      heapUsedMb: number;
      heapTotalMb: number;
    };
    eventLoopLagMs: number;
    dbLatencyMs: number;
  };
  workload: {
    activeSessionLocks: number;
    outboxQueueBacklog: number;
    totalProfiles: number;
    proxyPool: {
      total: number;
      active: number;
      healthRatio: number;
    };
    workers: {
      total: number;
      active: number;
    };
  };
  anomalies: {
    unresolvedTotal: number;
    criticalTotal: number;
  };
}

const API_BASE = (import.meta.env.VITE_API_GATEWAY_URL || 'http://localhost:4000/api/v1').replace(/\/$/, '');

export function ServerManagementHub() {
  const [activeTab, setActiveTab] = useState<'overview' | 'radar' | 'workers' | 'queues' | 'maintenance'>('overview');
  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState<TelemetryOverview | null>(null);
  const [history, setHistory] = useState<MetricPoint[]>([]);
  const [anomalies, setAnomalies] = useState<AnomalyItem[]>([]);
  const [workers, setWorkers] = useState<WorkerNode[]>([]);
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [anomalyFilter, setAnomalyFilter] = useState<'ALL' | 'UNRESOLVED' | 'RESOLVED'>('UNRESOLVED');

  const authHeaders = useMemo(() => {
    const token = localStorage.getItem('access_token') || localStorage.getItem('gologin_access_token');
    return token ? { Authorization: `Bearer ${token}` } : {};
  }, []);

  const fetchData = useCallback(async () => {
    try {
      const [overviewRes, historyRes, anomaliesRes, workersRes, maintRes] = await Promise.allSettled([
        axios.get(`${API_BASE}/telemetry`, { headers: authHeaders }),
        axios.get(`${API_BASE}/telemetry/metrics-history`, { headers: authHeaders }),
        axios.get(`${API_BASE}/telemetry/anomalies?limit=100`, { headers: authHeaders }),
        axios.get(`${API_BASE}/telemetry/worker-nodes`, { headers: authHeaders }),
        axios.get(`${API_BASE}/telemetry/maintenance-mode`, { headers: authHeaders }),
      ]);

      if (overviewRes.status === 'fulfilled' && overviewRes.value.data?.success) {
        setOverview(overviewRes.value.data);
      }
      if (historyRes.status === 'fulfilled' && historyRes.value.data?.success) {
        setHistory(historyRes.value.data.data || []);
      }
      if (anomaliesRes.status === 'fulfilled' && anomaliesRes.value.data?.success) {
        setAnomalies(anomaliesRes.value.data.data || []);
      }
      if (workersRes.status === 'fulfilled' && workersRes.value.data?.success) {
        setWorkers(workersRes.value.data.data || []);
      }
      if (maintRes.status === 'fulfilled' && maintRes.value.data?.success) {
        setMaintenanceMode(Boolean(maintRes.value.data.maintenanceMode));
      }
    } catch (err: unknown) {
      console.warn('[ServerHub] Fetch failed', err);
    } finally {
      setLoading(false);
    }
  }, [authHeaders]);

  useEffect(() => {
    void fetchData();
    const interval = setInterval(() => {
      void fetchData();
    }, 15000); // 15s auto-refresh
    return () => clearInterval(interval);
  }, [fetchData]);

  // 1-Click Remediation
  const handleRemedyAction = async (action: 'reap-zombies' | 'benchmark-proxies' | 'run-scan' | 'flush-outbox') => {
    setActionLoading(action);
    try {
      const res = await axios.post(`${API_BASE}/telemetry/remedy/${action}`, {}, { headers: authHeaders });
      if (res.data?.success) {
        toast.success('Thao tác thành công', { description: res.data.message });
        await fetchData();
      } else {
        toast.error('Thất bại', { description: res.data?.message || 'Có lỗi xảy ra' });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Lỗi kết nối';
      toast.error('Lỗi khi thực thi', { description: msg });
    } finally {
      setActionLoading(null);
    }
  };

  // Resolve an anomaly
  const handleResolveAnomaly = async (id: string) => {
    try {
      const res = await axios.post(`${API_BASE}/telemetry/anomalies/${id}/resolve`, {}, { headers: authHeaders });
      if (res.data?.success) {
        toast.success('Đã giải quyết cảnh báo');
        setAnomalies((prev) => prev.map((a) => (a.id === id ? { ...a, resolved: true, resolvedAt: new Date().toISOString() } : a)));
      }
    } catch (err: unknown) {
      toast.error('Không thể cập nhật trạng thái', { description: err instanceof Error ? err.message : '' });
    }
  };

  // Toggle Maintenance Mode
  const handleToggleMaintenance = async () => {
    const nextState = !maintenanceMode;
    const confirmMsg = nextState
      ? 'BẬT Chế Độ Bảo Trì? Toàn bộ nhân viên sẽ bị tạm dừng mở profile mới.'
      : 'TẮT Chế Độ Bảo Trì và khôi phục hoạt động bình thường?';

    if (!window.confirm(confirmMsg)) return;

    setActionLoading('maintenance');
    try {
      const res = await axios.post(
        `${API_BASE}/telemetry/maintenance-mode`,
        { enabled: nextState, reason: 'Manual toggle from Server Hub' },
        { headers: authHeaders }
      );
      if (res.data?.success) {
        setMaintenanceMode(nextState);
        toast.success(nextState ? 'Đã kích hoạt chế độ bảo trì' : 'Đã tắt chế độ bảo trì');
      }
    } catch (err: unknown) {
      toast.error('Lỗi cấu hình', { description: err instanceof Error ? err.message : '' });
    } finally {
      setActionLoading(null);
    }
  };

  // Download DB Snapshot
  const handleDownloadSnapshot = async () => {
    setActionLoading('snapshot');
    try {
      const res = await axios.get(`${API_BASE}/telemetry/snapshot`, {
        headers: authHeaders,
        responseType: 'blob',
      });
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `gologinmanager-snapshot-${Date.now()}.json`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      toast.success('Đã tải bản sao lưu Database Snapshot');
    } catch (err: unknown) {
      toast.error('Không thể tải bản sao lưu', { description: err instanceof Error ? err.message : '' });
    } finally {
      setActionLoading(null);
    }
  };

  const filteredAnomalies = useMemo(() => {
    if (anomalyFilter === 'UNRESOLVED') return anomalies.filter((a) => !a.resolved);
    if (anomalyFilter === 'RESOLVED') return anomalies.filter((a) => a.resolved);
    return anomalies;
  }, [anomalies, anomalyFilter]);

  const criticalCount = useMemo(() => anomalies.filter((a) => !a.resolved && a.severity === 'CRITICAL').length, [anomalies]);
  const warningCount = useMemo(() => anomalies.filter((a) => !a.resolved && a.severity === 'WARNING').length, [anomalies]);

  // Chart data format
  const chartData = useMemo(() => {
    return history.map((p) => {
      const time = new Date(p.timestamp).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
      return {
        time,
        cpu: p.cpuUsagePercent,
        ram: p.memory.usagePercent,
        heap: Math.round((p.memory.heapUsedMb / (p.memory.heapTotalMb || 1)) * 100),
        sessions: p.activeSessions,
        outbox: p.outboxBacklog,
        dbLatency: p.dbLatencyMs,
      };
    });
  }, [history]);

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-background text-foreground">
      {/* Top Banner if in Maintenance Mode */}
      {maintenanceMode && (
        <div className="bg-amber-500/15 border-b border-amber-500/30 px-6 py-2 flex items-center justify-between text-amber-400 text-xs font-semibold shrink-0">
          <div className="flex items-center gap-2">
            <Wrench className="w-4 h-4 animate-spin" />
            <span>HỆ THỐNG ĐANG Ở CHẾ ĐỘ BẢO TRÌ & NÂNG CẤP (MAINTENANCE MODE) — Khóa tạm thời thao tác khởi chạy profile</span>
          </div>
          <button
            onClick={handleToggleMaintenance}
            className="px-2.5 py-1 rounded bg-amber-500 text-black font-bold text-[10px] hover:bg-amber-400 transition"
          >
            Tắt Bảo Trì
          </button>
        </div>
      )}

      {/* Header Bar */}
      <header className="h-16 border-b border-border/80 px-6 flex items-center justify-between shrink-0 bg-card/40 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 shadow-sm shadow-cyan-500/10">
            <Server className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="font-bold text-base text-foreground tracking-tight">Trung Tâm Quản Trị Máy Chủ & Radar Bất Thường</h1>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                CONTROL PLANE ONLINE
              </span>
            </div>
            <p className="text-xs text-muted-foreground">Giám sát hạ tầng máy chủ, cụm máy trạm và phát hiện sự cố tự động thời gian thực</p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={() => handleRemedyAction('run-scan')}
            disabled={actionLoading === 'run-scan'}
            className="h-9 px-3.5 text-xs font-medium rounded-xl bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 hover:bg-cyan-500/20 flex items-center gap-2 transition"
            title="Kích hoạt quét toàn diện ngay lập tức"
          >
            <Radio className={`w-3.5 h-3.5 ${actionLoading === 'run-scan' ? 'animate-spin' : 'text-cyan-400'}`} />
            <span>{actionLoading === 'run-scan' ? 'Đang Quét...' : 'Quét Radar Ngay'}</span>
          </button>

          <button
            onClick={() => void fetchData()}
            disabled={loading}
            className="h-9 px-3 text-xs font-medium rounded-xl bg-card border border-border hover:bg-accent flex items-center gap-1.5 text-foreground transition"
            title="Làm mới dữ liệu"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : 'text-muted-foreground'}`} />
            <span>Làm Mới</span>
          </button>
        </div>
      </header>

      {/* Tabs Navigation */}
      <div className="border-b border-border/80 px-6 flex items-center gap-2 shrink-0 bg-card/20">
        <TabButton
          active={activeTab === 'overview'}
          onClick={() => setActiveTab('overview')}
          icon={<Activity className="w-4 h-4 text-cyan-400" />}
          label="Hạ Tầng & Tài Nguyên"
        />
        <TabButton
          active={activeTab === 'radar'}
          onClick={() => setActiveTab('radar')}
          icon={<ShieldAlert className={`w-4 h-4 ${criticalCount > 0 ? 'text-red-400 animate-pulse' : 'text-amber-400'}`} />}
          label="Radar Bất Thường"
          badge={criticalCount > 0 ? `${criticalCount} Critical` : warningCount > 0 ? `${warningCount} Warn` : undefined}
          badgeTone={criticalCount > 0 ? 'red' : 'amber'}
        />
        <TabButton
          active={activeTab === 'workers'}
          onClick={() => setActiveTab('workers')}
          icon={<Monitor className="w-4 h-4 text-blue-400" />}
          label="Cụm Máy Trạm"
          badge={workers.filter((w) => w.status === 'ONLINE').length > 0 ? `${workers.filter((w) => w.status === 'ONLINE').length} Online` : undefined}
          badgeTone="blue"
        />
        <TabButton
          active={activeTab === 'queues'}
          onClick={() => setActiveTab('queues')}
          icon={<Workflow className="w-4 h-4 text-purple-400" />}
          label="Hàng Đợi & Tác Vụ Nền"
        />
        <TabButton
          active={activeTab === 'maintenance'}
          onClick={() => setActiveTab('maintenance')}
          icon={<Wrench className="w-4 h-4 text-emerald-400" />}
          label="Nâng Cấp & Bảo Trì"
          badge={maintenanceMode ? 'Bảo Trì' : undefined}
          badgeTone="amber"
        />
      </div>

      {/* Main Tab Content Area */}
      <div className="flex-1 overflow-y-auto p-6 space-y-6">
        {/* ─── TAB 1: OVERVIEW & SYSTEM RESOURCES ─────────────────────────────── */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            {/* Top Metric Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <MetricCard
                title="Tải CPU Máy Chủ"
                value={`${overview?.system.cpuUsagePercent ?? 0}%`}
                subtext={`${overview?.system.cpuCount ?? 1} Cores (${overview?.system.platform ?? 'Node.js'})`}
                icon={<Cpu className="w-5 h-5 text-cyan-400" />}
                tone="cyan"
              />
              <MetricCard
                title="Bộ Nhớ RAM / Heap"
                value={`${overview?.system.memory.usagePercent ?? 0}%`}
                subtext={`${overview?.system.memory.usedMb ?? 0} MB / ${overview?.system.memory.totalMb ?? 0} MB (Heap: ${overview?.system.memory.heapUsedMb ?? 0} MB)`}
                icon={<HardDrive className="w-5 h-5 text-purple-400" />}
                tone="purple"
              />
              <MetricCard
                title="Độ Trễ PostgreSQL"
                value={overview?.system.dbLatencyMs !== undefined && overview.system.dbLatencyMs >= 0 ? `${overview.system.dbLatencyMs} ms` : 'N/A'}
                subtext={overview?.system.dbLatencyMs !== undefined && overview.system.dbLatencyMs < 50 ? 'Kết nối cực nhanh (Healthy)' : 'Chậm / Đang tải'}
                icon={<Database className="w-5 h-5 text-emerald-400" />}
                tone="emerald"
              />
              <MetricCard
                title="Sự Cố Radar Bất Thường"
                value={String(overview?.anomalies.unresolvedTotal ?? 0)}
                subtext={`${overview?.anomalies.criticalTotal ?? 0} sự cố nghiêm trọng (Critical)`}
                icon={<ShieldAlert className="w-5 h-5 text-red-400" />}
                tone={overview?.anomalies.criticalTotal ? 'red' : 'emerald'}
              />
            </div>

            {/* Live Chart: CPU & RAM Timeline */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 p-5 rounded-2xl bg-card border border-border/80 space-y-4 shadow-sm">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-bold text-sm text-foreground">Diễn Biến Tải Tài Nguyên (60 Phút Qua)</h3>
                    <p className="text-xs text-muted-foreground">Theo dõi biến thiên CPU %, RAM % và Node Heap</p>
                  </div>
                  <div className="flex items-center gap-4 text-xs">
                    <span className="flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-cyan-400" /> CPU (%)
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-purple-400" /> RAM (%)
                    </span>
                  </div>
                </div>

                <div className="h-64 w-full text-xs">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={chartData}>
                      <defs>
                        <linearGradient id="cpuGradient" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#22d3ee" stopOpacity={0.4} />
                          <stop offset="95%" stopColor="#22d3ee" stopOpacity={0.0} />
                        </linearGradient>
                        <linearGradient id="ramGradient" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#c084fc" stopOpacity={0.4} />
                          <stop offset="95%" stopColor="#c084fc" stopOpacity={0.0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                      <XAxis dataKey="time" stroke="#94a3b8" tick={{ fontSize: 10 }} />
                      <YAxis domain={[0, 100]} stroke="#94a3b8" tick={{ fontSize: 10 }} />
                      <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#475569', borderRadius: '8px', fontSize: '11px' }} />
                      <Area type="monotone" dataKey="cpu" name="CPU (%)" stroke="#22d3ee" fillOpacity={1} fill="url(#cpuGradient)" />
                      <Area type="monotone" dataKey="ram" name="RAM (%)" stroke="#c084fc" fillOpacity={1} fill="url(#ramGradient)" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Workload Status Panel */}
              <div className="p-5 rounded-2xl bg-card border border-border/80 space-y-4 shadow-sm flex flex-col justify-between">
                <div>
                  <h3 className="font-bold text-sm text-foreground">Trạng Thái Tải Công Việc</h3>
                  <p className="text-xs text-muted-foreground mt-0.5">Khối lượng phiên và hàng đợi đồng bộ</p>
                </div>

                <div className="space-y-3 my-auto text-xs">
                  <div className="p-3 rounded-xl bg-background/80 border border-border/60 flex items-center justify-between">
                    <span className="text-muted-foreground flex items-center gap-2">
                      <Play className="w-3.5 h-3.5 text-amber-400" /> Khóa Phiên Đang Mở (Locks)
                    </span>
                    <span className="font-bold text-amber-400 font-mono text-sm">{overview?.workload.activeSessionLocks ?? 0}</span>
                  </div>

                  <div className="p-3 rounded-xl bg-background/80 border border-border/60 flex items-center justify-between">
                    <span className="text-muted-foreground flex items-center gap-2">
                      <Layers className="w-3.5 h-3.5 text-purple-400" /> Hàng Đợi Outbox Chờ Sync
                    </span>
                    <span className="font-bold text-purple-400 font-mono text-sm">{overview?.workload.outboxQueueBacklog ?? 0}</span>
                  </div>

                  <div className="p-3 rounded-xl bg-background/80 border border-border/60 flex items-center justify-between">
                    <span className="text-muted-foreground flex items-center gap-2">
                      <Globe className="w-3.5 h-3.5 text-emerald-400" /> Tỷ Lệ Proxy Hoạt Động
                    </span>
                    <span className="font-bold text-emerald-400 font-mono text-sm">
                      {overview?.workload.proxyPool.active ?? 0} / {overview?.workload.proxyPool.total ?? 0} ({overview?.workload.proxyPool.healthRatio ?? 100}%)
                    </span>
                  </div>

                  <div className="p-3 rounded-xl bg-background/80 border border-border/60 flex items-center justify-between">
                    <span className="text-muted-foreground flex items-center gap-2">
                      <Monitor className="w-3.5 h-3.5 text-blue-400" /> Máy Trạm Đang Kết Nối
                    </span>
                    <span className="font-bold text-blue-400 font-mono text-sm">
                      {overview?.workload.workers.active ?? 0} / {overview?.workload.workers.total ?? 0} Online
                    </span>
                  </div>
                </div>

                <div className="pt-3 border-t border-border/60 flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>Thời gian chạy máy chủ:</span>
                  <span className="font-mono font-semibold text-foreground">
                    {Math.floor((overview?.system.uptimeSeconds ?? 0) / 3600)}h {Math.floor(((overview?.system.uptimeSeconds ?? 0) % 3600) / 60)}m
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ─── TAB 2: ANOMALY RADAR ───────────────────────────────────────────── */}
        {activeTab === 'radar' && (
          <div className="space-y-6">
            {/* Action Bar */}
            <div className="flex flex-wrap items-center justify-between gap-4 p-4 rounded-2xl bg-card border border-border/80">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-muted-foreground">Lọc theo trạng thái:</span>
                <button
                  onClick={() => setAnomalyFilter('UNRESOLVED')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition ${
                    anomalyFilter === 'UNRESOLVED' ? 'bg-primary text-primary-foreground' : 'bg-background hover:bg-accent'
                  }`}
                >
                  Chưa Giải Quyết ({anomalies.filter((a) => !a.resolved).length})
                </button>
                <button
                  onClick={() => setAnomalyFilter('RESOLVED')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition ${
                    anomalyFilter === 'RESOLVED' ? 'bg-primary text-primary-foreground' : 'bg-background hover:bg-accent'
                  }`}
                >
                  Đã Xử Lý ({anomalies.filter((a) => a.resolved).length})
                </button>
                <button
                  onClick={() => setAnomalyFilter('ALL')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition ${
                    anomalyFilter === 'ALL' ? 'bg-primary text-primary-foreground' : 'bg-background hover:bg-accent'
                  }`}
                >
                  Tất Cả ({anomalies.length})
                </button>
              </div>

              {/* 1-Click Remediation Fast Buttons */}
              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleRemedyAction('reap-zombies')}
                  disabled={actionLoading === 'reap-zombies'}
                  className="h-8 px-3 rounded-lg bg-amber-500/10 text-amber-400 border border-amber-500/20 hover:bg-amber-500/20 text-xs font-semibold flex items-center gap-1.5 transition"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Thu Hồi Zombie Locks</span>
                </button>

                <button
                  onClick={() => handleRemedyAction('benchmark-proxies')}
                  disabled={actionLoading === 'benchmark-proxies'}
                  className="h-8 px-3 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 hover:bg-emerald-500/20 text-xs font-semibold flex items-center gap-1.5 transition"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Kiểm Tra Lại Proxy</span>
                </button>
              </div>
            </div>

            {/* Anomaly Cards List */}
            {filteredAnomalies.length === 0 ? (
              <div className="p-16 rounded-2xl border border-border bg-card/30 text-center space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 text-emerald-400 mx-auto flex items-center justify-center">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <h3 className="text-sm font-bold text-foreground">Hệ thống an toàn — Không phát hiện bất thường</h3>
                <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                  Toàn bộ các chỉ số về khóa phiên, proxy pool, cloud API và tài nguyên máy chủ đều đang ở mức lý tưởng.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {filteredAnomalies.map((item) => (
                  <div
                    key={item.id}
                    className={`p-5 rounded-2xl border transition-all ${
                      item.resolved
                        ? 'bg-card/40 border-border/60 opacity-60'
                        : item.severity === 'CRITICAL'
                        ? 'bg-red-500/5 border-red-500/30 shadow-lg shadow-red-500/5'
                        : 'bg-amber-500/5 border-amber-500/30'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex items-start gap-3 min-w-0">
                        <div
                          className={`p-2 rounded-xl shrink-0 ${
                            item.severity === 'CRITICAL'
                              ? 'bg-red-500/20 text-red-400'
                              : item.severity === 'WARNING'
                              ? 'bg-amber-500/20 text-amber-400'
                              : 'bg-blue-500/20 text-blue-400'
                          }`}
                        >
                          <ShieldAlert className="w-5 h-5" />
                        </div>

                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                item.severity === 'CRITICAL'
                                  ? 'bg-red-500/20 text-red-400 border border-red-500/30 animate-pulse'
                                  : 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                              }`}
                            >
                              {item.severity}
                            </span>
                            <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-card border border-border text-muted-foreground">
                              {item.type}
                            </span>
                            {item.resolved && (
                              <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/20 text-emerald-400">
                                Đã Xử Lý
                              </span>
                            )}
                          </div>
                          <h4 className="font-bold text-sm text-foreground">{item.title}</h4>
                          <p className="text-xs text-muted-foreground">{item.description}</p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {!item.resolved && (
                          <button
                            onClick={() => handleResolveAnomaly(item.id)}
                            className="h-8 px-3 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 hover:bg-emerald-500 hover:text-black font-semibold text-xs flex items-center gap-1.5 transition"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Đã Giải Quyết</span>
                          </button>
                        )}
                        <span className="text-[11px] text-muted-foreground font-mono">
                          {new Date(item.createdAt).toLocaleTimeString()}
                        </span>
                      </div>
                    </div>

                    {item.details && (
                      <div className="mt-3 p-3 rounded-xl bg-background/80 border border-border/60 text-[11px] font-mono text-muted-foreground overflow-x-auto">
                        <pre>{JSON.stringify(item.details, null, 2)}</pre>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ─── TAB 3: WORKER NODES CLUSTER ────────────────────────────────────── */}
        {activeTab === 'workers' && (
          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-bold text-base text-foreground">Danh Sách Máy Trạm (Worker Desktop Nodes)</h3>
                <p className="text-xs text-muted-foreground">Theo dõi địa chỉ IP, Hardware ID và tải phiên làm việc theo từng máy trạm</p>
              </div>
              <span className="text-xs font-semibold text-muted-foreground">
                Tổng cộng: <strong className="text-foreground">{workers.length}</strong> máy trạm
              </span>
            </div>

            {workers.length === 0 ? (
              <div className="p-16 rounded-2xl border border-border bg-card/30 text-center space-y-3">
                <Monitor className="w-8 h-8 text-muted-foreground mx-auto" />
                <h4 className="text-sm font-semibold">Chưa có máy trạm nào đăng ký Heartbeat</h4>
                <p className="text-xs text-muted-foreground">
                  Khi nhân viên mở ứng dụng Electron Desktop, máy trạm sẽ tự động gửi nhịp tim lên Gateway.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {workers.map((w) => (
                  <div key={w.id} className="p-5 rounded-2xl bg-card border border-border/80 space-y-4 shadow-sm">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Monitor className="w-4 h-4 text-blue-400" />
                        <h4 className="font-bold text-sm font-mono truncate">{w.clientId}</h4>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          w.status === 'ONLINE'
                            ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                            : w.status === 'STALE'
                            ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                            : 'bg-slate-500/10 text-slate-400 border border-slate-500/20'
                        }`}
                      >
                        {w.status}
                      </span>
                    </div>

                    <div className="space-y-1.5 text-xs text-muted-foreground">
                      <div className="flex justify-between">
                        <span>IP Address:</span>
                        <span className="font-mono text-foreground">{w.ipAddress || '127.0.0.1'}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Hardware ID:</span>
                        <span className="font-mono text-foreground truncate max-w-[140px]">{w.hardwareId || 'N/A'}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Phiên bản App:</span>
                        <span className="font-mono text-foreground">{w.clientVersion || 'v1.0.0'}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Số profile đang mở:</span>
                        <span className="font-bold text-amber-400 font-mono">{w.activeSessions}</span>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-border/60 text-[10px] text-muted-foreground flex items-center justify-between">
                      <span>Nhịp tim cuối:</span>
                      <span>{new Date(w.lastSeenAt).toLocaleTimeString()}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ─── TAB 4: QUEUES & BACKGROUND JOBS ────────────────────────────────── */}
        {activeTab === 'queues' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Graphile Worker Status */}
              <div className="p-5 rounded-2xl bg-card border border-border/80 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Workflow className="w-5 h-5 text-purple-400" />
                    <h3 className="font-bold text-sm text-foreground">Graphile Worker (PostgreSQL Queue)</h3>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                    RUNNING
                  </span>
                </div>

                <p className="text-xs text-muted-foreground">
                  Graphile Worker quản lý các tác vụ ngầm định kỳ: đồng bộ Cookie lên GoLogin Cloud, quét sức khỏe Proxy và kiểm tra bất thường.
                </p>

                <div className="space-y-2 text-xs">
                  <div className="p-2.5 rounded-xl bg-background/80 border border-border/60 flex justify-between">
                    <span>Concurrency Worker:</span>
                    <span className="font-bold font-mono text-foreground">5 Workers</span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-background/80 border border-border/60 flex justify-between">
                    <span>Chu kỳ Cron Cookie Sync:</span>
                    <span className="font-mono text-foreground">Mỗi 2 phút</span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-background/80 border border-border/60 flex justify-between">
                    <span>Chu kỳ Cron Proxy Benchmark:</span>
                    <span className="font-mono text-foreground">Mỗi 5 phút</span>
                  </div>
                </div>
              </div>

              {/* Outbox Pattern Queue Status */}
              <div className="p-5 rounded-2xl bg-card border border-border/80 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Layers className="w-5 h-5 text-cyan-400" />
                    <h3 className="font-bold text-sm text-foreground">Cookie Cloud Sync Outbox Backlog</h3>
                  </div>
                  <span className="font-mono font-bold text-sm text-cyan-400">
                    {overview?.workload.outboxQueueBacklog ?? 0} Backlog
                  </span>
                </div>

                <p className="text-xs text-muted-foreground">
                  Đảm bảo 100% dữ liệu Cookies phiên làm việc được lưu bền vững vào PostgreSQL trước khi nạp dần lên GoLogin Cloud theo ngân sách an toàn (Max 30 req/min).
                </p>

                <div className="pt-4">
                  <button
                    onClick={() => handleRemedyAction('flush-outbox')}
                    disabled={actionLoading === 'flush-outbox'}
                    className="w-full h-9 rounded-xl bg-primary text-primary-foreground font-semibold text-xs hover:bg-primary/90 transition shadow-sm flex items-center justify-center gap-2"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${actionLoading === 'flush-outbox' ? 'animate-spin' : ''}`} />
                    <span>{actionLoading === 'flush-outbox' ? 'Đang Xả Hàng Đợi...' : 'Kích Hoạt Xả Hàng Đợi (Flush Outbox)'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ─── TAB 5: UPGRADE & MAINTENANCE ───────────────────────────────────── */}
        {activeTab === 'maintenance' && (
          <div className="space-y-6 max-w-4xl">
            {/* Maintenance Mode Toggle Card */}
            <div className="p-6 rounded-2xl bg-card border border-border/80 space-y-4 shadow-sm">
              <div className="flex items-center justify-between">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Wrench className="w-5 h-5 text-amber-400" />
                    <h3 className="font-bold text-sm text-foreground">Chế Độ Bảo Trì & Nâng Cấp Hệ Thống</h3>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Khi bật, toàn bộ nhân viên sẽ nhận thông báo hệ thống đang bảo trì và bị khóa chức năng mở profile mới.
                  </p>
                </div>

                <button
                  onClick={handleToggleMaintenance}
                  disabled={actionLoading === 'maintenance'}
                  className={`h-9 px-4 rounded-xl font-bold text-xs flex items-center gap-2 transition ${
                    maintenanceMode
                      ? 'bg-red-500 text-white hover:bg-red-600'
                      : 'bg-amber-500 text-black hover:bg-amber-400'
                  }`}
                >
                  <Power className="w-3.5 h-3.5" />
                  <span>{maintenanceMode ? 'TẮT BẢO TRÌ' : 'BẬT BẢO TRÌ'}</span>
                </button>
              </div>
            </div>

            {/* Database Snapshot Backup */}
            <div className="p-6 rounded-2xl bg-card border border-border/80 space-y-4 shadow-sm">
              <div className="flex items-center justify-between">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Database className="w-5 h-5 text-emerald-400" />
                    <h3 className="font-bold text-sm text-foreground">Sao Lưu Cơ Sở Dữ Liệu Toàn Cục (JSON Database Snapshot)</h3>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Xuất toàn bộ cấu hình Profiles, Proxies, Groups, Users và Phân quyền ra tệp sao lưu chuẩn JSON bảo mật.
                  </p>
                </div>

                <button
                  onClick={handleDownloadSnapshot}
                  disabled={actionLoading === 'snapshot'}
                  className="h-9 px-4 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 hover:bg-emerald-500 hover:text-black font-semibold text-xs flex items-center gap-2 transition"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{actionLoading === 'snapshot' ? 'Đang Xuất...' : 'Tải Về Snapshot'}</span>
                </button>
              </div>
            </div>

            {/* Version & Prisma Schema Integrity */}
            <div className="p-6 rounded-2xl bg-card border border-border/80 space-y-3 shadow-sm">
              <div className="flex items-center gap-2">
                <Shield className="w-5 h-5 text-cyan-400" />
                <h3 className="font-bold text-sm text-foreground">Thông Tin Phiên Bản & Tính Toàn Vẹn</h3>
              </div>
              <div className="grid grid-cols-2 gap-4 text-xs">
                <div className="p-3 rounded-xl bg-background/80 border border-border/60">
                  <span className="text-muted-foreground block text-[10px]">Phiên Bản Gateway Server</span>
                  <span className="font-bold text-foreground font-mono">GologinManager v3.0 Enterprise</span>
                </div>
                <div className="p-3 rounded-xl bg-background/80 border border-border/60">
                  <span className="text-muted-foreground block text-[10px]">Prisma ORM Schema Migration</span>
                  <span className="font-bold text-emerald-400 font-mono flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Đã Áp Dụng Đầy Đủ
                  </span>
                </div>
              </div>
            </div>

            {/* Desktop Auto-Updater Distribution Hub */}
            <div className="p-6 rounded-2xl bg-card border border-border/80 space-y-4 shadow-sm">
              <div className="flex items-center justify-between">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Download className="w-5 h-5 text-blue-400" />
                    <h3 className="font-bold text-sm text-foreground">Phân Phối Bản Cập Nhật Desktop (Auto-Updater Distribution)</h3>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Cấu hình phiên bản mới nhất phục vụ cho tính năng tự động cập nhật ngầm của toàn bộ máy trạm nhân viên.
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-blue-500/10 text-blue-400 font-mono font-bold text-xs border border-blue-500/20">
                  Target: v1.1.0
                </span>
              </div>

              <div className="p-4 rounded-xl bg-background/80 border border-border/60 space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Đường dẫn tệp cài đặt:</span>
                  <span className="font-mono text-foreground">/api/v1/releases/download/GologinManager-Setup-1.1.0.exe</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Phiên bản tối thiểu hỗ trợ:</span>
                  <span className="font-mono text-foreground">v1.0.0</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Chế độ cập nhật:</span>
                  <span className="font-semibold text-emerald-400">Tự Động & Không Bắt Buộc (Optional)</span>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function TabButton({
  active,
  onClick,
  icon,
  label,
  badge,
  badgeTone,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
  badge?: string;
  badgeTone?: 'red' | 'amber' | 'blue';
}) {
  const badgeClasses = {
    red: 'bg-red-500/20 text-red-400 border-red-500/30',
    amber: 'bg-amber-500/20 text-amber-400 border-amber-500/30',
    blue: 'bg-blue-500/20 text-blue-400 border-blue-500/30',
  };

  return (
    <button
      onClick={onClick}
      className={`h-11 px-4 flex items-center gap-2 text-xs font-semibold transition border-b-2 ${
        active
          ? 'border-primary text-primary bg-primary/5'
          : 'border-transparent text-muted-foreground hover:text-foreground hover:bg-accent/40'
      }`}
    >
      {icon}
      <span>{label}</span>
      {badge && (
        <span className={`px-1.5 py-0.2 rounded-full text-[9px] font-bold border ${badgeClasses[badgeTone || 'blue']}`}>
          {badge}
        </span>
      )}
    </button>
  );
}

function MetricCard({
  title,
  value,
  subtext,
  icon,
  tone,
}: {
  title: string;
  value: string;
  subtext: string;
  icon: React.ReactNode;
  tone: 'cyan' | 'purple' | 'emerald' | 'red';
}) {
  const toneClasses = {
    cyan: 'bg-cyan-500/10 border-cyan-500/20 text-cyan-400',
    purple: 'bg-purple-500/10 border-purple-500/20 text-purple-400',
    emerald: 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400',
    red: 'bg-red-500/10 border-red-500/20 text-red-400',
  };

  return (
    <div className="p-4 rounded-2xl bg-card border border-border/80 space-y-2 shadow-sm">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-muted-foreground">{title}</span>
        <div className={`p-2 rounded-xl ${toneClasses[tone]}`}>{icon}</div>
      </div>
      <div>
        <p className="text-2xl font-bold text-foreground font-mono tracking-tight">{value}</p>
        <p className="text-[11px] text-muted-foreground truncate mt-0.5">{subtext}</p>
      </div>
    </div>
  );
}
