import React, { useState } from 'react';
import { useList, useCustomMutation, type HttpError } from '@refinedev/core';
import { UserCheck, X, CheckCircle2, AlertCircle, Shield } from 'lucide-react';

interface UserOption {
  id: string;
  username: string;
  email: string;
  role: string;
}

interface BatchAssignModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedProfileIds: string[];
  sessionScope: string;
  onAssigned: () => void;
}

export function BatchAssignModal({
  isOpen,
  onClose,
  selectedProfileIds,
  sessionScope,
  onAssigned,
}: BatchAssignModalProps) {
  const [targetUserId, setTargetUserId] = useState<string>('');
  const [canLaunch, setCanLaunch] = useState(true);
  const [canEdit, setCanEdit] = useState(false);
  const [canDelete, setCanDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const usersQuery = useList<UserOption, HttpError>({
    resource: 'users',
    meta: { sessionScope },
    pagination: { mode: 'off' },
  });

  const batchAssignMutation = useCustomMutation<Record<string, unknown>, HttpError, Record<string, unknown>>();

  if (!isOpen) return null;

  const users = usersQuery.result.data || [];
  const operators = users.filter((u) => u.role === 'OPERATOR' || u.role === 'MANAGER');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetUserId) {
      setError('Vui lòng chọn nhân viên để phân quyền');
      return;
    }

    setError(null);
    setIsSubmitting(true);
    try {
      await batchAssignMutation.mutateAsync({
        url: '/profiles/batch-assign',
        method: 'post',
        values: {
          profileIds: selectedProfileIds,
          userId: targetUserId,
          canLaunch,
          canEdit,
          canDelete,
        },
        meta: { sessionScope },
      });

      const selectedUser = users.find((u) => u.id === targetUserId);
      setSuccessNotice(`Đã phân quyền thành công ${selectedProfileIds.length} profile cho nhân viên @${selectedUser?.username || targetUserId}!`);
      setTimeout(() => {
        onAssigned();
        onClose();
      }, 1200);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Không thể phân quyền profile';
      setError(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm animate-in fade-in duration-150">
      <div className="w-full max-w-md space-y-4 rounded-2xl border border-border bg-card p-6 text-xs shadow-2xl animate-in zoom-in-95 duration-200">
        <div className="flex items-center justify-between border-b border-border pb-3">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-lg bg-primary/10 text-primary">
              <UserCheck className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-foreground">Phân Quyền Vận Hành Profile</h3>
              <p className="text-[11px] text-muted-foreground">Gán quyền cho {selectedProfileIds.length} profile đã chọn</p>
            </div>
          </div>
          <button type="button" title="Đóng" onClick={onClose} className="text-muted-foreground hover:text-foreground">
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-destructive/10 border border-destructive/20 text-destructive flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {successNotice && (
          <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 flex items-center gap-2 font-medium">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successNotice}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <label className="block space-y-1.5">
            <span className="font-semibold text-foreground">Chọn Nhân Viên (Operator / Manager):</span>
            <select
              value={targetUserId}
              onChange={(e) => setTargetUserId(e.target.value)}
              required
              className="w-full h-9 rounded-xl border border-border bg-background px-3 text-xs focus:border-primary focus:outline-none"
            >
              <option value="">-- Chọn nhân viên --</option>
              {operators.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.username} ({user.role}) - {user.email}
                </option>
              ))}
            </select>
          </label>

          <div className="p-4 rounded-xl bg-secondary/40 border border-border space-y-2.5">
            <p className="font-semibold text-foreground flex items-center gap-1.5">
              <Shield className="w-3.5 h-3.5 text-primary" /> Quyền được cấp cho nhân viên:
            </p>

            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={canLaunch}
                onChange={(e) => setCanLaunch(e.target.checked)}
                className="rounded border-border text-primary focus:ring-primary h-4 w-4"
              />
              <span className="font-medium text-foreground">Quyền Khởi Chạy (Launch Browser)</span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={canEdit}
                onChange={(e) => setCanEdit(e.target.checked)}
                className="rounded border-border text-primary focus:ring-primary h-4 w-4"
              />
              <span className="text-muted-foreground">Quyền Chỉnh Sửa (Edit Name/Tags/Notes)</span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={canDelete}
                onChange={(e) => setCanDelete(e.target.checked)}
                className="rounded border-border text-primary focus:ring-primary h-4 w-4"
              />
              <span className="text-muted-foreground">Quyền Lưu Trữ / Xóa (Archive Profile)</span>
            </label>
          </div>

          <div className="flex justify-end gap-2 border-t border-border pt-4">
            <button type="button" onClick={onClose} className="h-9 px-4 rounded-xl bg-secondary font-medium text-foreground hover:bg-secondary/80">
              Hủy
            </button>
            <button
              disabled={isSubmitting || !targetUserId}
              type="submit"
              className="h-9 px-5 rounded-xl bg-primary font-semibold text-primary-foreground hover:bg-primary/90 shadow-md disabled:opacity-50 transition-all flex items-center gap-1.5"
            >
              <UserCheck className="w-3.5 h-3.5" />
              <span>{isSubmitting ? 'Đang lưu...' : `Gán Quyền (${selectedProfileIds.length})`}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
