import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { toast } from 'sonner';
import {
  MousePointerClick,
  Play,
  Square,
  Globe,
  Type,
  LayoutGrid,
  Minimize2,
  X,
  RefreshCw,
  Crown,
  ShieldCheck,
  Zap,
  Activity,
  Laptop,
  ArrowDown,
  ArrowUp,
  RotateCw,
  Tv,
  Sliders,
} from 'lucide-react';

interface RunningProfile {
  id: string;
  name: string;
  gologinId: string;
  status: string;
}

interface SyncStatus {
  isActive: boolean;
  masterProfileId: string | null;
  slaveProfileIds: string[];
  totalActionsMirrored: number;
}

interface SessionSnapshot {
  profileId: string;
  url: string;
  title: string;
  timestamp: string;
  base64Thumbnail?: string;
}

interface BrowserSynchronizerModalProps {
  isOpen: boolean;
  onClose: () => void;
  runningProfiles: RunningProfile[];
  onRefreshProfiles?: () => void;
}

interface ElectronApi {
  invoke: (channel: string, data?: unknown) => Promise<unknown>;
}

function electronApi(): ElectronApi | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as { electronAPI?: ElectronApi };
  return win.electronAPI ?? null;
}

export function BrowserSynchronizerModal({
  isOpen,
  onClose,
  runningProfiles,
  onRefreshProfiles,
}: BrowserSynchronizerModalProps) {
  const [activeTab, setActiveTab] = useState<'controls' | 'screen_grid'>('controls');
  const [syncStatus, setSyncStatus] = useState<SyncStatus>({
    isActive: false,
    masterProfileId: null,
    slaveProfileIds: [],
    totalActionsMirrored: 0,
  });

  const [selectedMasterId, setSelectedMasterId] = useState<string>('');
  const [selectedSlaveIds, setSelectedSlaveIds] = useState<string[]>([]);
  const [urlInput, setUrlInput] = useState<string>('');
  const [textInput, setTextInput] = useState<string>('');
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [isBroadcastingUrl, setIsBroadcastingUrl] = useState<boolean>(false);
  const [isBroadcastingText, setIsBroadcastingText] = useState<boolean>(false);
  const [snapshots, setSnapshots] = useState<SessionSnapshot[]>([]);
  const [isLoadingSnapshots, setIsLoadingSnapshots] = useState<boolean>(false);

  // Poll or fetch status
  const fetchSyncStatus = useCallback(async () => {
    const api = electronApi();
    if (!api) return;
    try {
      const res = (await api.invoke('worker:getSynchronizerStatus')) as SyncStatus;
      if (res && typeof res.isActive === 'boolean') {
        setSyncStatus(res);
        if (res.masterProfileId && !selectedMasterId) {
          setSelectedMasterId(res.masterProfileId);
        }
      }
    } catch {
      // ignore
    }
  }, [selectedMasterId]);

  // Fetch live snapshots
  const fetchLiveSnapshots = useCallback(async () => {
    const api = electronApi();
    if (!api) return;
    setIsLoadingSnapshots(true);
    try {
      const res = (await api.invoke('worker:auditSnapshots')) as SessionSnapshot[];
      if (Array.isArray(res)) {
        setSnapshots(res);
      }
    } catch {
      // ignore
    } finally {
      setIsLoadingSnapshots(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;

    void fetchSyncStatus();
    if (activeTab === 'screen_grid') {
      void fetchLiveSnapshots();
    }

    const interval = setInterval(() => {
      void fetchSyncStatus();
      if (activeTab === 'screen_grid') {
        void fetchLiveSnapshots();
      }
    }, 3000);

    return () => clearInterval(interval);
  }, [isOpen, activeTab, fetchSyncStatus, fetchLiveSnapshots]);

  // Set default master and slaves if not configured
  useEffect(() => {
    if (runningProfiles.length > 0) {
      if (!selectedMasterId) {
        setSelectedMasterId(runningProfiles[0].id);
      }
      if (selectedSlaveIds.length === 0 && runningProfiles.length > 1) {
        const defaultSlaves = runningProfiles.slice(1).map((p) => p.id);
        setSelectedSlaveIds(defaultSlaves);
      }
    }
  }, [runningProfiles, selectedMasterId, selectedSlaveIds.length]);

  // Ensure slaves do not include master
  const availableSlaves = useMemo(() => {
    return runningProfiles.filter((p) => p.id !== selectedMasterId);
  }, [runningProfiles, selectedMasterId]);

  const toggleSlave = (profileId: string) => {
    setSelectedSlaveIds((prev) =>
      prev.includes(profileId) ? prev.filter((id) => id !== profileId) : [...prev, profileId]
    );
  };

  const selectAllSlaves = () => {
    setSelectedSlaveIds(availableSlaves.map((p) => p.id));
  };

  const deselectAllSlaves = () => {
    setSelectedSlaveIds([]);
  };

  const handleStartSync = async () => {
    const api = electronApi();
    if (!api) {
      toast.error('Chức năng này chỉ khả dụng trên ứng dụng Desktop');
      return;
    }

    if (!selectedMasterId) {
      toast.error('Vui lòng chọn 1 Profile làm Trình Duyệt Chính (Master)');
      return;
    }

    setIsProcessing(true);
    try {
      const res = (await api.invoke('worker:setSynchronizerMaster', {
        masterProfileId: selectedMasterId,
        slaveProfileIds: selectedSlaveIds,
      })) as { success?: boolean; status?: SyncStatus; message?: string };

      if (res.success && res.status) {
        setSyncStatus(res.status);
        toast.success(`Đã kích hoạt đồng bộ thành công! (1 Master + ${res.status.slaveProfileIds.length} Slaves)`);
      } else {
        toast.error(res.message || 'Không thể bật đồng bộ');
      }
    } catch (err: unknown) {
      toast.error('Lỗi khi bật đồng bộ', {
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleStopSync = async () => {
    const api = electronApi();
    if (!api) return;

    setIsProcessing(true);
    try {
      const res = (await api.invoke('worker:stopSynchronizer')) as {
        success?: boolean;
        status?: SyncStatus;
      };
      if (res.success && res.status) {
        setSyncStatus(res.status);
        toast.success('Đã tạm dừng đồng bộ thao tác');
      }
    } catch (err: unknown) {
      toast.error('Lỗi khi dừng đồng bộ', {
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleBroadcastUrl = async () => {
    if (!urlInput.trim()) {
      toast.error('Vui lòng nhập đường dẫn URL');
      return;
    }

    const api = electronApi();
    if (!api) return;

    setIsBroadcastingUrl(true);
    try {
      const res = (await api.invoke('worker:synchronizerNavigateUrl', {
        url: urlInput.trim(),
      })) as { success?: boolean; navigatedCount?: number };

      if (res.success) {
        toast.success(`Đã phát lệnh điều hướng tới ${res.navigatedCount || 0} trình duyệt`);
        setUrlInput('');
      } else {
        toast.error('Điều hướng đồng loạt thất bại');
      }
    } catch (err: unknown) {
      toast.error('Lỗi khi phát tán URL', {
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setIsBroadcastingUrl(false);
    }
  };

  const handleBroadcastText = async () => {
    if (!textInput.trim()) {
      toast.error('Vui lòng nhập nội dung cần gõ');
      return;
    }

    const api = electronApi();
    if (!api) return;

    setIsBroadcastingText(true);
    try {
      const res = (await api.invoke('worker:synchronizerBroadcastText', {
        text: textInput,
      })) as { success?: boolean; insertedCount?: number };

      if (res.success) {
        toast.success(`Đã gõ văn bản đồng loạt vào ${res.insertedCount || 0} trình duyệt`);
        setTextInput('');
      } else {
        toast.error('Gõ chữ đồng loạt thất bại');
      }
    } catch (err: unknown) {
      toast.error('Lỗi khi phát tán văn bản', {
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setIsBroadcastingText(false);
    }
  };

  const handleBroadcastScroll = async (deltaY: number) => {
    const api = electronApi();
    if (!api) return;
    try {
      await api.invoke('worker:synchronizerBroadcastScroll', { deltaY });
      toast.success(deltaY > 0 ? 'Đã cuộn xuống toàn bộ cửa sổ' : 'Đã cuộn lên toàn bộ cửa sổ');
    } catch {
      toast.error('Lỗi khi phát tán lệnh cuộn trang');
    }
  };

  const handleReloadAll = async () => {
    const api = electronApi();
    if (!api) return;
    try {
      await api.invoke('worker:synchronizerReloadAll');
      toast.success('Đã gửi lệnh F5 tải lại toàn bộ trình duyệt');
    } catch {
      toast.error('Lỗi khi tải lại trình duyệt');
    }
  };

  const handleApplyGridLayout = async (mode: '2x2' | '2x3' | '3x3' | '4x4' | 'auto') => {
    const api = electronApi();
    if (!api) return;
    try {
      await api.invoke('worker:arrangeGrid', { mode });
      toast.success(`Đã sắp xếp cửa sổ theo lưới ${mode.toUpperCase()}`);
    } catch {
      toast.error('Không thể sắp xếp lưới cửa sổ');
    }
  };

  const handleMinimizeAll = async () => {
    const api = electronApi();
    if (!api) return;
    try {
      await api.invoke('worker:minimizeAll');
      toast.success('Đã thu nhỏ toàn bộ cửa sổ');
    } catch {
      toast.error('Không thể thu nhỏ cửa sổ');
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md animate-in fade-in duration-200">
      <div className="w-full max-w-5xl max-h-[92vh] flex flex-col rounded-2xl border border-border/80 bg-card shadow-2xl text-foreground overflow-hidden">
        {/* Header */}
        <div className="h-16 px-6 border-b border-border/80 flex items-center justify-between shrink-0 bg-card/60">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-gradient-to-tr from-cyan-500/20 via-blue-500/20 to-indigo-500/20 text-cyan-400 border border-cyan-500/30 shadow-inner">
              <MousePointerClick className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-bold text-sm text-foreground">Bảng Điều Khiển Đồng Bộ Chuột & Bàn Phím</h2>
                {syncStatus.isActive ? (
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 flex items-center gap-1.5 animate-pulse">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                    ĐANG ĐỒNG BỘ (LIVE)
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-muted text-muted-foreground border border-border">
                    TẠM DỪNG (IDLE)
                  </span>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                Điều khiển 1 Master Browser và phát tán theo thời gian thực với cơ chế Human Jitter (5-25ms delay & ±2px)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {onRefreshProfiles && (
              <button
                onClick={onRefreshProfiles}
                title="Làm mới danh sách profile đang chạy"
                className="p-2 rounded-xl bg-background border border-border hover:bg-accent text-muted-foreground hover:text-foreground transition"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            )}
            <button
              onClick={onClose}
              className="p-2 rounded-xl bg-background border border-border hover:bg-accent text-muted-foreground hover:text-foreground transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Tab Navigation */}
        <div className="border-b border-border/80 px-6 flex items-center justify-between bg-card/30 shrink-0">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setActiveTab('controls')}
              className={`px-4 py-2.5 text-xs font-semibold border-b-2 flex items-center gap-2 transition ${
                activeTab === 'controls'
                  ? 'border-cyan-400 text-cyan-400'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Cấu Hình & Thao Tác Nhanh</span>
            </button>

            <button
              onClick={() => {
                setActiveTab('screen_grid');
                void fetchLiveSnapshots();
              }}
              className={`px-4 py-2.5 text-xs font-semibold border-b-2 flex items-center gap-2 transition ${
                activeTab === 'screen_grid'
                  ? 'border-cyan-400 text-cyan-400'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              <Tv className="w-3.5 h-3.5" />
              <span>Màn Hình Giám Sát Trực Tiếp ({runningProfiles.length})</span>
            </button>
          </div>

          {activeTab === 'screen_grid' && (
            <button
              onClick={() => void fetchLiveSnapshots()}
              disabled={isLoadingSnapshots}
              className="h-7 px-2.5 rounded-lg border border-border bg-card hover:bg-accent text-[11px] font-semibold text-muted-foreground hover:text-foreground flex items-center gap-1.5 transition"
            >
              <RefreshCw className={`w-3 h-3 ${isLoadingSnapshots ? 'animate-spin' : ''}`} />
              <span>Chụp Lại Màn Hình</span>
            </button>
          )}
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {activeTab === 'controls' && (
            <>
              {/* Top Status & Metrics Grid */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="p-4 rounded-2xl bg-card border border-border shadow-sm flex items-center justify-between">
                  <div>
                    <p className="text-[11px] font-medium text-muted-foreground">Profile Đang Chạy</p>
                    <p className="text-2xl font-bold mt-1 text-foreground font-mono">{runningProfiles.length}</p>
                  </div>
                  <div className="w-10 h-10 rounded-xl bg-blue-500/10 text-blue-400 flex items-center justify-center">
                    <Laptop className="w-5 h-5" />
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-card border border-border shadow-sm flex items-center justify-between">
                  <div>
                    <p className="text-[11px] font-medium text-muted-foreground">Slaves Đang Gắn Kết</p>
                    <p className="text-2xl font-bold mt-1 text-cyan-400 font-mono">
                      {syncStatus.isActive ? syncStatus.slaveProfileIds.length : selectedSlaveIds.length}
                    </p>
                  </div>
                  <div className="w-10 h-10 rounded-xl bg-cyan-500/10 text-cyan-400 flex items-center justify-center">
                    <Activity className="w-5 h-5" />
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-card border border-border shadow-sm flex items-center justify-between">
                  <div>
                    <p className="text-[11px] font-medium text-muted-foreground">Thao Tác Đã Sao Chép</p>
                    <p className="text-2xl font-bold mt-1 text-emerald-400 font-mono">
                      {syncStatus.totalActionsMirrored.toLocaleString()}
                    </p>
                  </div>
                  <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-400 flex items-center justify-center">
                    <Zap className="w-5 h-5" />
                  </div>
                </div>
              </div>

              {/* Master & Slaves Configuration Section */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {/* 1. MASTER PROFILE SELECTOR */}
                <div className="p-4 rounded-2xl border border-border/80 bg-background/50 space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                      <Crown className="w-4 h-4 text-amber-400" />
                      <span>1. Chọn Trình Duyệt Chính (Master Profile)</span>
                    </label>
                    <span className="text-[10px] text-muted-foreground">Nhận thao tác bàn phím/chuột</span>
                  </div>

                  {runningProfiles.length === 0 ? (
                    <div className="p-4 rounded-xl border border-dashed border-border text-center text-xs text-muted-foreground">
                      Chưa có profile nào đang chạy. Vui lòng mở ít nhất 2 profile trước.
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-48 overflow-y-auto">
                      {runningProfiles.map((p) => {
                        const isMaster = selectedMasterId === p.id;
                        return (
                          <div
                            key={p.id}
                            onClick={() => setSelectedMasterId(p.id)}
                            className={`p-3 rounded-xl border flex items-center justify-between cursor-pointer transition text-xs ${
                              isMaster
                                ? 'border-amber-400 bg-amber-500/10 text-foreground font-semibold shadow-sm'
                                : 'border-border bg-card hover:bg-accent text-muted-foreground'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <Crown className={`w-4 h-4 shrink-0 ${isMaster ? 'text-amber-400 fill-amber-400/30' : 'text-muted-foreground'}`} />
                              <div className="truncate">
                                <span className="text-foreground font-semibold">{p.name}</span>
                                <span className="text-[10px] font-mono text-muted-foreground ml-2">{p.gologinId}</span>
                              </div>
                            </div>

                            {isMaster && (
                              <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-amber-500 text-black">
                                MASTER
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* 2. SLAVES PROFILE SELECTOR */}
                <div className="p-4 rounded-2xl border border-border/80 bg-background/50 space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                      <Activity className="w-4 h-4 text-cyan-400" />
                      <span>2. Chọn Trình Duyệt Phụ (Slave Profiles)</span>
                    </label>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={selectAllSlaves}
                        className="text-[10px] text-cyan-400 hover:underline font-semibold"
                      >
                        Chọn Hết
                      </button>
                      <span className="text-muted-foreground">•</span>
                      <button
                        type="button"
                        onClick={deselectAllSlaves}
                        className="text-[10px] text-muted-foreground hover:underline"
                      >
                        Bỏ Chọn
                      </button>
                    </div>
                  </div>

                  {availableSlaves.length === 0 ? (
                    <div className="p-4 rounded-xl border border-dashed border-border text-center text-xs text-muted-foreground">
                      Cần mở thêm profile khác để làm Slave.
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-48 overflow-y-auto">
                      {availableSlaves.map((p) => {
                        const isSelected = selectedSlaveIds.includes(p.id);
                        return (
                          <div
                            key={p.id}
                            onClick={() => toggleSlave(p.id)}
                            className={`p-3 rounded-xl border flex items-center justify-between cursor-pointer transition text-xs ${
                              isSelected
                                ? 'border-cyan-400 bg-cyan-500/10 text-foreground font-semibold'
                                : 'border-border bg-card hover:bg-accent text-muted-foreground'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => toggleSlave(p.id)}
                                className="rounded border-border text-cyan-500 focus:ring-0 cursor-pointer"
                              />
                              <div className="truncate">
                                <span className="text-foreground">{p.name}</span>
                                <span className="text-[10px] font-mono text-muted-foreground ml-2">{p.gologinId}</span>
                              </div>
                            </div>

                            <span className="text-[10px] text-muted-foreground">
                              {isSelected ? 'Đang theo dõi' : 'Bỏ qua'}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Quick Broadcast & Window Arrange Toolbar */}
              <div className="p-4 rounded-2xl border border-border/80 bg-background/50 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-2">
                    <Zap className="w-3.5 h-3.5 text-primary" />
                    <span>Thao Tác Nhanh Đồng Loạt (Quick Broadcast & Macros)</span>
                  </h3>

                  {/* Macro Shortcut Buttons */}
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleBroadcastScroll(600)}
                      className="h-7 px-2.5 rounded-lg border border-border bg-card hover:bg-accent text-[11px] font-semibold text-foreground flex items-center gap-1 transition"
                      title="Cuộn xuống 600px trên tất cả các cửa sổ"
                    >
                      <ArrowDown className="w-3 h-3 text-amber-400" />
                      <span>Cuộn Xuống</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleBroadcastScroll(-600)}
                      className="h-7 px-2.5 rounded-lg border border-border bg-card hover:bg-accent text-[11px] font-semibold text-foreground flex items-center gap-1 transition"
                      title="Cuộn lên 600px trên tất cả các cửa sổ"
                    >
                      <ArrowUp className="w-3 h-3 text-blue-400" />
                      <span>Cuộn Lên</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleReloadAll}
                      className="h-7 px-2.5 rounded-lg border border-border bg-card hover:bg-accent text-[11px] font-semibold text-foreground flex items-center gap-1 transition"
                      title="F5 Tải lại tất cả cửa sổ"
                    >
                      <RotateCw className="w-3 h-3 text-emerald-400" />
                      <span>F5 Tải Lại</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Navigate URL */}
                  <div className="space-y-2">
                    <label className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                      <Globe className="w-3.5 h-3.5 text-blue-400" />
                      <span>Mở Đường Dẫn URL Đồng Loạt:</span>
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={urlInput}
                        onChange={(e) => setUrlInput(e.target.value)}
                        placeholder="https://www.tiktok.com/foryou hoặc tiktok link..."
                        className="flex-1 h-9 px-3 rounded-xl bg-card border border-border text-xs focus:outline-none focus:ring-1 focus:ring-blue-400 font-mono"
                      />
                      <button
                        type="button"
                        disabled={isBroadcastingUrl || !urlInput.trim()}
                        onClick={handleBroadcastUrl}
                        className="h-9 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 transition shrink-0"
                      >
                        <Globe className="w-3.5 h-3.5" />
                        <span>{isBroadcastingUrl ? 'Đang Mở...' : 'Mở Tất Cả'}</span>
                      </button>
                    </div>
                  </div>

                  {/* Broadcast Text */}
                  <div className="space-y-2">
                    <label className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                      <Type className="w-3.5 h-3.5 text-purple-400" />
                      <span>Gõ Chữ / Từ Khóa Vào Ô Đang Focus:</span>
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={textInput}
                        onChange={(e) => setTextInput(e.target.value)}
                        placeholder="Nhập hashtag, từ khóa tìm kiếm hoặc bình luận..."
                        className="flex-1 h-9 px-3 rounded-xl bg-card border border-border text-xs focus:outline-none focus:ring-1 focus:ring-purple-400"
                      />
                      <button
                        type="button"
                        disabled={isBroadcastingText || !textInput.trim()}
                        onClick={handleBroadcastText}
                        className="h-9 px-4 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 transition shrink-0"
                      >
                        <Type className="w-3.5 h-3.5" />
                        <span>{isBroadcastingText ? 'Đang Gõ...' : 'Gõ Tất Cả'}</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Window Grid Arranger */}
                <div className="pt-2 border-t border-border/60 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                    <LayoutGrid className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Sắp Xếp Lưới Cửa Sổ:</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {(['auto', '2x2', '2x3', '3x3', '4x4'] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => void handleApplyGridLayout(mode)}
                        className="h-7 px-2.5 rounded-lg border border-border bg-card hover:bg-accent text-[11px] font-semibold text-foreground transition"
                      >
                        Lưới {mode.toUpperCase()}
                      </button>
                    ))}

                    <button
                      type="button"
                      onClick={handleMinimizeAll}
                      className="h-7 px-2.5 rounded-lg border border-border bg-card hover:bg-accent text-[11px] font-semibold text-muted-foreground hover:text-foreground flex items-center gap-1 transition"
                    >
                      <Minimize2 className="w-3 h-3" />
                      <span>Thu Nhỏ Hết</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Anti-Detect Stealth Banner */}
              <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-xs flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>
                    <strong>Cơ chế Anti-Detect Stealth:</strong> Mỗi lệnh click và cuộn trang đều được thêm sai số ngẫu nhiên ±2px và độ trễ ngẫu nhiên 5-25ms cho từng Slave độc lập.
                  </span>
                </div>
              </div>
            </>
          )}

          {/* TAB 2: LIVE SCREEN GRID */}
          {activeTab === 'screen_grid' && (
            <div className="space-y-4">
              {snapshots.length === 0 ? (
                <div className="p-12 rounded-2xl border border-dashed border-border/80 text-center space-y-2 bg-background/50">
                  <Tv className="w-8 h-8 text-muted-foreground mx-auto" />
                  <p className="font-bold text-sm text-foreground">Chưa có ảnh chụp trực tiếp từ các cửa sổ</p>
                  <p className="text-xs text-muted-foreground">
                    Nhấn "Chụp Lại Màn Hình" để làm mới luồng video GPU Compositor từ tất cả các profile.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {snapshots.map((snap) => {
                    const isMaster = selectedMasterId === snap.profileId;
                    const matchedProfile = runningProfiles.find((p) => p.id === snap.profileId);
                    return (
                      <div
                        key={snap.profileId}
                        className={`rounded-2xl border overflow-hidden bg-background/80 flex flex-col shadow-sm transition ${
                          isMaster ? 'border-amber-500 ring-2 ring-amber-500/20' : 'border-border'
                        }`}
                      >
                        {/* Thumbnail Header */}
                        <div className="p-2.5 px-3 border-b border-border flex items-center justify-between bg-card/60">
                          <div className="flex items-center gap-2 min-w-0">
                            {isMaster && <Crown className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                            <span className="font-bold text-xs truncate text-foreground">
                              {matchedProfile?.name || snap.profileId}
                            </span>
                          </div>
                          <span className="text-[10px] font-mono text-muted-foreground">
                            {snap.timestamp ? new Date(snap.timestamp).toLocaleTimeString() : ''}
                          </span>
                        </div>

                        {/* Thumbnail Image */}
                        <div className="aspect-video bg-black/40 flex items-center justify-center overflow-hidden relative">
                          {snap.base64Thumbnail ? (
                            <img
                              src={`data:image/jpeg;base64,${snap.base64Thumbnail}`}
                              alt={snap.title}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="text-xs text-muted-foreground flex items-center gap-1.5">
                              <Laptop className="w-4 h-4" />
                              <span>Đang tải hình ảnh...</span>
                            </div>
                          )}
                        </div>

                        {/* Thumbnail Footer */}
                        <div className="p-2.5 px-3 text-[11px] text-muted-foreground truncate border-t border-border/50">
                          <span className="font-semibold text-foreground mr-1.5">{snap.title || 'Untitled'}</span>
                          <span className="font-mono text-[10px] opacity-70">({snap.url || 'about:blank'})</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="h-16 px-6 border-t border-border/80 flex items-center justify-between shrink-0 bg-card/60">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 rounded-xl bg-card border border-border hover:bg-accent text-xs font-semibold text-foreground transition"
          >
            Đóng
          </button>

          <div className="flex items-center gap-3">
            {syncStatus.isActive ? (
              <button
                type="button"
                disabled={isProcessing}
                onClick={handleStopSync}
                className="h-9 px-5 rounded-xl bg-destructive text-destructive-foreground font-bold text-xs hover:bg-destructive/90 transition shadow-sm flex items-center gap-2"
              >
                <Square className="w-3.5 h-3.5" />
                <span>{isProcessing ? 'Đang Dừng...' : 'Tắt Đồng Bộ (Stop Sync)'}</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={isProcessing || runningProfiles.length === 0}
                onClick={handleStartSync}
                className="h-9 px-5 rounded-xl bg-primary text-primary-foreground font-bold text-xs hover:bg-primary/90 transition shadow-sm flex items-center gap-2"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>{isProcessing ? 'Đang Kích Hoạt...' : 'Kích Hoạt Đồng Bộ (Start Sync)'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
