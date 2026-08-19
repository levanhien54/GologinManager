import React, { useState, useEffect, useMemo } from 'react';
import axios from 'axios';
import { toast } from 'sonner';
import {
  Cookie,
  Download,
  Copy,
  Upload,
  Check,
  AlertCircle,
  X,
  RefreshCw,
  Trash2,
  FileCode,
  FileText,
  Binary,
  CheckCircle2,
  Table as TableIcon,
  Search,
} from 'lucide-react';
import { type CookieItem } from '../../../../shared/types/session.types';

export type CookieFormat = 'JSON' | 'NETSCAPE' | 'BASE64';

interface CookieManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  profileId: string;
  profileName: string;
  onCookiesUpdated?: () => void;
}

const API_BASE = (import.meta.env.VITE_API_GATEWAY_URL || 'http://localhost:4000/api/v1').replace(/\/$/, '');

/**
 * Converts Netscape/Cookie.txt format to CookieItem array
 * Format: domain \t flag(TRUE/FALSE) \t path \t secure(TRUE/FALSE) \t expiration \t name \t value
 */
export function parseNetscapeCookies(text: string): CookieItem[] {
  const lines = text.split('\n');
  const cookies: CookieItem[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) continue;

    const parts = line.split('\t');
    if (parts.length >= 7) {
      const [domain, , path, secureStr, expiresStr, name, ...valueParts] = parts;
      const value = valueParts.join('\t');
      const expiresNum = parseInt(expiresStr, 10);

      cookies.push({
        domain: domain.trim(),
        path: path.trim() || '/',
        secure: secureStr.toUpperCase() === 'TRUE',
        expires: !isNaN(expiresNum) && expiresNum > 0 ? expiresNum : undefined,
        name: name.trim(),
        value: value,
        httpOnly: false,
      });
    } else {
      // Fallback for space-delimited netscape lines
      const spaceParts = line.split(/\s+/);
      if (spaceParts.length >= 7) {
        const [domain, , path, secureStr, expiresStr, name, ...valueParts] = spaceParts;
        const value = valueParts.join(' ');
        const expiresNum = parseInt(expiresStr, 10);

        cookies.push({
          domain: domain.trim(),
          path: path.trim() || '/',
          secure: secureStr.toUpperCase() === 'TRUE',
          expires: !isNaN(expiresNum) && expiresNum > 0 ? expiresNum : undefined,
          name: name.trim(),
          value: value,
          httpOnly: false,
        });
      }
    }
  }

  return cookies;
}

/**
 * Serializes CookieItem array to Netscape format
 */
export function serializeNetscapeCookies(cookies: CookieItem[]): string {
  const header = '# Netscape HTTP Cookie File\n# http://curl.haxx.se/rfc/cookie_spec.html\n# This is a generated file! Do not edit.\n\n';
  const lines = cookies.map((c) => {
    const domain = c.domain.startsWith('.') ? c.domain : `.${c.domain}`;
    const flag = 'TRUE';
    const path = c.path || '/';
    const secure = c.secure ? 'TRUE' : 'FALSE';
    const expires = c.expires ? Math.round(c.expires) : 2147483647; // Unix timestamp 2038 fallback
    return `${domain}\t${flag}\t${path}\t${secure}\t${expires}\t${c.name}\t${c.value}`;
  });

  return header + lines.join('\n');
}

/**
 * Auto-detect cookie input format
 */
export function detectCookieFormat(input: string): CookieFormat {
  const trimmed = input.trim();
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    return 'JSON';
  }
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    return 'JSON';
  }
  if (/^[A-Za-z0-9+/=]+$/.test(trimmed) && trimmed.length > 30 && !trimmed.includes('\t') && !trimmed.includes('\n')) {
    try {
      const decoded = atob(trimmed);
      if (decoded.includes('[') || decoded.includes('{') || decoded.includes('\t')) {
        return 'BASE64';
      }
    } catch {
      // Fallback
    }
  }
  return 'NETSCAPE';
}

export function CookieManagerModal({
  isOpen,
  onClose,
  profileId,
  profileName,
  onCookiesUpdated,
}: CookieManagerModalProps) {
  const [activeTab, setActiveTab] = useState<'view' | 'import' | 'export'>('view');
  const [loading, setLoading] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [cookies, setCookies] = useState<CookieItem[]>([]);
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Import State
  const [importText, setImportText] = useState<string>('');
  const [importFormat, setImportFormat] = useState<CookieFormat>('JSON');
  const [parsedPreview, setParsedPreview] = useState<CookieItem[] | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);

  // Export State
  const [exportFormat, setExportFormat] = useState<CookieFormat>('JSON');
  const [copied, setCopied] = useState<boolean>(false);

  const authHeaders = useMemo(() => {
    const token = localStorage.getItem('access_token') || localStorage.getItem('gologin_access_token');
    return token ? { Authorization: `Bearer ${token}` } : {};
  }, []);

  const fetchCookies = async () => {
    if (!profileId) return;
    setLoading(true);
    try {
      const res = await axios.get(`${API_BASE}/profiles/${profileId}/cookies`, { headers: authHeaders });
      if (res.data?.success && Array.isArray(res.data.cookies)) {
        setCookies(res.data.cookies);
      } else {
        setCookies([]);
      }
    } catch (err: unknown) {
      console.error('[CookieManager] Fetch cookies failed', err);
      toast.error('Không thể tải danh sách cookie của profile');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && profileId) {
      void fetchCookies();
      setImportText('');
      setParsedPreview(null);
      setParseError(null);
    }
  }, [isOpen, profileId]);

  // Real-time Parser for Import
  useEffect(() => {
    if (!importText.trim()) {
      setParsedPreview(null);
      setParseError(null);
      return;
    }

    try {
      const detected = detectCookieFormat(importText);
      setImportFormat(detected);

      let textToParse = importText.trim();
      if (detected === 'BASE64') {
        textToParse = atob(textToParse);
      }

      let parsed: CookieItem[] = [];
      if (textToParse.startsWith('[') || textToParse.startsWith('{')) {
        const rawJson = JSON.parse(textToParse);
        const array = Array.isArray(rawJson) ? rawJson : [rawJson];
        parsed = array
          .filter((item) => item && typeof item.name === 'string' && typeof item.value !== 'undefined')
          .map((item) => ({
            name: String(item.name).trim(),
            value: String(item.value),
            domain: String(item.domain || '').trim(),
            path: String(item.path || '/').trim(),
            expires: typeof item.expires === 'number' ? item.expires : undefined,
            httpOnly: Boolean(item.httpOnly),
            secure: Boolean(item.secure),
            sameSite: item.sameSite,
          }));
      } else {
        parsed = parseNetscapeCookies(textToParse);
      }

      if (parsed.length === 0) {
        setParseError('Không tìm thấy cookie hợp lệ nào trong văn bản');
        setParsedPreview(null);
      } else {
        setParseError(null);
        setParsedPreview(parsed);
      }
    } catch (err: unknown) {
      setParseError(err instanceof Error ? err.message : 'Lỗi phân tích cú pháp cookie');
      setParsedPreview(null);
    }
  }, [importText]);

  // Export string generator
  const exportString = useMemo(() => {
    if (cookies.length === 0) return '';
    if (exportFormat === 'JSON') {
      return JSON.stringify(cookies, null, 2);
    }
    if (exportFormat === 'NETSCAPE') {
      return serializeNetscapeCookies(cookies);
    }
    if (exportFormat === 'BASE64') {
      return btoa(unescape(encodeURIComponent(JSON.stringify(cookies))));
    }
    return '';
  }, [cookies, exportFormat]);

  const handleCopyExport = () => {
    if (!exportString) return;
    navigator.clipboard.writeText(exportString);
    setCopied(true);
    toast.success('Đã sao chép cookie vào Clipboard!');
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadExport = () => {
    if (!exportString) return;
    const ext = exportFormat === 'NETSCAPE' ? 'txt' : 'json';
    const blob = new Blob([exportString], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cookies_${profileName || profileId}_${Date.now()}.${ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success('Đã tải tệp Cookie về máy');
  };

  const handleSaveImport = async () => {
    if (!parsedPreview || parsedPreview.length === 0) {
      toast.error('Không có cookie hợp lệ để lưu');
      return;
    }

    setSaving(true);
    try {
      const res = await axios.post(
        `${API_BASE}/profiles/${profileId}/set-cookies`,
        { cookies: parsedPreview },
        { headers: authHeaders }
      );

      if (res.data?.success) {
        toast.success(`Đã nạp thành công ${parsedPreview.length} cookie vào Profile!`);
        setCookies(parsedPreview);
        setActiveTab('view');
        setImportText('');
        setParsedPreview(null);
        if (onCookiesUpdated) onCookiesUpdated();
      } else {
        toast.error(res.data?.message || 'Không thể lưu cookie');
      }
    } catch (err: unknown) {
      toast.error('Lỗi khi nạp cookie vào Gateway', {
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleClearCookies = async () => {
    if (!window.confirm(`XÓA TOÀN BỘ COOKIE của profile "${profileName}"? Thao tác này sẽ đăng xuất các tài khoản đang lưu trong profile.`)) {
      return;
    }

    setSaving(true);
    try {
      const res = await axios.post(`${API_BASE}/profiles/${profileId}/kill-cookies`, {}, { headers: authHeaders });
      if (res.data?.success) {
        toast.success('Đã xóa sạch cookie thành công');
        setCookies([]);
        if (onCookiesUpdated) onCookiesUpdated();
      }
    } catch (err: unknown) {
      toast.error('Không thể xóa cookie', {
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setSaving(false);
    }
  };

  const filteredCookies = useMemo(() => {
    if (!searchQuery.trim()) return cookies;
    const q = searchQuery.toLowerCase();
    return cookies.filter((c) => c.name.toLowerCase().includes(q) || c.domain.toLowerCase().includes(q));
  }, [cookies, searchQuery]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md animate-in fade-in duration-200">
      <div className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-2xl border border-border/80 bg-card shadow-2xl text-foreground overflow-hidden">
        {/* Header */}
        <div className="h-16 px-6 border-b border-border/80 flex items-center justify-between shrink-0 bg-card/60">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/20">
              <Cookie className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-bold text-sm text-foreground">Trình Quản Trị & Nhập Xuất Cookie</h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-muted text-muted-foreground border border-border">
                  {profileName}
                </span>
              </div>
              <p className="text-xs text-muted-foreground">
                Quản lý {cookies.length} cookie lưu trữ • Hỗ trợ chuẩn RFC 6265, Netscape và Base64
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => void fetchCookies()}
              disabled={loading}
              title="Làm mới cookie"
              className="p-2 rounded-xl bg-background border border-border hover:bg-accent text-muted-foreground hover:text-foreground transition"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              onClick={onClose}
              className="p-2 rounded-xl bg-background border border-border hover:bg-accent text-muted-foreground hover:text-foreground transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Tab Navigation */}
        <div className="border-b border-border/80 px-6 flex items-center justify-between bg-card/30 shrink-0">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setActiveTab('view')}
              className={`px-4 py-2.5 text-xs font-semibold border-b-2 flex items-center gap-2 transition ${
                activeTab === 'view'
                  ? 'border-amber-400 text-amber-400'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              <TableIcon className="w-3.5 h-3.5" />
              <span>Xem Danh Sách ({cookies.length})</span>
            </button>

            <button
              onClick={() => setActiveTab('import')}
              className={`px-4 py-2.5 text-xs font-semibold border-b-2 flex items-center gap-2 transition ${
                activeTab === 'import'
                  ? 'border-amber-400 text-amber-400'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Nhập Cookie (Import)</span>
            </button>

            <button
              onClick={() => setActiveTab('export')}
              className={`px-4 py-2.5 text-xs font-semibold border-b-2 flex items-center gap-2 transition ${
                activeTab === 'export'
                  ? 'border-amber-400 text-amber-400'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              <Download className="w-3.5 h-3.5" />
              <span>Xuất Cookie (Export)</span>
            </button>
          </div>

          {cookies.length > 0 && activeTab === 'view' && (
            <button
              onClick={handleClearCookies}
              disabled={saving}
              className="h-7 px-2.5 rounded-lg text-[11px] font-semibold text-red-400 hover:bg-red-500/10 border border-red-500/20 flex items-center gap-1 transition"
            >
              <Trash2 className="w-3 h-3" />
              <span>Xóa Sạch Cookie</span>
            </button>
          )}
        </div>

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {/* ─── TAB 1: VIEW COOKIE TABLE ───────────────────────────────────── */}
          {activeTab === 'view' && (
            <div className="space-y-4">
              {cookies.length > 0 && (
                <div className="relative">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Tìm theo tên cookie hoặc domain (vd: session, .tiktok.com)..."
                    className="w-full h-9 pl-9 pr-4 rounded-xl bg-background border border-border text-xs focus:outline-none focus:ring-1 focus:ring-amber-400"
                  />
                </div>
              )}

              {cookies.length === 0 ? (
                <div className="p-12 text-center rounded-2xl border border-dashed border-border/80 bg-background/50 space-y-3">
                  <div className="w-12 h-12 rounded-2xl bg-amber-500/10 text-amber-400 mx-auto flex items-center justify-center">
                    <Cookie className="w-6 h-6" />
                  </div>
                  <h4 className="font-bold text-sm text-foreground">Profile chưa có dữ liệu Cookie</h4>
                  <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                    Bạn có thể đăng nhập thủ công qua trình duyệt hoặc bấm nút "Nhập Cookie" để nạp cookie từ tệp JSON / Netscape.
                  </p>
                  <button
                    onClick={() => setActiveTab('import')}
                    className="h-8 px-4 rounded-xl bg-amber-500 text-black font-bold text-xs hover:bg-amber-400 transition inline-flex items-center gap-1.5"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Nhập Cookie Ngay</span>
                  </button>
                </div>
              ) : (
                <div className="border border-border/80 rounded-xl overflow-hidden bg-background/80">
                  <div className="max-h-[50vh] overflow-y-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="sticky top-0 bg-card border-b border-border text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
                        <tr>
                          <th className="p-3">Tên Cookie</th>
                          <th className="p-3">Domain</th>
                          <th className="p-3">Path</th>
                          <th className="p-3">Giá Trị (Value)</th>
                          <th className="p-3">Thuộc Tính</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/50 font-mono text-[11px]">
                        {filteredCookies.map((c, idx) => (
                          <tr key={`${c.name}-${idx}`} className="hover:bg-accent/40 transition">
                            <td className="p-3 font-semibold text-amber-300 max-w-[150px] truncate" title={c.name}>
                              {c.name}
                            </td>
                            <td className="p-3 text-muted-foreground max-w-[150px] truncate" title={c.domain}>
                              {c.domain}
                            </td>
                            <td className="p-3 text-muted-foreground">{c.path || '/'}</td>
                            <td className="p-3 text-foreground/80 max-w-[200px] truncate" title={c.value}>
                              {c.value}
                            </td>
                            <td className="p-3">
                              <div className="flex items-center gap-1">
                                {c.httpOnly && (
                                  <span className="px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-400 border border-blue-500/20 text-[9px]">
                                    HttpOnly
                                  </span>
                                )}
                                {c.secure && (
                                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-[9px]">
                                    Secure
                                  </span>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ─── TAB 2: IMPORT COOKIE ───────────────────────────────────────── */}
          {activeTab === 'import' && (
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-foreground flex items-center gap-2">
                    <span>Dán Cookie (Văn bản thô hoặc Tự động nhận diện)</span>
                    <span className="px-2 py-0.5 rounded bg-amber-500/10 text-amber-400 border border-amber-500/20 text-[10px] font-mono">
                      Định dạng: {importFormat}
                    </span>
                  </label>

                  <div className="flex items-center gap-2 text-xs">
                    <label className="cursor-pointer text-cyan-400 hover:underline flex items-center gap-1">
                      <Upload className="w-3.5 h-3.5" />
                      <span>Tải file .json / .txt</span>
                      <input
                        type="file"
                        accept=".json,.txt"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          const reader = new FileReader();
                          reader.onload = (evt) => {
                            const content = evt.target?.result;
                            if (typeof content === 'string') setImportText(content);
                          };
                          reader.readAsText(file);
                        }}
                      />
                    </label>
                  </div>
                </div>

                <textarea
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  placeholder={`Dán danh sách cookie vào đây. Ví dụ JSON:\n[\n  {"name": "sessionid", "value": "abc...", "domain": ".tiktok.com"}\n]\n\nHoặc định dạng Netscape (Cookie.txt): \n.tiktok.com\tTRUE\t/\tTRUE\t1750000000\tsessionid\tabc...`}
                  className="w-full h-44 p-3.5 rounded-xl bg-background border border-border font-mono text-xs focus:outline-none focus:ring-1 focus:ring-amber-400 leading-relaxed"
                />
              </div>

              {/* Validation Status & Preview */}
              {parseError && (
                <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{parseError}</span>
                </div>
              )}

              {parsedPreview && (
                <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-emerald-400 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4" />
                      Hợp lệ: Đã nhận diện được {parsedPreview.length} cookie
                    </span>
                    <button
                      onClick={handleSaveImport}
                      disabled={saving}
                      className="h-8 px-4 rounded-xl bg-emerald-500 text-black font-bold text-xs hover:bg-emerald-400 transition flex items-center gap-1.5 shadow-sm"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>{saving ? 'Đang Nạp...' : 'Ghi Đè & Lưu Vào Profile'}</span>
                    </button>
                  </div>

                  <div className="max-h-32 overflow-y-auto border border-emerald-500/20 rounded-lg p-2 bg-background/60 font-mono text-[11px] space-y-1">
                    {parsedPreview.slice(0, 10).map((c, idx) => (
                      <div key={idx} className="flex justify-between text-muted-foreground">
                        <span className="text-foreground font-semibold">{c.name}</span>
                        <span>{c.domain || 'direct'}</span>
                      </div>
                    ))}
                    {parsedPreview.length > 10 && (
                      <div className="text-center text-[10px] text-muted-foreground pt-1">
                        ... và còn {parsedPreview.length - 10} cookie khác
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ─── TAB 3: EXPORT COOKIE ───────────────────────────────────────── */}
          {activeTab === 'export' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-foreground">Chọn định dạng xuất:</span>
                  <div className="flex rounded-xl bg-background border border-border p-1 gap-1">
                    <button
                      onClick={() => setExportFormat('JSON')}
                      className={`px-3 py-1 rounded-lg text-xs font-semibold transition flex items-center gap-1 ${
                        exportFormat === 'JSON' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      <FileCode className="w-3.5 h-3.5" />
                      <span>JSON Array</span>
                    </button>
                    <button
                      onClick={() => setExportFormat('NETSCAPE')}
                      className={`px-3 py-1 rounded-lg text-xs font-semibold transition flex items-center gap-1 ${
                        exportFormat === 'NETSCAPE' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Netscape (Cookie.txt)</span>
                    </button>
                    <button
                      onClick={() => setExportFormat('BASE64')}
                      className={`px-3 py-1 rounded-lg text-xs font-semibold transition flex items-center gap-1 ${
                        exportFormat === 'BASE64' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      <Binary className="w-3.5 h-3.5" />
                      <span>Base64</span>
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={handleCopyExport}
                    disabled={!exportString}
                    className="h-8 px-3 rounded-xl bg-card border border-border hover:bg-accent text-xs font-semibold flex items-center gap-1.5 transition"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? 'Đã Sao Chép!' : 'Sao Chép'}</span>
                  </button>

                  <button
                    onClick={handleDownloadExport}
                    disabled={!exportString}
                    className="h-8 px-3.5 rounded-xl bg-primary text-primary-foreground font-semibold text-xs hover:bg-primary/90 transition flex items-center gap-1.5 shadow-sm"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Tải File Về</span>
                  </button>
                </div>
              </div>

              <textarea
                readOnly
                value={exportString || 'Chưa có cookie để xuất'}
                className="w-full h-64 p-3.5 rounded-xl bg-background border border-border font-mono text-xs focus:outline-none text-muted-foreground leading-relaxed select-all"
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
