import React from 'react';
import { CheckCircle2, AlertCircle, AlertTriangle, Info, X } from 'lucide-react';

export type ToastType = 'success' | 'error' | 'warning' | 'info';

export interface ToastItem {
  id: string;
  message: string;
  type: ToastType;
  timestamp: Date;
  durationMs?: number;
}

interface ToastContainerProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

export const ToastContainer: React.FC<ToastContainerProps> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;

  return (
    <div className="fixed top-5 right-6 z-50 flex flex-col gap-2.5 max-w-sm w-full pointer-events-none">
      {toasts.map((toast) => {
        const isSuccess = toast.type === 'success';
        const isError = toast.type === 'error';
        const isWarning = toast.type === 'warning';
        const isInfo = toast.type === 'info';

        return (
          <div
            key={toast.id}
            className={`pointer-events-auto flex items-start gap-3 p-3.5 rounded-xl border shadow-2xl backdrop-blur-xl transition-all duration-300 animate-in slide-in-from-right-5 fade-in ${
              isSuccess
                ? 'bg-slate-950/90 border-emerald-500/40 text-slate-100 shadow-emerald-500/10'
                : isError
                ? 'bg-slate-950/90 border-rose-500/40 text-slate-100 shadow-rose-500/10'
                : isWarning
                ? 'bg-slate-950/90 border-amber-500/40 text-slate-100 shadow-amber-500/10'
                : 'bg-slate-950/90 border-indigo-500/40 text-slate-100 shadow-indigo-500/10'
            }`}
          >
            {/* Icon */}
            <div className="shrink-0 mt-0.5">
              {isSuccess && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
              {isError && <AlertCircle className="w-4 h-4 text-rose-400" />}
              {isWarning && <AlertTriangle className="w-4 h-4 text-amber-400" />}
              {isInfo && <Info className="w-4 h-4 text-indigo-400" />}
            </div>

            {/* Message Body */}
            <div className="flex-1 min-w-0 pr-1">
              <p className="text-xs font-medium leading-relaxed break-words">{toast.message}</p>
              <span className="text-[10px] text-slate-500 mt-1 block font-mono">
                {toast.timestamp.toLocaleTimeString()}
              </span>
            </div>

            {/* Dismiss Button */}
            <button
              onClick={() => onDismiss(toast.id)}
              className="shrink-0 p-1 text-slate-400 hover:text-white hover:bg-slate-800 rounded transition"
              title="Đóng thông báo"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
