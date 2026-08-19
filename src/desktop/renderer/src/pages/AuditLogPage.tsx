import { useMemo, useState } from 'react';
import { useCan, useList } from '@refinedev/core';
import type { HttpError } from '@refinedev/core';
import {
  AlertCircle,
  FileSpreadsheet,
  FileText,
  Filter,
  RefreshCw,
  Search,
  Timer,
  User,
  Zap,
} from 'lucide-react';
import { DataImportExportUtil } from '../../../../shared/utils/data-importer';

interface AuditLogItem {
  id: string;
  action: string;
  entity: string;
  entityId: string;
  details: unknown;
  ipAddress?: string | null;
  createdAt: string;
  user: { id: string; username: string; email: string; role: string };
}

interface AuditLogPageProps {
  sessionScope: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function errorMessage(error: unknown): string {
  if (isRecord(error) && typeof error.message === 'string') return error.message;
  return error instanceof Error ? error.message : 'Unable to load audit logs';
}

function parseLog(value: unknown): AuditLogItem | null {
  if (!isRecord(value) || !isRecord(value.user)) return null;
  const user = value.user;
  if (
    typeof value.id !== 'string'
    || typeof value.action !== 'string'
    || typeof value.entity !== 'string'
    || typeof value.entityId !== 'string'
    || typeof value.createdAt !== 'string'
    || typeof user.id !== 'string'
    || typeof user.username !== 'string'
    || typeof user.email !== 'string'
    || typeof user.role !== 'string'
  ) {
    return null;
  }
  return {
    id: value.id,
    action: value.action,
    entity: value.entity,
    entityId: value.entityId,
    details: value.details,
    ipAddress: typeof value.ipAddress === 'string' ? value.ipAddress : null,
    createdAt: value.createdAt,
    user: { id: user.id, username: user.username, email: user.email, role: user.role },
  };
}

function formatDuration(seconds?: number): string {
  if (typeof seconds !== 'number' || seconds <= 0) return '0s';
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  if (hours > 0) return `${hours}h ${minutes}m ${secs}s`;
  if (minutes > 0) return `${minutes}m ${secs}s`;
  return `${secs}s`;
}

function formatDetails(value: unknown): string {
  if (value === null || value === undefined) return '-';
  if (isRecord(value)) {
    if (typeof value.durationSeconds === 'number') {
      return `Thời lượng: ${formatDuration(value.durationSeconds)} • Client: ${value.clientId || '-'}`;
    }
    if (typeof value.profileName === 'string') {
      return `Profile: ${value.profileName}`;
    }
  }
  try {
    return JSON.stringify(value);
  } catch {
    return '[unserializable]';
  }
}

export function AuditLogPage({ sessionScope }: AuditLogPageProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedAction, setSelectedAction] = useState('ALL');
  const [selectedUser, setSelectedUser] = useState('ALL');

  const listAccess = useCan({
    resource: 'audit-logs',
    action: 'list',
    queryOptions: { queryKey: ['access', 'audit-logs', 'list', sessionScope], gcTime: 0 },
  });
  const auditList = useList<AuditLogItem, HttpError>({
    resource: 'audit-logs',
    meta: { sessionScope },
    pagination: { mode: 'off' },
    queryOptions: {
      enabled: listAccess.data?.can === true,
      staleTime: 0,
      gcTime: 0,
    },
  });

  const parsedLogs = useMemo(() => {
    const logs = (auditList.result.data ?? []).flatMap((item) => {
      const parsed = parseLog(item);
      return parsed ? [parsed] : [];
    });
    return { logs, invalid: logs.length !== (auditList.result.data ?? []).length };
  }, [auditList.result.data]);

  const actions = useMemo(
    () => ['ALL', ...Array.from(new Set(parsedLogs.logs.map((log) => log.action))).sort()],
    [parsedLogs.logs],
  );

  const usersList = useMemo(
    () => ['ALL', ...Array.from(new Set(parsedLogs.logs.map((log) => log.user.username))).sort()],
    [parsedLogs.logs],
  );

  const filteredLogs = useMemo(() => parsedLogs.logs.filter((log) => {
    const query = searchTerm.trim().toLowerCase();
    const matchesSearch = !query
      || log.action.toLowerCase().includes(query)
      || log.entity.toLowerCase().includes(query)
      || log.user.username.toLowerCase().includes(query)
      || log.user.email.toLowerCase().includes(query);
    const matchesAction = selectedAction === 'ALL' || log.action === selectedAction;
    const matchesUser = selectedUser === 'ALL' || log.user.username === selectedUser;
    return matchesSearch && matchesAction && matchesUser;
  }), [parsedLogs.logs, searchTerm, selectedAction, selectedUser]);

  // Compute work metrics
  const totalSessionStops = useMemo(
    () => parsedLogs.logs.filter((log) => log.action === 'SESSION_STOPPED'),
    [parsedLogs.logs],
  );

  const totalWorkSeconds = useMemo(() => {
    let total = 0;
    for (const log of totalSessionStops) {
      if (isRecord(log.details) && typeof log.details.durationSeconds === 'number') {
        total += log.details.durationSeconds;
      }
    }
    return total;
  }, [totalSessionStops]);

  const topOperator = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const log of parsedLogs.logs) {
      counts[log.user.username] = (counts[log.user.username] || 0) + 1;
    }
    let topName = 'Chưa có';
    let max = 0;
    for (const [name, count] of Object.entries(counts)) {
      if (count > max) {
        max = count;
        topName = `${name} (${count})`;
      }
    }
    return topName;
  }, [parsedLogs.logs]);

  const loading = listAccess.isLoading || auditList.query.isLoading || auditList.query.isFetching;
  const queryError = listAccess.data?.can === false
    ? listAccess.data.reason || 'Audit log access is denied'
    : auditList.query.error
      ? errorMessage(auditList.query.error)
      : null;

  const handleExportExcel = async (): Promise<void> => {
    if (filteredLogs.length === 0) return;
    try {
      const exportData = filteredLogs.map((log) => {
        let durationFormatted = '-';
        if (isRecord(log.details) && typeof log.details.durationSeconds === 'number') {
          durationFormatted = formatDuration(log.details.durationSeconds);
        }
        return {
          id: log.id,
          action: log.action,
          entity: log.entity,
          entityId: log.entityId,
          username: log.user.username,
          userRole: log.user.role,
          ipAddress: log.ipAddress,
          createdAt: log.createdAt,
          durationFormatted,
        };
      });

      const buffer = await DataImportExportUtil.exportAuditLogsToExcel(exportData);
      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `Bao-Cao-KPI-Van-Hanh-${Date.now()}.xlsx`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      console.error('Failed to export audit logs', err);
    }
  };

  return (
    <div className="space-y-6 p-8 overflow-y-auto max-w-6xl">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="rounded-xl border border-primary/20 bg-primary/10 p-2.5 text-primary">
            <FileText className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-foreground">Nhật Ký Hệ Thống & Báo Cáo Hoạt Động (Audit Logs)</h2>
            <p className="text-xs text-muted-foreground">Theo dõi toàn bộ lịch sử thao tác, khởi chạy trình duyệt và thời lượng vận hành</p>
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            disabled={filteredLogs.length === 0}
            onClick={() => void handleExportExcel()}
            className="flex h-9 items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 text-xs font-semibold text-foreground hover:bg-secondary disabled:opacity-50 transition-colors shadow-sm"
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-400" />
            <span>Xuất Báo Cáo Excel</span>
          </button>
          <button
            type="button"
            onClick={() => void auditList.query.refetch()}
            disabled={loading || listAccess.data?.can !== true}
            className="flex h-9 items-center gap-2 rounded-xl border border-border bg-card px-4 text-xs font-semibold text-foreground hover:bg-secondary disabled:opacity-60 transition-colors"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Làm mới
          </button>
        </div>
      </div>

      {queryError && (
        <div role="alert" className="flex items-center gap-2 rounded-xl border border-destructive/20 bg-destructive/10 p-3.5 text-xs text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{queryError}</span>
        </div>
      )}

      {/* Summary Metrics Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="p-4 rounded-xl bg-card border border-border/80 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-medium text-muted-foreground">Tổng Lượt Mở Trình Duyệt</p>
            <p className="text-2xl font-bold mt-1 text-primary">{totalSessionStops.length}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
            <Zap className="w-5 h-5" />
          </div>
        </div>

        <div className="p-4 rounded-xl bg-card border border-border/80 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-medium text-muted-foreground">Tổng Thời Lượng Vận Hành</p>
            <p className="text-2xl font-bold mt-1 text-emerald-400">{formatDuration(totalWorkSeconds)}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-400 flex items-center justify-center">
            <Timer className="w-5 h-5" />
          </div>
        </div>

        <div className="p-4 rounded-xl bg-card border border-border/80 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-medium text-muted-foreground">Nhân Viên Tích Cực Nhất</p>
            <p className="text-sm font-bold mt-2 text-foreground truncate max-w-[150px]" title={topOperator}>{topOperator}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-purple-500/10 text-purple-400 flex items-center justify-center">
            <User className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-card/60 p-4 rounded-xl border border-border">
        <div className="relative w-72 max-w-full">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Tìm kiếm hành động, user, email..."
            className="w-full h-9 pl-9 pr-3 text-xs rounded-lg bg-background border border-border focus:outline-none focus:border-primary text-foreground"
          />
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 text-xs">
            <Filter className="w-3.5 h-3.5 text-muted-foreground" />
            <span className="text-muted-foreground">Hành động:</span>
            <select
              value={selectedAction}
              onChange={(e) => setSelectedAction(e.target.value)}
              className="h-8 px-2 rounded-lg bg-background border border-border text-xs text-foreground focus:outline-none"
            >
              {actions.map((act) => (
                <option key={act} value={act}>{act}</option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1.5 text-xs">
            <User className="w-3.5 h-3.5 text-muted-foreground" />
            <span className="text-muted-foreground">User:</span>
            <select
              value={selectedUser}
              onChange={(e) => setSelectedUser(e.target.value)}
              className="h-8 px-2 rounded-lg bg-background border border-border text-xs text-foreground focus:outline-none"
            >
              {usersList.map((usr) => (
                <option key={usr} value={usr}>{usr}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Table Content */}
      {!loading && !queryError && filteredLogs.length === 0 ? (
        <div className="p-16 rounded-2xl border border-border bg-card/30 text-center text-sm text-muted-foreground">
          Không tìm thấy bản ghi nhật ký nào phù hợp.
        </div>
      ) : (
        <div className="rounded-2xl border border-border bg-card overflow-hidden shadow-lg">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-border bg-muted/40 font-semibold text-muted-foreground">
                  <th className="p-3.5 pl-5">Thời Gian</th>
                  <th className="p-3.5">Người Thực Hiện</th>
                  <th className="p-3.5">Hành Động</th>
                  <th className="p-3.5">Thực Thể</th>
                  <th className="p-3.5">Chi Tiết / Thời Lượng</th>
                  <th className="p-3.5 pr-5">Địa Chỉ IP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {filteredLogs.map((log) => {
                  const isStop = log.action === 'SESSION_STOPPED';
                  const isLock = log.action === 'SESSION_LOCK_ACQUIRED';
                  const isCreate = log.action.includes('CREATED');
                  return (
                    <tr key={log.id} className="hover:bg-muted/30 transition-colors">
                      <td className="p-3.5 pl-5 font-mono text-[11px] text-muted-foreground whitespace-nowrap">
                        {new Date(log.createdAt).toLocaleString()}
                      </td>
                      <td className="p-3.5">
                        <div className="flex items-center gap-2">
                          <div className="w-6 h-6 rounded-md bg-primary/10 text-primary flex items-center justify-center font-bold text-[10px]">
                            {log.user.username[0]?.toUpperCase()}
                          </div>
                          <div>
                            <p className="font-semibold text-foreground">{log.user.username}</p>
                            <p className="text-[10px] text-muted-foreground">{log.user.role}</p>
                          </div>
                        </div>
                      </td>
                      <td className="p-3.5">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            isStop
                              ? 'bg-amber-500/10 text-amber-400 border-amber-500/20'
                              : isLock
                              ? 'bg-blue-500/10 text-blue-400 border-blue-500/20'
                              : isCreate
                              ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                              : 'bg-secondary text-foreground border-border'
                          }`}
                        >
                          {log.action}
                        </span>
                      </td>
                      <td className="p-3.5 font-medium text-foreground">{log.entity}</td>
                      <td className="p-3.5 text-muted-foreground font-mono text-[11px]">
                        {formatDetails(log.details)}
                      </td>
                      <td className="p-3.5 pr-5 text-muted-foreground font-mono text-[11px]">
                        {log.ipAddress || 'Internal'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
