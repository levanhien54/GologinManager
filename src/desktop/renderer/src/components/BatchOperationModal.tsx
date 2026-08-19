import React, { useState, useRef } from 'react';
import {
  Play,
  Square,
  X,
  CheckCircle2,
  XCircle,
  Clock,
  Loader2,
  AlertTriangle,
  Zap,
} from 'lucide-react';
import { electronApi } from '../providers/http-auth';

export interface BatchProfileItem {
  id: string;
  name: string;
  gologinId: string;
}

export type BatchOperationType = 'LAUNCH' | 'STOP';

interface BatchOperationModalProps {
  type: BatchOperationType;
  profiles: BatchProfileItem[];
  onClose: () => void;
  onFinished: () => void;
}

type ItemStatus = 'IDLE' | 'PROCESSING' | 'SUCCESS' | 'FAILED' | 'SKIPPED';

interface ItemProgress {
  id: string;
  name: string;
  status: ItemStatus;
  message?: string;
}

export function BatchOperationModal({
  type,
  profiles,
  onClose,
  onFinished,
}: BatchOperationModalProps) {
  const [delaySeconds, setDelaySeconds] = useState<number>(2);
  const [autoArrangeGrid, setAutoArrangeGrid] = useState<boolean>(true);
  const [isExecuting, setIsExecuting] = useState<boolean>(false);
  const [isCancelled, setIsCancelled] = useState<boolean>(false);
  const [items, setItems] = useState<ItemProgress[]>(
    profiles.map((p) => ({ id: p.id, name: p.name, status: 'IDLE' })),
  );
  const cancelRef = useRef<boolean>(false);

  const completedCount = items.filter((i) => i.status === 'SUCCESS' || i.status === 'FAILED' || i.status === 'SKIPPED').length;
  const successCount = items.filter((i) => i.status === 'SUCCESS').length;
  const failedCount = items.filter((i) => i.status === 'FAILED').length;
  const progressPercent = profiles.length > 0 ? Math.round((completedCount / profiles.length) * 100) : 0;

  const handleStart = async () => {
    setIsExecuting(true);
    cancelRef.current = false;
    const api = electronApi();
    if (!api) {
      alert('Chức năng này chỉ khả dụng trên ứng dụng Desktop');
      setIsExecuting(false);
      return;
    }

    const channel = type === 'LAUNCH' ? 'profile:launchLocal' : 'profile:stopLocal';

    for (let i = 0; i < profiles.length; i++) {
      if (cancelRef.current) {
        // Mark remaining items as skipped
        setItems((prev) =>
          prev.map((item, idx) => (idx >= i && item.status === 'IDLE' ? { ...item, status: 'SKIPPED', message: 'Đã hủy bỏ' } : item)),
        );
        break;
      }

      const p = profiles[i];
      setItems((prev) =>
        prev.map((item, idx) => (idx === i ? { ...item, status: 'PROCESSING' } : item)),
      );

      try {
        const response = (await api.invoke(channel, { profileId: p.id })) as {
          success?: boolean;
          message?: string;
        };

        if (response.success) {
          setItems((prev) =>
            prev.map((item, idx) => (idx === i ? { ...item, status: 'SUCCESS', message: 'Thành công' } : item)),
          );
        } else {
          setItems((prev) =>
            prev.map((item, idx) =>
              idx === i ? { ...item, status: 'FAILED', message: response.message || 'Thao tác thất bại' } : item,
            ),
          );
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Lỗi hệ thống';
        setItems((prev) =>
          prev.map((item, idx) => (idx === i ? { ...item, status: 'FAILED', message: msg } : item)),
        );
      }

      // Apply staggered delay between items (if not cancelled and not last item)
      if (i < profiles.length - 1 && !cancelRef.current && delaySeconds > 0) {
        await new Promise((resolve) => setTimeout(resolve, delaySeconds * 1000));
      }
    }

    // Auto arrange windows in grid if requested
    if (type === 'LAUNCH' && autoArrangeGrid && !cancelRef.current) {
      try {
        await api.invoke('window-grid:applyLayout', { layout: 'GRID' });
      } catch {
        // Ignore layout errors
      }
    }

    setIsExecuting(false);
    onFinished();
  };

  const handleCancel = () => {
    cancelRef.current = true;
    setIsCancelled(true);
  };

  const isDone = completedCount === profiles.length || isCancelled;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-md p-4 animate-in fade-in duration-150">
      <div className="w-full max-w-lg bg-card border border-border/80 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh] animate-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="p-5 border-b border-border flex items-center justify-between bg-card/50">
          <div className="flex items-center gap-3">
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center font-bold text-sm ${
                type === 'LAUNCH'
                  ? 'bg-primary/20 text-primary border border-primary/30 shadow-lg shadow-primary/10'
                  : 'bg-destructive/20 text-destructive border border-destructive/30'
              }`}
            >
              {type === 'LAUNCH' ? <Play className="w-4 h-4 fill-current" /> : <Square className="w-4 h-4" />}
            </div>
            <div>
              <h3 className="font-bold text-sm text-foreground">
                {type === 'LAUNCH' ? 'Khởi Chạy Hàng Loạt (Staggered Launch)' : 'Dừng Hàng Loạt (Bulk Stop)'}
              </h3>
              <p className="text-[11px] text-muted-foreground">
                Đã chọn {profiles.length} profiles • Cơ chế mở so-le chống phát hiện
              </p>
            </div>
          </div>

          {!isExecuting && (
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Body Content */}
        <div className="p-5 space-y-4 flex-1 overflow-y-auto">
          {/* Staggered Delay Configuration */}
          {!isExecuting && completedCount === 0 && (
            <div className="p-4 rounded-xl bg-secondary/50 border border-border/80 space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Zap className="w-4 h-4 text-amber-400" />
                  <span className="text-xs font-semibold text-foreground">Khoảng cách mở so-le (Staggered Delay)</span>
                </div>
                <span className="text-xs font-bold text-primary px-2 py-0.5 rounded-md bg-primary/10">
                  {delaySeconds} giây
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Thời gian nghỉ giữa mỗi profile giúp tránh quá tải CPU/RAM và chống bị nền tảng quét cờ mở đồng loạt.
              </p>
              <div className="flex gap-2 pt-1">
                {[1, 2, 3, 5].map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => setDelaySeconds(sec)}
                    className={`flex-1 py-1.5 rounded-lg text-xs font-medium border transition-all ${
                      delaySeconds === sec
                        ? 'bg-primary text-primary-foreground border-primary shadow-sm font-semibold'
                        : 'bg-background hover:bg-card border-border text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {sec}s {sec === 2 && '⭐'}
                  </button>
                ))}
              </div>

              {type === 'LAUNCH' && (
                <label className="flex items-center gap-2 pt-2 cursor-pointer select-none text-[11px] text-muted-foreground hover:text-foreground">
                  <input
                    type="checkbox"
                    checked={autoArrangeGrid}
                    onChange={(e) => setAutoArrangeGrid(e.target.checked)}
                    className="w-3.5 h-3.5 rounded bg-background border-border text-primary focus:ring-1 focus:ring-primary"
                  />
                  <span>Tự động sắp xếp lưới cửa sổ trình duyệt (Auto Grid Layout) sau khi mở xong</span>
                </label>
              )}
            </div>
          )}

          {/* Progress Bar & Stats */}
          {(isExecuting || completedCount > 0) && (
            <div className="space-y-2">
              <div className="flex justify-between items-center text-xs">
                <span className="font-semibold text-foreground">
                  Tiến độ: {completedCount}/{profiles.length} ({progressPercent}%)
                </span>
                <div className="flex items-center gap-3 text-[11px]">
                  <span className="text-emerald-400 flex items-center gap-1 font-medium">
                    <CheckCircle2 className="w-3.5 h-3.5" /> {successCount}
                  </span>
                  <span className="text-destructive flex items-center gap-1 font-medium">
                    <XCircle className="w-3.5 h-3.5" /> {failedCount}
                  </span>
                </div>
              </div>

              <div className="w-full h-2.5 bg-secondary rounded-full overflow-hidden border border-border">
                <div
                  className="h-full bg-gradient-to-r from-primary to-blue-500 transition-all duration-300 rounded-full"
                  style={{ width: `${progressPercent}%` }}
                ></div>
              </div>
            </div>
          )}

          {/* Profiles Item Status List */}
          <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
            {items.map((item, index) => (
              <div
                key={item.id}
                className={`p-3 rounded-xl border flex items-center justify-between text-xs transition-all ${
                  item.status === 'PROCESSING'
                    ? 'bg-primary/10 border-primary/40 shadow-sm'
                    : item.status === 'SUCCESS'
                    ? 'bg-emerald-500/5 border-emerald-500/20 text-foreground'
                    : item.status === 'FAILED'
                    ? 'bg-destructive/5 border-destructive/20 text-destructive'
                    : item.status === 'SKIPPED'
                    ? 'bg-secondary/30 border-border text-muted-foreground opacity-60'
                    : 'bg-card border-border text-muted-foreground'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="text-[10px] font-mono text-muted-foreground w-4">
                    {index + 1}.
                  </span>
                  <span className="font-medium truncate text-foreground">{item.name}</span>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {item.status === 'IDLE' && (
                    <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                      <Clock className="w-3 h-3" /> Chờ lượt
                    </span>
                  )}
                  {item.status === 'PROCESSING' && (
                    <span className="text-[11px] text-primary flex items-center gap-1 font-medium animate-pulse">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" /> Đang xử lý...
                    </span>
                  )}
                  {item.status === 'SUCCESS' && (
                    <span className="text-[11px] text-emerald-400 flex items-center gap-1 font-semibold">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Thành công
                    </span>
                  )}
                  {item.status === 'FAILED' && (
                    <span className="text-[11px] text-destructive flex items-center gap-1 font-semibold" title={item.message}>
                      <XCircle className="w-3.5 h-3.5" /> {item.message || 'Lỗi'}
                    </span>
                  )}
                  {item.status === 'SKIPPED' && (
                    <span className="text-[11px] text-muted-foreground">Đã bỏ qua</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="p-4 border-t border-border bg-card/80 flex items-center justify-end gap-3">
          {!isExecuting && completedCount === 0 && (
            <>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleStart}
                className="px-5 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 shadow-lg shadow-primary/20 flex items-center gap-1.5 transition-all"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Bắt Đầu {type === 'LAUNCH' ? 'Mở' : 'Dừng'} ({profiles.length})</span>
              </button>
            </>
          )}

          {isExecuting && (
            <button
              type="button"
              onClick={handleCancel}
              className="px-4 py-2 rounded-xl bg-destructive/10 text-destructive border border-destructive/20 hover:bg-destructive hover:text-destructive-foreground text-xs font-semibold flex items-center gap-1.5 transition-all"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>Dừng Tiến Trình</span>
            </button>
          )}

          {isDone && completedCount > 0 && (
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 shadow-md transition-all"
            >
              Đóng
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
