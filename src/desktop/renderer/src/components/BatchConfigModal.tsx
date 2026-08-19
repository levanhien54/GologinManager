import React, { useState, useMemo } from 'react';
import axios from 'axios';
import { toast } from 'sonner';
import {
  Globe,
  FolderTree,
  Tag,
  Fingerprint,
  X,
  Check,
  Shuffle,
  Layers,
  Sparkles,
} from 'lucide-react';

interface ProxyOption {
  id: string;
  host: string;
  port: number;
  protocol: string;
  country?: string | null;
  status: string;
}

interface GroupOption {
  id: string;
  name: string;
  color?: string | null;
}

interface BatchConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedProfileIds: string[];
  onConfigApplied: () => void;
}

const API_BASE = (import.meta.env.VITE_API_GATEWAY_URL || 'http://localhost:4000/api/v1').replace(/\/$/, '');

export function BatchConfigModal({
  isOpen,
  onClose,
  selectedProfileIds,
  onConfigApplied,
}: BatchConfigModalProps) {
  const [activeTab, setActiveTab] = useState<'proxy' | 'group' | 'tags' | 'fingerprint'>('proxy');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  // Data lists
  const [proxies, setProxies] = useState<ProxyOption[]>([]);
  const [groups, setGroups] = useState<GroupOption[]>([]);

  // Proxy tab state
  const [proxyMode, setProxyMode] = useState<'SPECIFIC' | 'AUTO_POOL' | 'UNASSIGN'>('SPECIFIC');
  const [selectedProxyId, setSelectedProxyId] = useState<string>('');

  // Group tab state
  const [selectedGroupId, setSelectedGroupId] = useState<string>('');

  // Tags tab state
  const [tagMode, setTagMode] = useState<'ADD' | 'REMOVE' | 'SET'>('ADD');
  const [tagsInput, setTagsInput] = useState<string>('');

  // Fingerprint tab state
  const [fingerprintOs, setFingerprintOs] = useState<'win' | 'mac' | 'lin' | 'android'>('win');

  const authHeaders = useMemo(() => {
    const token = localStorage.getItem('access_token') || localStorage.getItem('gologin_access_token');
    return token ? { Authorization: `Bearer ${token}` } : {};
  }, []);

  // Fetch proxies and groups when modal opens
  React.useEffect(() => {
    if (!isOpen) return;

    const loadData = async () => {
      try {
        const [proxyRes, groupRes] = await Promise.allSettled([
          axios.get(`${API_BASE}/proxies?limit=200`, { headers: authHeaders }),
          axios.get(`${API_BASE}/groups`, { headers: authHeaders }),
        ]);

        if (proxyRes.status === 'fulfilled') {
          const list = proxyRes.value.data?.data || proxyRes.value.data?.items || proxyRes.value.data || [];
          setProxies(Array.isArray(list) ? list : []);
        }
        if (groupRes.status === 'fulfilled') {
          const list = groupRes.value.data?.data || groupRes.value.data?.items || groupRes.value.data || [];
          setGroups(Array.isArray(list) ? list : []);
        }
      } catch (err) {
        console.warn('[BatchConfig] Load data failed', err);
      }
    };

    void loadData();
  }, [isOpen, authHeaders]);

  if (!isOpen) return null;

  const count = selectedProfileIds.length;

  const handleApply = async () => {
    if (count === 0) return;
    setIsSubmitting(true);

    try {
      if (activeTab === 'proxy') {
        if (proxyMode === 'SPECIFIC' && !selectedProxyId) {
          toast.error('Vui lòng chọn Proxy đích hoặc đổi sang chế độ Tự động phân bổ');
          setIsSubmitting(false);
          return;
        }

        const payload = {
          profileIds: selectedProfileIds,
          proxyId: proxyMode === 'SPECIFIC' ? selectedProxyId : null,
          autoAssignFromPool: proxyMode === 'AUTO_POOL',
        };

        const res = await axios.post(`${API_BASE}/profiles/batch-assign-proxy`, payload, { headers: authHeaders });
        if (res.data?.success) {
          toast.success(res.data.message || `Đã cập nhật Proxy cho ${count} profile`);
          onConfigApplied();
          onClose();
        } else {
          toast.error(res.data?.message || 'Gán Proxy thất bại');
        }
      } else if (activeTab === 'group') {
        const payload = {
          profileIds: selectedProfileIds,
          groupId: selectedGroupId ? selectedGroupId : null,
        };

        const res = await axios.post(`${API_BASE}/profiles/batch-assign-group`, payload, { headers: authHeaders });
        if (res.data?.success) {
          toast.success(res.data.message || `Đã cập nhật Nhóm cho ${count} profile`);
          onConfigApplied();
          onClose();
        } else {
          toast.error(res.data?.message || 'Gán Nhóm thất bại');
        }
      } else if (activeTab === 'tags') {
        const parsedTags = tagsInput
          .split(/[,;\n]/)
          .map((t) => t.trim())
          .filter((t) => t.length > 0);

        if (parsedTags.length === 0 && tagMode !== 'SET') {
          toast.error('Vui lòng nhập ít nhất 1 thẻ Tag');
          setIsSubmitting(false);
          return;
        }

        const payload = {
          profileIds: selectedProfileIds,
          tags: parsedTags,
          mode: tagMode,
        };

        const res = await axios.post(`${API_BASE}/profiles/batch-update-tags`, payload, { headers: authHeaders });
        if (res.data?.success) {
          toast.success(res.data.message || `Đã cập nhật Tags cho ${count} profile`);
          onConfigApplied();
          onClose();
        } else {
          toast.error(res.data?.message || 'Cập nhật Tags thất bại');
        }
      } else if (activeTab === 'fingerprint') {
        const res = await axios.post(
          `${API_BASE}/profiles/batch-re-fingerprint`,
          { profileIds: selectedProfileIds, os: fingerprintOs },
          { headers: authHeaders }
        );

        if (res.data?.success) {
          toast.success(`Đã tạo mới vân tay (${fingerprintOs.toUpperCase()}) thành công cho ${count} profile!`);
          onConfigApplied();
          onClose();
        } else {
          toast.error(res.data?.message || 'Thay đổi vân tay thất bại');
        }
      }
    } catch (err: unknown) {
      toast.error('Lỗi khi thực hiện cấu hình hàng loạt', {
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md animate-in fade-in duration-200">
      <div className="w-full max-w-2xl flex flex-col rounded-2xl border border-border/80 bg-card shadow-2xl text-foreground overflow-hidden">
        {/* Header */}
        <div className="h-16 px-6 border-b border-border/80 flex items-center justify-between shrink-0 bg-card/60">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-bold text-sm text-foreground">Cấu Hình Hàng Loạt Profile</h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-primary/10 text-primary border border-primary/20">
                  {count} profile đã chọn
                </span>
              </div>
              <p className="text-xs text-muted-foreground">
                Gán Proxy, gán Nhóm, cập nhật Tags hoặc tạo mới Vân tay đồng loạt
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-2 rounded-xl bg-background border border-border hover:bg-accent text-muted-foreground hover:text-foreground transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="border-b border-border/80 px-6 flex items-center gap-2 bg-card/30 shrink-0">
          <button
            onClick={() => setActiveTab('proxy')}
            className={`px-4 py-2.5 text-xs font-semibold border-b-2 flex items-center gap-2 transition ${
              activeTab === 'proxy'
                ? 'border-cyan-400 text-cyan-400'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            <span>Gán Proxy</span>
          </button>

          <button
            onClick={() => setActiveTab('group')}
            className={`px-4 py-2.5 text-xs font-semibold border-b-2 flex items-center gap-2 transition ${
              activeTab === 'group'
                ? 'border-cyan-400 text-cyan-400'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            <FolderTree className="w-3.5 h-3.5" />
            <span>Gán Nhóm</span>
          </button>

          <button
            onClick={() => setActiveTab('tags')}
            className={`px-4 py-2.5 text-xs font-semibold border-b-2 flex items-center gap-2 transition ${
              activeTab === 'tags'
                ? 'border-cyan-400 text-cyan-400'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            <Tag className="w-3.5 h-3.5" />
            <span>Quản Lý Tags</span>
          </button>

          <button
            onClick={() => setActiveTab('fingerprint')}
            className={`px-4 py-2.5 text-xs font-semibold border-b-2 flex items-center gap-2 transition ${
              activeTab === 'fingerprint'
                ? 'border-cyan-400 text-cyan-400'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            <Fingerprint className="w-3.5 h-3.5" />
            <span>Đổi Vân Tay (Re-Fingerprint)</span>
          </button>
        </div>

        {/* Tab Body */}
        <div className="p-6 space-y-5">
          {/* ─── TAB 1: PROXY ──────────────────────────────────────────────── */}
          {activeTab === 'proxy' && (
            <div className="space-y-4">
              <div className="space-y-2">
                <label className="text-xs font-bold text-foreground">Chọn phương thức gán Proxy:</label>
                <div className="grid grid-cols-3 gap-3">
                  <button
                    type="button"
                    onClick={() => setProxyMode('SPECIFIC')}
                    className={`p-3 rounded-xl border text-left text-xs transition ${
                      proxyMode === 'SPECIFIC'
                        ? 'border-cyan-400 bg-cyan-500/10 text-foreground font-semibold'
                        : 'border-border bg-background hover:bg-accent text-muted-foreground'
                    }`}
                  >
                    <Globe className="w-4 h-4 text-cyan-400 mb-1.5" />
                    <div>Chọn 1 Proxy Cố Định</div>
                    <div className="text-[10px] text-muted-foreground font-normal">Gán cùng 1 proxy cho tất cả</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setProxyMode('AUTO_POOL')}
                    className={`p-3 rounded-xl border text-left text-xs transition ${
                      proxyMode === 'AUTO_POOL'
                        ? 'border-emerald-400 bg-emerald-500/10 text-foreground font-semibold'
                        : 'border-border bg-background hover:bg-accent text-muted-foreground'
                    }`}
                  >
                    <Shuffle className="w-4 h-4 text-emerald-400 mb-1.5" />
                    <div>Phân Bổ Từ Pool</div>
                    <div className="text-[10px] text-muted-foreground font-normal">Chia đều proxy đang sống (Active)</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setProxyMode('UNASSIGN')}
                    className={`p-3 rounded-xl border text-left text-xs transition ${
                      proxyMode === 'UNASSIGN'
                        ? 'border-red-400 bg-red-500/10 text-foreground font-semibold'
                        : 'border-border bg-background hover:bg-accent text-muted-foreground'
                    }`}
                  >
                    <X className="w-4 h-4 text-red-400 mb-1.5" />
                    <div>Gỡ Bỏ Proxy (Direct)</div>
                    <div className="text-[10px] text-muted-foreground font-normal">Chạy mạng trực tiếp không proxy</div>
                  </button>
                </div>
              </div>

              {proxyMode === 'SPECIFIC' && (
                <div className="space-y-2">
                  <label className="text-xs font-bold text-foreground">Chọn Proxy đích:</label>
                  <select
                    value={selectedProxyId}
                    onChange={(e) => setSelectedProxyId(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl bg-background border border-border text-xs focus:outline-none focus:ring-1 focus:ring-cyan-400"
                  >
                    <option value="">-- Chọn Proxy từ danh sách ({proxies.length} proxy) --</option>
                    {proxies.map((p) => (
                      <option key={p.id} value={p.id}>
                        [{p.protocol.toUpperCase()}] {p.host}:{p.port} {p.country ? `(${p.country})` : ''} - {p.status}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {proxyMode === 'AUTO_POOL' && (
                <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs flex items-center gap-2.5">
                  <Shuffle className="w-4 h-4 shrink-0" />
                  <span>
                    Hệ thống sẽ tự động quét toàn bộ Proxy có trạng thái <strong>ACTIVE</strong> và phân bổ xoay vòng (Round-Robin) lần lượt cho {count} profile đã chọn.
                  </span>
                </div>
              )}
            </div>
          )}

          {/* ─── TAB 2: GROUP ──────────────────────────────────────────────── */}
          {activeTab === 'group' && (
            <div className="space-y-4">
              <div className="space-y-2">
                <label className="text-xs font-bold text-foreground">Chọn Nhóm Profile:</label>
                <select
                  value={selectedGroupId}
                  onChange={(e) => setSelectedGroupId(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-background border border-border text-xs focus:outline-none focus:ring-1 focus:ring-cyan-400"
                >
                  <option value="">-- Gỡ khỏi nhóm hiện tại (Không thuộc nhóm nào) --</option>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      📁 {g.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="p-3.5 rounded-xl bg-background/80 border border-border text-muted-foreground text-xs">
                Toàn bộ <strong>{count}</strong> profile đã chọn sẽ được chuyển sang nhóm đích đã chọn trên hệ thống.
              </div>
            </div>
          )}

          {/* ─── TAB 3: TAGS ───────────────────────────────────────────────── */}
          {activeTab === 'tags' && (
            <div className="space-y-4">
              <div className="space-y-2">
                <label className="text-xs font-bold text-foreground">Hành động:</label>
                <div className="flex rounded-xl bg-background border border-border p-1 gap-1">
                  <button
                    type="button"
                    onClick={() => setTagMode('ADD')}
                    className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition ${
                      tagMode === 'ADD' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    Thêm Tags Mới (Giữ Tags Cũ)
                  </button>
                  <button
                    type="button"
                    onClick={() => setTagMode('SET')}
                    className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition ${
                      tagMode === 'SET' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    Ghi Đè Toàn Bộ Tags
                  </button>
                  <button
                    type="button"
                    onClick={() => setTagMode('REMOVE')}
                    className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition ${
                      tagMode === 'REMOVE' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    Xóa Tags Chỉ Định
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-bold text-foreground">Danh sách Tags (ngăn cách bởi dấu phẩy hoặc xuống dòng):</label>
                <textarea
                  value={tagsInput}
                  onChange={(e) => setTagsInput(e.target.value)}
                  placeholder="Ví dụ: tiktok_beta, us_creator, affiliate_team..."
                  className="w-full h-24 p-3 rounded-xl bg-background border border-border text-xs focus:outline-none focus:ring-1 focus:ring-cyan-400 font-mono"
                />
              </div>
            </div>
          )}

          {/* ─── TAB 4: FINGERPRINT ────────────────────────────────────────── */}
          {activeTab === 'fingerprint' && (
            <div className="space-y-4">
              <div className="space-y-2">
                <label className="text-xs font-bold text-foreground">Chọn Hệ Điều Hành Vân Tay (OS):</label>
                <div className="grid grid-cols-4 gap-2.5">
                  {(['win', 'mac', 'lin', 'android'] as const).map((osKey) => (
                    <button
                      key={osKey}
                      type="button"
                      onClick={() => setFingerprintOs(osKey)}
                      className={`p-3 rounded-xl border text-center text-xs font-bold transition uppercase ${
                        fingerprintOs === osKey
                          ? 'border-cyan-400 bg-cyan-500/10 text-cyan-400'
                          : 'border-border bg-background hover:bg-accent text-muted-foreground'
                      }`}
                    >
                      {osKey === 'win' ? 'Windows' : osKey === 'mac' ? 'macOS' : osKey === 'lin' ? 'Linux' : 'Android'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-400 text-xs space-y-1">
                <div className="font-bold flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4" />
                  <span>Cảnh báo đổi vân tay (Re-Fingerprint):</span>
                </div>
                <p className="text-[11px] text-amber-300/90 leading-relaxed">
                  Hệ thống sẽ sinh mới 100% User Agent, WebGL, Canvas, Audio, Navigator và Screen Resolution phù hợp chuẩn Chrome mới nhất. Cookie và phiên đăng nhập sẽ được giữ nguyên.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="h-16 px-6 border-t border-border/80 flex items-center justify-between shrink-0 bg-card/60">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 rounded-xl bg-card border border-border hover:bg-accent text-xs font-semibold text-foreground transition"
          >
            Hủy Bỏ
          </button>

          <button
            type="button"
            onClick={handleApply}
            disabled={isSubmitting || count === 0}
            className="h-9 px-5 rounded-xl bg-primary text-primary-foreground font-bold text-xs hover:bg-primary/90 transition shadow-sm flex items-center gap-2"
          >
            <Check className="w-4 h-4" />
            <span>{isSubmitting ? 'Đang Thực Hiện...' : `Áp Dụng Cho ${count} Profile`}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
