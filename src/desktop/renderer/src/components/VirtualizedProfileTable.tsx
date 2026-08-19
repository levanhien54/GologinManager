import React, { useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Play, Square, Shield, Eye, MoreVertical, Snowflake } from 'lucide-react';
import { ALL_TIKTOK_COLUMNS, type ColumnDefinition, type TikTokProfileMetadata } from '../../../../shared/types/tiktok.types';

export interface ProfileItem extends TikTokProfileMetadata {
  id: string;
  name: string;
  gologinId: string;
  status: 'ACTIVE' | 'LOCKED' | 'INACTIVE' | 'ERROR';
  os: string | null;
  browserType: string | null;
  userAgent: string | null;
  notes?: string | null;
  uploadFolderPath?: string | null;
  tags: string[];
  lastUsedAt: string | null;
  proxy?: {
    host: string;
    port: number;
    protocol: string;
    country?: string | null;
  } | null;
  sessionLock?: {
    userId: string;
    username: string;
    clientId: string;
  } | null;
}

interface VirtualizedProfileTableProps {
  profiles: ProfileItem[];
  selectedIds: string[];
  visibleColumnIds?: string[];
  actionLoading: string | null;
  canLaunch?: boolean;
  userRole?: string;
  onToggleSelect: (id: string) => void;
  onSelectAll: () => void;
  onToggleProfile: (profile: ProfileItem) => void;
  onInspectProfile?: (profile: ProfileItem) => void;
  onContextMenu?: (e: React.MouseEvent, profile: ProfileItem) => void;
}

function formatCompactNumber(value?: number): string {
  if (typeof value !== 'number' || value <= 0) return '0';
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return value.toLocaleString();
}

function formatCurrency(value?: number): string {
  if (typeof value !== 'number' || value <= 0) return '$0.00';
  return `$${value.toFixed(2)}`;
}

function countryFlag(code?: string): string {
  if (!code) return '🌐';
  const upper = code.toUpperCase();
  if (upper === 'US') return '🇺🇸';
  if (upper === 'UK' || upper === 'GB') return '🇬🇧';
  if (upper === 'VN') return '🇻🇳';
  if (upper === 'DE') return '🇩🇪';
  if (upper === 'FR') return '🇫🇷';
  if (upper === 'TH') return '🇹🇭';
  if (upper === 'PH') return '🇵🇭';
  if (upper === 'MY') return '🇲🇾';
  if (upper === 'ID') return '🇮🇩';
  return `🏳️ ${upper}`;
}

export function VirtualizedProfileTable({
  profiles,
  selectedIds,
  visibleColumnIds,
  actionLoading,
  canLaunch = true,
  userRole,
  onToggleSelect,
  onSelectAll,
  onToggleProfile,
  onInspectProfile,
  onContextMenu,
}: VirtualizedProfileTableProps) {
  const parentRef = useRef<HTMLDivElement>(null);

  // Compute active columns based on visibility settings
  const activeCols = React.useMemo(() => {
    if (!visibleColumnIds || visibleColumnIds.length === 0) {
      return ALL_TIKTOK_COLUMNS.filter((c) => c.defaultVisible);
    }
    return ALL_TIKTOK_COLUMNS.filter((c) => visibleColumnIds.includes(c.id));
  }, [visibleColumnIds]);

  const rowVirtualizer = useVirtualizer({
    count: profiles.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 54, // Row height in pixels
    overscan: 10,
  });

  const isAllSelected = profiles.length > 0 && selectedIds.length === profiles.length;

  const renderCell = (col: ColumnDefinition, profile: ProfileItem, index: number) => {
    switch (col.id) {
      case 'stt':
        return <span className="font-mono text-muted-foreground">{index + 1}</span>;

      case 'avatar':
        return (
          <div className="w-7 h-7 rounded-full bg-secondary border border-border flex items-center justify-center overflow-hidden shrink-0">
            {profile.avatarUrl ? (
              <img src={profile.avatarUrl} alt="" className="w-full h-full object-cover" />
            ) : (
              <span className="text-[10px] font-bold">TT</span>
            )}
          </div>
        );

      case 'name':
        return (
          <div className="min-w-0">
            <p className="font-semibold text-foreground truncate group-hover:text-primary transition-colors flex items-center gap-1.5">
              <span>{profile.name}</span>
            </p>
            <p className="text-[10px] text-muted-foreground font-mono truncate">
              {profile.browserType || 'Orbita'} • {profile.os === 'mac' ? 'macOS' : 'Windows'}
            </p>
          </div>
        );

      case 'tiktokId':
        return (
          <span className="font-mono text-primary font-semibold truncate" title={profile.tiktokUsername || ''}>
            {profile.tiktokUsername ? `@${profile.tiktokUsername}` : '—'}
          </span>
        );

      case 'country':
        return (
          <span className="font-semibold text-foreground flex items-center gap-1">
            <span>{countryFlag(profile.country || profile.proxy?.country || undefined)}</span>
            <span>{profile.country || profile.proxy?.country || '—'}</span>
          </span>
        );

      case 'accountType':
        return (
          <span className="px-2 py-0.5 rounded-md bg-secondary text-[10px] font-bold text-foreground border border-border truncate">
            {profile.accountType || 'Creator Beta'}
          </span>
        );

      case 'project':
        return <span className="text-muted-foreground truncate">{profile.projectName || 'Mặc định'}</span>;

      case 'proxy':
        return profile.proxy ? (
          <span className="font-mono text-[11px] text-foreground truncate" title={`${profile.proxy.host}:${profile.proxy.port}`}>
            {profile.proxy.host}:{profile.proxy.port}
          </span>
        ) : (
          <span className="text-muted-foreground">Direct</span>
        );

      case 'uploadFolder':
        return (
          <span className="font-mono text-muted-foreground truncate text-[11px]" title={profile.uploadFolderPath || ''}>
            {profile.uploadFolderPath || '—'}
          </span>
        );

      case 'email':
        return (
          <span className="text-muted-foreground truncate text-[11px]" title={profile.email || ''}>
            {profile.email || '—'}
          </span>
        );

      case 'accountPassword':
      case 'password':
        return userRole === 'OPERATOR' || userRole === 'VIEWER' ? (
          <span className="font-mono text-muted-foreground text-[10px] select-none tracking-widest">••••••••</span>
        ) : (
          <span className="font-mono text-[11px] text-foreground truncate">{profile.accountPassword || '—'}</span>
        );

      case 'twoFactorSecret':
      case 'twoFactor':
        return userRole === 'OPERATOR' || userRole === 'VIEWER' ? (
          <span className="font-mono text-muted-foreground text-[10px] select-none tracking-widest">••••••••</span>
        ) : (
          <span className="font-mono text-[11px] text-foreground truncate">{profile.twoFactorSecret || '—'}</span>
        );

      case 'recoveryEmail':
        return userRole === 'OPERATOR' || userRole === 'VIEWER' ? (
          <span className="font-mono text-muted-foreground text-[10px] select-none tracking-widest">••••••••</span>
        ) : (
          <span className="text-muted-foreground truncate text-[11px]">{profile.recoveryEmail || '—'}</span>
        );

      case 'note':
        return (
          <span className="text-muted-foreground truncate text-[11px]" title={profile.notes || ''}>
            {profile.notes || '—'}
          </span>
        );

      case 'gologinId':
        return <span className="font-mono text-[10px] text-muted-foreground truncate">{profile.gologinId}</span>;

      case 'follows':
        return <span className="font-semibold text-foreground">{formatCompactNumber(profile.followerCount)}</span>;

      case 'likes':
        return <span className="text-muted-foreground">{formatCompactNumber(profile.likeCount)}</span>;

      case 'views':
        return <span className="text-foreground font-medium">{formatCompactNumber(profile.totalViewCount)}</span>;

      case 'views30d':
        return (
          <span className="font-bold text-purple-400 font-mono">
            {formatCompactNumber(profile.thirtyDaysViewCount)}
          </span>
        );

      case 'videos':
        return <span className="text-muted-foreground font-mono">{profile.videoCount || 0}</span>;

      case 'earned':
        return <span className="font-bold text-emerald-400 font-mono">{formatCurrency(profile.earnedAmount)}</span>;

      case 'balance':
        return (
          <span className="font-bold text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-1.5 py-0.5 rounded font-mono">
            {formatCurrency(profile.balanceAmount)}
          </span>
        );

      case 'commission':
        return <span className="font-medium text-emerald-400 font-mono">{formatCurrency(profile.commissionAmount)}</span>;

      case 'rpm':
        return (
          <span className="font-mono font-semibold text-blue-400">
            {profile.rpm ? `$${profile.rpm.toFixed(2)}` : '$0.00'}
          </span>
        );

      case 'paypal':
        return (
          <span className="text-muted-foreground text-[11px] truncate" title={profile.paypalEmail || ''}>
            {profile.paypalEmail || '—'}
          </span>
        );

      case 'vat':
        return profile.vatStatus ? (
          <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-400 text-[10px] font-bold">
            {profile.vatStatus}
          </span>
        ) : (
          <span className="text-muted-foreground">—</span>
        );

      case 'logged':
        return profile.loggedStatus === 'LOGGED_IN' || profile.status === 'LOCKED' ? (
          <span className="text-emerald-400 font-semibold flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span> In
          </span>
        ) : (
          <span className="text-muted-foreground">Out</span>
        );

      case 'cookie':
        return profile.cookieStatus === 'LIVE' ? (
          <span className="text-emerald-400 font-semibold flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span> Live
          </span>
        ) : (
          <span className="text-destructive font-semibold flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-destructive"></span> Exp
          </span>
        );

      case 'status':
        return profile.status === 'LOCKED' ? (
          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-500/10 text-sky-400 border border-sky-500/20 flex items-center gap-1">
            <Snowflake className="w-3 h-3" /> Đóng Băng
          </span>
        ) : (
          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
            Active
          </span>
        );

      case 'kyc':
        return profile.kycStatus === 'DA_KYC' ? (
          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
            Đã KYC
          </span>
        ) : profile.kycStatus === 'DANG_DUYET' ? (
          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/10 text-amber-400 border border-amber-500/20">
            Duyệt
          </span>
        ) : (
          <span className="text-muted-foreground">—</span>
        );

      case 'violations':
        return typeof profile.violationCount === 'number' && profile.violationCount > 0 ? (
          <span className="px-1.5 py-0.5 rounded bg-destructive/10 text-destructive font-bold text-[10px] border border-destructive/20">
            {profile.violationCount} gậy
          </span>
        ) : (
          <span className="text-emerald-400 font-bold text-[10px]">0</span>
        );

      case 'reApply':
        return <span className="text-muted-foreground font-mono text-[11px]">{profile.reApplyDate || '—'}</span>;

      case 'privacy':
        return <span className="text-muted-foreground text-[10px]">{profile.privacyStatus || 'Public'}</span>;

      case 'tiktokShop':
        return profile.shopLinked ? (
          <span className="text-emerald-400 font-bold text-[10px]">Shop ✓</span>
        ) : (
          <span className="text-muted-foreground">—</span>
        );

      default:
        return <span className="text-muted-foreground">—</span>;
    }
  };

  return (
    <div className="flex-1 flex flex-col border border-border/80 rounded-2xl bg-card/40 backdrop-blur-xl overflow-hidden shadow-xl">
      {/* Table Scrollable Wrapper */}
      <div className="overflow-x-auto flex-1 flex flex-col">
        {/* Table Header */}
        <div className="flex items-center px-4 py-3 bg-muted/40 text-muted-foreground uppercase text-[10px] tracking-wider border-b border-border/80 shrink-0 font-semibold select-none min-w-max">
          <div className="w-10 flex items-center justify-center shrink-0">
            <input
              type="checkbox"
              checked={isAllSelected}
              onChange={onSelectAll}
              className="rounded border-border bg-background text-primary focus:ring-0 cursor-pointer"
            />
          </div>

          {activeCols.map((col) => (
            <div
              key={col.id}
              style={{ width: `${col.width}px` }}
              className="px-2 shrink-0 truncate"
            >
              {col.label}
            </div>
          ))}

          <div className="w-36 px-2 text-right shrink-0">Thao Tác</div>
        </div>

        {/* Virtualized Rows Container */}
        <div ref={parentRef} className="flex-1 overflow-y-auto relative min-w-max">
          {profiles.length === 0 ? (
            <div className="h-48 flex flex-col items-center justify-center text-muted-foreground text-xs gap-2">
              <Shield className="w-8 h-8 text-muted-foreground/40" />
              <span>Không tìm thấy profile nào phù hợp</span>
            </div>
          ) : (
            <div
              style={{
                height: `${rowVirtualizer.getTotalSize()}px`,
                width: '100%',
                position: 'relative',
              }}
            >
              {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                const profile = profiles[virtualRow.index];
                const isSelected = selectedIds.includes(profile.id);
                const isLocked = profile.status === 'LOCKED';
                const isUnavailable = profile.status === 'INACTIVE' || profile.status === 'ERROR';
                const isLoading = actionLoading === profile.id;

                return (
                  <div
                    key={profile.id}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      if (onContextMenu) onContextMenu(e, profile);
                    }}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      height: `${virtualRow.size}px`,
                      transform: `translateY(${virtualRow.start}px)`,
                    }}
                    className={`flex items-center px-4 border-b border-border/40 hover:bg-accent/40 transition-colors text-xs select-none ${
                      isSelected ? 'bg-primary/5' : ''
                    }`}
                  >
                    {/* Selection Checkbox */}
                    <div className="w-10 flex items-center justify-center shrink-0">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => onToggleSelect(profile.id)}
                        className="rounded border-border bg-background text-primary focus:ring-0 cursor-pointer"
                      />
                    </div>

                    {/* Dynamic Cells */}
                    {activeCols.map((col) => (
                      <div
                        key={col.id}
                        style={{ width: `${col.width}px` }}
                        onClick={() => {
                          if (col.id === 'name' && onInspectProfile) {
                            onInspectProfile(profile);
                          }
                        }}
                        className={`px-2 shrink-0 truncate flex items-center ${
                          col.id === 'name' ? 'cursor-pointer group' : ''
                        }`}
                      >
                        {renderCell(col, profile, virtualRow.index)}
                      </div>
                    ))}

                    {/* Actions */}
                    <div className="w-36 px-2 flex items-center justify-end gap-1.5 shrink-0">
                      {onContextMenu && (
                        <button
                          onClick={(e) => onContextMenu(e, profile)}
                          title="Mở Menu Quản Lý Trình Duyệt"
                          className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
                        >
                          <MoreVertical className="w-3.5 h-3.5" />
                        </button>
                      )}

                      {onInspectProfile && (
                        <button
                          onClick={() => onInspectProfile(profile)}
                          title="Kiểm tra chi tiết Profile & TikTok Stats"
                          className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                      )}

                      <button
                        disabled={isLoading || isUnavailable || (!canLaunch && !isLocked)}
                        onClick={() => onToggleProfile(profile)}
                        title={!canLaunch && !isLocked ? 'Tài khoản quyền Viewer không thể mở profile' : undefined}
                        className={`h-7 px-3 rounded-lg text-[11px] font-semibold flex items-center gap-1 transition-all disabled:cursor-not-allowed disabled:opacity-50 ${
                          isLocked
                            ? 'bg-destructive/10 text-destructive border border-destructive/20 hover:bg-destructive hover:text-destructive-foreground'
                            : 'bg-primary text-primary-foreground shadow-sm hover:bg-primary/90'
                        }`}
                      >
                        {isLocked ? (
                          <>
                            <Square className="w-3 h-3" />
                            <span>Dừng</span>
                          </>
                        ) : (
                          <>
                            <Play className="w-3 h-3 fill-current" />
                            <span>Mở</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
