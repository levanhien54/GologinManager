import React, { useState } from 'react';
import { Bell, X, CheckCircle2, AlertCircle, AlertTriangle, Info, Trash2, Volume2, VolumeX } from 'lucide-react';
import type { ToastItem } from './ToastContainer';

interface NotificationCenterDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  history: ToastItem[];
  onClearHistory: () => void;
  isMuted: boolean;
  onToggleMute: () => void;
}

export const NotificationCenterDrawer: React.FC<NotificationCenterDrawerProps> = ({
  isOpen,
  onClose,
  history,
  onClearHistory,
  isMuted,
  onToggleMute,
}) => {
  const [filterType, setFilterType] = useState<string>('ALL');

  if (!isOpen) return null;

  const filteredHistory = history.filter((item) => {
    if (filterType === 'ALL') return true;
    return item.type === filterType;
  });

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm animate-in fade-in duration-150">
      <div className="w-full max-w-md h-full bg-slate-900 border-l border-slate-800 flex flex-col shadow-2xl animate-in slide-in-from-right duration-200">
        
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800 bg-slate-950/60 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-indigo-500/20 text-indigo-400 rounded-lg border border-indigo-500/30">
              <Bell className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                Trung Tâm Thông Báo
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 font-mono">
                  {history.length}
                </span>
              </h3>
              <p className="text-[11px] text-slate-400">Lịch sử sự kiện và cảnh báo hệ thống</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={onToggleMute}
              className={`p-1.5 rounded-lg border transition ${
                isMuted
                  ? 'bg-slate-800 text-slate-400 border-slate-700'
                  : 'bg-indigo-500/20 text-indigo-400 border-indigo-500/30'
              }`}
              title={isMuted ? 'Bật âm thanh thông báo' : 'Tắt âm thanh thông báo'}
            >
              {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>

            <button
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="px-5 py-2.5 border-b border-slate-800/80 bg-slate-950/30 flex items-center justify-between text-xs">
          <div className="flex items-center gap-1.5">
            {['ALL', 'success', 'error', 'info'].map((type) => (
              <button
                key={type}
                onClick={() => setFilterType(type)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition ${
                  filterType === type
                    ? 'bg-indigo-600 text-white font-semibold'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
                }`}
              >
                {type === 'ALL' ? 'Tất cả' : type === 'success' ? 'Thành công' : type === 'error' ? 'Lỗi' : 'Thông tin'}
              </button>
            ))}
          </div>

          {history.length > 0 && (
            <button
              onClick={onClearHistory}
              className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-rose-400 transition"
              title="Xóa toàn bộ lịch sử thông báo"
            >
              <Trash2 className="w-3 h-3" />
              <span>Xóa</span>
            </button>
          )}
        </div>

        {/* Notification List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {filteredHistory.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-center text-slate-500">
              <Bell className="w-8 h-8 opacity-30 mb-2" />
              <p className="text-xs">Không có thông báo nào trong lịch sử</p>
            </div>
          ) : (
            filteredHistory.map((item) => {
              const isSuccess = item.type === 'success';
              const isError = item.type === 'error';
              const isWarning = item.type === 'warning';

              return (
                <div
                  key={item.id}
                  className="flex items-start gap-3 p-3 rounded-xl bg-slate-950/60 border border-slate-800 hover:border-slate-700 transition"
                >
                  <div className="shrink-0 mt-0.5">
                    {isSuccess && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
                    {isError && <AlertCircle className="w-4 h-4 text-rose-400" />}
                    {isWarning && <AlertTriangle className="w-4 h-4 text-amber-400" />}
                    {!isSuccess && !isError && !isWarning && <Info className="w-4 h-4 text-indigo-400" />}
                  </div>

                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-slate-200 leading-relaxed break-words">{item.message}</p>
                    <span className="text-[10px] text-slate-500 mt-1 block font-mono">
                      {item.timestamp.toLocaleTimeString()} · {item.timestamp.toLocaleDateString()}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="p-3 border-t border-slate-800 bg-slate-950/60 text-center">
          <button
            onClick={onClose}
            className="w-full py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium rounded-lg transition"
          >
            Đóng
          </button>
        </div>

      </div>
    </div>
  );
};
