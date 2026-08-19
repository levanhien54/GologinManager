import React, { useMemo, useState } from 'react';
import { useForm, type Resolver } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useList, type HttpError } from '@refinedev/core';
import {
  AlertCircle,
  Globe,
  Save,
  Tag,
  UserCheck,
  X,
  DollarSign,
  ShieldAlert,
  Sparkles,
  FolderOpen,
} from 'lucide-react';
import { gatewayClient } from '../../providers/gateway-client';
import { type TikTokProfileMetadata, type TikTokKycStatus } from '../../../../../shared/types/tiktok.types';

interface EditableTikTokProfile extends TikTokProfileMetadata {
  id: string;
  name: string;
  gologinId?: string;
  notes?: string | null;
  uploadFolderPath?: string | null;
  tags: string[];
  proxyId?: string | null;
}

interface TikTokAccountEditModalProps {
  profile: EditableTikTokProfile;
  onClose: () => void;
  onSuccess: () => void;
}

interface ProxyOption {
  id: string;
  host: string;
  port: number;
  protocol: string;
  country: string | null;
  latencyMs: number | null;
}

const editAccountSchema = z.object({
  name: z.string().trim().min(1, 'Tên profile là bắt buộc').max(100),
  tiktokUsername: z.string().trim().max(100).optional(),
  country: z.string().trim().max(20).optional(),
  accountType: z.string().trim().max(100).optional(),
  email: z.string().trim().max(200).optional(),
  notes: z.string().max(10000).optional(),
  uploadFolderPath: z.string().trim().max(1000).optional(),
  tags: z.string().max(10000),
  proxyId: z.string().max(200).optional(),
  twoFactorSecret: z.string().trim().max(200).optional(),
  accountPassword: z.string().trim().max(200).optional(),
  followerCount: z.coerce.number().int().nonnegative().optional(),
  thirtyDaysViewCount: z.coerce.number().int().nonnegative().optional(),
  earnedAmount: z.coerce.number().nonnegative().optional(),
  balanceAmount: z.coerce.number().nonnegative().optional(),
  rpm: z.coerce.number().nonnegative().optional(),
  paypalEmail: z.string().trim().max(200).optional(),
  vatStatus: z.string().trim().max(100).optional(),
  kycStatus: z.enum(['CHUA_KYC', 'DANG_DUYET', 'DA_KYC', 'KYC_FAILED']).optional(),
  violationCount: z.coerce.number().int().nonnegative().optional(),
});

type EditAccountValues = z.infer<typeof editAccountSchema>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function requestMessage(error: unknown): string {
  if (isRecord(error)) {
    if (typeof error.message === 'string') return error.message;
    if (typeof error.error === 'string') return error.error;
  }
  return error instanceof Error ? error.message : 'Không thể cập nhật profile';
}

export function TikTokAccountEditModal({
  profile,
  onClose,
  onSuccess,
}: TikTokAccountEditModalProps) {
  const [activeTab, setActiveTab] = useState<'info' | 'finance' | 'compliance'>('info');
  const [requestError, setRequestError] = useState<string | null>(null);

  const proxyList = useList<ProxyOption, HttpError>({
    resource: 'proxies',
    pagination: { mode: 'off' },
    queryOptions: { staleTime: 0, gcTime: 0 },
  });

  const proxies = useMemo(() => {
    const data = proxyList.result?.data;
    return Array.isArray(data) ? (data as ProxyOption[]) : [];
  }, [proxyList.result?.data]);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<EditAccountValues>({
    resolver: zodResolver(editAccountSchema) as unknown as Resolver<EditAccountValues>,
    defaultValues: {
      name: profile.name,
      tiktokUsername: profile.tiktokUsername ?? '',
      country: profile.country ?? 'US',
      accountType: profile.accountType ?? 'Creator Beta',
      email: profile.email ?? '',
      notes: profile.notes ?? '',
      uploadFolderPath: profile.uploadFolderPath ?? '',
      tags: profile.tags.join(', '),
      proxyId: profile.proxyId ?? '',
      twoFactorSecret: profile.twoFactorSecret ?? '',
      accountPassword: profile.accountPassword ?? '',
      followerCount: profile.followerCount ?? 0,
      thirtyDaysViewCount: profile.thirtyDaysViewCount ?? 0,
      earnedAmount: profile.earnedAmount ?? 0,
      balanceAmount: profile.balanceAmount ?? 0,
      rpm: profile.rpm ?? 0,
      paypalEmail: profile.paypalEmail ?? '',
      vatStatus: profile.vatStatus ?? '',
      kycStatus: (profile.kycStatus ?? 'CHUA_KYC') as TikTokKycStatus,
      violationCount: profile.violationCount ?? 0,
    },
  });

  const saveAccount = handleSubmit(async (values) => {
    setRequestError(null);
    try {
      const tags = values.tags.split(',').map((tag) => tag.trim()).filter(Boolean);

      // 1. Update basic profile fields
      await gatewayClient.put(`/profiles/${profile.id}`, {
        name: values.name,
        notes: values.notes || null,
        uploadFolderPath: values.uploadFolderPath || null,
        tags,
        proxyId: values.proxyId || null,
      });

      // 2. Update specialized TikTok stats
      await gatewayClient.put(`/profiles/${profile.id}/tiktok-stats`, {
        tiktokUsername: values.tiktokUsername || null,
        country: values.country || null,
        accountType: values.accountType || null,
        email: values.email || null,
        notes: values.notes || null,
        uploadFolderPath: values.uploadFolderPath || null,
        twoFactorSecret: values.twoFactorSecret || null,
        accountPassword: values.accountPassword || null,
        followerCount: values.followerCount,
        thirtyDaysViewCount: values.thirtyDaysViewCount,
        earnedAmount: values.earnedAmount,
        balanceAmount: values.balanceAmount,
        rpm: values.rpm,
        paypalEmail: values.paypalEmail || null,
        vatStatus: values.vatStatus || null,
        kycStatus: values.kycStatus,
        violationCount: values.violationCount,
      });

      onSuccess();
      onClose();
    } catch (error: unknown) {
      setRequestError(requestMessage(error));
    }
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm animate-in fade-in duration-150">
      <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-border bg-card shadow-2xl animate-in zoom-in-95 duration-200">
        {/* Header */}
        <header className="flex items-center justify-between border-b border-border p-5 bg-card/80">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-pink-500/30 bg-pink-500/10 text-pink-400">
              <Sparkles className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-foreground">Chỉnh Sửa Tài Khoản TikTok & Chỉ Số</h2>
              <p className="truncate text-[11px] text-muted-foreground">{profile.name} • {profile.gologinId}</p>
            </div>
          </div>
          <button type="button" title="Đóng" onClick={onClose} className="text-muted-foreground hover:text-foreground">
            <X className="h-4 w-4" />
          </button>
        </header>

        {/* Tab Navigation */}
        <div className="flex border-b border-border bg-muted/30 px-5 text-xs font-semibold select-none">
          <button
            type="button"
            onClick={() => setActiveTab('info')}
            className={`py-3 px-4 border-b-2 transition-all flex items-center gap-1.5 ${
              activeTab === 'info' ? 'border-primary text-primary font-bold' : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            <UserCheck className="w-3.5 h-3.5" />
            <span>Kênh & Bảo Mật</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('finance')}
            className={`py-3 px-4 border-b-2 transition-all flex items-center gap-1.5 ${
              activeTab === 'finance' ? 'border-primary text-primary font-bold' : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            <DollarSign className="w-3.5 h-3.5 text-emerald-400" />
            <span>Tài Chính & Chỉ Số</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('compliance')}
            className={`py-3 px-4 border-b-2 transition-all flex items-center gap-1.5 ${
              activeTab === 'compliance' ? 'border-primary text-primary font-bold' : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
            <span>Tuân Thủ & Vận Hành</span>
          </button>
        </div>

        <form onSubmit={saveAccount} className="space-y-4 p-5 text-xs max-h-[70vh] overflow-y-auto">
          {requestError && (
            <div className="flex items-center gap-2 rounded-xl border border-destructive/20 bg-destructive/10 p-3 text-destructive">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{requestError}</span>
            </div>
          )}

          {/* TAB 1: KÊNH & BẢO MẬT */}
          {activeTab === 'info' && (
            <div className="space-y-3.5 animate-in fade-in">
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="font-medium text-foreground">Tên hồ sơ</span>
                  <input
                    type="text"
                    {...register('name')}
                    className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs focus:border-primary focus:outline-none"
                  />
                  {errors.name && <span className="text-[10px] text-destructive">{errors.name.message}</span>}
                </label>

                <label className="block space-y-1">
                  <span className="font-medium text-foreground">TikTok Handle (@username)</span>
                  <input
                    type="text"
                    placeholder="e.g. trendy_fashion.us"
                    {...register('tiktokUsername')}
                    className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs font-mono text-primary focus:border-primary focus:outline-none"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="font-medium text-foreground">Quốc gia thị trường (QG)</span>
                  <input
                    type="text"
                    placeholder="US, UK, VN, DE, FR..."
                    {...register('country')}
                    className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs focus:border-primary focus:outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="font-medium text-foreground">Loại tài khoản (Type)</span>
                  <input
                    type="text"
                    placeholder="Creator Beta, Affiliate, Seller..."
                    {...register('accountType')}
                    className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs focus:border-primary focus:outline-none"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="font-medium text-foreground">Mã 2FA Secret Key</span>
                  <input
                    type="text"
                    placeholder="Khóa xác thực 2 bước"
                    {...register('twoFactorSecret')}
                    className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs font-mono focus:border-primary focus:outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="font-medium text-foreground">Mật khẩu tài khoản</span>
                  <input
                    type="password"
                    placeholder="••••••••"
                    {...register('accountPassword')}
                    className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs focus:border-primary focus:outline-none"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="font-medium text-foreground flex items-center gap-1">
                  <Globe className="w-3.5 h-3.5 text-muted-foreground" />
                  <span>Proxy gán cho Profile</span>
                </span>
                <select
                  {...register('proxyId')}
                  className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs focus:border-primary focus:outline-none"
                >
                  <option value="">Không sử dụng Proxy (Direct)</option>
                  {proxies.map((px) => (
                    <option key={px.id} value={px.id}>
                      {px.protocol.toUpperCase()}://{px.host}:{px.port} {px.country ? `(${px.country})` : ''} {px.latencyMs ? `[${px.latencyMs}ms]` : ''}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}

          {/* TAB 2: TÀI CHÍNH & CHỈ SỐ */}
          {activeTab === 'finance' && (
            <div className="space-y-3.5 animate-in fade-in">
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="font-medium text-emerald-400 flex items-center gap-1">
                    <DollarSign className="w-3.5 h-3.5" />
                    <span>Số dư khả dụng ($Balance)</span>
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    {...register('balanceAmount')}
                    className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs font-mono font-bold text-emerald-400 focus:border-primary focus:outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="font-medium text-foreground">Tổng thu nhập ($Earned)</span>
                  <input
                    type="number"
                    step="0.01"
                    {...register('earnedAmount')}
                    className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs font-mono focus:border-primary focus:outline-none"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="font-medium text-foreground">Lượt xem 30 ngày (Views 30d)</span>
                  <input
                    type="number"
                    {...register('thirtyDaysViewCount')}
                    className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs font-mono text-purple-400 font-bold focus:border-primary focus:outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="font-medium text-foreground">Tổng Follower (T.Follows)</span>
                  <input
                    type="number"
                    {...register('followerCount')}
                    className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs font-mono focus:border-primary focus:outline-none"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="font-medium text-foreground">Giá lượt xem (RPM $/1k views)</span>
                  <input
                    type="number"
                    step="0.01"
                    {...register('rpm')}
                    className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs font-mono text-blue-400 focus:border-primary focus:outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="font-medium text-foreground">Paypal Rút Tiền</span>
                  <input
                    type="email"
                    placeholder="payout@example.com"
                    {...register('paypalEmail')}
                    className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs focus:border-primary focus:outline-none"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="font-medium text-foreground">Tình trạng thuế (VAT Status)</span>
                <input
                  type="text"
                  placeholder="e.g. W-8BEN Validated / Tax Exempt"
                  {...register('vatStatus')}
                  className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs focus:border-primary focus:outline-none"
                />
              </label>
            </div>
          )}

          {/* TAB 3: TUÂN THỦ & VẬN HÀNH */}
          {activeTab === 'compliance' && (
            <div className="space-y-3.5 animate-in fade-in">
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="font-medium text-foreground">Tình trạng định danh (KYC)</span>
                  <select
                    {...register('kycStatus')}
                    className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs focus:border-primary focus:outline-none"
                  >
                    <option value="CHUA_KYC">Chưa KYC (None)</option>
                    <option value="DANG_DUYET">Đang Xét Duyệt (Pending)</option>
                    <option value="DA_KYC">Đã KYC Thành Công (Verified)</option>
                    <option value="KYC_FAILED">KYC Thất Bại (Failed)</option>
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="font-medium text-destructive">Số gậy vi phạm chính sách (VVP)</span>
                  <input
                    type="number"
                    min="0"
                    max="10"
                    {...register('violationCount')}
                    className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs font-mono font-bold text-destructive focus:border-primary focus:outline-none"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="font-medium text-foreground flex items-center gap-1">
                  <FolderOpen className="w-3.5 h-3.5 text-muted-foreground" />
                  <span>Thư mục upload video trên máy tính</span>
                </span>
                <input
                  type="text"
                  placeholder="D:\TikTok_Videos\Batch_US_01"
                  {...register('uploadFolderPath')}
                  className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs font-mono focus:border-primary focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="font-medium text-foreground flex items-center gap-1">
                  <Tag className="w-3.5 h-3.5 text-muted-foreground" />
                  <span>Nhãn phân loại (Tags, phân cách bằng dấu phẩy)</span>
                </span>
                <input
                  type="text"
                  placeholder="TikTok US, KOC, Fashion"
                  {...register('tags')}
                  className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs focus:border-primary focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="font-medium text-foreground">Ghi chú nội bộ (Note)</span>
                <textarea
                  rows={2}
                  placeholder="Ghi chú về nick, tài khoản ngân hàng..."
                  {...register('notes')}
                  className="w-full rounded-xl border border-border bg-background p-2.5 text-xs focus:border-primary focus:outline-none"
                />
              </label>
            </div>
          )}

          {/* Footer Action Buttons */}
          <div className="flex items-center justify-end gap-3 pt-3 border-t border-border">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-xl border border-border bg-background hover:bg-secondary text-xs font-medium text-foreground transition-colors"
            >
              Hủy Bỏ
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="h-9 px-5 rounded-xl bg-primary text-primary-foreground font-semibold hover:bg-primary/90 text-xs flex items-center gap-1.5 shadow-md transition-all disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isSubmitting ? 'Đang Lưu...' : 'Lưu Thay Đổi'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
