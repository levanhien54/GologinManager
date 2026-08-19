import React, { useState, useEffect } from 'react';
import { toast } from 'sonner';
import {
  Download,
  Sparkles,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  X,
  ArrowRight,
  ShieldCheck,
  RotateCw,
} from 'lucide-react';
import {
  type CheckUpdateResult,
  type UpdateDownloadProgress,
  type UpdaterState,
  type UpdaterStatus,
} from '../../../../shared/types/updater.types';

interface AutoUpdateModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialUpdateInfo?: CheckUpdateResult | null;
  onUpdateCompleted?: () => void;
}

interface ElectronApi {
  invoke: (channel: string, data?: unknown) => Promise<unknown>;
  onUpdaterStatusChanged?: (listener: (state: unknown) => void) => () => void;
  onUpdaterDownloadProgress?: (listener: (progress: unknown) => void) => () => void;
}

function electronApi(): ElectronApi | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as { electronAPI?: ElectronApi };
  return win.electronAPI ?? null;
}

export function AutoUpdateModal({
  isOpen,
  onClose,
  initialUpdateInfo,
}: AutoUpdateModalProps) {
  const [updateInfo, setUpdateInfo] = useState<CheckUpdateResult | null>(initialUpdateInfo || null);
  const [status, setStatus] = useState<UpdaterStatus>(initialUpdateInfo?.hasUpdate ? 'AVAILABLE' : 'IDLE');
  const [progress, setProgress] = useState<UpdateDownloadProgress | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isStartingDownload, setIsStartingDownload] = useState<boolean>(false);

  // Sync initial props
  useEffect(() => {
    if (initialUpdateInfo) {
      setUpdateInfo(initialUpdateInfo);
      if (initialUpdateInfo.hasUpdate && status === 'IDLE') {
        setStatus('AVAILABLE');
      }
    }
  }, [initialUpdateInfo, status]);

  // Subscribe to IPC update events
  useEffect(() => {
    const api = electronApi();
    if (!api) return;

    // Fetch initial status
    void api.invoke('updater:getStatus').then((raw) => {
      const state = raw as UpdaterState | undefined;
      if (state) {
        setStatus(state.status);
        if (state.updateInfo) setUpdateInfo(state.updateInfo);
        if (state.downloadProgress) setProgress(state.downloadProgress);
        if (state.errorMessage) setErrorMessage(state.errorMessage);
      }
    });

    const unsubStatus = api.onUpdaterStatusChanged?.((raw) => {
      const state = raw as UpdaterState;
      if (state) {
        setStatus(state.status);
        if (state.updateInfo) setUpdateInfo(state.updateInfo);
        if (state.downloadProgress) setProgress(state.downloadProgress);
        if (state.errorMessage) setErrorMessage(state.errorMessage);
      }
    });

    const unsubProgress = api.onUpdaterDownloadProgress?.((raw) => {
      const p = raw as UpdateDownloadProgress;
      if (p) {
        setProgress(p);
        setStatus('DOWNLOADING');
      }
    });

    return () => {
      unsubStatus?.();
      unsubProgress?.();
    };
  }, []);

  const handleStartDownload = async () => {
    const api = electronApi();
    if (!api) {
      toast.error('Chức năng này chỉ khả dụng trên ứng dụng Desktop');
      return;
    }

    setIsStartingDownload(true);
    setErrorMessage(null);
    try {
      const res = (await api.invoke('updater:startDownload')) as {
        success?: boolean;
        filePath?: string;
        error?: string;
      };
      if (!res.success) {
        setErrorMessage(res.error || 'Tải bản cập nhật thất bại');
        setStatus('ERROR');
        toast.error('Lỗi khi tải bản cập nhật', { description: res.error });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorMessage(msg);
      setStatus('ERROR');
      toast.error('Lỗi khi tải bản cập nhật', { description: msg });
    } finally {
      setIsStartingDownload(false);
    }
  };

  const handleInstallAndRestart = async () => {
    const api = electronApi();
    if (!api) return;

    try {
      toast.info('Đang khởi chạy gói cài đặt và khởi động lại ứng dụng...');
      await api.invoke('updater:installAndRestart');
    } catch (err: unknown) {
      toast.error('Không thể khởi chạy bộ cài', {
        description: err instanceof Error ? err.message : String(err),
      });
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md animate-in fade-in duration-200">
      <div className="w-full max-w-xl rounded-2xl border border-border/80 bg-card shadow-2xl text-foreground overflow-hidden flex flex-col">
        {/* Modal Header */}
        <div className="h-16 px-6 border-b border-border/80 flex items-center justify-between shrink-0 bg-card/60">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-gradient-to-tr from-cyan-500/20 via-blue-500/20 to-indigo-500/20 text-cyan-400 border border-cyan-500/30 shadow-inner">
              <Download className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-bold text-sm text-foreground">Bộ Cập Nhật Ứng Dụng Tự Động</h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500/10 text-cyan-400 border border-cyan-500/30">
                  AUTO-UPDATER
                </span>
              </div>
              <p className="text-xs text-muted-foreground">
                Tự động nhận diện và cập nhật phiên bản mới từ Gateway Server
              </p>
            </div>
          </div>

          {!updateInfo?.mandatory && (
            <button
              onClick={onClose}
              disabled={status === 'DOWNLOADING'}
              className="p-2 rounded-xl bg-background border border-border hover:bg-accent text-muted-foreground hover:text-foreground transition disabled:opacity-50"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Modal Body */}
        <div className="p-6 space-y-5 overflow-y-auto max-h-[75vh]">
          {/* Version Comparison Card */}
          <div className="p-4 rounded-2xl border border-border/80 bg-background/50 flex items-center justify-between">
            <div className="space-y-1">
              <span className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground block">
                Phiên Bản Hiện Tại
              </span>
              <span className="text-sm font-bold font-mono text-muted-foreground">
                v{updateInfo?.currentVersion || '1.0.0'}
              </span>
            </div>

            <div className="p-2 rounded-full bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
              <ArrowRight className="w-4 h-4" />
            </div>

            <div className="space-y-1 text-right">
              <span className="text-[10px] uppercase tracking-wider font-semibold text-cyan-400 block flex items-center justify-end gap-1">
                <Sparkles className="w-3 h-3 text-cyan-400" />
                Phiên Bản Mới Nhất
              </span>
              <span className="text-sm font-bold font-mono text-emerald-400">
                v{updateInfo?.latestVersion || '1.1.0'}
              </span>
            </div>
          </div>

          {/* Mandatory Warning if Applicable */}
          {updateInfo?.mandatory && (
            <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-400 text-xs flex items-center gap-2.5 font-medium">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                Đây là bản cập nhật <strong>BẮT BUỘC</strong> để tương thích với Gateway Server mới. Vui lòng cập nhật để tiếp tục làm việc.
              </span>
            </div>
          )}

          {/* Release Notes Changelog */}
          <div className="space-y-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-foreground flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-primary" />
              <span>Nội Dung Nâng Cấp (Changelog Highlights):</span>
            </h4>

            <div className="p-3.5 rounded-xl border border-border/80 bg-background/50 space-y-2 text-xs text-muted-foreground max-h-40 overflow-y-auto">
              {updateInfo?.releaseNotes && updateInfo.releaseNotes.length > 0 ? (
                <ul className="space-y-1.5 list-disc list-inside">
                  {updateInfo.releaseNotes.map((note, index) => (
                    <li key={index} className="text-foreground leading-relaxed">
                      {note}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>Nâng cấp hiệu năng và sửa lỗi bảo mật hệ thống.</p>
              )}
            </div>
          </div>

          {/* Download Progress Status */}
          {status === 'DOWNLOADING' && (
            <div className="p-4 rounded-2xl border border-cyan-500/30 bg-cyan-500/5 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-cyan-400 flex items-center gap-1.5">
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>Đang tải gói cập nhật...</span>
                </span>
                <span className="font-mono font-bold text-foreground">
                  {progress ? `${progress.percent}%` : '0%'}
                </span>
              </div>

              {/* Progress Bar */}
              <div className="w-full h-2.5 rounded-full bg-background border border-border overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-cyan-500 to-blue-500 transition-all duration-300 rounded-full"
                  style={{ width: `${progress?.percent || 0}%` }}
                />
              </div>

              <div className="flex items-center justify-between text-[11px] text-muted-foreground font-mono">
                <span>
                  {progress
                    ? `${(progress.bytesDownloaded / (1024 * 1024)).toFixed(1)} MB / ${(progress.totalBytes / (1024 * 1024)).toFixed(1)} MB`
                    : 'Đang kết nối...'}
                </span>
                <span className="text-cyan-400 font-semibold">{progress?.formattedSpeed || '0 KB/s'}</span>
              </div>
            </div>
          )}

          {/* Downloaded Ready State */}
          {status === 'DOWNLOADED' && (
            <div className="p-4 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 text-xs flex items-center gap-3">
              <CheckCircle2 className="w-5 h-5 shrink-0" />
              <div>
                <strong className="block text-foreground">Đã tải xong bản cài đặt!</strong>
                <span>Nhấn nút bên dưới để khởi chạy bộ cài và tự động hoàn tất cập nhật.</span>
              </div>
            </div>
          )}

          {/* Error State */}
          {status === 'ERROR' && (
            <div className="p-4 rounded-2xl border border-destructive/30 bg-destructive/10 text-destructive text-xs space-y-1">
              <strong className="block">Không thể tải bản cập nhật</strong>
              <p className="opacity-90">{errorMessage || 'Đã có lỗi xảy ra trong quá trình tải tệp'}</p>
            </div>
          )}

          {/* Security & Verification Guarantee */}
          <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>Tệp cài đặt được mã hóa và xác thực chữ ký SHA-512 an toàn.</span>
          </div>
        </div>

        {/* Modal Footer Actions */}
        <div className="h-16 px-6 border-t border-border/80 flex items-center justify-between shrink-0 bg-card/60">
          {!updateInfo?.mandatory ? (
            <button
              type="button"
              onClick={onClose}
              disabled={status === 'DOWNLOADING'}
              className="h-9 px-4 rounded-xl bg-card border border-border hover:bg-accent text-xs font-semibold text-foreground transition disabled:opacity-50"
            >
              Để Sau
            </button>
          ) : (
            <div />
          )}

          <div className="flex items-center gap-3">
            {status === 'DOWNLOADED' ? (
              <button
                type="button"
                onClick={handleInstallAndRestart}
                className="h-9 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs transition shadow-sm flex items-center gap-2"
              >
                <RotateCw className="w-3.5 h-3.5" />
                <span>Cài Đặt & Khởi Động Lại</span>
              </button>
            ) : status === 'DOWNLOADING' ? (
              <button
                type="button"
                disabled
                className="h-9 px-5 rounded-xl bg-cyan-600/50 text-white font-bold text-xs flex items-center gap-2 cursor-not-allowed"
              >
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                <span>Đang Tải...</span>
              </button>
            ) : status === 'ERROR' ? (
              <button
                type="button"
                onClick={handleStartDownload}
                className="h-9 px-5 rounded-xl bg-primary text-primary-foreground font-bold text-xs hover:bg-primary/90 transition flex items-center gap-2"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Thử Lại</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={isStartingDownload}
                onClick={handleStartDownload}
                className="h-9 px-5 rounded-xl bg-primary text-primary-foreground font-bold text-xs hover:bg-primary/90 transition shadow-sm flex items-center gap-2"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{isStartingDownload ? 'Đang Khởi Tạo...' : 'Tải & Cập Nhật Ngay'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
