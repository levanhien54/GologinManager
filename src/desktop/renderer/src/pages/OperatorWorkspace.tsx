import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Briefcase,
  Clock,
  Play,
  RefreshCw,
  Search,
  Square,
  DollarSign,
  TrendingUp,
  CheckSquare,
  Sparkles,
  Cookie,
  Layers,
  MousePointerClick,
} from 'lucide-react';
import axios from 'axios';
import { gatewayClient } from '../providers/gateway-client';
import { BatchOperationModal, type BatchProfileItem } from '../components/BatchOperationModal';
import { CookieManagerModal } from '../components/CookieManagerModal';
import { BatchConfigModal } from '../components/BatchConfigModal';
import { BrowserSynchronizerModal } from '../components/BrowserSynchronizerModal';
import { type TikTokProfileMetadata, type TikTokKycStatus } from '../../../../shared/types/tiktok.types';

type ProfileStatus = 'ACTIVE' | 'LOCKED' | 'INACTIVE' | 'ERROR';

interface OperatorProfile extends TikTokProfileMetadata {
  id: string;
  name: string;
  gologinId: string;
  status: ProfileStatus;
  tags: string[];
  notes?: string | null;
  proxy?: { host: string; port: number; protocol: string; country?: string | null } | null;
  sessionLock?: { lockedAt: string; clientId: string } | null;
}

interface ElectronApi {
  invoke: (channel: string, data?: unknown) => Promise<unknown>;
}

const PROFILE_STATUSES: ProfileStatus[] = ['ACTIVE', 'LOCKED', 'INACTIVE', 'ERROR'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function errorMessage(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data;
    if (isRecord(data) && typeof data.error === 'string') return data.error;
    return error.message;
  }
  return error instanceof Error ? error.message : 'Unable to load profiles';
}

function parseProfiles(payload: unknown): OperatorProfile[] {
  if (!isRecord(payload) || !Array.isArray(payload.items)) {
    throw new Error('Gateway returned an invalid profile list');
  }
  const profiles: OperatorProfile[] = [];
  for (const item of payload.items) {
    if (
      !isRecord(item) ||
      typeof item.id !== 'string' ||
      typeof item.name !== 'string' ||
      typeof item.gologinId !== 'string' ||
      typeof item.status !== 'string' ||
      !PROFILE_STATUSES.includes(item.status as ProfileStatus)
    ) continue;

    const proxyValue = isRecord(item.proxy) ? item.proxy : null;
    const proxy = proxyValue && typeof proxyValue.host === 'string' && typeof proxyValue.port === 'number' && typeof proxyValue.protocol === 'string'
      ? {
          host: proxyValue.host,
          port: proxyValue.port,
          protocol: proxyValue.protocol,
          country: typeof proxyValue.country === 'string' ? proxyValue.country : null,
        }
      : null;
    const lockValue = isRecord(item.sessionLock) ? item.sessionLock : null;
    const sessionLock = lockValue && typeof lockValue.lockedAt === 'string' && typeof lockValue.clientId === 'string'
      ? { lockedAt: lockValue.lockedAt, clientId: lockValue.clientId }
      : null;

    profiles.push({
      id: item.id,
      name: item.name,
      gologinId: item.gologinId,
      status: item.status as ProfileStatus,
      tags: Array.isArray(item.tags) ? item.tags.filter((tag): tag is string => typeof tag === 'string') : [],
      notes: typeof item.notes === 'string' ? item.notes : null,
      avatarUrl: typeof item.avatarUrl === 'string' ? item.avatarUrl : undefined,
      tiktokUsername: typeof item.tiktokUsername === 'string' ? item.tiktokUsername : undefined,
      accountType: typeof item.accountType === 'string' ? item.accountType : 'Creator Beta',
      country: typeof item.country === 'string' ? item.country : proxy?.country || 'US',
      followerCount: typeof item.followerCount === 'number' ? item.followerCount : 0,
      likeCount: typeof item.likeCount === 'number' ? item.likeCount : 0,
      thirtyDaysViewCount: typeof item.thirtyDaysViewCount === 'number' ? item.thirtyDaysViewCount : 0,
      earnedAmount: typeof item.earnedAmount === 'number' ? item.earnedAmount : 0,
      balanceAmount: typeof item.balanceAmount === 'number' ? item.balanceAmount : 0,
      kycStatus: (typeof item.kycStatus === 'string' ? item.kycStatus : 'CHUA_KYC') as TikTokKycStatus,
      violationCount: typeof item.violationCount === 'number' ? item.violationCount : 0,
      cookieStatus: (typeof item.cookieStatus === 'string' ? item.cookieStatus : 'LIVE') as 'LIVE' | 'EXPIRED' | 'UNSET',
      proxy,
      sessionLock,
    });
  }
  return profiles;
}

function electronApi(): ElectronApi | null {
  const candidate = (window as unknown as { electronAPI?: ElectronApi }).electronAPI;
  return candidate ?? null;
}

function sessionAge(lockedAt?: string): string {
  if (!lockedAt) return 'Unavailable';
  const startedAt = new Date(lockedAt).getTime();
  if (!Number.isFinite(startedAt)) return 'Unavailable';
  const seconds = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
}

function formatCompactNumber(value?: number): string {
  if (typeof value !== 'number' || value <= 0) return '0';
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return value.toLocaleString();
}

function countryFlag(code?: string | null): string {
  if (!code) return '🇺🇸';
  const upper = code.toUpperCase();
  if (upper === 'US') return '🇺🇸';
  if (upper === 'UK' || upper === 'GB') return '🇬🇧';
  if (upper === 'VN') return '🇻🇳';
  if (upper === 'DE') return '🇩🇪';
  if (upper === 'FR') return '🇫🇷';
  if (upper === 'TH') return '🇹🇭';
  if (upper === 'PH') return '🇵🇭';
  return `🏳️ ${upper}`;
}

export function OperatorWorkspace() {
  const [profiles, setProfiles] = useState<OperatorProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'LOCKED' | 'ACTIVE'>('ALL');
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  // Multi-Selection & Batch Modal State
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchModal, setBatchModal] = useState<{
    isOpen: boolean;
    type: 'LAUNCH' | 'STOP';
    profiles: BatchProfileItem[];
  } | null>(null);
  const [cookieModal, setCookieModal] = useState<{
    isOpen: boolean;
    profileId: string;
    profileName: string;
  } | null>(null);
  const [batchConfigOpen, setBatchConfigOpen] = useState<boolean>(false);
  const [isSyncModalOpen, setIsSyncModalOpen] = useState<boolean>(false);

  // Daily Workflow Checklist State (persisted per profile in localStorage)
  const [dailyTasks, setDailyTasks] = useState<Record<string, { warmUp?: boolean; postVideo?: boolean; inbox?: boolean }>>(() => {
    try {
      const today = new Date().toISOString().slice(0, 10);
      const saved = localStorage.getItem(`gologin_operator_daily_tasks_${today}`);
      return saved ? JSON.parse(saved) : {};
    } catch (_err: unknown) {
      return {};
    }
  });

  const toggleTask = (profileId: string, taskKey: 'warmUp' | 'postVideo' | 'inbox') => {
    setDailyTasks((prev) => {
      const current = prev[profileId] || {};
      const updated = { ...prev, [profileId]: { ...current, [taskKey]: !current[taskKey] } };
      try {
        const today = new Date().toISOString().slice(0, 10);
        localStorage.setItem(`gologin_operator_daily_tasks_${today}`, JSON.stringify(updated));
      } catch (_err: unknown) {
        // ignore
      }
      return updated;
    });
  };

  const fetchProfiles = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await gatewayClient.get('/profiles');
      setProfiles(parseProfiles(res.data));
    } catch (err: unknown) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchProfiles();
  }, [fetchProfiles]);

  const filteredProfiles = useMemo(() => {
    return profiles.filter((p) => {
      if (statusFilter === 'LOCKED' && p.status !== 'LOCKED') return false;
      if (statusFilter === 'ACTIVE' && p.status !== 'ACTIVE') return false;
      if (searchTerm) {
        const term = searchTerm.toLowerCase();
        return (
          p.name.toLowerCase().includes(term) ||
          p.gologinId.toLowerCase().includes(term) ||
          (p.tiktokUsername && p.tiktokUsername.toLowerCase().includes(term)) ||
          (p.notes && p.notes.toLowerCase().includes(term)) ||
          p.tags.some((t) => t.toLowerCase().includes(term))
        );
      }
      return true;
    });
  }, [profiles, statusFilter, searchTerm]);

  const activeCount = useMemo(() => profiles.filter((p) => p.status === 'LOCKED').length, [profiles]);
  const totalBalance = useMemo(() => profiles.reduce((sum, p) => sum + (p.balanceAmount || 0), 0), [profiles]);
  const totalFollowers = useMemo(() => profiles.reduce((sum, p) => sum + (p.followerCount || 0), 0), [profiles]);

  const handleLaunchProfile = async (profile: OperatorProfile) => {
    const api = electronApi();
    if (!api) {
      setError('Electron IPC is unavailable');
      return;
    }
    try {
      setActionLoading(profile.id);
      setError(null);
      await api.invoke('profile:launchLocal', { profileId: profile.id });
      await fetchProfiles();
    } catch (err: unknown) {
      setError(errorMessage(err));
    } finally {
      setActionLoading(null);
    }
  };

  const handleStopProfile = async (profile: OperatorProfile) => {
    const api = electronApi();
    if (!api) {
      setError('Electron IPC is unavailable');
      return;
    }
    try {
      setActionLoading(profile.id);
      setError(null);
      await api.invoke('profile:stopLocal', { profileId: profile.id });
      await fetchProfiles();
    } catch (err: unknown) {
      setError(errorMessage(err));
    } finally {
      setActionLoading(null);
    }
  };

  const toggleSelectProfile = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  const selectAll = () => {
    if (selectedIds.length === filteredProfiles.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredProfiles.map((p) => p.id));
    }
  };

  return (
    <div className="flex-1 flex flex-col overflow-y-auto p-6 space-y-6 max-w-7xl mx-auto w-full select-none">
      {/* Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-border">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-pink-500/20 via-purple-500/20 to-primary/20 border border-pink-500/30 flex items-center justify-center text-pink-400 shadow-inner">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-foreground flex items-center gap-2">
              <span>Bàn Làm Việc Vận Hành TikTok (Operator Workspace)</span>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-pink-500/10 text-pink-400 font-bold border border-pink-500/20">
                PRO CREATOR
              </span>
            </h1>
            <p className="text-xs text-muted-foreground">
              Không gian tối ưu hóa dành riêng cho Operator nuôi kênh, đăng video và theo dõi doanh thu
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={() => setIsSyncModalOpen(true)}
            className="h-9 px-3.5 rounded-xl border border-cyan-500/30 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-400 text-xs font-semibold flex items-center gap-2 transition-all shadow-sm"
          >
            <MousePointerClick className="w-4 h-4" />
            <span>Live Synchronizer ({profiles.filter((p) => p.status === 'LOCKED').length})</span>
          </button>

          <button
            onClick={() => void fetchProfiles()}
            disabled={loading}
            className="h-9 px-4 rounded-xl border border-border bg-card hover:bg-secondary text-xs font-semibold text-foreground flex items-center gap-2 transition-all shadow-sm"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Làm Mới</span>
          </button>
        </div>
      </div>

      {/* 4 Summary Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-2xl bg-card border border-border flex items-center justify-between shadow-sm">
          <div>
            <p className="text-[11px] font-medium text-muted-foreground">Tài Khoản Phân Công</p>
            <p className="text-2xl font-bold mt-1 text-foreground">{profiles.length}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
            <Briefcase className="w-5 h-5" />
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-card border border-border flex items-center justify-between shadow-sm">
          <div>
            <p className="text-[11px] font-medium text-muted-foreground">Quota Đang Chạy</p>
            <p className="text-2xl font-bold mt-1 text-amber-400">{activeCount} / 10</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-400 flex items-center justify-center">
            <Clock className="w-5 h-5" />
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-card border border-border flex items-center justify-between shadow-sm">
          <div>
            <p className="text-[11px] font-medium text-muted-foreground">Tổng Số Dư ($Balance)</p>
            <p className="text-2xl font-bold mt-1 text-emerald-400 font-mono">${totalBalance.toFixed(2)}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-400 flex items-center justify-center">
            <DollarSign className="w-5 h-5" />
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-card border border-border flex items-center justify-between shadow-sm">
          <div>
            <p className="text-[11px] font-medium text-muted-foreground">Tổng Follower Kênh</p>
            <p className="text-2xl font-bold mt-1 text-purple-400 font-mono">{formatCompactNumber(totalFollowers)}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-purple-500/10 text-purple-400 flex items-center justify-center">
            <TrendingUp className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Quota Indicator Bar */}
      {profiles.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-card/60 border border-border">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-amber-500/10 text-amber-400 flex items-center justify-center">
              <Clock className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xs font-bold text-foreground">
                Tiến độ Quota máy trạm: <span className="text-amber-400 font-mono">{activeCount}</span> / 10 profiles
              </p>
              <p className="text-[11px] text-muted-foreground">
                {activeCount >= 10
                  ? '⚠️ Bạn đã đạt giới hạn 10 profile cùng lúc. Đóng bớt profile cũ để mở thêm.'
                  : `Bạn có thể mở thêm tối đa ${10 - activeCount} profile trên máy trạm.`}
              </p>
            </div>
          </div>
          <div className="w-48 bg-secondary rounded-full h-2.5 overflow-hidden">
            <div
              className={`h-full transition-all duration-300 rounded-full ${
                activeCount >= 10 ? 'bg-destructive' : activeCount >= 7 ? 'bg-amber-400' : 'bg-emerald-400'
              }`}
              style={{ width: `${Math.min(100, (activeCount / 10) * 100)}%` }}
            />
          </div>
        </div>
      )}

      {/* Filter and Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-1 min-w-[280px]">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              placeholder="Tìm kiếm tài khoản TikTok, handle @username, proxy..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full h-10 pl-10 pr-4 text-xs rounded-xl bg-card border border-border focus:outline-none focus:border-primary transition-colors"
            />
          </div>

          <div className="flex items-center gap-1 bg-card border border-border p-1 rounded-xl">
            <button
              onClick={() => setStatusFilter('ALL')}
              className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all ${
                statusFilter === 'ALL' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Tất Cả ({profiles.length})
            </button>
            <button
              onClick={() => setStatusFilter('LOCKED')}
              className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all ${
                statusFilter === 'LOCKED' ? 'bg-amber-500 text-white shadow-sm' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Đang Chạy ({activeCount})
            </button>
            <button
              onClick={() => setStatusFilter('ACTIVE')}
              className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all ${
                statusFilter === 'ACTIVE' ? 'bg-emerald-500 text-white shadow-sm' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Sẵn Sàng ({profiles.filter((p) => p.status === 'ACTIVE').length})
            </button>
          </div>

          <button
            onClick={selectAll}
            className="h-10 px-3.5 rounded-xl border border-border bg-card hover:bg-secondary text-xs font-semibold text-foreground transition-all shrink-0"
          >
            {selectedIds.length === filteredProfiles.length && filteredProfiles.length > 0
              ? 'Bỏ Chọn Hết'
              : 'Chọn Tất Cả'}
          </button>
        </div>

        {/* Batch Operations */}
        {selectedIds.length > 0 && (
          <div className="flex items-center gap-2 bg-card border border-border px-3 py-1.5 rounded-xl animate-in fade-in">
            <span className="text-xs font-semibold text-foreground">Đã chọn {selectedIds.length}:</span>
            <button
              onClick={() => setBatchConfigOpen(true)}
              className="h-7 px-3 rounded-lg bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 hover:bg-cyan-500/20 text-[11px] font-semibold flex items-center gap-1 transition"
            >
              <Layers className="w-3 h-3" /> Cấu Hình ({selectedIds.length})
            </button>
            <button
              onClick={() => {
                const selected = profiles.filter((p) => selectedIds.includes(p.id) && p.status === 'ACTIVE');
                if (selected.length > 0) {
                  setBatchModal({
                    isOpen: true,
                    type: 'LAUNCH',
                    profiles: selected.map((p) => ({ id: p.id, name: p.name, gologinId: p.gologinId })),
                  });
                }
              }}
              className="h-7 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold flex items-center gap-1 transition"
            >
              <Play className="w-3 h-3 fill-current" /> Mở So-Le ({selectedIds.length})
            </button>
            <button
              onClick={() => {
                const selected = profiles.filter((p) => selectedIds.includes(p.id) && p.status === 'LOCKED');
                if (selected.length > 0) {
                  setBatchModal({
                    isOpen: true,
                    type: 'STOP',
                    profiles: selected.map((p) => ({ id: p.id, name: p.name, gologinId: p.gologinId })),
                  });
                }
              }}
              className="h-7 px-3 rounded-lg bg-destructive/10 text-destructive hover:bg-destructive hover:text-white text-[11px] font-semibold flex items-center gap-1 transition"
            >
              <Square className="w-3 h-3" /> Dừng Hàng Loạt
            </button>
          </div>
        )}
      </div>

      {/* Error Alert */}
      {error && (
        <div className="p-3 rounded-xl bg-destructive/10 border border-destructive/20 text-destructive text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* TikTok Creator Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
        {filteredProfiles.map((profile) => {
          const locked = profile.status === 'LOCKED';
          const isSelected = selectedIds.includes(profile.id);
          const tasks = dailyTasks[profile.id] || {};

          return (
            <div
              key={profile.id}
              onClick={() => toggleSelectProfile(profile.id)}
              className={`rounded-2xl border bg-card p-5 space-y-4 cursor-pointer transition-all shadow-md ${
                isSelected
                  ? 'border-primary ring-2 ring-primary/20 bg-primary/5'
                  : locked
                  ? 'border-amber-500/40 hover:border-amber-500/60 bg-amber-500/5'
                  : 'border-border hover:border-border/80'
              }`}
            >
              {/* Card Header */}
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => toggleSelectProfile(profile.id)}
                    className="rounded border-border text-primary focus:ring-0 cursor-pointer"
                  />
                  <div className="w-8 h-8 rounded-full bg-secondary border border-border flex items-center justify-center overflow-hidden shrink-0">
                    {profile.avatarUrl ? (
                      <img src={profile.avatarUrl} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-xs font-bold">TT</span>
                    )}
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-bold text-sm text-foreground truncate" title={profile.name}>
                      {profile.name}
                    </h3>
                    <p className="text-[11px] font-mono text-primary truncate font-semibold">
                      {profile.tiktokUsername ? `@${profile.tiktokUsername}` : profile.gologinId}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-xs font-semibold px-2 py-0.5 rounded-md bg-secondary border border-border flex items-center gap-1">
                    <span>{countryFlag(profile.country)}</span>
                    <span>{profile.country || 'US'}</span>
                  </span>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                      locked
                        ? 'bg-amber-500/10 text-amber-400 border-amber-500/20'
                        : profile.status === 'ACTIVE'
                        ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                        : 'bg-secondary text-muted-foreground border-border'
                    }`}
                  >
                    {locked ? 'RUNNING' : profile.status}
                  </span>
                </div>
              </div>

              {/* Financial & Growth Metric Badges */}
              <div className="grid grid-cols-3 gap-2 p-2.5 rounded-xl bg-secondary/30 border border-border/80 text-center">
                <div>
                  <p className="text-[10px] text-muted-foreground">Followers</p>
                  <p className="font-bold text-xs text-foreground font-mono">{formatCompactNumber(profile.followerCount)}</p>
                </div>
                <div>
                  <p className="text-[10px] text-muted-foreground">Views(30d)</p>
                  <p className="font-bold text-xs text-purple-400 font-mono">{formatCompactNumber(profile.thirtyDaysViewCount)}</p>
                </div>
                <div>
                  <p className="text-[10px] text-muted-foreground">$Balance</p>
                  <p className="font-bold text-xs text-emerald-400 font-mono">${(profile.balanceAmount || 0).toFixed(2)}</p>
                </div>
              </div>

              {/* Daily Shift Checklist */}
              <div className="space-y-1.5 pt-1 border-t border-border/60">
                <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">Tiến Độ Ca Hôm Nay</p>
                <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleTask(profile.id, 'warmUp');
                    }}
                    className={`px-2 py-1 rounded-lg border text-left transition-colors flex items-center gap-1 ${
                      tasks.warmUp ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400 font-semibold' : 'border-border text-muted-foreground hover:bg-secondary'
                    }`}
                  >
                    <CheckSquare className="w-3 h-3 shrink-0" />
                    <span className="truncate">Lướt Feed</span>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleTask(profile.id, 'postVideo');
                    }}
                    className={`px-2 py-1 rounded-lg border text-left transition-colors flex items-center gap-1 ${
                      tasks.postVideo ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400 font-semibold' : 'border-border text-muted-foreground hover:bg-secondary'
                    }`}
                  >
                    <CheckSquare className="w-3 h-3 shrink-0" />
                    <span className="truncate">Đăng Video</span>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleTask(profile.id, 'inbox');
                    }}
                    className={`px-2 py-1 rounded-lg border text-left transition-colors flex items-center gap-1 ${
                      tasks.inbox ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400 font-semibold' : 'border-border text-muted-foreground hover:bg-secondary'
                    }`}
                  >
                    <CheckSquare className="w-3 h-3 shrink-0" />
                    <span className="truncate">Inbox/Shop</span>
                  </button>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="pt-2 flex items-center gap-2">
                <button
                  type="button"
                  title="Xem & Nhập/Xuất Cookie"
                  onClick={(e) => {
                    e.stopPropagation();
                    setCookieModal({
                      isOpen: true,
                      profileId: profile.id,
                      profileName: profile.name,
                    });
                  }}
                  className="h-9 px-3 rounded-xl border border-border bg-card hover:bg-secondary text-xs font-semibold flex items-center gap-1.5 transition text-muted-foreground hover:text-foreground"
                >
                  <Cookie className="w-3.5 h-3.5 text-amber-400" />
                  <span>Cookie</span>
                </button>

                {locked ? (
                  <button
                    disabled={actionLoading === profile.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleStopProfile(profile);
                    }}
                    className="flex-1 h-9 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 bg-destructive/10 text-destructive border border-destructive/20 hover:bg-destructive hover:text-white transition-all shadow-sm"
                  >
                    <Square className="w-3.5 h-3.5" />
                    <span>Dừng ({sessionAge(profile.sessionLock?.lockedAt)})</span>
                  </button>
                ) : (
                  <button
                    disabled={profile.status !== 'ACTIVE' || actionLoading === profile.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleLaunchProfile(profile);
                    }}
                    className="flex-1 h-9 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50 shadow-md transition-all"
                  >
                    {actionLoading === profile.id ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                    <span>Mở Profile</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Batch Operations Modal */}
      {batchModal && (
        <BatchOperationModal
          type={batchModal.type}
          profiles={batchModal.profiles}
          onClose={() => setBatchModal(null)}
          onFinished={() => {
            void fetchProfiles();
            setSelectedIds([]);
          }}
        />
      )}

      {/* Batch Configuration Modal */}
      {batchConfigOpen && (
        <BatchConfigModal
          isOpen={batchConfigOpen}
          onClose={() => setBatchConfigOpen(false)}
          selectedProfileIds={selectedIds}
          onConfigApplied={() => {
            void fetchProfiles();
            setSelectedIds([]);
          }}
        />
      )}

      {/* Cookie Manager Modal */}
      {cookieModal && (
        <CookieManagerModal
          isOpen={cookieModal.isOpen}
          profileId={cookieModal.profileId}
          profileName={cookieModal.profileName}
          onClose={() => setCookieModal(null)}
          onCookiesUpdated={() => {
            void fetchProfiles();
          }}
        />
      )}

      {/* Browser Live Synchronizer Modal */}
      {isSyncModalOpen && (
        <BrowserSynchronizerModal
          isOpen={isSyncModalOpen}
          onClose={() => setIsSyncModalOpen(false)}
          runningProfiles={profiles
            .filter((p) => p.status === 'LOCKED')
            .map((p) => ({
              id: p.id,
              name: p.name,
              gologinId: p.gologinId,
              status: p.status,
            }))}
          onRefreshProfiles={() => void fetchProfiles()}
        />
      )}
    </div>
  );
}
