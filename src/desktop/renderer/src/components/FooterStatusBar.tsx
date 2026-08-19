import React, { useState, useEffect } from 'react';
import { Activity, Server, Cpu, Trash2, HelpCircle } from 'lucide-react';

interface FooterStatusBarProps {
  activeCount: number;
  onOpenHotkeys: () => void;
  onOpenPurgeCache: () => void;
}

export const FooterStatusBar: React.FC<FooterStatusBarProps> = ({
  activeCount,
  onOpenHotkeys,
  onOpenPurgeCache,
}) => {
  const [gatewayStatus, setGatewayStatus] = useState<{ isOnline: boolean; pingMs: number }>({
    isOnline: true,
    pingMs: 8,
  });
  const [memUsage, setMemUsage] = useState<number>(0);

  useEffect(() => {
    const checkStatus = async () => {
      const api = window.electronAPI;
      if (!api?.invoke) return;
      try {
        const start = performance.now();
        const metrics = await api.invoke('worker:getSystemMetrics') as unknown;
        const ping = Math.round(performance.now() - start);

        if (metrics && typeof metrics === 'object' && metrics !== null && 'memUsagePercent' in metrics) {
          const memPercent = (metrics as { memUsagePercent: unknown }).memUsagePercent;
          if (typeof memPercent === 'number') {
            setMemUsage(memPercent);
            setGatewayStatus({ isOnline: true, pingMs: Math.max(1, ping) });
          }
        }
      } catch {
        setGatewayStatus({ isOnline: false, pingMs: 0 });
      }
    };

    checkStatus();
    const interval = setInterval(checkStatus, 10000);
    return () => clearInterval(interval);
  }, []);

  return (
    <footer className="h-9 px-4 bg-slate-950/90 border-t border-slate-800/80 backdrop-blur-md flex items-center justify-between text-[11px] text-slate-400 select-none shrink-0 z-20">
      
      {/* Left: Server Connection & Active Profiles */}
      <div className="flex items-center gap-4">
        <div className="flex items-center gap-1.5" title="Trạng thái kết nối Gateway Server">
          <Server className="w-3.5 h-3.5 text-slate-500" />
          <span className="text-slate-400">Gateway:</span>
          {gatewayStatus.isOnline ? (
            <span className="flex items-center gap-1 text-emerald-400 font-medium">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              Online ({gatewayStatus.pingMs}ms)
            </span>
          ) : (
            <span className="flex items-center gap-1 text-red-400 font-medium">
              <span className="w-1.5 h-1.5 rounded-full bg-red-400" />
              Offline
            </span>
          )}
        </div>

        <div className="h-3 w-px bg-slate-800" />

        <div className="flex items-center gap-1.5" title="Số lượng profile Orbita đang chạy">
          <Activity className="w-3.5 h-3.5 text-indigo-400" />
          <span>Tiến trình:</span>
          <span className={`font-semibold ${activeCount > 0 ? 'text-indigo-300' : 'text-slate-400'}`}>
            {activeCount} Profile{activeCount > 1 ? 's' : ''} đang mở
          </span>
        </div>
      </div>

      {/* Right: RAM Load, Quick Actions, App Version */}
      <div className="flex items-center gap-4">
        {memUsage > 0 && (
          <div className="flex items-center gap-1.5" title="Mức tiêu thụ RAM tổng của máy tính">
            <Cpu className="w-3.5 h-3.5 text-slate-500" />
            <span>RAM:</span>
            <span className={`font-medium ${memUsage > 85 ? 'text-red-400 font-bold' : memUsage > 70 ? 'text-amber-400' : 'text-slate-300'}`}>
              {memUsage}%
            </span>
          </div>
        )}

        <div className="h-3 w-px bg-slate-800" />

        <button
          onClick={onOpenPurgeCache}
          className="flex items-center gap-1 text-slate-400 hover:text-indigo-400 transition"
          title="Dọn dẹp rác Cache ổ cứng (GPUCache, Code Cache)"
        >
          <Trash2 className="w-3 h-3" />
          <span>Dọn Cache</span>
        </button>

        <button
          onClick={onOpenHotkeys}
          className="flex items-center gap-1 text-slate-400 hover:text-amber-400 transition"
          title="Xem danh sách phím tắt (Hotkeys)"
        >
          <HelpCircle className="w-3 h-3" />
          <span>Phím tắt</span>
        </button>

        <div className="h-3 w-px bg-slate-800" />

        <span className="text-[10px] text-slate-400 font-mono">
          GologinManager Enterprise v1.0.0
        </span>
      </div>

    </footer>
  );
};
