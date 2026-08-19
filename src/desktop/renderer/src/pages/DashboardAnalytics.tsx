import React, { useMemo } from 'react';
import { useList } from '@refinedev/core';
import {
  BarChart,
  Bar,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, AlertCircle, BarChart3, Clock, FolderTree, Globe, RefreshCw } from 'lucide-react';

interface ProfileRecord {
  id: string;
  name: string;
  status: 'ACTIVE' | 'LOCKED' | 'INACTIVE' | 'ERROR';
  groupId?: string | null;
  os?: string | null;
}

interface ProxyRecord {
  id: string;
  status: 'ACTIVE' | 'DEAD' | 'CHECKING';
  latencyMs?: number | null;
}

interface GroupRecord {
  id: string;
  name: string;
  color?: string | null;
}

const STATUS_COLORS = {
  active: '#22c55e',
  locked: '#f59e0b',
  inactive: '#64748b',
  error: '#ef4444',
  checking: '#3b82f6',
};

export function DashboardAnalytics({ sessionScope }: { sessionScope: string }) {
  const profileList = useList<ProfileRecord>({
    resource: 'profiles',
    meta: { sessionScope },
    pagination: { mode: 'off' },
    queryOptions: { refetchInterval: 30_000 },
  });
  const proxyList = useList<ProxyRecord>({
    resource: 'proxies',
    meta: { sessionScope },
    pagination: { mode: 'off' },
    queryOptions: { refetchInterval: 30_000 },
  });
  const groupList = useList<GroupRecord>({
    resource: 'groups',
    meta: { sessionScope },
    pagination: { mode: 'off' },
    queryOptions: { refetchInterval: 30_000 },
  });

  const profiles = profileList.result.data;
  const proxies = proxyList.result.data;
  const groups = groupList.result.data;
  const loading = profileList.query.isLoading || proxyList.query.isLoading || groupList.query.isLoading;
  const error = profileList.query.error || proxyList.query.error || groupList.query.error;

  const metrics = useMemo(() => {
    const lockedProfiles = profiles.filter((profile) => profile.status === 'LOCKED').length;
    const activeProxies = proxies.filter((proxy) => proxy.status === 'ACTIVE');
    const latencyValues = activeProxies
      .map((proxy) => proxy.latencyMs)
      .filter((latency): latency is number => typeof latency === 'number' && Number.isFinite(latency));

    return {
      totalProfiles: profileList.result.total ?? profiles.length,
      lockedProfiles,
      totalGroups: groups.length,
      proxyHealthRate: proxies.length > 0 ? (activeProxies.length / proxies.length) * 100 : 0,
      averageLatency: latencyValues.length > 0
        ? Math.round(latencyValues.reduce((sum, latency) => sum + latency, 0) / latencyValues.length)
        : null,
    };
  }, [profileList.result.total, profiles, proxies, groups]);

  const profileStatusData = useMemo(() => [
    { name: 'Sẵn sàng (Active)', value: profiles.filter((profile) => profile.status === 'ACTIVE').length, color: STATUS_COLORS.active },
    { name: 'Đang mở (Running)', value: profiles.filter((profile) => profile.status === 'LOCKED').length, color: STATUS_COLORS.locked },
    { name: 'Lưu trữ (Inactive)', value: profiles.filter((profile) => profile.status === 'INACTIVE').length, color: STATUS_COLORS.inactive },
    { name: 'Lỗi (Error)', value: profiles.filter((profile) => profile.status === 'ERROR').length, color: STATUS_COLORS.error },
  ], [profiles]);

  const proxyHealthData = useMemo(() => [
    { name: 'Hoạt động tốt (Active)', value: proxies.filter((proxy) => proxy.status === 'ACTIVE').length, color: STATUS_COLORS.active },
    { name: 'Chết / Không kết nối (Dead)', value: proxies.filter((proxy) => proxy.status === 'DEAD').length, color: STATUS_COLORS.error },
    { name: 'Đang kiểm tra (Checking)', value: proxies.filter((proxy) => proxy.status === 'CHECKING').length, color: STATUS_COLORS.checking },
  ], [proxies]);

  const groupDistributionData = useMemo(() => {
    const countsByGroup = new Map<string, number>();
    for (const p of profiles) {
      const gId = p.groupId || 'unassigned';
      countsByGroup.set(gId, (countsByGroup.get(gId) || 0) + 1);
    }
    const groupNameMap = new Map(groups.map((g) => [g.id, g.name]));
    const result: Array<{ name: string; count: number; color?: string }> = [];

    for (const [groupId, count] of countsByGroup.entries()) {
      const name = groupId === 'unassigned' ? 'Chưa phân nhóm' : (groupNameMap.get(groupId) || 'Nhóm khác');
      result.push({ name, count });
    }

    return result.sort((a, b) => b.count - a.count).slice(0, 8);
  }, [profiles, groups]);

  const refresh = async (): Promise<void> => {
    await Promise.all([
      profileList.query.refetch(),
      proxyList.query.refetch(),
      groupList.query.refetch(),
    ]);
  };

  return (
    <div className="p-6 md:p-8 space-y-6 overflow-y-auto max-w-7xl w-full">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="p-2 rounded-lg bg-primary/10 text-primary border border-primary/20 shrink-0">
            <BarChart3 className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="font-bold text-base text-foreground">Bảng Thống Kê Tổng Quan (Analytics)</h2>
            <p className="text-xs text-muted-foreground">Giám sát trạng thái thực tế của Profiles, Proxy Pool và Phân bố Nhóm</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void refresh()}
          disabled={loading}
          title="Làm mới dữ liệu"
          className="w-9 h-9 rounded-lg bg-card border border-border hover:bg-accent flex items-center justify-center disabled:opacity-60 shrink-0 transition-colors"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error.message || 'Không thể tải dữ liệu thống kê'}</span>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Metric
          label="Tổng số Profiles"
          value={String(metrics.totalProfiles)}
          detail={`${metrics.lockedProfiles} profile đang mở chạy`}
          icon={<Activity className="w-5 h-5" />}
          tone="blue"
        />
        <Metric
          label="Tỷ lệ Proxy Sống"
          value={`${metrics.proxyHealthRate.toFixed(1)}%`}
          detail={`${proxies.length} proxy trong hệ thống`}
          icon={<Globe className="w-5 h-5" />}
          tone="green"
        />
        <Metric
          label="Tổng Thư Mục Nhóm"
          value={String(metrics.totalGroups)}
          detail="Phân loại quản lý profile"
          icon={<FolderTree className="w-5 h-5" />}
          tone="violet"
        />
        <Metric
          label="Độ Trễ Proxy Trung Bình"
          value={metrics.averageLatency === null ? 'N/A' : `${metrics.averageLatency} ms`}
          detail="Tính trên các proxy đang hoạt động"
          icon={<Clock className="w-5 h-5" />}
          tone="amber"
        />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <ChartPanel title="Trạng Thái Profiles" subtitle="Tỷ lệ phân bổ trạng thái hoạt động">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={profileStatusData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
              <XAxis dataKey="name" stroke="#94a3b8" tick={{ fontSize: 10 }} />
              <YAxis allowDecimals={false} stroke="#94a3b8" tick={{ fontSize: 10 }} />
              <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#475569', borderRadius: '6px', fontSize: '11px' }} />
              <Bar dataKey="value" name="Profiles" radius={[4, 4, 0, 0]}>
                {profileStatusData.map((entry) => <Cell key={entry.name} fill={entry.color} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </ChartPanel>

        <ChartPanel title="Sức Khỏe Proxy Pool" subtitle="Tỷ lệ Proxy hoạt động và phản hồi">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={proxyHealthData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={50} outerRadius={85} paddingAngle={3}>
                {proxyHealthData.map((entry) => <Cell key={entry.name} fill={entry.color} />)}
              </Pie>
              <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#475569', borderRadius: '6px', fontSize: '11px' }} />
              <Legend wrapperStyle={{ fontSize: '11px' }} />
            </PieChart>
          </ResponsiveContainer>
        </ChartPanel>

        <div className="xl:col-span-2">
          <ChartPanel title="Phân Bổ Profile Theo Nhóm" subtitle="Số lượng profile thuộc các thư mục nhóm hàng đầu">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={groupDistributionData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                <XAxis dataKey="name" stroke="#94a3b8" tick={{ fontSize: 10 }} />
                <YAxis allowDecimals={false} stroke="#94a3b8" tick={{ fontSize: 10 }} />
                <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#475569', borderRadius: '6px', fontSize: '11px' }} />
                <Bar dataKey="count" name="Số lượng Profiles" fill="#8b5cf6" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </ChartPanel>
        </div>
      </div>
    </div>
  );
}

function ChartPanel({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <section className="p-5 rounded-lg bg-card border border-border space-y-4 shadow-sm">
      <div>
        <h3 className="font-bold text-xs text-foreground">{title}</h3>
        <p className="text-[10px] text-muted-foreground mt-1">{subtitle}</p>
      </div>
      <div className="h-64 w-full text-xs">{children}</div>
    </section>
  );
}

function Metric({
  label,
  value,
  detail,
  icon,
  tone,
}: {
  label: string;
  value: string;
  detail: string;
  icon: React.ReactNode;
  tone: 'blue' | 'green' | 'violet' | 'amber';
}) {
  const toneClasses = {
    blue: 'bg-blue-500/10 text-blue-400',
    green: 'bg-emerald-500/10 text-emerald-400',
    violet: 'bg-violet-500/10 text-violet-400',
    amber: 'bg-amber-500/10 text-amber-400',
  };

  return (
    <div className="p-4 rounded-lg bg-card border border-border flex items-center justify-between gap-3 min-w-0 shadow-sm">
      <div className="min-w-0">
        <p className="text-[11px] font-medium text-muted-foreground truncate">{label}</p>
        <p className="text-2xl font-bold mt-1 text-foreground">{value}</p>
        <p className="text-[10px] text-muted-foreground mt-1 truncate">{detail}</p>
      </div>
      <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${toneClasses[tone]}`}>{icon}</div>
    </div>
  );
}
