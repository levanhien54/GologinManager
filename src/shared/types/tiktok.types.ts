export type TikTokAccountStatus =
  | 'CHUA_CHECK'
  | 'LIVE'
  | 'DIE'
  | 'CHECKPOINT'
  | 'DANG_NUOI'
  | 'READY_UPLOAD'
  | 'LOGGED_OUT'
  | 'APPEALING';

export type TikTokAccountType =
  | 'BETA_REWARDS'
  | 'SHOP_AFFILIATE'
  | 'SELLER_CENTER'
  | 'ADS_AGENCY'
  | 'PERSONAL_BRAND'
  | 'REUP';

export type TikTokKycStatus =
  | 'CHUA_KYC'
  | 'DANG_DUYET'
  | 'DA_KYC'
  | 'KYC_FAILED';

export interface TikTokProfileMetadata {
  // ─── 1. THÔNG TIN CƠ BẢN & MẠNG ──────────────────────────────
  avatarUrl?: string | null;          // Avt
  tiktokUsername?: string | null;     // ID Tiktok (@username)
  tiktokNickname?: string | null;     // Tên kênh hiển thị
  accountType?: TikTokAccountType | string | null; // Type
  country?: string | null;            // QG (US, UK, VN,...)
  email?: string | null;              // Email
  notes?: string | null;              // Note
  uploadFolderPath?: string | null;   // Thư mục upload
  projectName?: string | null;        // Dự án (Project/Group)
  twoFactorSecret?: string | null;    // 2FA Key
  accountPassword?: string | null;    // Mật khẩu
  recoveryEmail?: string | null;      // Email khôi phục

  // ─── 2. CHỈ SỐ PHÁT TRIỂN KÊNH ──────────────────────────────
  followerCount?: number;      // T.Follows
  likeCount?: number;          // T.Like
  totalViewCount?: number;     // T.Views
  thirtyDaysViewCount?: number;// Views(30d)
  videoCount?: number;         // T.Video

  // ─── 3. TÀI CHÍNH & KIẾM TIỀN ────────────────────────────────
  earnedAmount?: number;       // $Earned
  balanceAmount?: number;      // $Balance
  commissionAmount?: number;   // C$
  rpm?: number;                // RPM ($/1k views)
  paypalEmail?: string;        // Paypal
  vatStatus?: string;          // VAT

  // ─── 4. TÌNH TRẠNG & TUÂN THỦ ───────────────────────────────
  loggedStatus?: 'LOGGED_IN' | 'LOGGED_OUT' | 'UNKNOWN'; // Logged
  cookieStatus?: 'LIVE' | 'EXPIRED' | 'UNSET';           // Cookie
  tiktokStatus?: TikTokAccountStatus;                    // Tình trạng
  kycStatus?: TikTokKycStatus;                           // KYC
  violationCount?: number;     // VVP (Số gậy vi phạm)
  reApplyDate?: string;        // Re.Apply (Ngày nộp lại quỹ)
  privacyStatus?: string;      // Privacy (Public/Private/Shadowban)
  shopLinked?: boolean;        // TS (Đã liên kết Shop)
  lastCheckedAt?: string;
}

export type TikTokContextMenuAction =
  | 'OPEN_DASHBOARD'
  | 'EDIT_ACCOUNT_INFO'
  | 'LOGIN_ACCOUNT'
  | 'OPEN_BROWSER'
  | 'MARK_LOGGED_OUT'
  | 'MARK_LOGGED_IN'
  | 'RE_FINGERPRINT'
  | 'FREEZE_PROFILE'
  | 'UNFREEZE_PROFILE'
  | 'SET_TIKTOK_COOKIES'
  | 'CLEAR_BROWSER_CACHE'
  | 'RESET_BROWSER'
  | 'KILL_COOKIES'
  | 'LOGIN_PAYPAL_COOKIE'
  | 'SYNC_AVATAR_SERVER'
  | 'APPEAL_CHECKPOINT'
  | 'COPY_2FA_CODE'
  | 'AUTO_FILL_2FA'
  | 'COPY_UID_PASS_2FA_COOKIE'
  | 'COPY_COOKIE_RAW'
  | 'COPY_PROXY'
  | 'EXPORT_SELECTED'
  | 'MOVE_TO_BOTTOM'
  | 'DELETE_ACCOUNT';

export interface ColumnDefinition {
  id: string;
  label: string;
  category: 'basic' | 'metrics' | 'finance' | 'status';
  defaultVisible: boolean;
  width: number;
}

export const ALL_TIKTOK_COLUMNS: ColumnDefinition[] = [
  // Nhóm 1: Cơ bản
  { id: 'stt', label: 'STT', category: 'basic', defaultVisible: true, width: 48 },
  { id: 'avatar', label: 'Avt', category: 'basic', defaultVisible: true, width: 44 },
  { id: 'name', label: 'Tên hồ sơ', category: 'basic', defaultVisible: true, width: 170 },
  { id: 'tiktokId', label: 'ID Tiktok', category: 'basic', defaultVisible: true, width: 140 },
  { id: 'country', label: 'QG', category: 'basic', defaultVisible: true, width: 64 },
  { id: 'accountType', label: 'Type', category: 'basic', defaultVisible: true, width: 110 },
  { id: 'project', label: 'Dự án', category: 'basic', defaultVisible: false, width: 110 },
  { id: 'proxy', label: 'Proxy', category: 'basic', defaultVisible: true, width: 160 },
  { id: 'uploadFolder', label: 'Thư mục upload', category: 'basic', defaultVisible: true, width: 160 },
  { id: 'email', label: 'Email', category: 'basic', defaultVisible: true, width: 140 },
  { id: 'note', label: 'Note', category: 'basic', defaultVisible: true, width: 140 },
  { id: 'gologinId', label: 'GL', category: 'basic', defaultVisible: false, width: 100 },

  // Nhóm 2: Chỉ số phát triển
  { id: 'follows', label: 'T.Follows', category: 'metrics', defaultVisible: true, width: 90 },
  { id: 'likes', label: 'T.Like', category: 'metrics', defaultVisible: false, width: 85 },
  { id: 'views', label: 'T.Views', category: 'metrics', defaultVisible: true, width: 90 },
  { id: 'views30d', label: 'Views(30d)', category: 'metrics', defaultVisible: true, width: 100 },
  { id: 'videos', label: 'T.Video', category: 'metrics', defaultVisible: true, width: 80 },

  // Nhóm 3: Tài chính
  { id: 'earned', label: '$Earned', category: 'finance', defaultVisible: true, width: 95 },
  { id: 'balance', label: '$Balance', category: 'finance', defaultVisible: true, width: 95 },
  { id: 'commission', label: 'C$', category: 'finance', defaultVisible: true, width: 90 },
  { id: 'rpm', label: 'RPM', category: 'finance', defaultVisible: true, width: 75 },
  { id: 'paypal', label: 'Paypal', category: 'finance', defaultVisible: true, width: 130 },
  { id: 'vat', label: 'VAT', category: 'finance', defaultVisible: true, width: 80 },

  // Nhóm 4: Tình trạng & Tuân thủ
  { id: 'logged', label: 'Logged', category: 'status', defaultVisible: true, width: 85 },
  { id: 'cookie', label: 'Cookie', category: 'status', defaultVisible: true, width: 85 },
  { id: 'status', label: 'Tình trạng', category: 'status', defaultVisible: true, width: 100 },
  { id: 'kyc', label: 'KYC', category: 'status', defaultVisible: true, width: 85 },
  { id: 'violations', label: 'VVP', category: 'status', defaultVisible: true, width: 70 },
  { id: 'reApply', label: 'Re.Apply', category: 'status', defaultVisible: true, width: 95 },
  { id: 'privacy', label: 'Privacy', category: 'status', defaultVisible: true, width: 85 },
  { id: 'tiktokShop', label: 'TS', category: 'status', defaultVisible: true, width: 65 },
];
