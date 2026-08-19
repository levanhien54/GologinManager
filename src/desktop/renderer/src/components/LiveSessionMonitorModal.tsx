import React, { useState, useEffect } from 'react';
import { Camera, RefreshCw, X, Eye, Square, Globe, ShieldCheck, Laptop } from 'lucide-react';

interface SessionSnapshot {
  profileId: string;
  url: string;
  title: string;
  timestamp: string;
  base64Thumbnail?: string;
}

interface LiveSessionMonitorModalProps {
  isOpen: boolean;
  onClose: () => void;
  onStopProfile: (id: string) => void;
}

export const LiveSessionMonitorModal: React.FC<LiveSessionMonitorModalProps> = ({
  isOpen,
  onClose,
  onStopProfile,
}) => {
  const [snapshots, setSnapshots] = useState<SessionSnapshot[]>([]);
  const [loading, setLoading] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);

  const fetchSnapshots = async () => {
    const api = window.electronAPI;
    if (!api?.invoke) return;
    setLoading(true);
    try {
      const res = await api.invoke('worker:auditSnapshots');
      if (Array.isArray(res)) {
        setSnapshots(res);
      }
    } catch {
      // Ignored
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    fetchSnapshots();
    if (!autoRefresh) return;
    const interval = setInterval(fetchSnapshots, 5000);
    return () => clearInterval(interval);
  }, [isOpen, autoRefresh]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4 animate-in fade-in duration-200">
      <div className="flex flex-col w-full max-w-6xl max-h-[90vh] bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl overflow-hidden">
        
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-slate-950/60">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-gradient-to-br from-indigo-500 to-purple-600 rounded-xl text-white shadow-lg shadow-indigo-500/20">
              <Camera className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                Giám Sát Trực Tiếp Phiên Làm Việc (Live Session Monitor)
                <span className="text-xs px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 flex items-center gap-1 font-medium">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  {snapshots.length} Active Profiles
                </span>
              </h2>
              <p className="text-xs text-slate-400">Hình ảnh chụp màn hình thu nhỏ thời gian thực qua GPU Compositor (Zero-Detection)</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2 text-xs text-slate-300 bg-slate-800/80 hover:bg-slate-800 px-3 py-1.5 rounded-lg border border-slate-700 cursor-pointer select-none transition">
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={(e) => setAutoRefresh(e.target.checked)}
                className="rounded border-slate-600 text-indigo-600 focus:ring-indigo-500"
              />
              Tự động làm mới (5s)
            </label>

            <button
              onClick={fetchSnapshots}
              disabled={loading}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 active:bg-slate-600 text-slate-200 text-xs font-medium rounded-lg border border-slate-700 transition"
              title="Làm mới ngay"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-indigo-400' : ''}`} />
              Làm mới
            </button>

            <button
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-6 bg-slate-900/40">
          {snapshots.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <div className="w-16 h-16 rounded-full bg-slate-800/80 flex items-center justify-center text-slate-500 mb-4 border border-slate-700">
                <Laptop className="w-8 h-8" />
              </div>
              <h3 className="text-base font-semibold text-slate-300">Không có Profile nào đang chạy</h3>
              <p className="text-xs text-slate-500 max-w-sm mt-1">
                Hãy khởi chạy một hoặc nhiều Profile để theo dõi hình ảnh trực tiếp thời gian thực tại đây.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {snapshots.map((snap) => (
                <div
                  key={snap.profileId}
                  className="flex flex-col bg-slate-950/80 border border-slate-800 hover:border-indigo-500/50 rounded-xl overflow-hidden shadow-lg transition duration-200 group"
                >
                  {/* Thumbnail Frame */}
                  <div className="relative aspect-video bg-slate-950 flex items-center justify-center overflow-hidden border-b border-slate-800/80">
                    {snap.base64Thumbnail ? (
                      <img
                        src={snap.base64Thumbnail}
                        alt={snap.title || snap.profileId}
                        className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                      />
                    ) : (
                      <div className="flex flex-col items-center gap-2 text-slate-600">
                        <Eye className="w-6 h-6 animate-pulse" />
                        <span className="text-xs">Đang chụp hình ảnh...</span>
                      </div>
                    )}

                    <div className="absolute top-2 right-2 flex items-center gap-1.5 bg-black/70 backdrop-blur-md px-2 py-0.5 rounded text-[10px] text-emerald-400 font-mono border border-emerald-500/30">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                      LIVE
                    </div>
                  </div>

                  {/* Info Footer */}
                  <div className="p-3 flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <h4 className="text-sm font-semibold text-white truncate max-w-[200px]" title={snap.title || snap.profileId}>
                        {snap.title || snap.profileId}
                      </h4>
                      <button
                        onClick={() => onStopProfile(snap.profileId)}
                        className="flex items-center gap-1 px-2 py-1 bg-red-500/10 hover:bg-red-500/20 text-red-400 text-xs rounded border border-red-500/30 transition"
                        title="Tắt Profile này"
                      >
                        <Square className="w-3 h-3 fill-current" />
                        Dừng
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5 text-xs text-slate-400 truncate">
                      <Globe className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      <span className="truncate" title={snap.url}>{snap.url || 'about:blank'}</span>
                    </div>

                    <div className="flex items-center justify-between pt-1 border-t border-slate-800/60 text-[10px] text-slate-500">
                      <span className="flex items-center gap-1 text-slate-400">
                        <ShieldCheck className="w-3 h-3 text-indigo-400" />
                        Stealth Active
                      </span>
                      <span>{new Date(snap.timestamp).toLocaleTimeString()}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="flex items-center justify-between px-6 py-3 border-t border-slate-800 bg-slate-950/60 text-xs text-slate-400">
          <span>Tổng số profile đang giám sát: <strong className="text-slate-200">{snapshots.length}</strong></span>
          <button
            onClick={onClose}
            className="px-4 py-1.5 bg-slate-800 hover:bg-slate-700 text-white rounded-lg transition"
          >
            Đóng
          </button>
        </div>

      </div>
    </div>
  );
};
