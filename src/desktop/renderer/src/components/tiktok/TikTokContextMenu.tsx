import { useState, useEffect, useRef } from 'react';
import { useCan } from '@refinedev/core';
import {
  Sparkles,
  Globe,
  User,
  Settings,
  Smartphone,
  Copy,
  ListOrdered,
  Music,
  Files,
  FolderUp,
  FolderInput,
  FolderSync,
  RefreshCw,
  Download,
  ArrowDown,
  Trash2,
  ChevronRight,
  Edit,
  LogIn,
  LogOut,
  Fingerprint,
  Cookie,
  Database,
  RotateCcw,
  Skull,
  CreditCard,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Clock,
  Snowflake,
  Flame,
  Key,
} from 'lucide-react';
import { TikTokContextMenuAction } from '../../../../../shared/types/tiktok.types';

interface TikTokContextMenuProps {
  x: number;
  y: number;
  profile: { id: string; status?: string };
  sessionScope: string;
  onClose: () => void;
  onAction: (action: TikTokContextMenuAction, payload?: Record<string, unknown>) => void;
}

export function TikTokContextMenu({
  x,
  y,
  profile,
  sessionScope,
  onClose,
  onAction,
}: TikTokContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [activeSubmenu, setActiveSubmenu] = useState<string | null>(null);
  const editAccess = useCan({
    resource: 'profiles',
    action: 'edit',
    params: { id: profile.id },
    queryOptions: {
      queryKey: ['access', 'profiles', 'edit', profile.id, sessionScope],
      gcTime: 0,
    },
  });
  const deleteAccess = useCan({
    resource: 'profiles',
    action: 'delete',
    params: { id: profile.id },
    queryOptions: {
      queryKey: ['access', 'profiles', 'delete', profile.id, sessionScope],
      gcTime: 0,
    },
  });
  const launchAccess = useCan({
    resource: 'profiles',
    action: 'launch',
    params: { id: profile.id },
    queryOptions: {
      queryKey: ['access', 'profiles', 'launch', profile.id, sessionScope],
      gcTime: 0,
    },
  });
  const canEdit = editAccess.data?.can === true;
  const canDelete = deleteAccess.data?.can === true;
  const canLaunch = launchAccess.data?.can === true;

  // Close menu on click outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    window.addEventListener('mousedown', handleClickOutside);
    return () => window.removeEventListener('mousedown', handleClickOutside);
  }, [onClose]);

  // Adjust positioning if near edge of screen
  const menuWidth = 320;
  const menuHeight = 520;
  const adjustedX = x + menuWidth > window.innerWidth ? window.innerWidth - menuWidth - 10 : x;
  const adjustedY = y + menuHeight > window.innerHeight ? Math.max(10, window.innerHeight - menuHeight - 10) : y;

  return (
    <div
      ref={menuRef}
      style={{ top: `${adjustedY}px`, left: `${adjustedX}px` }}
      className="fixed z-50 w-80 bg-slate-900/95 backdrop-blur-2xl border border-border/80 text-foreground rounded-xl shadow-2xl py-1.5 text-xs select-none font-sans animate-in fade-in zoom-in-95 duration-150"
    >
      {/* 0. Bảng chức năng trình duyệt */}
      <button
        onClick={() => {
          onAction('OPEN_DASHBOARD');
          onClose();
        }}
        className="w-full px-3 py-1.5 hover:bg-primary/20 hover:text-primary flex items-center gap-2.5 text-left text-foreground transition-colors"
      >
        <Sparkles className="w-4 h-4 text-primary" />
        <span>0. Bảng chức năng trình duyệt</span>
      </button>

      {/* 1. Tính năng trình duyệt (Has Submenu) */}
      <div
        className="relative"
        onMouseEnter={() => setActiveSubmenu('browser')}
        onMouseLeave={() => setActiveSubmenu(null)}
      >
        <div className="w-full px-3 py-1.5 hover:bg-primary/20 hover:text-primary flex items-center justify-between cursor-pointer text-foreground transition-colors">
          <div className="flex items-center gap-2.5">
            <Globe className="w-4 h-4 text-emerald-400" />
            <span className="font-semibold text-emerald-400">1. Tính năng trình duyệt</span>
          </div>
          <ChevronRight className="w-3.5 h-3.5 text-muted-foreground" />
        </div>

        {/* Submenu: 1. Tính năng trình duyệt */}
        {activeSubmenu === 'browser' && (
          <div className="absolute left-full top-0 ml-1 w-80 bg-slate-900/95 backdrop-blur-2xl border border-border/80 text-foreground rounded-xl shadow-2xl py-1.5 text-xs animate-in fade-in duration-150">
            <button
              onClick={() => {
                onAction('EDIT_ACCOUNT_INFO');
                onClose();
              }}
              className="w-full px-3 py-1.5 hover:bg-primary/20 hover:text-primary flex items-center gap-2 text-left"
            >
              <Edit className="w-3.5 h-3.5 text-blue-400" />
              <span>1. Đổi thông tin tài khoản</span>
            </button>

            <button
              disabled={!canLaunch}
              onClick={() => {
                onAction('LOGIN_ACCOUNT');
                onClose();
              }}
              className={`w-full px-3 py-1.5 hover:bg-primary/20 hover:text-primary flex items-center gap-2 text-left ${
                !canLaunch ? 'opacity-40 cursor-not-allowed' : ''
              }`}
            >
              <LogIn className="w-3.5 h-3.5 text-emerald-400" />
              <span>2. Đăng nhập tài khoản này</span>
            </button>

            <button
              disabled={!canLaunch}
              onClick={() => {
                onAction('OPEN_BROWSER');
                onClose();
              }}
              className={`w-full px-3 py-1.5 hover:bg-primary/20 hover:text-primary flex items-center gap-2 text-left ${
                !canLaunch ? 'opacity-40 cursor-not-allowed' : ''
              }`}
            >
              <Globe className="w-3.5 h-3.5 text-primary" />
              <span>3. Mở trình duyệt tài khoản này</span>
            </button>

            <button
              onClick={() => {
                onAction('MARK_LOGGED_OUT');
                onClose();
              }}
              className="w-full px-3 py-1.5 hover:bg-primary/20 hover:text-primary flex items-center gap-2 text-left"
            >
              <LogOut className="w-3.5 h-3.5 text-amber-400" />
              <span>4. Tôi thấy tài khoản này đã bị đăng xuất</span>
            </button>

            <button
              onClick={() => {
                onAction('MARK_LOGGED_IN');
                onClose();
              }}
              className="w-full px-3 py-1.5 hover:bg-primary/20 hover:text-primary flex items-center gap-2 text-left"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              <span>5. Tôi đã tự đăng nhập tài khoản này</span>
            </button>

            <div className="h-px bg-border/60 my-1"></div>

            <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Browser tools (Admin & Quản lý)
            </div>

            <button
              disabled={!canEdit}
              onClick={() => {
                onAction('RE_FINGERPRINT');
                onClose();
              }}
              className={`w-full px-3 py-1.5 hover:bg-primary/20 hover:text-primary flex items-center gap-2 text-left ${
                !canEdit ? 'opacity-40 cursor-not-allowed' : ''
              }`}
            >
              <Fingerprint className="w-3.5 h-3.5 text-purple-400" />
              <span className="font-medium text-slate-100">6. Re-Fingerprint trình duyệt(Undetected)</span>
            </button>

            <button
              onClick={() => {
                onAction('CLEAR_BROWSER_CACHE');
                onClose();
              }}
              className="w-full px-3 py-1.5 hover:bg-primary/20 hover:text-primary flex items-center gap-2 text-left"
            >
              <Database className="w-3.5 h-3.5 text-cyan-400" />
              <span>7. Dọn dẹp cache trình duyệt</span>
            </button>

            {profile.status === 'LOCKED' ? (
              <button
                disabled={!canEdit}
                onClick={() => {
                  onAction('UNFREEZE_PROFILE');
                  onClose();
                }}
                className={`w-full px-3 py-1.5 hover:bg-amber-500/20 hover:text-amber-300 flex items-center gap-2 text-left text-amber-400 ${
                  !canEdit ? 'opacity-40 cursor-not-allowed' : ''
                }`}
              >
                <Flame className="w-3.5 h-3.5" />
                <span>8. Mở khóa đóng băng profile</span>
              </button>
            ) : (
              <button
                disabled={!canEdit}
                onClick={() => {
                  onAction('FREEZE_PROFILE');
                  onClose();
                }}
                className={`w-full px-3 py-1.5 hover:bg-sky-500/20 hover:text-sky-300 flex items-center gap-2 text-left text-sky-400 ${
                  !canEdit ? 'opacity-40 cursor-not-allowed' : ''
                }`}
              >
                <Snowflake className="w-3.5 h-3.5" />
                <span>8. Đóng băng trình duyệt (Chặn user mở)</span>
              </button>
            )}

            <button
              disabled={!canEdit}
              onClick={() => {
                onAction('SET_TIKTOK_COOKIES');
                onClose();
              }}
              className={`w-full px-3 py-1.5 hover:bg-primary/20 hover:text-primary flex items-center gap-2 text-left ${
                !canEdit ? 'opacity-40 cursor-not-allowed' : ''
              }`}
            >
              <Cookie className="w-3.5 h-3.5 text-amber-400" />
              <span>9. Set cookie tài khoản TikTok</span>
            </button>

            <button
              disabled={!canEdit}
              onClick={() => {
                onAction('RESET_BROWSER');
                onClose();
              }}
              className={`w-full px-3 py-1.5 hover:bg-primary/20 hover:text-primary flex items-center gap-2 text-left ${
                !canEdit ? 'opacity-40 cursor-not-allowed' : ''
              }`}
            >
              <RotateCcw className="w-3.5 h-3.5 text-rose-400" />
              <span>10. Reset trình duyệt</span>
            </button>

            <button
              disabled={!canEdit}
              onClick={() => {
                onAction('KILL_COOKIES');
                onClose();
              }}
              className={`w-full px-3 py-1.5 hover:bg-destructive/20 hover:text-destructive flex items-center gap-2 text-left text-destructive ${
                !canEdit ? 'opacity-40 cursor-not-allowed' : ''
              }`}
            >
              <Skull className="w-3.5 h-3.5" />
              <span>11. Làm COOKIE các tài khoản này DIE</span>
            </button>

            <button
              onClick={() => {
                onAction('LOGIN_PAYPAL_COOKIE');
                onClose();
              }}
              className="w-full px-3 py-1.5 hover:bg-primary/20 hover:text-primary flex items-center gap-2 text-left text-blue-400"
            >
              <CreditCard className="w-3.5 h-3.5" />
              <span>12. Đăng nhập Paypal bằng cookie (Pro)</span>
            </button>
          </div>
        )}
      </div>

      {/* 2. Tính năng tài khoản */}
      <div
        className="relative"
        onMouseEnter={() => setActiveSubmenu('account')}
        onMouseLeave={() => setActiveSubmenu(null)}
      >
        <div className="w-full px-3 py-1.5 hover:bg-primary/20 hover:text-primary flex items-center justify-between cursor-pointer text-foreground transition-colors">
          <div className="flex items-center gap-2.5">
            <User className="w-4 h-4 text-blue-400" />
            <span>2. Tính năng tài khoản</span>
          </div>
          <ChevronRight className="w-3.5 h-3.5 text-muted-foreground" />
        </div>

        {activeSubmenu === 'account' && (
          <div className="absolute left-full top-0 ml-1 w-64 bg-slate-900/95 backdrop-blur-2xl border border-border/80 text-foreground rounded-xl shadow-2xl py-1.5 text-xs">
            <button
              onClick={() => {
                onAction('SYNC_AVATAR_SERVER');
                onClose();
              }}
              className="w-full px-3 py-1.5 hover:bg-primary/20 flex items-center gap-2 text-left"
            >
              <RefreshCw className="w-3.5 h-3.5 text-emerald-400" />
              <span>Cập nhật ID & Avatar từ TikTok</span>
            </button>
            <button
              onClick={() => {
                onAction('APPEAL_CHECKPOINT');
                onClose();
              }}
              className="w-full px-3 py-1.5 hover:bg-primary/20 flex items-center gap-2 text-left"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-amber-400" />
              <span>Kháng nghị Checkpoint</span>
            </button>
            <button
              onClick={() => {
                onAction('COPY_2FA_CODE');
                onClose();
              }}
              className="w-full px-3 py-1.5 hover:bg-primary/20 flex items-center gap-2 text-left text-amber-400"
            >
              <Key className="w-3.5 h-3.5" />
              <span>Lấy & Sao chép mã 2FA (TOTP)</span>
            </button>
            <button
              onClick={() => {
                onAction('AUTO_FILL_2FA');
                onClose();
              }}
              className="w-full px-3 py-1.5 hover:bg-primary/20 flex items-center gap-2 text-left text-indigo-400"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Tự động điền 2FA vào Orbita</span>
            </button>
          </div>
        )}
      </div>

      {/* 3. Set trạng thái tài khoản */}
      <div
        className="relative"
        onMouseEnter={() => setActiveSubmenu('status')}
        onMouseLeave={() => setActiveSubmenu(null)}
      >
        <div className="w-full px-3 py-1.5 hover:bg-primary/20 hover:text-primary flex items-center justify-between cursor-pointer text-foreground transition-colors">
          <div className="flex items-center gap-2.5">
            <Settings className="w-4 h-4 text-purple-400" />
            <span>3. Set trạng thái tài khoản</span>
          </div>
          <ChevronRight className="w-3.5 h-3.5 text-muted-foreground" />
        </div>

        {activeSubmenu === 'status' && (
          <div className="absolute left-full top-0 ml-1 w-56 bg-slate-900/95 backdrop-blur-2xl border border-border/80 text-foreground rounded-xl shadow-2xl py-1.5 text-xs">
            <button
              onClick={() => {
                onAction('EDIT_ACCOUNT_INFO', { status: 'LIVE' });
                onClose();
              }}
              className="w-full px-3 py-1.5 hover:bg-emerald-500/20 text-emerald-400 flex items-center gap-2 text-left"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Live (Hoạt động tốt)</span>
            </button>
            <button
              onClick={() => {
                onAction('EDIT_ACCOUNT_INFO', { status: 'DANG_NUOI' });
                onClose();
              }}
              className="w-full px-3 py-1.5 hover:bg-blue-500/20 text-blue-400 flex items-center gap-2 text-left"
            >
              <Clock className="w-3.5 h-3.5" />
              <span>Đang nuôi</span>
            </button>
            <button
              onClick={() => {
                onAction('EDIT_ACCOUNT_INFO', { status: 'CHECKPOINT' });
                onClose();
              }}
              className="w-full px-3 py-1.5 hover:bg-amber-500/20 text-amber-400 flex items-center gap-2 text-left"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>Checkpoint</span>
            </button>
            <button
              onClick={() => {
                onAction('EDIT_ACCOUNT_INFO', { status: 'DIE' });
                onClose();
              }}
              className="w-full px-3 py-1.5 hover:bg-destructive/20 text-destructive flex items-center gap-2 text-left"
            >
              <XCircle className="w-3.5 h-3.5" />
              <span>Die (Khóa vĩnh viễn)</span>
            </button>
          </div>
        )}
      </div>

      {/* 4. Tính năng phone */}
      <button className="w-full px-3 py-1.5 text-muted-foreground flex items-center gap-2.5 text-left opacity-60 cursor-not-allowed">
        <Smartphone className="w-4 h-4" />
        <span>4. Tính năng phone (Thử nghiệm)</span>
      </button>

      {/* 5. Copy thông tin */}
      <div
        className="relative"
        onMouseEnter={() => setActiveSubmenu('copy')}
        onMouseLeave={() => setActiveSubmenu(null)}
      >
        <div className="w-full px-3 py-1.5 hover:bg-primary/20 hover:text-primary flex items-center justify-between cursor-pointer text-foreground transition-colors">
          <div className="flex items-center gap-2.5">
            <Copy className="w-4 h-4 text-cyan-400" />
            <span>5. Copy thông tin</span>
          </div>
          <ChevronRight className="w-3.5 h-3.5 text-muted-foreground" />
        </div>

        {activeSubmenu === 'copy' && (
          <div className="absolute left-full top-0 ml-1 w-64 bg-slate-900/95 backdrop-blur-2xl border border-border/80 text-foreground rounded-xl shadow-2xl py-1.5 text-xs">
            <button
              onClick={() => {
                onAction('COPY_UID_PASS_2FA_COOKIE');
                onClose();
              }}
              className="w-full px-3 py-1.5 hover:bg-primary/20 flex items-center gap-2 text-left font-mono"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Copy UID|Pass|2FA|Cookie</span>
            </button>
            <button
              onClick={() => {
                onAction('COPY_COOKIE_RAW');
                onClose();
              }}
              className="w-full px-3 py-1.5 hover:bg-primary/20 flex items-center gap-2 text-left font-mono"
            >
              <Cookie className="w-3.5 h-3.5" />
              <span>Copy Cookie RAW</span>
            </button>
            <button
              onClick={() => {
                onAction('COPY_PROXY');
                onClose();
              }}
              className="w-full px-3 py-1.5 hover:bg-primary/20 flex items-center gap-2 text-left font-mono"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>Copy Proxy</span>
            </button>
          </div>
        )}
      </div>

      <div className="h-px bg-border/60 my-1"></div>

      {/* 6. Load vào hàng chờ */}
      <button
        onClick={() => {
          onAction('OPEN_DASHBOARD');
          onClose();
        }}
        className="w-full px-3 py-1.5 hover:bg-primary/20 flex items-center gap-2.5 text-left text-foreground"
      >
        <ListOrdered className="w-4 h-4 text-amber-400" />
        <span>6. Load vào hàng chờ automation</span>
      </button>

      {/* 7. Thêm danh sách nhạc lách */}
      <button className="w-full px-3 py-1.5 hover:bg-primary/20 flex items-center gap-2.5 text-left text-foreground">
        <Music className="w-4 h-4 text-pink-400" />
        <span>8. Thêm danh sách nhạc lách</span>
      </button>

      {/* 9. Load nhiều file cho tài khoản */}
      <button className="w-full px-3 py-1.5 hover:bg-primary/20 flex items-center gap-2.5 text-left text-foreground">
        <Files className="w-4 h-4 text-sky-400" />
        <span>9. Load nhiều file cho tài khoản</span>
      </button>

      {/* 10. Chọn thư mục upload */}
      <button className="w-full px-3 py-1.5 hover:bg-primary/20 flex items-center gap-2.5 text-left text-foreground">
        <FolderUp className="w-4 h-4 text-orange-400" />
        <span>10. Chọn thư mục upload video</span>
      </button>

      {/* 11. Load lần lượt thư mục account */}
      <button className="w-full px-3 py-1.5 hover:bg-primary/20 flex items-center gap-2.5 text-left text-foreground">
        <FolderInput className="w-4 h-4 text-yellow-400" />
        <span>11. Load lần lượt thư mục account</span>
      </button>

      {/* 12. Chuyển sang dự án khác */}
      <button className="w-full px-3 py-1.5 hover:bg-primary/20 flex items-center gap-2.5 text-left text-foreground">
        <FolderSync className="w-4 h-4 text-teal-400" />
        <span>12. Chuyển sang nhóm dự án khác</span>
      </button>

      {/* 13. Cập nhật ID và Avatar từ Server Tiktok */}
      <button
        onClick={() => {
          onAction('SYNC_AVATAR_SERVER');
          onClose();
        }}
        className="w-full px-3 py-1.5 hover:bg-primary/20 flex items-center gap-2.5 text-left text-foreground"
      >
        <RefreshCw className="w-4 h-4 text-emerald-400" />
        <span>13. Cập nhật ID và Avatar từ Server TikTok</span>
      </button>

      {/* 14. Xuất thông tin các account đã chọn */}
      <button
        onClick={() => {
          onAction('EXPORT_SELECTED');
          onClose();
        }}
        className="w-full px-3 py-1.5 hover:bg-primary/20 flex items-center gap-2.5 text-left text-foreground"
      >
        <Download className="w-4 h-4 text-blue-400" />
        <span>14. Xuất thông tin account (Excel/TXT)</span>
      </button>

      {/* 15. Đưa nhanh vị trí xuống cuối */}
      <button
        onClick={() => {
          onAction('MOVE_TO_BOTTOM');
          onClose();
        }}
        className="w-full px-3 py-1.5 hover:bg-primary/20 flex items-center gap-2.5 text-left text-foreground"
      >
        <ArrowDown className="w-4 h-4 text-gray-400" />
        <span>15. Đưa nhanh vị trí xuống cuối bảng</span>
      </button>

      <div className="h-px bg-border/60 my-1"></div>

      {/* 16. Archive this account */}
      <button
        disabled={!canDelete}
        onClick={() => {
          onAction('DELETE_ACCOUNT');
          onClose();
        }}
        className={`w-full px-3 py-1.5 hover:bg-destructive/20 text-destructive flex items-center gap-2.5 text-left font-semibold ${
          !canDelete ? 'opacity-40 cursor-not-allowed' : ''
        }`}
      >
        <Trash2 className="w-4 h-4" />
        <span>16. Lưu trữ account (Admin)</span>
      </button>
    </div>
  );
}
