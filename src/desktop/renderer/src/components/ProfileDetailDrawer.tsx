import {
  Cookie,
  Cpu,
  ExternalLink,
  Globe,
  Lock,
  Shield,
  Tag,
  X,
} from 'lucide-react';

export interface ProfileDetail {
  id: string;
  gologinId: string;
  name: string;
  status: 'ACTIVE' | 'LOCKED' | 'INACTIVE' | 'ERROR';
  os: string | null;
  browserType: string | null;
  userAgent: string | null;
  screenResolution?: string | null;
  language?: string | null;
  timezone?: string | null;
  webglVendor?: string | null;
  webglRenderer?: string | null;
  tags: string[];
  lastUsedAt: string | null;
  proxy?: {
    protocol: string;
    host: string;
    port: number;
    country?: string | null;
    hasAuth?: boolean;
  } | null;
}

interface ProfileDetailDrawerProps {
  profile: ProfileDetail | null;
  canLaunch?: boolean;
  onClose: () => void;
  onLaunch: (profile: ProfileDetail) => void;
}

function valueOrMissing(value?: string | null): string {
  return value?.trim() || 'Chưa cấu hình';
}

export function ProfileDetailDrawer({
  profile,
  canLaunch = true,
  onClose,
  onLaunch,
}: ProfileDetailDrawerProps) {
  if (!profile) return null;

  const webgl = [profile.webglVendor, profile.webglRenderer]
    .filter((value): value is string => Boolean(value))
    .join(' / ');
  const locale = [profile.language, profile.timezone]
    .filter((value): value is string => Boolean(value))
    .join(' / ');

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60" role="presentation">
      <aside
        aria-label="Chi tiết profile"
        className="flex h-full w-full max-w-lg flex-col border-l border-border bg-card shadow-2xl"
      >
        <header className="flex h-16 shrink-0 items-center justify-between border-b border-border px-5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-primary/20 bg-primary/10 text-primary">
              <Shield className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold text-foreground">{profile.name}</h2>
              <p className="truncate font-mono text-[11px] text-muted-foreground">{profile.gologinId}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-md border border-border px-2 py-1 text-[10px] font-semibold text-muted-foreground">
              {profile.status}
            </span>
            <button
              type="button"
              title="Đóng"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto px-5 py-4 text-xs">
          <section className="border-b border-border py-4 first:pt-0">
            <h3 className="mb-3 flex items-center gap-2 text-xs font-semibold text-foreground">
              <Cpu className="h-4 w-4 text-primary" />
              Fingerprint
            </h3>
            <dl className="grid grid-cols-2 gap-x-5 gap-y-3">
              <div>
                <dt className="text-muted-foreground">Hệ điều hành</dt>
                <dd className="mt-1 font-medium text-foreground">{valueOrMissing(profile.os)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Trình duyệt</dt>
                <dd className="mt-1 font-medium text-foreground">{valueOrMissing(profile.browserType)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Độ phân giải</dt>
                <dd className="mt-1 font-medium text-foreground">{valueOrMissing(profile.screenResolution)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Ngôn ngữ / múi giờ</dt>
                <dd className="mt-1 font-medium text-foreground">{valueOrMissing(locale)}</dd>
              </div>
              <div className="col-span-2 min-w-0">
                <dt className="text-muted-foreground">WebGL</dt>
                <dd className="mt-1 break-words font-mono text-[11px] text-foreground">{valueOrMissing(webgl)}</dd>
              </div>
              <div className="col-span-2 min-w-0">
                <dt className="text-muted-foreground">User agent</dt>
                <dd className="mt-1 break-all font-mono text-[11px] text-foreground">{valueOrMissing(profile.userAgent)}</dd>
              </div>
            </dl>
          </section>

          <section className="border-b border-border py-4">
            <h3 className="mb-3 flex items-center gap-2 text-xs font-semibold text-foreground">
              <Globe className="h-4 w-4 text-emerald-500" />
              Proxy
            </h3>
            {profile.proxy ? (
              <div className="space-y-1">
                <p className="break-all font-mono text-foreground">
                  {profile.proxy.protocol}://{profile.proxy.host}:{profile.proxy.port}
                </p>
                <p className="text-muted-foreground">
                  {profile.proxy.country || 'Không rõ quốc gia'} · {profile.proxy.hasAuth ? 'Có xác thực' : 'Không xác thực'}
                </p>
              </div>
            ) : (
              <p className="text-muted-foreground">Kết nối trực tiếp</p>
            )}
          </section>

          <section className="border-b border-border py-4">
            <h3 className="mb-3 flex items-center gap-2 text-xs font-semibold text-foreground">
              <Cookie className="h-4 w-4 text-amber-500" />
              Cookie
            </h3>
            <div className="flex items-center gap-2 text-muted-foreground">
              <Lock className="h-4 w-4 shrink-0" />
              <span>Dữ liệu được bảo vệ tại Gateway và chỉ cấp trong phiên mở trình duyệt.</span>
            </div>
          </section>

          <section className="py-4">
            <h3 className="mb-3 flex items-center gap-2 text-xs font-semibold text-foreground">
              <Tag className="h-4 w-4 text-primary" />
              Nhãn
            </h3>
            <div className="flex flex-wrap gap-1.5">
              {profile.tags.length > 0 ? profile.tags.map((tag) => (
                <span key={tag} className="rounded-md border border-border bg-secondary px-2 py-1 text-[11px]">
                  {tag}
                </span>
              )) : <span className="text-muted-foreground">Chưa có nhãn</span>}
            </div>
          </section>
        </div>

        <footer className="shrink-0 border-t border-border p-5">
          <button
            type="button"
            disabled={profile.status === 'INACTIVE' || profile.status === 'ERROR' || (!canLaunch && profile.status !== 'LOCKED')}
            onClick={() => onLaunch(profile)}
            title={!canLaunch && profile.status !== 'LOCKED' ? 'Tài khoản quyền Viewer không thể mở profile' : undefined}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-md bg-primary px-4 font-semibold text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ExternalLink className="h-4 w-4" />
            <span>
              {profile.status === 'LOCKED'
                ? 'Dừng profile'
                : profile.status === 'ACTIVE'
                  ? 'Mở profile'
                  : 'Profile không khả dụng'}
            </span>
          </button>
        </footer>
      </aside>
    </div>
  );
}
