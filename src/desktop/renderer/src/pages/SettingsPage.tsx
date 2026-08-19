import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  HardDrive,
  RefreshCw,
  Server,
  Settings,
  Shield,
  Trash2,
  Sparkles,
} from 'lucide-react';
import axios from 'axios';
import { toast } from 'sonner';
import { AutoUpdateModal } from '../components/AutoUpdateModal';
import { type CheckUpdateResult } from '../../../../shared/types/updater.types';

const API_BASE = import.meta.env.VITE_API_GATEWAY_URL || 'http://localhost:4000/api/v1';

type GatewayStatus = 'checking' | 'online' | 'offline';
type OrbitaStatus = 'checking' | 'installed' | 'missing' | 'unavailable';

interface ElectronApi {
  invoke: (channel: string, data?: unknown) => Promise<unknown>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function electronApi(): ElectronApi | null {
  return (window as unknown as { electronAPI?: ElectronApi }).electronAPI ?? null;
}

export function SettingsPage() {
  const [gatewayStatus, setGatewayStatus] = useState<GatewayStatus>('checking');
  const [gatewayError, setGatewayError] = useState<string | null>(null);
  const [orbitaStatus, setOrbitaStatus] = useState<OrbitaStatus>('checking');
  const [appVersion, setAppVersion] = useState<string | null>(null);
  const [isCleaningCache, setIsCleaningCache] = useState(false);
  const [cacheCleanResult, setCacheCleanResult] = useState<string | null>(null);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<CheckUpdateResult | null>(null);
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);

  const checkGateway = useCallback(async () => {
    setGatewayStatus('checking');
    try {
      const response = await axios.get(`${API_BASE}/health/ready`);
      if (!isRecord(response.data) || response.data.status !== 'ready') {
        throw new Error('Gateway readiness response is invalid');
      }
      setGatewayStatus('online');
      setGatewayError(null);
    } catch (error: unknown) {
      setGatewayStatus('offline');
      setGatewayError(error instanceof Error ? error.message : 'Gateway unavailable');
    }
  }, []);

  const handleCleanCache = async () => {
    const api = electronApi();
    if (!api) return;

    setIsCleaningCache(true);
    setCacheCleanResult(null);
    try {
      const result = await api.invoke('profile:purgeAllCache', { gologinProfileIds: [] });
      if (isRecord(result) && result.success) {
        setCacheCleanResult(`Đã giải phóng thành công ${result.formattedFreed || 'bộ nhớ đệm'}`);
      } else {
        setCacheCleanResult('Không có bộ nhớ đệm rác nào cần dọn');
      }
    } catch (error: unknown) {
      setCacheCleanResult(error instanceof Error ? error.message : 'Dọn dẹp cache thất bại');
    } finally {
      setIsCleaningCache(false);
    }
  };

  useEffect(() => {
    void checkGateway();
    const api = electronApi();
    if (!api) {
      setOrbitaStatus('unavailable');
      return;
    }

    void api.invoke('orbita:checkStatus').then((result) => {
      if (isRecord(result) && typeof result.isInstalled === 'boolean') {
        setOrbitaStatus(result.isInstalled ? 'installed' : 'missing');
      } else {
        setOrbitaStatus('unavailable');
      }
    }).catch(() => setOrbitaStatus('unavailable'));

    void api.invoke('app:version').then((version) => {
      setAppVersion(typeof version === 'string' && version.length > 0 ? version : null);
    }).catch(() => setAppVersion(null));
  }, [checkGateway]);

  const handleCheckForUpdates = async () => {
    const api = electronApi();
    if (!api) {
      toast.info('Tính năng cập nhật tự động chỉ hoạt động trên ứng dụng Electron Desktop');
      return;
    }

    setIsCheckingUpdate(true);
    try {
      const res = (await api.invoke('updater:checkForUpdates')) as CheckUpdateResult | null;
      if (res && res.hasUpdate) {
        setUpdateInfo(res);
        setUpdateModalOpen(true);
        toast.success(`Đã phát hiện bản cập nhật mới v${res.latestVersion}!`);
      } else {
        toast.success('Ứng dụng đang ở phiên bản mới nhất!');
      }
    } catch {
      toast.error('Không thể kiểm tra bản cập nhật');
    } finally {
      setIsCheckingUpdate(false);
    }
  };

  return (
    <div className="p-8 max-w-4xl space-y-6 text-xs text-foreground overflow-y-auto">
      <div className="flex items-center gap-3">
        <div className="p-2 rounded-lg bg-primary/10 text-primary border border-primary/20">
          <Settings className="w-5 h-5" />
        </div>
        <div>
          <h2 className="font-bold text-base">Cấu Hình Hệ Thống</h2>
          <p className="text-xs text-muted-foreground">Trạng thái kết nối Gateway, Trình duyệt Orbita và Quản trị dung lượng</p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="p-5 rounded-lg bg-card border border-border space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 font-bold text-sm">
              <Server className="w-4 h-4 text-blue-400" /> Gateway Server
            </div>
            <button
              onClick={() => void checkGateway()}
              disabled={gatewayStatus === 'checking'}
              title="Kiểm tra kết nối Gateway"
              className="p-1.5 rounded-md hover:bg-accent disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${gatewayStatus === 'checking' ? 'animate-spin' : ''}`} />
            </button>
          </div>
          <input
            type="text"
            disabled
            value={API_BASE}
            className="w-full h-8 px-3 rounded-lg bg-background border border-border text-foreground font-mono text-[11px]"
          />
          <div className={`flex items-center gap-2 text-[11px] ${gatewayStatus === 'online' ? 'text-emerald-400' : gatewayStatus === 'offline' ? 'text-destructive' : 'text-muted-foreground'}`}>
            {gatewayStatus === 'online' ? <CheckCircle2 className="w-3.5 h-3.5" /> : gatewayStatus === 'offline' ? <AlertCircle className="w-3.5 h-3.5" /> : <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
            <span>{gatewayStatus === 'online' ? 'Sẵn sàng kết nối' : gatewayStatus === 'offline' ? gatewayError || 'Không thể kết nối' : 'Đang kiểm tra...'}</span>
          </div>
        </div>

        <div className="p-5 rounded-lg bg-card border border-border space-y-4">
          <div className="flex items-center gap-2 font-bold text-sm">
            <Download className="w-4 h-4 text-purple-400" /> Trình Duyệt Orbita
          </div>
          <div className="flex items-center gap-2 text-[11px]">
            {orbitaStatus === 'installed' ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> : orbitaStatus === 'checking' ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <AlertCircle className="w-3.5 h-3.5 text-amber-400" />}
            <span>
              {orbitaStatus === 'installed' ? 'Đã cài đặt sẵn sàng' : orbitaStatus === 'missing' ? 'Chưa cài đặt' : orbitaStatus === 'checking' ? 'Đang kiểm tra...' : 'Không khả dụng ngoài Electron'}
            </span>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Direct Orbita Launcher tự động sử dụng binary cục bộ không cần tải thông số từ cloud.
          </p>
        </div>

        <div className="p-5 rounded-lg bg-card border border-border space-y-4 md:col-span-2">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 font-bold text-sm">
                <HardDrive className="w-4 h-4 text-amber-400" /> Dọn Dẹp Bộ Nhớ Đệm (Disk Cache)
              </div>
              <p className="text-muted-foreground text-[11px] mt-1">
                Tự động xóa sạch thư mục Cache/Code Cache của các profile không hoạt động, giữ nguyên Cookies và LocalStorage.
              </p>
            </div>
            <button
              onClick={handleCleanCache}
              disabled={isCleaningCache}
              title="Dọn dẹp rác bộ nhớ đệm"
              className="h-8 px-4 rounded-lg bg-destructive/10 text-destructive border border-destructive/20 font-semibold flex items-center gap-1.5 hover:bg-destructive/20 disabled:opacity-50 transition-colors"
            >
              <Trash2 className={`w-3.5 h-3.5 ${isCleaningCache ? 'animate-spin' : ''}`} />
              <span>{isCleaningCache ? 'Đang dọn dẹp...' : 'Dọn Rác Toàn Cục'}</span>
            </button>
          </div>
          {cacheCleanResult && (
            <div className="p-2.5 rounded-lg bg-card border border-border flex items-center gap-2 text-[11px] text-emerald-400">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>{cacheCleanResult}</span>
            </div>
          )}
        </div>

        {/* Application Version & Auto-Updater Section */}
        <div className="p-5 rounded-lg bg-card border border-border space-y-4 md:col-span-2">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 font-bold text-sm">
                <Shield className="w-4 h-4 text-emerald-400" /> Thông Tin & Cập Nhật Ứng Dụng
              </div>
              <p className="text-muted-foreground text-[11px] mt-1">
                Phiên bản hiện tại: <strong className="text-foreground font-mono">{appVersion || 'v1.0.0'}</strong> (GologinManager Enterprise Client)
              </p>
            </div>

            <button
              onClick={handleCheckForUpdates}
              disabled={isCheckingUpdate}
              className="h-8 px-4 rounded-lg bg-primary/10 text-primary border border-primary/20 hover:bg-primary/20 font-semibold flex items-center gap-1.5 transition disabled:opacity-50"
            >
              <Sparkles className={`w-3.5 h-3.5 ${isCheckingUpdate ? 'animate-spin' : ''}`} />
              <span>{isCheckingUpdate ? 'Đang Kiểm Tra...' : 'Kiểm Tra Cập Nhật'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Auto-Update Modal */}
      {updateModalOpen && (
        <AutoUpdateModal
          isOpen={updateModalOpen}
          onClose={() => setUpdateModalOpen(false)}
          initialUpdateInfo={updateInfo}
        />
      )}
    </div>
  );
}
