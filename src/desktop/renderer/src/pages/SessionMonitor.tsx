import { useEffect, useMemo, useState } from 'react';
import { useCan, useCustomMutation, useList } from '@refinedev/core';
import type { HttpError } from '@refinedev/core';
import {
  Activity,
  AlertCircle,
  Clock,
  Lock,
  Monitor,
  RefreshCw,
  Unlock,
  User,
} from 'lucide-react';

interface ProfileSessionRecord {
  id: string;
  name: string;
  status: string;
  sessionLock?: unknown;
}

interface ActiveSession {
  profileId: string;
  profileName: string;
  username: string;
  clientId: string;
  ipAddress?: string;
  lockedAt: string;
  expiresAt: string;
}

interface SessionMonitorProps {
  sessionScope: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function errorMessage(error: unknown): string {
  if (isRecord(error)) {
    if (typeof error.message === 'string') return error.message;
    if (typeof error.error === 'string') return error.error;
  }
  return error instanceof Error ? error.message : 'Unable to load sessions';
}

function parseSession(value: unknown): ActiveSession | null {
  if (!isRecord(value) || value.status !== 'LOCKED' || !isRecord(value.sessionLock)) return null;
  const lock = value.sessionLock;
  if (
    typeof value.id !== 'string'
    || typeof value.name !== 'string'
    || typeof lock.clientId !== 'string'
    || typeof lock.lockedAt !== 'string'
    || typeof lock.expiresAt !== 'string'
  ) {
    return null;
  }
  return {
    profileId: value.id,
    profileName: value.name,
    username: typeof lock.username === 'string' && lock.username.length > 0 ? lock.username : 'Unknown user',
    clientId: lock.clientId,
    ipAddress: typeof lock.ipAddress === 'string' ? lock.ipAddress : undefined,
    lockedAt: lock.lockedAt,
    expiresAt: lock.expiresAt,
  };
}

function formatElapsed(lockedAt: string, nowMs: number): string {
  const startedMs = new Date(lockedAt).getTime();
  if (!Number.isFinite(startedMs)) return '00:00:00';
  const totalSeconds = Math.max(0, Math.floor((nowMs - startedMs) / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
}

export function SessionMonitor({ sessionScope }: SessionMonitorProps) {
  const [actionError, setActionError] = useState<string | null>(null);
  const [unlockingId, setUnlockingId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(Date.now());

  // Realtime clock update every 1 second
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const listAccess = useCan({
    resource: 'profiles',
    action: 'list',
    queryOptions: { queryKey: ['access', 'profiles', 'list-sessions', sessionScope], gcTime: 0 },
  });
  const forceUnlockAccess = useCan({
    resource: 'profiles',
    action: 'force-unlock',
    queryOptions: { queryKey: ['access', 'profiles', 'force-unlock', sessionScope], gcTime: 0 },
  });
  const profileList = useList<ProfileSessionRecord, HttpError>({
    resource: 'profiles',
    meta: { sessionScope },
    pagination: { mode: 'off' },
    queryOptions: {
      enabled: listAccess.data?.can === true,
      staleTime: 0,
      gcTime: 0,
      refetchInterval: listAccess.data?.can === true ? 5_000 : false,
    },
  });
  const forceUnlockMutation = useCustomMutation<Record<string, unknown>, HttpError, undefined>();

  const sessions = useMemo(
    () => profileList.result.data.flatMap((item) => {
      const session = parseSession(item);
      return session ? [session] : [];
    }),
    [profileList.result.data],
  );
  const loading = listAccess.isLoading || profileList.query.isLoading || profileList.query.isFetching;
  const queryError = listAccess.data?.can === false
    ? listAccess.data.reason || 'Profile session access is denied'
    : profileList.query.error
      ? errorMessage(profileList.query.error)
      : null;
  const visibleError = actionError || queryError;

  const uniqueClientsCount = useMemo(() => new Set(sessions.map((s) => s.clientId)).size, [sessions]);
  const uniqueUsersCount = useMemo(() => new Set(sessions.map((s) => s.username)).size, [sessions]);

  const handleForceUnlock = async (profileId: string): Promise<void> => {
    if (forceUnlockAccess.data?.can !== true) {
      setActionError(forceUnlockAccess.data?.reason || 'Force unlock is not allowed');
      return;
    }
    if (!window.confirm('Cưỡng chế mở khóa (Force Unlock) profile này?')) return;

    setUnlockingId(profileId);
    setActionError(null);
    try {
      await forceUnlockMutation.mutateAsync({
        url: `/profiles/${profileId}/force-unlock`,
        method: 'post',
        values: undefined,
        meta: { sessionScope },
      });
      await profileList.query.refetch();
    } catch (error: unknown) {
      setActionError(errorMessage(error));
    } finally {
      setUnlockingId(null);
    }
  };

  return (
    <div className="space-y-6 p-8 overflow-y-auto max-w-6xl">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="rounded-xl border border-amber-500/20 bg-amber-500/10 p-2.5 text-amber-400">
            <Activity className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-foreground">Giám Sát Phiên Realtime (Live Session Monitor)</h2>
            <p className="text-xs text-muted-foreground">Theo dõi trực tiếp thời lượng và các máy trạm đang mở profile</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void profileList.query.refetch()}
          disabled={loading || listAccess.data?.can !== true}
          className="flex h-9 items-center gap-2 rounded-xl border border-border bg-card px-4 text-xs font-semibold text-foreground hover:bg-accent disabled:opacity-60 transition-colors"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Làm mới
        </button>
      </div>

      {visibleError && (
        <div role="alert" className="flex items-center gap-2 rounded-xl border border-destructive/20 bg-destructive/10 p-3.5 text-xs text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{visibleError}</span>
        </div>
      )}

      {/* Metrics Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="p-4 rounded-xl bg-card border border-border/80 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-medium text-muted-foreground">Phiên Đang Hoạt Động</p>
            <p className="text-2xl font-bold mt-1 text-amber-400">{sessions.length}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-400 flex items-center justify-center">
            <Activity className="w-5 h-5" />
          </div>
        </div>

        <div className="p-4 rounded-xl bg-card border border-border/80 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-medium text-muted-foreground">Máy Trạm (Worker Nodes)</p>
            <p className="text-2xl font-bold mt-1 text-blue-400">{uniqueClientsCount}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-blue-500/10 text-blue-400 flex items-center justify-center">
            <Monitor className="w-5 h-5" />
          </div>
        </div>

        <div className="p-4 rounded-xl bg-card border border-border/80 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-medium text-muted-foreground">Nhân Viên Vận Hành</p>
            <p className="text-2xl font-bold mt-1 text-emerald-400">{uniqueUsersCount}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-400 flex items-center justify-center">
            <User className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Sessions Grid */}
      {!loading && !visibleError && sessions.length === 0 ? (
        <div className="space-y-3 rounded-2xl border border-border bg-card/30 p-16 text-center">
          <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 text-emerald-400 mx-auto flex items-center justify-center">
            <Lock className="h-6 w-6" />
          </div>
          <h3 className="text-sm font-semibold text-foreground">Không có profile nào đang chạy</h3>
          <p className="text-xs text-muted-foreground max-w-sm mx-auto">
            Tất cả các profile hiện đang ở trạng thái nhàn rỗi hoặc đã được đóng an toàn.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {sessions.map((session) => {
            const elapsedFormatted = formatElapsed(session.lockedAt, nowMs);
            return (
              <div
                key={session.profileId}
                className="space-y-4 rounded-2xl border border-amber-500/30 bg-card p-5 shadow-lg shadow-amber-500/5 hover:border-amber-500/50 transition-all"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Monitor className="h-4 w-4 shrink-0 text-amber-400" />
                    <h4 className="truncate text-sm font-bold text-foreground" title={session.profileName}>
                      {session.profileName}
                    </h4>
                  </div>
                  <span className="text-[10px] font-bold text-amber-400 px-2 py-0.5 rounded-full bg-amber-500/10 border border-amber-500/20 flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-ping"></span>
                    ACTIVE LOCK
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="min-w-0 rounded-xl border border-border/60 bg-background/80 p-3">
                    <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
                      <User className="h-3 w-3" /> Nhân Viên (User)
                    </span>
                    <p className="mt-1 truncate font-semibold text-foreground">{session.username}</p>
                  </div>
                  <div className="min-w-0 rounded-xl border border-border/60 bg-background/80 p-3">
                    <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
                      <Monitor className="h-3 w-3" /> Máy Trạm (Worker)
                    </span>
                    <p className="mt-1 truncate font-mono text-xs text-foreground">{session.clientId}</p>
                  </div>
                </div>

                {/* Live Duration Timer */}
                <div className="p-3 rounded-xl bg-amber-500/5 border border-amber-500/20 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <Clock className="w-4 h-4 text-amber-400" />
                    <span className="text-muted-foreground">Thời lượng mở trực tiếp:</span>
                  </div>
                  <span className="font-mono font-bold text-amber-400 text-sm tracking-wider">
                    {elapsedFormatted}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-3 border-t border-border/60 pt-3 text-xs">
                  <span className="text-[11px] text-muted-foreground">
                    Bắt đầu lúc: {new Date(session.lockedAt).toLocaleTimeString()}
                  </span>
                  {forceUnlockAccess.data?.can === true && (
                    <button
                      type="button"
                      disabled={unlockingId === session.profileId}
                      onClick={() => void handleForceUnlock(session.profileId)}
                      className="flex h-8 items-center gap-1.5 rounded-xl border border-destructive/20 bg-destructive/10 px-3 text-xs font-semibold text-destructive hover:bg-destructive hover:text-destructive-foreground disabled:opacity-60 transition-colors"
                    >
                      <Unlock className="h-3.5 w-3.5" />
                      <span>{unlockingId === session.profileId ? 'Đang mở khóa...' : 'Cưỡng chế mở khóa'}</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
