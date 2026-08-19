import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useCreate, useCustomMutation, useDelete, useList, type HttpError } from '@refinedev/core';
import {
  Users,
  Globe,
  Play,
  Square,
  ShieldCheck,
  Activity,
  Settings,
  Plus,
  RefreshCw,
  Search,
  Lock,
  CheckCircle2,
  X,
  FileSpreadsheet,
  BarChart3,
  FileText,
  LogOut,
  UserCheck,
  Briefcase,
  Trash2,
  Columns3,
  Workflow,
  Key,
  Fingerprint,
  Snowflake,
  Flame,
  LayoutGrid,
  Minimize2,
  MousePointerClick,
  Cpu,
  Camera,
  Bell,
  Sparkles,
} from 'lucide-react';
import { ProxyList } from './pages/ProxyList';
import { SessionMonitor } from './pages/SessionMonitor';
import { SettingsPage } from './pages/SettingsPage';
import { DashboardAnalytics } from './pages/DashboardAnalytics';
import { AuditLogPage } from './pages/AuditLogPage';
import { UserManagement } from './pages/UserManagement';
import { OperatorWorkspace } from './pages/OperatorWorkspace';
import { AutomationWorkflowPage } from './pages/AutomationWorkflowPage';
import { GologinAccountManagement } from './pages/GologinAccountManagement';
import { ServerManagementHub } from './pages/ServerManagementHub';
import { LoginPage } from './pages/LoginPage';
import { VirtualizedProfileTable } from './components/VirtualizedProfileTable';
import { ProfileEditModal } from './components/ProfileEditModal';
import { ProfileDetailDrawer } from './components/ProfileDetailDrawer';
import { BatchOperationModal, type BatchProfileItem } from './components/BatchOperationModal';
import { BatchAssignModal } from './components/BatchAssignModal';
import { ColumnVisibilityModal } from './components/ColumnVisibilityModal';
import { LiveSessionMonitorModal } from './components/LiveSessionMonitorModal';
import { HotkeysHelpModal } from './components/HotkeysHelpModal';
import { CommandPaletteModal } from './components/CommandPaletteModal';
import { FooterStatusBar } from './components/FooterStatusBar';
import { ToastContainer, type ToastItem, type ToastType } from './components/ToastContainer';
import { NotificationCenterDrawer } from './components/NotificationCenterDrawer';
import { soundFeedback } from './utils/audio-feedback';
import { TikTokContextMenu } from './components/tiktok/TikTokContextMenu';
import { SetCookieModal } from './components/tiktok/SetCookieModal';
import { TikTokAccountEditModal } from './components/tiktok/TikTokAccountEditModal';
import { DataImportExportUtil } from '../../../shared/utils/data-importer';
import { TikTokContextMenuAction, ALL_TIKTOK_COLUMNS, type TikTokProfileMetadata } from '../../../shared/types/tiktok.types';
import { customAuthProvider } from './providers/auth-provider';
import { electronApi } from './providers/http-auth';
import { gatewayClient } from './providers/gateway-client';

interface TotpCodeResponse {
  success: boolean;
  code?: string;
  remainingSeconds?: number;
  message?: string;
}

interface ArrangeGridResponse {
  success: boolean;
  arrangedCount?: number;
  message?: string;
}

interface MinimizeAllResponse {
  success: boolean;
  minimizedCount?: number;
  message?: string;
}

interface SynchronizerResponse {
  success: boolean;
  status?: unknown;
  message?: string;
}

interface SystemMetrics {
  totalMemMb: number;
  freeMemMb: number;
  usedMemMb: number;
  memUsagePercent: number;
  cpuCount: number;
  isHighLoad: boolean;
}

interface OptimizeMemoryResponse {
  optimizedCount: number;
  metrics: SystemMetrics;
}

export interface ProfileItem extends TikTokProfileMetadata {
  id: string;
  name: string;
  gologinId: string;
  status: 'ACTIVE' | 'LOCKED' | 'INACTIVE' | 'ERROR';
  os: string | null;
  browserType: string | null;
  userAgent: string | null;
  screenResolution?: string | null;
  language?: string | null;
  timezone?: string | null;
  webglVendor?: string | null;
  webglRenderer?: string | null;
  notes?: string | null;
  uploadFolderPath?: string | null;
  tags: string[];
  lastUsedAt: string | null;
  groupId?: string | null;
  proxy?: {
    id?: string;
    host: string;
    port: number;
    protocol: string;
    country?: string | null;
    hasAuth?: boolean;
  } | null;
  sessionLock?: {
    id?: string;
    sessionId?: string;
    lockedAt?: string;
    expiresAt?: string;
    userId: string;
    username: string;
    clientId: string;
    user?: {
      id: string;
      username: string;
    };
  } | null;
}

interface GroupItem {
  id: string;
  name: string;
  color: string;
  count: number;
}

interface GroupRecord {
  id: string;
  name: string;
  color?: string | null;
  _count?: {
    profiles: number;
  };
}

interface CreateProfileInput {
  name: string;
  os?: 'win' | 'mac' | 'lin';
  notes?: string;
  uploadFolderPath?: string;
  tags?: string[];
}

interface CurrentUser {
  id: string;
  username: string;
  email: string;
  role: 'ADMIN' | 'MANAGER' | 'OPERATOR' | 'VIEWER';
}

interface DesktopActionResult {
  success: boolean;
  message?: string;
  results?: Array<{ profileId: string; success: boolean; message: string }>;
}

function readCurrentUser(): CurrentUser | null {
  const serialized = localStorage.getItem('user');
  if (!localStorage.getItem('access_token') || !serialized) return null;
  try {
    const value = JSON.parse(serialized) as Partial<CurrentUser>;
    const roles = ['ADMIN', 'MANAGER', 'OPERATOR', 'VIEWER'];
    if (
      typeof value.id !== 'string' ||
      typeof value.username !== 'string' ||
      typeof value.email !== 'string' ||
      typeof value.role !== 'string' ||
      !roles.includes(value.role)
    ) return null;
    return value as CurrentUser;
  } catch {
    return null;
  }
}

function desktopResult(value: unknown): DesktopActionResult {
  if (typeof value !== 'object' || value === null || typeof (value as { success?: unknown }).success !== 'boolean') {
    throw new Error('Phản hồi Desktop IPC không hợp lệ');
  }
  return value as DesktopActionResult;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function requestError(error: unknown): string {
  if (isRecord(error)) {
    if (typeof error.message === 'string') return error.message;
    if (typeof error.error === 'string') return error.error;
  }
  return error instanceof Error ? error.message : 'Lỗi không xác định';
}

export default function App() {
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(readCurrentUser);

  const [activeTab, setActiveTab] = useState<'profiles' | 'workspace' | 'proxies' | 'monitor' | 'analytics' | 'automation' | 'logs' | 'users' | 'gologin-accounts' | 'settings' | 'server-hub'>('profiles');
  const [selectedGroup, setSelectedGroup] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [gatewayPing, setGatewayPing] = useState<number>(0);

  // Batch Selection State
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchActionLoading, setBatchActionLoading] = useState(false);
  const [batchModal, setBatchModal] = useState<{
    isOpen: boolean;
    type: 'LAUNCH' | 'STOP';
    profiles: BatchProfileItem[];
  } | null>(null);

  // Modal & Drawer & Context Menu State
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isBatchAssignOpen, setIsBatchAssignOpen] = useState(false);
  const [isColumnModalOpen, setIsColumnModalOpen] = useState(false);
  const [visibleColumnIds, setVisibleColumnIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('gologin_profile_columns_config');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (_err: unknown) {
      // fallback to defaults
    }
    return ALL_TIKTOK_COLUMNS.filter((c) => c.defaultVisible).map((c) => c.id);
  });
  const [editingProfile, setEditingProfile] = useState<ProfileItem | null>(null);
  const [inspectingProfile, setInspectingProfile] = useState<ProfileItem | null>(null);
  const [setCookieProfile, setSetCookieProfile] = useState<ProfileItem | null>(null);
  const [tikTokEditProfile, setTikTokEditProfile] = useState<ProfileItem | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; profile: ProfileItem } | null>(null);

  const handleSaveColumns = (newCols: string[]) => {
    setVisibleColumnIds(newCols);
    try {
      localStorage.setItem('gologin_profile_columns_config', JSON.stringify(newCols));
    } catch (_err: unknown) {
      // ignore storage failure
    }
  };

  const [newProfileName, setNewProfileName] = useState('');
  const [newProfileOs, setNewProfileOs] = useState<'win' | 'mac' | 'lin'>('win');
  const [newProfileNotes, setNewProfileNotes] = useState('');
  const [newProfileUploadFolderPath, setNewProfileUploadFolderPath] = useState('');
  const [newProfileTags, setNewProfileTags] = useState('TikTok US, E-Commerce');
  const sessionScope = currentUser ? `${currentUser.id}:${currentUser.role}` : 'anonymous';

  const profileList = useList<ProfileItem>({
    resource: 'profiles',
    meta: { sessionScope },
    pagination: { mode: 'off' },
    queryOptions: {
      enabled: Boolean(currentUser),
      refetchInterval: currentUser ? 15_000 : false,
    },
  });
  const groupList = useList<GroupRecord>({
    resource: 'groups',
    meta: { sessionScope },
    pagination: { mode: 'off' },
    queryOptions: { enabled: Boolean(currentUser) },
  });
  const createProfileMutation = useCreate<ProfileItem, HttpError, CreateProfileInput>();
  const archiveProfileMutation = useDelete<ProfileItem, HttpError>();
  const profileActionMutation = useCustomMutation<Record<string, unknown>, HttpError, Record<string, unknown> | undefined>();

  const profiles = currentUser ? profileList.result.data : [];
  const groups = useMemo<GroupItem[]>(() => groupList.result.data.map((group) => ({
    id: group.id,
    name: group.name,
    color: group.color || '#3b82f6',
    count: group._count?.profiles || 0,
  })), [groupList.result.data]);
  const loading = profileList.query.isLoading || profileList.query.isFetching;

  const [activeToasts, setActiveToasts] = useState<ToastItem[]>([]);
  const [toastHistory, setToastHistory] = useState<ToastItem[]>([]);
  const [isNotificationDrawerOpen, setIsNotificationDrawerOpen] = useState(false);
  const [isSoundMuted, setIsSoundMuted] = useState(false);

  // Show auto-dismiss Multi-Toast with Sound & Native Notification
  const showToast = useCallback((message: string, type: ToastType = 'success', durationMs = 4000) => {
    const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const newToast: ToastItem = { id, message, type, timestamp: new Date(), durationMs };

    // 1. Âm thanh thông báo
    if (type === 'success') soundFeedback.playSuccess();
    else if (type === 'error') soundFeedback.playError();
    else soundFeedback.playInfo();

    // 2. Windows Native Notification nếu app đang ẩn dưới nền
    if (typeof document !== 'undefined' && document.hidden && typeof Notification !== 'undefined') {
      try {
        if (Notification.permission === 'granted') {
          new Notification('GologinManager Enterprise', { body: message });
        } else if (Notification.permission !== 'denied') {
          Notification.requestPermission().then((permission) => {
            if (permission === 'granted') {
              new Notification('GologinManager Enterprise', { body: message });
            }
          }).catch(() => {
            // Notification permission denied or error
          });
        }
      } catch {
        // Notification API not supported or failed
      }
    }

    setActiveToasts((prev) => [...prev.slice(-3), newToast]);
    setToastHistory((prev) => [newToast, ...prev.slice(0, 49)]);

    setTimeout(() => {
      setActiveToasts((prev) => prev.filter((t) => t.id !== id));
    }, durationMs);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setActiveToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const fetchProfiles = useCallback(async () => {
    const start = Date.now();
    const result = await profileList.query.refetch();
    if (result.error) {
      setStatusMessage(result.error.message || 'Không thể tải profiles từ Gateway');
    } else {
      setGatewayPing(Date.now() - start);
      setStatusMessage(null);
    }
  }, [profileList.query]);

  useEffect(() => {
    const expire = () => setCurrentUser(null);
    window.addEventListener('auth:expired', expire);
    return () => window.removeEventListener('auth:expired', expire);
  }, []);

  useEffect(() => {
    const api = electronApi();
    if (!api?.onTikTokStatsUpdated || !currentUser) return;
    return api.onTikTokStatsUpdated(() => {
      void fetchProfiles();
    });
  }, [currentUser, fetchProfiles]);

  useEffect(() => {
    const api = electronApi();
    if (!api?.onEmergencyStop) return;
    return api.onEmergencyStop(() => {
      void (async () => {
        try {
          const activeSessions = profiles.filter((p) => p.status === 'LOCKED');
          if (activeSessions.length === 0) {
            showToast('⚠️ Lệnh dừng khẩn cấp: Không có session nào đang chạy', 'info');
            return;
          }
          showToast('🚨 Lệnh dừng khẩn cấp: Đang dừng tất cả session...', 'info');
          const profileIds = activeSessions.map((p) => p.id);
          const result = desktopResult(await api.invoke('profile:stopMany', { profileIds }));
          if (result.success) {
            showToast(`⏹️ Đã dừng ${profileIds.length} session thành công!`, 'success');
          } else {
            showToast(result.message || 'Một số session không thể dừng', 'error');
          }
          await fetchProfiles();
        } catch (error: unknown) {
          showToast(requestError(error), 'error');
        }
      })();
    });
  }, [profiles, showToast, fetchProfiles]);

  useEffect(() => {
    const api = electronApi();
    if (!api?.onUpdaterAvailable) return;
    return api.onUpdaterAvailable((info) => {
      showToast(`🔔 Phiên bản ${info.version} đã có sẵn. Tải về sau khi đóng tất cả session.`, 'info', 8000);
    });
  }, [showToast]);

  // Handle Logout
  const handleLogout = async () => {
    await customAuthProvider.logout({});
    setCurrentUser(null);
  };

  // If not logged in, render LoginPage
  if (!currentUser) {
    return <LoginPage onLoginSuccess={(user) => setCurrentUser(user)} />;
  }

  // Handle Toggle Single Profile
  const handleToggleProfile = async (profile: ProfileItem) => {
    setActionLoading(profile.id);
    setStatusMessage(null);

    const isRunning = profile.status === 'LOCKED';
    const api = electronApi();

    try {
      if (!api) throw new Error('Chức năng trình duyệt chỉ khả dụng trong ứng dụng Desktop');
      if (!isRunning) {
        const result = desktopResult(await api.invoke('profile:launchLocal', {
          profileId: profile.id,
        }));
        if (!result.success) throw new Error(result.message || 'Không thể mở profile');
        showToast(`🚀 Đã khởi chạy profile ${profile.name}!`);
      } else {
        const result = desktopResult(await api.invoke('profile:stopLocal', { profileId: profile.id }));
        if (!result.success) throw new Error(result.message || 'Profile không chạy trên máy này');
        showToast(`⏹️ Đã dừng profile ${profile.name}!`, 'info');
      }
      await fetchProfiles();
    } catch (error: unknown) {
      const msg = requestError(error);
      setStatusMessage(msg);
      showToast(msg, 'error');
    } finally {
      setActionLoading(null);
    }
  };

  // ─── TIKTOK CONTEXT MENU ACTIONS HANDLER ─────────────
  const handleTikTokContextMenuAction = async (action: TikTokContextMenuAction) => {
    if (!contextMenu) return;
    const profile = contextMenu.profile;

    try {
      switch (action) {
        case 'EDIT_ACCOUNT_INFO':
          setTikTokEditProfile(profile);
          break;

        case 'LOGIN_ACCOUNT':
        case 'OPEN_BROWSER':
          await handleToggleProfile(profile);
          break;

        case 'SET_TIKTOK_COOKIES':
          setSetCookieProfile(profile);
          break;

        case 'RE_FINGERPRINT':
          await profileActionMutation.mutateAsync({
            url: `/profiles/${profile.id}/re-fingerprint`,
            method: 'post',
            values: { os: profile.os },
            meta: { sessionScope },
          });
          showToast(`✨ Re-Fingerprint thành công cho ${profile.name}!`);
          await fetchProfiles();
          break;

        case 'FREEZE_PROFILE':
          await profileActionMutation.mutateAsync({
            url: `/profiles/${profile.id}/freeze`,
            method: 'post',
            values: undefined,
            meta: { sessionScope },
          });
          showToast(`❄️ Đã đóng băng profile ${profile.name}! Nhân viên sẽ không thể mở.`);
          await fetchProfiles();
          break;

        case 'UNFREEZE_PROFILE':
          await profileActionMutation.mutateAsync({
            url: `/profiles/${profile.id}/unfreeze`,
            method: 'post',
            values: undefined,
            meta: { sessionScope },
          });
          showToast(`🔥 Đã mở khóa đóng băng cho profile ${profile.name}!`);
          await fetchProfiles();
          break;

        case 'CLEAR_BROWSER_CACHE':
          {
            const api = electronApi();
            if (!api) throw new Error('Dọn cache chỉ khả dụng trong ứng dụng Desktop');
            const result = (await api.invoke('profile:clearCache', {
              gologinProfileId: profile.gologinId,
            })) as { success?: boolean; message?: string; formattedFreed?: string; bytesFreed?: number };
            if (!result.success) throw new Error(result.message || 'Không thể dọn cache');
            const freedText = result.formattedFreed && result.bytesFreed && result.bytesFreed > 0
              ? ` (Giải phóng ${result.formattedFreed})`
              : '';
            showToast(`🧹 Đã dọn sạch Cache và GPUCache của profile${freedText}!`);
          }
          break;

        case 'RESET_BROWSER':
          await profileActionMutation.mutateAsync({
            url: `/profiles/${profile.id}/reset-browser`,
            method: 'post',
            values: undefined,
            meta: { sessionScope },
          });
          await fetchProfiles();
          showToast(`🔄 Đã reset trình duyệt về mặc định!`);
          break;

        case 'KILL_COOKIES':
          await profileActionMutation.mutateAsync({
            url: `/profiles/${profile.id}/kill-cookies`,
            method: 'post',
            values: undefined,
            meta: { sessionScope },
          });
          await fetchProfiles();
          showToast('Đã xóa toàn bộ cookie đăng nhập của profile', 'info');
          break;

        case 'SYNC_AVATAR_SERVER':
          await profileActionMutation.mutateAsync({
            url: `/profiles/${profile.id}/sync-tiktok`,
            method: 'post',
            values: undefined,
            meta: { sessionScope },
          });
          showToast('Đã ghi nhận đồng bộ; số liệu sẽ cập nhật khi profile được mở trên Desktop', 'info');
          break;

        case 'OPEN_DASHBOARD':
          await handleToggleProfile(profile);
          showToast(`🚀 Đang khởi chạy Profile & mở Creator Dashboard cho ${profile.name}!`);
          break;

        case 'APPEAL_CHECKPOINT':
          await gatewayClient.put(`/profiles/${profile.id}/tiktok-stats`, {
            tiktokStatus: 'APPEALING',
            notes: `${profile.notes ? profile.notes + ' | ' : ''}Đang kháng nghị checkpoint ngày ${new Date().toLocaleDateString('vi-VN')}`,
          });
          await fetchProfiles();
          showToast(`🛡️ Đã đánh dấu profile ${profile.name} sang trạng thái Kháng Nghị Checkpoint!`);
          break;

        case 'COPY_2FA_CODE': {
          if (!profile.twoFactorSecret) {
            showToast('Profile này chưa được cấu hình 2FA Secret Key', 'error');
            break;
          }
          const api = electronApi();
          if (api) {
            const res = (await api.invoke('worker:getTotpCode', { secret: profile.twoFactorSecret })) as TotpCodeResponse;
            if (res.success && res.code) {
              navigator.clipboard.writeText(res.code);
              showToast(`🔑 Đã copy mã 2FA: ${res.code} (Còn hiệu lực ${res.remainingSeconds}s)`);
            } else {
              showToast(res.message || 'Secret 2FA không hợp lệ', 'error');
            }
          }
          break;
        }

        case 'AUTO_FILL_2FA': {
          if (!profile.twoFactorSecret) {
            showToast('Profile này chưa được cấu hình 2FA Secret Key', 'error');
            break;
          }
          if (!profile.sessionLock) {
            showToast('Vui lòng mở Profile trước khi tự động điền 2FA', 'error');
            break;
          }
          const api = electronApi();
          if (api) {
            const res = (await api.invoke('worker:autoFillTotp', {
              profileId: profile.id,
              secret: profile.twoFactorSecret,
            })) as TotpCodeResponse;
            if (res.success && res.code) {
              showToast(`⚡ Đã tự động điền mã 2FA [${res.code}] vào Orbita thành công!`);
            } else {
              showToast(res.message || 'Không thể điền 2FA vào trình duyệt', 'error');
            }
          }
          break;
        }

        case 'COPY_UID_PASS_2FA_COOKIE': {
          const parts = [
            profile.tiktokUsername || profile.name,
            profile.accountPassword || '',
            profile.twoFactorSecret || '',
            profile.email || '',
          ].filter(Boolean);
          const copyText = parts.length > 0 ? parts.join('|') : profile.name;
          navigator.clipboard.writeText(copyText);
          showToast(`📋 Đã copy thông tin tài khoản (${copyText}) vào Clipboard!`);
          break;
        }

        case 'COPY_COOKIE_RAW':
          showToast('Cookie được mã hóa an toàn trên máy chủ và được inject trực tiếp qua CDP', 'info');
          break;

        case 'COPY_PROXY': {
          const proxyStr = profile.proxy ? `${profile.proxy.protocol}://${profile.proxy.host}:${profile.proxy.port}` : 'Direct';
          navigator.clipboard.writeText(proxyStr);
          showToast(`🌐 Đã copy Proxy (${proxyStr}) vào Clipboard!`);
          break;
        }

        case 'EXPORT_SELECTED':
          handleExportProfiles();
          break;

        case 'DELETE_ACCOUNT':
          if (confirm(`Lưu trữ profile ${profile.name}? Profile Cloud sẽ được giữ nguyên.`)) {
            await archiveProfileMutation.mutateAsync({
              resource: 'profiles',
              id: profile.id,
              mutationMode: 'pessimistic',
            });
            await fetchProfiles();
            showToast('Đã chuyển profile sang trạng thái lưu trữ', 'info');
          }
          break;

        default:
          showToast(`Đã ghi nhận lệnh thao tác ${action}`, 'info');
          break;
      }
    } catch (error: unknown) {
      showToast(requestError(error), 'error');
    }
  };

  // Batch Select All
  const handleSelectAll = () => {
    if (selectedIds.length === filteredProfiles.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredProfiles.map((p) => p.id));
    }
  };

  const handleToggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  // Batch Actions
  const handleOpenBatchLaunchModal = () => {
    const selected = (profileList.result.data ?? []).filter((p) => selectedIds.includes(p.id));
    setBatchModal({
      isOpen: true,
      type: 'LAUNCH',
      profiles: selected.map((p) => ({ id: p.id, name: p.name, gologinId: p.gologinId })),
    });
  };

  const handleOpenBatchStopModal = () => {
    const selected = (profileList.result.data ?? []).filter((p) => selectedIds.includes(p.id));
    setBatchModal({
      isOpen: true,
      type: 'STOP',
      profiles: selected.map((p) => ({ id: p.id, name: p.name, gologinId: p.gologinId })),
    });
  };

  const handleBatchPurgeCache = async () => {
    setBatchActionLoading(true);
    try {
      const api = electronApi();
      if (!api) throw new Error('Dọn rác chỉ khả dụng trong ứng dụng Desktop');
      const selectedProfiles = (profileList.result.data ?? []).filter((p) => selectedIds.includes(p.id));
      const gologinProfileIds = selectedProfiles.map((p) => p.gologinId).filter(Boolean);
      const result = (await api.invoke('profile:purgeAllCache', { gologinProfileIds })) as {
        success?: boolean;
        message?: string;
        formattedFreed?: string;
        bytesFreed?: number;
      };
      if (!result.success) throw new Error(result.message || 'Không thể dọn rác cache');
      const freed = result.formattedFreed || '0 B';
      showToast(`🧹 Đã dọn rác cache ${gologinProfileIds.length} profiles! (Giải phóng ${freed})`);
      setSelectedIds([]);
    } catch (error: unknown) {
      showToast(requestError(error), 'error');
    } finally {
      setBatchActionLoading(false);
    }
  };

  const handleBatchReFingerprint = async () => {
    if (!confirm(`Bạn có chắc chắn muốn Re-Fingerprint (Undetected) cho ${selectedIds.length} profiles đã chọn? (Cookies sẽ được giữ nguyên)`)) return;
    setBatchActionLoading(true);
    try {
      await gatewayClient.post('/profiles/batch-re-fingerprint', {
        profileIds: selectedIds,
        os: 'win',
      });
      showToast(`✨ Đã Re-Fingerprint thành công cho ${selectedIds.length} profiles!`);
      setSelectedIds([]);
      await fetchProfiles();
    } catch (error: unknown) {
      showToast(requestError(error), 'error');
    } finally {
      setBatchActionLoading(false);
    }
  };

  const handleBatchFreeze = async (freeze: boolean) => {
    const actionText = freeze ? 'Đóng băng' : 'Mở khóa đóng băng';
    if (!confirm(`Bạn có chắc chắn muốn ${actionText} ${selectedIds.length} profiles đã chọn?`)) return;
    setBatchActionLoading(true);
    try {
      await gatewayClient.post('/profiles/batch-freeze', {
        profileIds: selectedIds,
        freeze,
      });
      showToast(`${freeze ? '❄️ Đã đóng băng' : '🔥 Đã mở khóa đóng băng'} ${selectedIds.length} profiles!`);
      setSelectedIds([]);
      await fetchProfiles();
    } catch (error: unknown) {
      showToast(requestError(error), 'error');
    } finally {
      setBatchActionLoading(false);
    }
  };

  // Handle Create Profile
  const handleCreateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProfileName.trim()) return;

    try {
      const tags = newProfileTags.split(',').map((t) => t.trim()).filter(Boolean);
      await createProfileMutation.mutateAsync({
        resource: 'profiles',
        values: {
          name: newProfileName,
          os: newProfileOs,
          notes: newProfileNotes || undefined,
          uploadFolderPath: newProfileUploadFolderPath || undefined,
          tags,
        },
      });

      setIsCreateModalOpen(false);
      setNewProfileName('');
      setNewProfileNotes('');
      setNewProfileUploadFolderPath('');
      await fetchProfiles();
      showToast(`✨ Tạo profile ${newProfileName} thành công!`);
    } catch (error: unknown) {
      showToast(requestError(error), 'error');
    }
  };

  // Export Profiles to Excel
  const handleExportProfiles = async () => {
    const exportData = selectedIds.length > 0
      ? profiles.filter((p) => selectedIds.includes(p.id))
      : profiles;

    const buffer = await DataImportExportUtil.exportProfilesToExcel(exportData);
    const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tiktok-profiles-export-${Date.now()}.xlsx`;
    a.click();
    showToast(`📊 Đã xuất ${exportData.length} profiles ra file Excel!`);
  };

  // ─── PRO WORKER SUITE V3.0 HANDLERS & MODALS ──────────────
  const [isGridMenuOpen, setIsGridMenuOpen] = useState(false);
  const [isSyncActive, setIsSyncActive] = useState(false);
  const [systemMetrics, setSystemMetrics] = useState<SystemMetrics | null>(null);
  const [isMonitorModalOpen, setIsMonitorModalOpen] = useState(false);
  const [isHotkeysModalOpen, setIsHotkeysModalOpen] = useState(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'RUNNING' | 'STOPPED' | 'ERROR'>('ALL');

  useEffect(() => {
    const fetchMetrics = async () => {
      try {
        const api = electronApi();
        if (api) {
          const metrics = await api.invoke('worker:getSystemMetrics');
          setSystemMetrics(metrics as SystemMetrics);
        }
      } catch {
        // Ignore metrics fetch errors
      }
    };
    fetchMetrics();
    const interval = setInterval(fetchMetrics, 10000);
    return () => clearInterval(interval);
  }, []);

  // ─── GLOBAL HOTKEYS LISTENER ──────────────────────────────
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Global Ctrl+K Command Palette trigger (works even inside some inputs)
      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        setIsCommandPaletteOpen((prev) => !prev);
        return;
      }

      // Ignored inside inputs or textareas for standard shortcuts
      const target = e.target as HTMLElement;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }

      if (e.ctrlKey && e.shiftKey && (e.key === 'G' || e.key === 'g')) {
        e.preventDefault();
        handleArrangeGrid('auto');
      } else if (e.ctrlKey && e.shiftKey && (e.key === 'S' || e.key === 's')) {
        e.preventDefault();
        handleToggleSynchronizer();
      } else if (e.ctrlKey && e.shiftKey && (e.key === 'M' || e.key === 'm')) {
        e.preventDefault();
        handleOptimizeMemory();
      } else if (e.ctrlKey && e.shiftKey && (e.key === 'H' || e.key === 'h')) {
        e.preventDefault();
        handleMinimizeAll();
      } else if (e.key === '?' || e.key === 'F1') {
        e.preventDefault();
        setIsHotkeysModalOpen(true);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isSyncActive, profiles]);

  const handleArrangeGrid = async (mode: string) => {
    setIsGridMenuOpen(false);
    try {
      const api = electronApi();
      if (api) {
        const res = (await api.invoke('worker:arrangeGrid', { mode })) as ArrangeGridResponse;
        if (res.success) {
          showToast(`🪟 Đã tự động chia lưới ${res.arrangedCount} cửa sổ (chế độ ${mode})`);
        }
      }
    } catch {
      showToast('Không thể sắp xếp cửa sổ', 'error');
    }
  };

  const handleMinimizeAll = async () => {
    try {
      const api = electronApi();
      if (api) {
        const res = (await api.invoke('worker:minimizeAll')) as MinimizeAllResponse;
        showToast(`🪟 Đã thu nhỏ ${res.minimizedCount || 0} cửa sổ trình duyệt`);
      }
    } catch {
      showToast('Không thể thu nhỏ cửa sổ', 'error');
    }
  };

  const handleToggleSynchronizer = async () => {
    try {
      const api = electronApi();
      if (!api) return;
      if (isSyncActive) {
        await api.invoke('worker:stopSynchronizer');
        setIsSyncActive(false);
        showToast('⏹️ Đã tắt chế độ đồng bộ thao tác');
      } else {
        const activeProfiles = profiles.filter((p) => p.sessionLock);
        if (activeProfiles.length < 2) {
          showToast('Cần ít nhất 2 profile đang mở để bật đồng bộ thao tác', 'error');
          return;
        }
        const masterId = activeProfiles[0].id;
        const res = (await api.invoke('worker:setSynchronizerMaster', { masterProfileId: masterId })) as SynchronizerResponse;
        if (res.success) {
          setIsSyncActive(true);
          showToast(`🖱️ Đã bật đồng bộ thao tác (Master: ${activeProfiles[0].name})`);
        } else {
          showToast(res.message || 'Không thể bật đồng bộ', 'error');
        }
      }
    } catch {
      showToast('Lỗi khi điều khiển đồng bộ thao tác', 'error');
    }
  };

  const handleOptimizeMemory = async () => {
    try {
      const api = electronApi();
      if (api) {
        const res = (await api.invoke('worker:optimizeMemory', {})) as OptimizeMemoryResponse;
        showToast(`⚡ Memory Shield: Đã tối ưu ${res.optimizedCount || 0} tabs, giải phóng tài nguyên!`);
      }
    } catch {
      showToast('Lỗi khi tối ưu bộ nhớ', 'error');
    }
  };

  const filteredProfiles = profiles.filter((p) => {
    const normalizedSearch = searchTerm.toLowerCase();
    const matchesSearch =
      p.name.toLowerCase().includes(normalizedSearch) ||
      (p.notes?.toLowerCase().includes(normalizedSearch) ?? false) ||
      (p.uploadFolderPath?.toLowerCase().includes(normalizedSearch) ?? false) ||
      p.tags.some((t) => t.toLowerCase().includes(normalizedSearch));

    const matchesGroup = selectedGroup === 'all' || p.groupId === selectedGroup;

    let matchesStatus = true;
    if (statusFilter === 'RUNNING') {
      matchesStatus = !!p.sessionLock || p.status === 'LOCKED';
    } else if (statusFilter === 'STOPPED') {
      matchesStatus = !p.sessionLock && p.status !== 'ERROR';
    } else if (statusFilter === 'ERROR') {
      matchesStatus = p.status === 'ERROR';
    }

    return matchesSearch && matchesGroup && matchesStatus;
  });

  return (
    <div className="flex h-screen w-screen bg-background text-foreground select-none overflow-hidden font-sans">
      {/* ─── SIDEBAR ────────────────────────────────────────── */}
      <aside className="w-64 border-r border-border bg-card/60 backdrop-blur-xl flex flex-col justify-between shrink-0">
        <div className="overflow-y-auto">
          {/* App Header */}
          <div className="p-5 flex items-center gap-3 border-b border-border/60">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-primary to-pink-500 flex items-center justify-center shadow-lg shadow-primary/20">
              <ShieldCheck className="w-5 h-5 text-primary-foreground" />
            </div>
            <div>
              <h1 className="font-bold text-sm tracking-tight text-foreground flex items-center gap-1.5">
                GoLoginManager
                <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-pink-500/20 text-pink-400 border border-pink-500/30">
                  TIKTOK PRO
                </span>
              </h1>
              <p className="text-xs text-muted-foreground">TikTok Automation Suite</p>
            </div>
          </div>

          {/* Navigation Items */}
          <nav className="p-3 space-y-1">
            {(currentUser?.role === 'ADMIN' || currentUser?.role === 'MANAGER' || currentUser?.role === 'OPERATOR') && (
              <button
                onClick={() => setActiveTab('workspace')}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-xs font-medium transition-all ${
                  activeTab === 'workspace'
                    ? 'bg-primary text-primary-foreground shadow-md shadow-primary/25 font-semibold'
                    : 'text-muted-foreground hover:text-foreground hover:bg-accent/50'
                }`}
              >
                <Briefcase className="w-4 h-4 text-pink-400" />
                <span>Bàn Làm Việc Nhân Viên</span>
              </button>
            )}

            <button
              onClick={() => setActiveTab('profiles')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-xs font-medium transition-all ${
                activeTab === 'profiles'
                  ? 'bg-primary text-primary-foreground shadow-md shadow-primary/25 font-semibold'
                  : 'text-muted-foreground hover:text-foreground hover:bg-accent/50'
              }`}
            >
              <Users className="w-4 h-4" />
              <span>Quản Lý Profiles</span>
              <span className={`ml-auto text-[10px] px-1.5 py-0.2 rounded-full ${activeTab === 'profiles' ? 'bg-primary-foreground/20' : 'bg-secondary text-muted-foreground'}`}>
                {profiles.length}
              </span>
            </button>

            {(currentUser?.role === 'ADMIN' || currentUser?.role === 'MANAGER') && (
              <button
                onClick={() => setActiveTab('proxies')}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-xs font-medium transition-all ${
                  activeTab === 'proxies'
                    ? 'bg-primary text-primary-foreground shadow-md shadow-primary/25 font-semibold'
                    : 'text-muted-foreground hover:text-foreground hover:bg-accent/50'
                }`}
              >
                <Globe className="w-4 h-4" />
                <span>Proxy & Geo Pool</span>
              </button>
            )}

            <button
              onClick={() => setActiveTab('monitor')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-xs font-medium transition-all ${
                activeTab === 'monitor'
                  ? 'bg-primary text-primary-foreground shadow-md shadow-primary/25 font-semibold'
                  : 'text-muted-foreground hover:text-foreground hover:bg-accent/50'
              }`}
            >
              <Activity className="w-4 h-4" />
              <span>Session Monitor</span>
              <span className="ml-auto flex h-2 w-2 relative">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
              </span>
            </button>

            <button
              onClick={() => setActiveTab('analytics')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-xs font-medium transition-all ${
                activeTab === 'analytics'
                  ? 'bg-primary text-primary-foreground shadow-md shadow-primary/25 font-semibold'
                  : 'text-muted-foreground hover:text-foreground hover:bg-accent/50'
              }`}
            >
              <BarChart3 className="w-4 h-4" />
              <span>Thống Kê (Analytics)</span>
            </button>

            <button
              onClick={() => setActiveTab('automation')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-xs font-medium transition-all ${
                activeTab === 'automation'
                  ? 'bg-primary text-primary-foreground shadow-md shadow-primary/25 font-semibold'
                  : 'text-muted-foreground hover:text-foreground hover:bg-accent/50'
              }`}
            >
              <Workflow className="w-4 h-4 text-pink-400" />
              <span>Kịch Bản Automation</span>
            </button>

            {(currentUser?.role === 'ADMIN' || currentUser?.role === 'MANAGER') && (
              <button
                onClick={() => setActiveTab('logs')}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-xs font-medium transition-all ${
                  activeTab === 'logs'
                    ? 'bg-primary text-primary-foreground shadow-md shadow-primary/25 font-semibold'
                    : 'text-muted-foreground hover:text-foreground hover:bg-accent/50'
                }`}
              >
                <FileText className="w-4 h-4" />
                <span>Nhật Ký (Audit Logs)</span>
              </button>
            )}

            {currentUser?.role === 'ADMIN' && (
              <button
                onClick={() => setActiveTab('users')}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-xs font-medium transition-all ${
                  activeTab === 'users'
                    ? 'bg-primary text-primary-foreground shadow-md shadow-primary/25 font-semibold'
                    : 'text-muted-foreground hover:text-foreground hover:bg-accent/50'
                }`}
              >
                <UserCheck className="w-4 h-4 text-purple-400" />
                <span>Quản Lý Nhân Viên</span>
              </button>
            )}

            {currentUser?.role === 'ADMIN' && (
              <button
                onClick={() => setActiveTab('gologin-accounts')}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-xs font-medium transition-all ${
                  activeTab === 'gologin-accounts'
                    ? 'bg-primary text-primary-foreground shadow-md shadow-primary/25 font-semibold'
                    : 'text-muted-foreground hover:text-foreground hover:bg-accent/50'
                }`}
              >
                <Key className="w-4 h-4 text-indigo-400" />
                <span>Tài Khoản GoLogin</span>
              </button>
            )}

            {currentUser?.role === 'ADMIN' && (
              <button
                onClick={() => setActiveTab('server-hub')}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-xs font-medium transition-all ${
                  activeTab === 'server-hub'
                    ? 'bg-primary text-primary-foreground shadow-md shadow-primary/25 font-semibold'
                    : 'text-muted-foreground hover:text-foreground hover:bg-accent/50'
                }`}
              >
                <Cpu className="w-4 h-4 text-cyan-400" />
                <span>Quản Trị Máy Chủ</span>
                <span className="ml-auto px-1.5 py-0.2 rounded text-[9px] font-bold bg-cyan-500/20 text-cyan-400 border border-cyan-500/30">
                  HUB
                </span>
              </button>
            )}

            {currentUser?.role === 'ADMIN' && (
              <button
                onClick={() => setActiveTab('settings')}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-xs font-medium transition-all ${
                  activeTab === 'settings'
                    ? 'bg-primary text-primary-foreground shadow-md shadow-primary/25 font-semibold'
                    : 'text-muted-foreground hover:text-foreground hover:bg-accent/50'
                }`}
              >
                <Settings className="w-4 h-4" />
                <span>Cấu Hình Hệ Thống</span>
              </button>
            )}
          </nav>

          {/* Group Folders Section */}
          {activeTab === 'profiles' && (
            <div className="p-3 pt-4 border-t border-border/60 space-y-2">
              <div className="px-2 flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Thư Mục Nhóm (Groups)
                </span>
              </div>

              <div className="space-y-0.5">
                {[{ id: 'all', name: 'Tất Cả Profiles', color: '#3b82f6', count: profiles.length }, ...groups].map((g) => (
                  <button
                    key={g.id}
                    onClick={() => setSelectedGroup(g.id)}
                    className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-xs transition-all ${
                      selectedGroup === g.id
                        ? 'bg-accent font-semibold text-foreground'
                        : 'text-muted-foreground hover:text-foreground hover:bg-accent/40'
                    }`}
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: g.color }}
                    ></span>
                    <span className="truncate">{g.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* User Card & Logout */}
        <div className="p-4 border-t border-border/60 shrink-0 space-y-2">
          <div className="p-3 rounded-xl bg-card border border-border flex items-center justify-between">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-pink-500/20 text-pink-400 flex items-center justify-center font-bold text-xs">
                {currentUser.username[0]?.toUpperCase()}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold truncate text-foreground">{currentUser.username}</p>
                <span className="text-[9px] font-semibold text-primary px-1.5 py-0.2 rounded bg-primary/10 border border-primary/20">
                  {currentUser.role}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                onClick={() => setIsNotificationDrawerOpen(true)}
                title="Trung tâm thông báo"
                className="relative p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
              >
                <Bell className="w-4 h-4" />
                {toastHistory.length > 0 && (
                  <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-indigo-500 ring-2 ring-card animate-pulse" />
                )}
              </button>

              <button
                onClick={handleLogout}
                title="Đăng xuất"
                className="p-1.5 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* ─── MAIN CONTENT AREA ──────────────────────────────── */}
      <main className="flex-1 flex flex-col overflow-hidden bg-gradient-to-b from-background via-card/30 to-background relative">
        {/* Interactive Multi-Toast Stack */}
        <ToastContainer toasts={activeToasts} onDismiss={dismissToast} />

        {/* Render Active View */}
        {activeTab === 'workspace' ? (
          <OperatorWorkspace />
        ) : activeTab === 'proxies' ? (
          <ProxyList sessionScope={sessionScope} />
        ) : activeTab === 'monitor' ? (
          <SessionMonitor sessionScope={sessionScope} />
        ) : activeTab === 'analytics' ? (
          <DashboardAnalytics sessionScope={sessionScope} />
        ) : activeTab === 'logs' ? (
          <AuditLogPage sessionScope={sessionScope} />
        ) : activeTab === 'users' ? (
          <UserManagement sessionScope={sessionScope} />
        ) : activeTab === 'automation' ? (
          <AutomationWorkflowPage />
        ) : activeTab === 'gologin-accounts' ? (
          <GologinAccountManagement />
        ) : activeTab === 'server-hub' ? (
          <ServerManagementHub />
        ) : activeTab === 'settings' ? (
          <SettingsPage />
        ) : (
          /* Profiles Tab with Virtualized Table */
          <div className="flex-1 flex flex-col overflow-hidden">
            {/* Top Navbar with Live System Stats */}
            <header className="h-16 border-b border-border px-6 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-3 w-[450px]">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type="text"
                    placeholder="Tìm kiếm profile, TikTok..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="w-full h-9 pl-9 pr-4 text-xs rounded-lg bg-card/80 border border-border focus:outline-none focus:border-primary transition-colors placeholder:text-muted-foreground"
                  />
                </div>

                <button
                  onClick={() => setIsCommandPaletteOpen(true)}
                  className="flex items-center gap-1.5 h-9 px-3 rounded-lg bg-card border border-border text-[11px] text-muted-foreground hover:text-foreground hover:border-primary transition shrink-0 shadow-sm"
                  title="Mở bảng lệnh nhanh (Ctrl+K)"
                >
                  <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                  <span className="font-medium">Lệnh Nhanh</span>
                  <kbd className="px-1.5 py-0.5 rounded bg-muted text-[9px] font-mono text-muted-foreground border border-border">Ctrl+K</kbd>
                </button>
              </div>

              {/* Live Gateway & System Stats Badge */}
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-card border border-border text-[11px]">
                  <div className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></div>
                  <span className="text-muted-foreground">Gateway Latency:</span>
                  <span className="font-mono font-bold text-emerald-400">{gatewayPing}ms</span>
                </div>

                <button
                  onClick={handleExportProfiles}
                  className="h-9 px-3 text-xs font-medium rounded-lg bg-card border border-border hover:bg-accent flex items-center gap-2 text-foreground"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Xuất Excel {selectedIds.length > 0 ? `(${selectedIds.length})` : ''}</span>
                </button>

                <button
                  onClick={() => setIsColumnModalOpen(true)}
                  className="h-9 px-3 text-xs font-medium rounded-lg bg-card border border-border hover:bg-accent flex items-center gap-2 text-foreground transition-all"
                  title="Cài đặt ẩn hiện cột bảng Profile"
                >
                  <Columns3 className="w-3.5 h-3.5 text-primary" />
                  <span>Cài Đặt Cột</span>
                </button>

                {/* Pro Worker Controls */}
                <div className="relative">
                  <button
                    onClick={() => setIsGridMenuOpen(!isGridMenuOpen)}
                    className="h-9 px-3 text-xs font-medium rounded-lg bg-card border border-border hover:bg-accent flex items-center gap-1.5 text-foreground transition-all"
                    title="Tự động chia lưới cửa sổ trình duyệt"
                  >
                    <LayoutGrid className="w-3.5 h-3.5 text-sky-400" />
                    <span>Chia Lưới</span>
                  </button>

                  {isGridMenuOpen && (
                    <div className="absolute right-0 mt-2 w-44 bg-card/95 backdrop-blur-xl border border-border shadow-2xl rounded-xl p-1.5 z-50 flex flex-col space-y-1 text-xs">
                      <button
                        onClick={() => handleArrangeGrid('auto')}
                        className="px-3 py-1.5 rounded-lg hover:bg-accent text-left flex items-center justify-between"
                      >
                        <span>Tự động cân đối</span>
                        <span className="text-[10px] text-muted-foreground">Auto</span>
                      </button>
                      <button
                        onClick={() => handleArrangeGrid('2x2')}
                        className="px-3 py-1.5 rounded-lg hover:bg-accent text-left flex items-center justify-between"
                      >
                        <span>Lưới 4 ô</span>
                        <span className="text-[10px] text-muted-foreground">2x2</span>
                      </button>
                      <button
                        onClick={() => handleArrangeGrid('2x3')}
                        className="px-3 py-1.5 rounded-lg hover:bg-accent text-left flex items-center justify-between"
                      >
                        <span>Lưới 6 ô</span>
                        <span className="text-[10px] text-muted-foreground">2x3</span>
                      </button>
                      <button
                        onClick={() => handleArrangeGrid('3x3')}
                        className="px-3 py-1.5 rounded-lg hover:bg-accent text-left flex items-center justify-between"
                      >
                        <span>Lưới 9 ô</span>
                        <span className="text-[10px] text-muted-foreground">3x3</span>
                      </button>
                      <button
                        onClick={() => handleArrangeGrid('cascade')}
                        className="px-3 py-1.5 rounded-lg hover:bg-accent text-left flex items-center justify-between"
                      >
                        <span>Xếp tầng</span>
                        <span className="text-[10px] text-muted-foreground">Cascade</span>
                      </button>
                      <div className="border-t border-border/60 my-1"></div>
                      <button
                        onClick={handleMinimizeAll}
                        className="px-3 py-1.5 rounded-lg hover:bg-destructive/10 text-destructive text-left flex items-center gap-1.5"
                      >
                        <Minimize2 className="w-3.5 h-3.5" />
                        <span>Thu nhỏ tất cả</span>
                      </button>
                    </div>
                  )}
                </div>

                <button
                  onClick={handleToggleSynchronizer}
                  className={`h-9 px-3 text-xs font-medium rounded-lg border transition-all flex items-center gap-1.5 ${
                    isSyncActive
                      ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40 animate-pulse font-semibold'
                      : 'bg-card border-border hover:bg-accent text-foreground'
                  }`}
                  title="Đồng bộ thao tác chuột và bàn phím hàng loạt"
                >
                  <MousePointerClick className={`w-3.5 h-3.5 ${isSyncActive ? 'text-emerald-400' : 'text-purple-400'}`} />
                  <span>{isSyncActive ? 'Đang Đồng Bộ' : 'Đồng Bộ Phím'}</span>
                </button>

                <button
                  onClick={() => setIsMonitorModalOpen(true)}
                  className="h-9 px-3 text-xs font-medium rounded-lg bg-card border border-border hover:bg-accent flex items-center gap-1.5 text-foreground transition-all"
                  title="Xem lưới ảnh chụp màn hình trực tiếp các profile đang chạy"
                >
                  <Camera className="w-3.5 h-3.5 text-indigo-400" />
                  <span>Giám Sát ({profiles.filter((p) => !!p.sessionLock).length})</span>
                </button>

                <button
                  onClick={handleOptimizeMemory}
                  className="h-9 px-3 text-xs font-medium rounded-lg bg-card border border-border hover:bg-accent flex items-center gap-1.5 text-foreground transition-all"
                  title="Tối ưu RAM và đóng băng tab nền"
                >
                  <Cpu className="w-3.5 h-3.5 text-amber-400" />
                  <span>
                    {systemMetrics ? `RAM ${systemMetrics.memUsagePercent}%` : 'RAM Shield'}
                  </span>
                </button>

                <button
                  onClick={fetchProfiles}
                  className="h-9 px-3.5 text-xs font-medium rounded-lg bg-card border border-border hover:bg-accent flex items-center gap-2 text-foreground transition-all"
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-muted-foreground ${loading ? 'animate-spin' : ''}`} />
                  <span>Đồng Bộ</span>
                </button>

                {(currentUser?.role === 'ADMIN' || currentUser?.role === 'MANAGER') && (
                  <button
                    onClick={() => setIsCreateModalOpen(true)}
                    className="h-9 px-4 text-xs font-semibold rounded-lg bg-primary text-primary-foreground shadow-md shadow-primary/20 hover:bg-primary/90 flex items-center gap-2 transition-all"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Tạo Profile Mới</span>
                  </button>
                )}
              </div>
            </header>

            {/* Status Alert if any */}
            {statusMessage && (
              <div className="mx-6 mt-4 p-3 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive text-xs flex items-center justify-between">
                <span>{statusMessage}</span>
                <button onClick={() => setStatusMessage(null)}>
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Dynamic Page Content */}
            <div className="flex-1 overflow-hidden p-6 flex flex-col space-y-4">
              {/* Quick Metrics Bar */}
              <div className="grid grid-cols-4 gap-4 shrink-0">
                <div className="p-4 rounded-xl bg-card/60 border border-border flex items-center justify-between">
                  <div>
                    <p className="text-[11px] font-medium text-muted-foreground">Tổng Profiles</p>
                    <p className="text-xl font-bold mt-1 text-foreground">{profiles.length}</p>
                  </div>
                  <div className="w-10 h-10 rounded-xl bg-pink-500/10 text-pink-400 flex items-center justify-center">
                    <Users className="w-5 h-5" />
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-card/60 border border-border flex items-center justify-between">
                  <div>
                    <p className="text-[11px] font-medium text-muted-foreground">Đang Mở (Locked)</p>
                    <p className="text-xl font-bold mt-1 text-amber-400">
                      {profiles.filter((p) => p.status === 'LOCKED' || !!p.sessionLock).length}
                    </p>
                  </div>
                  <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-400 flex items-center justify-center">
                    <Lock className="w-5 h-5" />
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-card/60 border border-border flex items-center justify-between">
                  <div>
                    <p className="text-[11px] font-medium text-muted-foreground">Sẵn Sàng (Live 100%)</p>
                    <p className="text-xl font-bold mt-1 text-emerald-400">
                      {profiles.filter((p) => p.status === 'ACTIVE' && !p.sessionLock).length}
                    </p>
                  </div>
                  <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-400 flex items-center justify-center">
                    <CheckCircle2 className="w-5 h-5" />
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-card/60 border border-border flex items-center justify-between">
                  <div>
                    <p className="text-[11px] font-medium text-muted-foreground">Cloud Rate Limiter</p>
                    <p className="text-xl font-bold mt-1 text-purple-400">30 req/min</p>
                  </div>
                  <div className="w-10 h-10 rounded-xl bg-purple-500/10 text-purple-400 flex items-center justify-center">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                </div>
              </div>

              {/* Quick Status Filter Pills */}
              <div className="flex items-center justify-between py-1 shrink-0">
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setStatusFilter('ALL')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                      statusFilter === 'ALL'
                        ? 'bg-primary text-primary-foreground font-semibold shadow-sm'
                        : 'bg-card border border-border text-muted-foreground hover:text-foreground hover:bg-accent'
                    }`}
                  >
                    Tất Cả ({profiles.length})
                  </button>

                  <button
                    onClick={() => setStatusFilter('RUNNING')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 ${
                      statusFilter === 'RUNNING'
                        ? 'bg-emerald-500 text-white font-semibold shadow-sm'
                        : 'bg-card border border-border text-emerald-400 hover:bg-emerald-500/10'
                    }`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    Đang Chạy ({profiles.filter((p) => !!p.sessionLock).length})
                  </button>

                  <button
                    onClick={() => setStatusFilter('STOPPED')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                      statusFilter === 'STOPPED'
                        ? 'bg-slate-700 text-white font-semibold shadow-sm'
                        : 'bg-card border border-border text-muted-foreground hover:text-foreground hover:bg-accent'
                    }`}
                  >
                    Đã Dừng ({profiles.filter((p) => !p.sessionLock && p.status !== 'ERROR').length})
                  </button>

                  <button
                    onClick={() => setStatusFilter('ERROR')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all flex items-center gap-1 ${
                      statusFilter === 'ERROR'
                        ? 'bg-red-600 text-white font-semibold shadow-sm'
                        : 'bg-card border border-border text-red-400 hover:bg-red-500/10'
                    }`}
                  >
                    <X className="w-3 h-3" />
                    Lỗi ({profiles.filter((p) => p.status === 'ERROR').length})
                  </button>
                </div>

                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <span>Hiển thị: <strong className="text-foreground">{filteredProfiles.length}</strong> / {profiles.length} profiles</span>
                </div>
              </div>

              {/* High Performance Virtualized Table with Right Click Context Menu */}
              <VirtualizedProfileTable
                profiles={filteredProfiles}
                selectedIds={selectedIds}
                visibleColumnIds={visibleColumnIds}
                actionLoading={actionLoading}
                canLaunch={currentUser?.role !== 'VIEWER'}
                userRole={currentUser?.role}
                onToggleSelect={handleToggleSelect}
                onSelectAll={handleSelectAll}
                onToggleProfile={handleToggleProfile}
                onInspectProfile={(profile) => setInspectingProfile(profile)}
                onContextMenu={(e, profile) => {
                  setContextMenu({ x: e.clientX, y: e.clientY, profile });
                }}
              />
            </div>

            {/* ─── FLOATING BATCH ACTION BAR ──────────────────── */}
            {selectedIds.length > 0 && (
              <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-40 bg-card/90 backdrop-blur-xl border border-primary/40 shadow-2xl rounded-2xl p-3 px-5 flex items-center gap-4 animate-in fade-in slide-in-from-bottom-4 duration-200">
                <span className="text-xs font-bold text-primary">
                  Đã chọn {selectedIds.length} profile
                </span>

                <div className="h-4 w-px bg-border"></div>

                <button
                  disabled={batchActionLoading}
                  onClick={handleOpenBatchLaunchModal}
                  className="h-8 px-3 rounded-lg bg-primary text-primary-foreground font-semibold text-xs flex items-center gap-1.5 hover:bg-primary/90 shadow-sm"
                >
                  <Play className="w-3 h-3 fill-current" />
                  <span>Mở Tất Cả</span>
                </button>

                <button
                  disabled={batchActionLoading}
                  onClick={handleOpenBatchStopModal}
                  className="h-8 px-3 rounded-lg bg-destructive/10 text-destructive border border-destructive/20 hover:bg-destructive hover:text-destructive-foreground font-semibold text-xs flex items-center gap-1.5"
                >
                  <Square className="w-3 h-3" />
                  <span>Dừng Tất Cả</span>
                </button>

                <button
                  disabled={batchActionLoading}
                  onClick={handleBatchPurgeCache}
                  className="h-8 px-3 rounded-lg bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 hover:bg-cyan-500 hover:text-white font-semibold text-xs flex items-center gap-1.5 transition-colors"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Dọn Rác Cache</span>
                </button>

                {(currentUser?.role === 'ADMIN' || currentUser?.role === 'MANAGER') && (
                  <>
                    <button
                      disabled={batchActionLoading}
                      onClick={handleBatchReFingerprint}
                      title="Tạo lại vân tay Undetected mới và giữ nguyên Cookies"
                      className="h-8 px-3 rounded-lg bg-purple-500/10 text-purple-400 border border-purple-500/20 hover:bg-purple-500 hover:text-white font-semibold text-xs flex items-center gap-1.5 transition-colors"
                    >
                      <Fingerprint className="w-3 h-3" />
                      <span>Re-Fingerprint</span>
                    </button>

                    <button
                      disabled={batchActionLoading}
                      onClick={() => handleBatchFreeze(true)}
                      title="Đóng băng các profile đã chọn (chặn nhân viên mở)"
                      className="h-8 px-3 rounded-lg bg-sky-500/10 text-sky-400 border border-sky-500/20 hover:bg-sky-500 hover:text-white font-semibold text-xs flex items-center gap-1.5 transition-colors"
                    >
                      <Snowflake className="w-3 h-3" />
                      <span>Đóng Băng</span>
                    </button>

                    <button
                      disabled={batchActionLoading}
                      onClick={() => handleBatchFreeze(false)}
                      title="Gỡ đóng băng các profile đã chọn"
                      className="h-8 px-3 rounded-lg bg-amber-500/10 text-amber-400 border border-amber-500/20 hover:bg-amber-500 hover:text-white font-semibold text-xs flex items-center gap-1.5 transition-colors"
                    >
                      <Flame className="w-3 h-3" />
                      <span>Mở Khóa</span>
                    </button>

                    <button
                      disabled={batchActionLoading}
                      onClick={() => setIsBatchAssignOpen(true)}
                      className="h-8 px-3 rounded-lg bg-indigo-500/10 text-indigo-400 border border-indigo-500/20 hover:bg-indigo-500 hover:text-white font-semibold text-xs flex items-center gap-1.5 transition-colors"
                    >
                      <UserCheck className="w-3 h-3" />
                      <span>Phân Quyền</span>
                    </button>
                  </>
                )}

                <button
                  onClick={() => setSelectedIds([])}
                  className="p-1 rounded-lg text-muted-foreground hover:text-foreground"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        )}
      </main>

      {/* ─── TIKTOK CONTEXT MENU ────────────────────────────── */}
      {contextMenu && (
        <TikTokContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          profile={contextMenu.profile}
          sessionScope={sessionScope}
          onClose={() => setContextMenu(null)}
          onAction={handleTikTokContextMenuAction}
        />
      )}

      {/* ─── SET COOKIE MODAL ───────────────────────────────── */}
      {setCookieProfile && (
        <SetCookieModal
          profile={setCookieProfile}
          onClose={() => setSetCookieProfile(null)}
          onSuccess={() => {
            setSetCookieProfile(null);
            fetchProfiles();
            showToast(`🍪 Đã nạp Cookie TikTok thành công!`);
          }}
        />
      )}

      {/* ─── TIKTOK ACCOUNT EDIT MODAL ──────────────────────── */}
      {tikTokEditProfile && (
        <TikTokAccountEditModal
          profile={tikTokEditProfile}
          onClose={() => setTikTokEditProfile(null)}
          onSuccess={() => {
            setTikTokEditProfile(null);
            fetchProfiles();
            showToast(`💾 Đã cập nhật thông tin tài khoản thành công!`);
          }}
        />
      )}

      {/* ─── PROFILE INSPECTOR DRAWER ───────────────────────── */}
      {inspectingProfile && (
        <ProfileDetailDrawer
          profile={inspectingProfile}
          canLaunch={currentUser?.role !== 'VIEWER'}
          onClose={() => setInspectingProfile(null)}
          onLaunch={(p) => {
            setInspectingProfile(null);
            handleToggleProfile(p);
          }}
        />
      )}

      {/* ─── EDIT PROFILE MODAL ─────────────────────────────── */}
      {editingProfile && (
        <ProfileEditModal
          profile={editingProfile}
          sessionScope={sessionScope}
          onClose={() => setEditingProfile(null)}
          onSuccess={() => {
            setEditingProfile(null);
            fetchProfiles();
          }}
        />
      )}

      {/* ─── CREATE PROFILE MODAL ───────────────────────────── */}
      {isCreateModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md bg-card border border-border rounded-xl shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="p-5 border-b border-border flex items-center justify-between">
              <h3 className="font-bold text-sm text-foreground">Tạo Profile TikTok Mới</h3>
              <button
                onClick={() => setIsCreateModalOpen(false)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateProfile} className="p-5 space-y-4 text-xs">
              <div>
                <label className="block font-medium text-foreground mb-1.5">Tên Profile / TikTok Handle</label>
                <input
                  type="text"
                  required
                  placeholder="Ví dụ: TikTok US - @trendywear.us"
                  value={newProfileName}
                  onChange={(e) => setNewProfileName(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg bg-background border border-border focus:outline-none focus:border-primary text-foreground"
                />
              </div>

              <div>
                <label className="block font-medium text-foreground mb-1.5">Hệ Điều Hành (Fingerprint)</label>
                <div className="grid grid-cols-3 gap-2">
                  {(['win', 'mac', 'lin'] as const).map((os) => (
                    <button
                      key={os}
                      type="button"
                      onClick={() => setNewProfileOs(os)}
                      className={`h-8 rounded-lg border text-center font-medium capitalize transition-all ${
                        newProfileOs === os
                          ? 'border-primary bg-primary/10 text-primary font-semibold'
                          : 'border-border bg-background text-muted-foreground hover:border-border/80'
                      }`}
                    >
                      {os === 'win' ? 'Windows' : os === 'mac' ? 'macOS' : 'Linux'}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block font-medium text-foreground mb-1.5">Ghi chú</label>
                <textarea
                  rows={3}
                  placeholder="Ghi chú nội bộ cho profile này"
                  value={newProfileNotes}
                  onChange={(e) => setNewProfileNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-background border border-border focus:outline-none focus:border-primary text-foreground"
                />
              </div>

              <div>
                <label className="block font-medium text-foreground mb-1.5">Thư mục upload</label>
                <input
                  type="text"
                  placeholder="D:\\TikTok\\Uploads\\Account-01"
                  value={newProfileUploadFolderPath}
                  onChange={(e) => setNewProfileUploadFolderPath(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg bg-background border border-border focus:outline-none focus:border-primary text-foreground font-mono"
                />
              </div>

              <div>
                <label className="block font-medium text-foreground mb-1.5">Nhãn / Tags (Phân cách bằng dấu phẩy)</label>
                <input
                  type="text"
                  placeholder="TikTok US, Seller Center, Affiliate"
                  value={newProfileTags}
                  onChange={(e) => setNewProfileTags(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg bg-background border border-border focus:outline-none focus:border-primary text-foreground"
                />
              </div>

              <div className="pt-3 flex items-center justify-end gap-2 border-t border-border/60">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="h-9 px-4 rounded-lg bg-secondary text-secondary-foreground hover:bg-secondary/80 font-medium"
                >
                  Hủy Bỏ
                </button>
                <button
                  type="submit"
                  className="h-9 px-4 rounded-lg bg-primary text-primary-foreground shadow-md font-semibold hover:bg-primary/90"
                >
                  Lưu Profile
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ─── BATCH OPERATION MODAL ──────────────────────────── */}
      {batchModal && batchModal.isOpen && (
        <BatchOperationModal
          type={batchModal.type}
          profiles={batchModal.profiles}
          onClose={() => setBatchModal(null)}
          onFinished={() => {
            fetchProfiles();
            setSelectedIds([]);
          }}
        />
      )}

      {/* ─── BATCH ASSIGN PERMISSIONS MODAL ─────────────────── */}
      {isBatchAssignOpen && (
        <BatchAssignModal
          isOpen={isBatchAssignOpen}
          onClose={() => setIsBatchAssignOpen(false)}
          selectedProfileIds={selectedIds}
          sessionScope={sessionScope}
          onAssigned={() => {
            fetchProfiles();
            setSelectedIds([]);
            showToast(`Đã phân quyền thành công cho các profile đã chọn!`);
          }}
        />
      )}

      {/* ─── COLUMN VISIBILITY CONFIG MODAL ─────────────────── */}
      {isColumnModalOpen && (
        <ColumnVisibilityModal
          isOpen={isColumnModalOpen}
          onClose={() => setIsColumnModalOpen(false)}
          visibleColumnIds={visibleColumnIds}
          onChangeColumns={handleSaveColumns}
        />
      )}

      {/* ─── LIVE SESSION MONITOR MODAL ─────────────────────── */}
      {isMonitorModalOpen && (
        <LiveSessionMonitorModal
          isOpen={isMonitorModalOpen}
          onClose={() => setIsMonitorModalOpen(false)}
          onStopProfile={(id) => {
            const target = profiles.find((p) => p.id === id);
            if (target) {
              handleToggleProfile(target);
              showToast(`⏹️ Đang dừng profile ${target.name}...`);
            }
          }}
        />
      )}

      {/* ─── GLOBAL HOTKEYS HELP MODAL ──────────────────────── */}
      {isHotkeysModalOpen && (
        <HotkeysHelpModal
          isOpen={isHotkeysModalOpen}
          onClose={() => setIsHotkeysModalOpen(false)}
        />
      )}

      {/* ─── GLOBAL COMMAND PALETTE MODAL ────────────────────── */}
      {isCommandPaletteOpen && (
        <CommandPaletteModal
          isOpen={isCommandPaletteOpen}
          onClose={() => setIsCommandPaletteOpen(false)}
          profiles={profiles}
          onNavigateTab={(tab) => setActiveTab(tab as typeof activeTab)}
          onToggleProfile={handleToggleProfile}
          onArrangeGrid={async (cols, rows) => {
            const api = electronApi();
            if (api) {
              await api.invoke('worker:arrangeGrid', { cols, rows });
              showToast(`🪟 Đã chia lưới ${cols}x${rows} cửa sổ`);
            }
          }}
          onPurgeCache={handleBatchPurgeCache}
          onExportExcel={handleExportProfiles}
          onOpenSynchronizer={handleToggleSynchronizer}
          onOpenSessionMonitor={() => setIsMonitorModalOpen(true)}
        />
      )}

      {/* ─── NOTIFICATION CENTER DRAWER ─────────────────────── */}
      <NotificationCenterDrawer
        isOpen={isNotificationDrawerOpen}
        onClose={() => setIsNotificationDrawerOpen(false)}
        history={toastHistory}
        onClearHistory={() => setToastHistory([])}
        isMuted={isSoundMuted}
        onToggleMute={() => {
          const next = !isSoundMuted;
          setIsSoundMuted(next);
          soundFeedback.setMuted(next);
        }}
      />

      {/* ─── FOOTER SYSTEM STATUS BAR ───────────────────────── */}
      <FooterStatusBar
        activeCount={profiles.filter((p) => !!p.sessionLock).length}
        onOpenHotkeys={() => setIsHotkeysModalOpen(true)}
        onOpenPurgeCache={handleBatchPurgeCache}
      />
    </div>
  );
}
