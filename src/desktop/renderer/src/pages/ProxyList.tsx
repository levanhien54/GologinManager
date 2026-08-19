import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useCan, useCreate, useCustomMutation, useDelete, useList } from '@refinedev/core';
import type { HttpError } from '@refinedev/core';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  Globe,
  Plus,
  RefreshCw,
  Search,
  Timer,
  Trash2,
  Upload,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { DataImportExportUtil } from '../../../../shared/utils/data-importer';
import { formatUserFriendlyError } from '../utils/error-formatter';

type ProxyProtocol = 'HTTP' | 'HTTPS' | 'SOCKS4' | 'SOCKS5';
type ProxyStatus = 'ACTIVE' | 'DEAD' | 'CHECKING';

interface ProxyItem {
  id: string;
  host: string;
  port: number;
  protocol: ProxyProtocol;
  username: string | null;
  status: ProxyStatus;
  country: string | null;
  latencyMs: number | null;
  lastCheckAt: string | null;
  failCount: number;
  successCount: number;
}

interface ProxyListProps {
  sessionScope: string;
}

interface ProxyCreateInput {
  host: string;
  port: number;
  protocol: ProxyProtocol;
  username?: string;
  password?: string;
  country?: string;
}

const proxyCreateSchema = z
  .object({
    host: z.string().trim().min(1, 'Host là bắt buộc').max(255),
    port: z.number().int().min(1).max(65_535),
    protocol: z.enum(['HTTP', 'HTTPS', 'SOCKS4', 'SOCKS5']),
    username: z.string().trim().max(512),
    password: z.string().max(4096),
    country: z.string().trim().max(100),
  })
  .refine((value) => Boolean(value.username) === Boolean(value.password), {
    message: 'Username và password phải được nhập cùng nhau',
    path: ['password'],
  });

type ProxyCreateForm = z.infer<typeof proxyCreateSchema>;

const proxyProtocols: readonly ProxyProtocol[] = ['HTTP', 'HTTPS', 'SOCKS4', 'SOCKS5'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isProxyProtocol(value: unknown): value is ProxyProtocol {
  return typeof value === 'string' && proxyProtocols.includes(value as ProxyProtocol);
}

function isProxyStatus(value: unknown): value is ProxyStatus {
  return value === 'ACTIVE' || value === 'DEAD' || value === 'CHECKING';
}

function optionalString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function parseProxy(value: unknown): ProxyItem | null {
  if (!isRecord(value)) return null;
  if (
    typeof value.id !== 'string' ||
    typeof value.host !== 'string' ||
    typeof value.port !== 'number' ||
    !isProxyProtocol(value.protocol) ||
    !isProxyStatus(value.status)
  ) {
    return null;
  }

  return {
    id: value.id,
    host: value.host,
    port: value.port,
    protocol: value.protocol,
    username: optionalString(value.username),
    status: value.status,
    country: optionalString(value.country),
    latencyMs: typeof value.latencyMs === 'number' ? value.latencyMs : null,
    lastCheckAt: optionalString(value.lastCheckAt),
    failCount: typeof value.failCount === 'number' ? value.failCount : 0,
    successCount: typeof value.successCount === 'number' ? value.successCount : 0,
  };
}

function requestError(error: unknown, fallback: string): string {
  return formatUserFriendlyError(error, fallback);
}

export function ProxyList({ sessionScope }: ProxyListProps) {
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [isCheckAllLoading, setIsCheckAllLoading] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [importResult, setImportResult] = useState<string | null>(null);

  const listAccess = useCan({
    resource: 'proxies',
    action: 'list',
    queryOptions: { queryKey: ['access', 'proxies', 'list', sessionScope], gcTime: 0 },
  });
  const createAccess = useCan({
    resource: 'proxies',
    action: 'create',
    queryOptions: { queryKey: ['access', 'proxies', 'create', sessionScope], gcTime: 0 },
  });
  const deleteAccess = useCan({
    resource: 'proxies',
    action: 'delete',
    queryOptions: { queryKey: ['access', 'proxies', 'delete', sessionScope], gcTime: 0 },
  });
  const checkAccess = useCan({
    resource: 'proxies',
    action: 'check',
    queryOptions: { queryKey: ['access', 'proxies', 'check', sessionScope], gcTime: 0 },
  });
  const proxyList = useList<ProxyItem, HttpError>({
    resource: 'proxies',
    meta: { sessionScope },
    pagination: { mode: 'off' },
    queryOptions: {
      enabled: listAccess.data?.can === true,
      staleTime: 0,
      gcTime: 0,
    },
  });
  const createProxyMutation = useCreate<ProxyItem, HttpError, ProxyCreateInput>();
  const importProxyMutation = useCreate<ProxyItem, HttpError, ProxyCreateInput>();
  const deleteProxyMutation = useDelete<ProxyItem, HttpError>();
  const customMutation = useCustomMutation<Record<string, unknown>, HttpError, undefined>();

  const parsedProxies = useMemo(() => {
    const proxies = (proxyList.result.data ?? []).flatMap((item) => {
      const parsed = parseProxy(item);
      return parsed ? [parsed] : [];
    });
    return {
      proxies,
      invalid: proxies.length !== (proxyList.result.data ?? []).length,
    };
  }, [proxyList.result.data]);
  const proxies = parsedProxies.proxies;

  // Metric computations
  const activeCount = useMemo(() => proxies.filter((p) => p.status === 'ACTIVE').length, [proxies]);
  const deadCount = useMemo(() => proxies.filter((p) => p.status === 'DEAD').length, [proxies]);
  const deadRate = useMemo(() => (proxies.length > 0 ? (deadCount / proxies.length) * 100 : 0), [proxies.length, deadCount]);

  const avgLatency = useMemo(() => {
    const activeWithPing = proxies.filter((p) => p.status === 'ACTIVE' && typeof p.latencyMs === 'number' && p.latencyMs > 0);
    if (activeWithPing.length === 0) return 0;
    const total = activeWithPing.reduce((sum, p) => sum + (p.latencyMs || 0), 0);
    return Math.round(total / activeWithPing.length);
  }, [proxies]);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ProxyCreateForm>({
    resolver: zodResolver(proxyCreateSchema),
    defaultValues: {
      host: '',
      port: 8080,
      protocol: 'HTTP',
      username: '',
      password: '',
      country: '',
    },
  });

  const loading = listAccess.isLoading || proxyList.query.isLoading || proxyList.query.isFetching;
  const listError = listAccess.data?.can === false
    ? listAccess.data.reason || 'Không có quyền xem danh sách proxy'
    : proxyList.query.error
      ? requestError(proxyList.query.error, 'Không thể tải danh sách proxy')
      : parsedProxies.invalid
        ? 'Backend trả về proxy không hợp lệ'
        : null;
  const error = actionError || listError;

  const handleCheckProxy = async (id: string): Promise<void> => {
    if (checkAccess.data?.can !== true) {
      setActionError(checkAccess.data?.reason || 'Không có quyền kiểm tra proxy');
      return;
    }

    setCheckingId(id);
    setNotice(null);
    try {
      const response = await customMutation.mutateAsync({
        url: `/proxies/${id}/check`,
        method: 'post',
        values: undefined,
        meta: { sessionScope },
      });
      const updated = isRecord(response.data) ? parseProxy(response.data.proxy) : null;
      if (!updated) throw new Error('Backend không trả về kết quả kiểm tra proxy hợp lệ');
      await proxyList.query.refetch();
      setActionError(null);
      setNotice(`Đã kiểm tra ${updated.host}:${updated.port} (${updated.status === 'ACTIVE' ? `Sống - ${updated.latencyMs}ms` : 'Chết'})`);
    } catch (requestFailure: unknown) {
      setActionError(requestError(requestFailure, 'Không thể kiểm tra proxy'));
    } finally {
      setCheckingId(null);
    }
  };

  const handleCheckAll = async (): Promise<void> => {
    if (checkAccess.data?.can !== true) {
      setActionError(checkAccess.data?.reason || 'Không có quyền kiểm tra proxy');
      return;
    }

    setIsCheckAllLoading(true);
    setNotice(null);
    try {
      const response = await customMutation.mutateAsync({
        url: '/proxies/check-all',
        method: 'post',
        values: undefined,
        meta: { sessionScope },
      });
      const totalChecked =
        isRecord(response.data) && typeof response.data.totalChecked === 'number'
          ? response.data.totalChecked
          : proxies.length;
      await proxyList.query.refetch();
      setActionError(null);
      setNotice(`Đã hoàn tất kiểm tra ${totalChecked} proxy trong kho`);
    } catch (requestFailure: unknown) {
      setActionError(requestError(requestFailure, 'Không thể kiểm tra toàn bộ proxy'));
    } finally {
      setIsCheckAllLoading(false);
    }
  };

  const handleCreateProxy = async (values: ProxyCreateForm): Promise<void> => {
    if (createAccess.data?.can !== true) {
      setActionError(createAccess.data?.reason || 'Không có quyền thêm proxy');
      return;
    }

    setNotice(null);
    setActionError(null);
    try {
      const input: ProxyCreateInput = {
        host: values.host,
        port: values.port,
        protocol: values.protocol,
        ...(values.username ? { username: values.username, password: values.password } : {}),
        ...(values.country ? { country: values.country } : {}),
      };
      await createProxyMutation.mutateAsync({
        resource: 'proxies',
        values: input,
        meta: { sessionScope },
      });
      setIsCreateOpen(false);
      reset();
      setNotice(`Đã thêm proxy ${values.host}:${values.port}`);
    } catch (requestFailure: unknown) {
      setActionError(requestError(requestFailure, 'Không thể thêm proxy'));
    }
  };

  const handleDeleteProxy = async (proxy: ProxyItem): Promise<void> => {
    if (deleteAccess.data?.can !== true) {
      setActionError(deleteAccess.data?.reason || 'Không có quyền xóa proxy');
      return;
    }
    if (!window.confirm(`Xóa proxy ${proxy.host}:${proxy.port}?`)) return;

    setDeletingId(proxy.id);
    setNotice(null);
    setActionError(null);
    try {
      await deleteProxyMutation.mutateAsync({
        resource: 'proxies',
        id: proxy.id,
        mutationMode: 'pessimistic',
        meta: { sessionScope },
      });
      setNotice(`Đã xóa proxy ${proxy.host}:${proxy.port}`);
    } catch (requestFailure: unknown) {
      setActionError(requestError(requestFailure, 'Không thể xóa proxy'));
    } finally {
      setDeletingId(null);
    }
  };

  const handleBulkImport = async (): Promise<void> => {
    if (createAccess.data?.can !== true) {
      setImportResult(createAccess.data?.reason || 'Không có quyền nhập proxy');
      return;
    }

    setImportResult(null);
    setIsImporting(true);
    try {
      const parsed = DataImportExportUtil.parseProxiesText(bulkText);
      if (parsed.length === 0) {
        setImportResult('Không có dòng proxy hợp lệ để nhập');
        return;
      }

      let imported = 0;
      const failures: string[] = [];
      for (const [index, proxy] of parsed.entries()) {
        try {
          if (!isProxyProtocol(proxy.protocol)) {
            throw new Error(`Giao thức proxy không hợp lệ: ${proxy.protocol}`);
          }
          const input: ProxyCreateInput = {
            host: proxy.host,
            port: proxy.port,
            protocol: proxy.protocol,
            ...(proxy.username ? { username: proxy.username, password: proxy.password } : {}),
            ...(proxy.country ? { country: proxy.country } : {}),
          };
          await importProxyMutation.mutateAsync({
            resource: 'proxies',
            values: input,
            meta: { sessionScope },
          });
          imported += 1;
        } catch (itemFailure: unknown) {
          failures.push(`Dòng ${index + 1} (${proxy.host}:${proxy.port}): ${requestError(itemFailure, 'Thất bại')}`);
        }
      }

      await proxyList.query.refetch();
      const message = failures.length === 0
        ? `Đã nhập thành công ${imported} proxy!`
        : `Nhập thành công ${imported}/${parsed.length} proxy. Thất bại ${failures.length} dòng:\n${failures.slice(0, 3).join('\n')}`;
      setImportResult(message);
      if (failures.length === 0) {
        setBulkText('');
      }
    } catch (parseFailure: unknown) {
      setImportResult(requestError(parseFailure, 'Không thể phân tích dữ liệu proxy'));
    } finally {
      setIsImporting(false);
    }
  };

  const handleExportExcel = async (): Promise<void> => {
    if (proxies.length === 0) return;
    try {
      const buffer = await DataImportExportUtil.exportProxiesToExcel(proxies);
      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `proxies-export-${Date.now()}.xlsx`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setActionError(null);
      setNotice(`Đã xuất ${proxies.length} proxy ra file Excel`);
    } catch (exportFailure: unknown) {
      setActionError(requestError(exportFailure, 'Không thể xuất danh sách proxy'));
    }
  };

  const handleImportSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    void handleBulkImport();
  };

  const filtered = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    if (!query) return proxies;
    return proxies.filter(
      (proxy) =>
        proxy.host.toLowerCase().includes(query) ||
        proxy.country?.toLowerCase().includes(query) ||
        proxy.protocol.toLowerCase().includes(query),
    );
  }, [proxies, searchTerm]);

  // Live parse preview for bulk text
  const bulkPreviewCount = useMemo(() => {
    if (!bulkText.trim()) return 0;
    try {
      return DataImportExportUtil.parseProxiesText(bulkText).length;
    } catch {
      return 0;
    }
  }, [bulkText]);

  return (
    <div className="space-y-6 p-8 overflow-y-auto max-w-6xl">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="rounded-xl border border-primary/20 bg-primary/10 p-2.5 text-primary">
            <Globe className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-foreground">Kho Proxy Thông Minh (Smart Proxy Pool)</h2>
            <p className="text-xs text-muted-foreground">Tự động kiểm tra độ trễ, cảnh báo rủi ro và failover cho Profile</p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            disabled={proxies.length === 0}
            onClick={() => void handleExportExcel()}
            className="flex h-9 items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-secondary disabled:opacity-50 transition-colors"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-400" />
            <span>Xuất Excel</span>
          </button>

          {createAccess.data?.can === true && (
            <button
              type="button"
              onClick={() => {
                setImportResult(null);
                setIsImportOpen(true);
              }}
              className="flex h-9 items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 text-xs font-medium text-foreground hover:bg-secondary transition-colors"
            >
              <Upload className="h-3.5 w-3.5 text-blue-400" />
              <span>Nhập Đa Định Dạng</span>
            </button>
          )}

          {checkAccess.data?.can === true && (
            <button
              type="button"
              disabled={isCheckAllLoading || proxies.length === 0}
              onClick={() => void handleCheckAll()}
              className="flex h-9 items-center gap-2 rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/20 hover:bg-amber-500 hover:text-black px-4 text-xs font-semibold disabled:opacity-50 transition-all shadow-sm"
            >
              <Zap className={`h-3.5 w-3.5 ${isCheckAllLoading ? 'animate-spin' : 'fill-current'}`} />
              <span>{isCheckAllLoading ? 'Đang kiểm tra...' : 'Kiểm Tra Toàn Bộ'}</span>
            </button>
          )}

          {createAccess.data?.can === true && (
            <button
              type="button"
              onClick={() => setIsCreateOpen(true)}
              className="flex h-9 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground shadow-md hover:bg-primary/90 transition-all"
            >
              <Plus className="h-4 w-4" />
              <span>Thêm Proxy</span>
            </button>
          )}
        </div>
      </div>

      {/* ⚠️ HIGH DEAD RATE ALERT BANNER */}
      {deadRate > 20 && proxies.length >= 3 && (
        <div role="alert" className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-3 text-xs animate-in fade-in duration-200">
          <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          <div className="flex-1 space-y-1">
            <h4 className="font-bold text-amber-400">Cảnh Báo Tỷ Lệ Proxy Lỗi Vượt Ngưỡng An Toàn ({deadRate.toFixed(1)}% &gt; 20%)</h4>
            <p className="text-muted-foreground leading-relaxed">
              Đang có <strong className="text-destructive font-semibold">{deadCount}/{proxies.length}</strong> proxy ở trạng thái <code className="text-destructive">DEAD</code>.
              Hệ thống sẽ tự động chuyển đổi dự phòng (Failover) sang proxy sống khác khi mở profile, nhưng bạn nên kiểm tra lại nhà cung cấp proxy hoặc nạp thêm proxy mới.
            </p>
          </div>
          {checkAccess.data?.can === true && (
            <button
              type="button"
              onClick={() => void handleCheckAll()}
              disabled={isCheckAllLoading}
              className="px-3 py-1.5 rounded-xl bg-amber-400 text-black font-bold text-xs shrink-0 hover:bg-amber-300 transition-colors shadow-sm"
            >
              Quét Lại Ngay
            </button>
          )}
        </div>
      )}

      {error && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-xs text-destructive">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          {listAccess.data?.can === true && (
            <button
              type="button"
              onClick={() => {
                setActionError(null);
                void proxyList.query.refetch();
              }}
              className="font-semibold underline"
            >
              Thử lại
            </button>
          )}
        </div>
      )}

      {notice && (
        <div role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-400 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Summary Metrics Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl bg-card border border-border/80 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-medium text-muted-foreground">Tổng Proxy Trong Kho</p>
            <p className="text-2xl font-bold mt-1 text-foreground">{proxies.length}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
            <Globe className="w-5 h-5" />
          </div>
        </div>

        <div className="p-4 rounded-xl bg-card border border-border/80 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-medium text-muted-foreground">Proxy Sống (ACTIVE)</p>
            <p className="text-2xl font-bold mt-1 text-emerald-400">{activeCount}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-400 flex items-center justify-center">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </div>

        <div className="p-4 rounded-xl bg-card border border-border/80 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-medium text-muted-foreground">Proxy Lỗi (DEAD)</p>
            <p className="text-2xl font-bold mt-1 text-destructive">{deadCount}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-destructive/10 text-destructive flex items-center justify-center">
            <XCircle className="w-5 h-5" />
          </div>
        </div>

        <div className="p-4 rounded-xl bg-card border border-border/80 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-medium text-muted-foreground">Độ Trễ Trung Bình</p>
            <p className="text-2xl font-bold mt-1 text-blue-400">{avgLatency > 0 ? `${avgLatency} ms` : '-'}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-blue-500/10 text-blue-400 flex items-center justify-center">
            <Timer className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-card/60 p-4 rounded-xl border border-border">
        <div className="relative w-80 max-w-full">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            placeholder="Tìm theo IP, quốc gia, giao thức..."
            value={searchTerm}
            onChange={(event) => setSearchTerm(event.target.value)}
            className="h-9 w-full rounded-lg border border-border bg-background pl-9 pr-4 text-xs text-foreground focus:border-primary focus:outline-none"
          />
        </div>
        <div className="text-xs text-muted-foreground font-medium">
          Hiển thị {filtered.length} / {proxies.length} proxy
        </div>
      </div>

      {/* Proxy Table */}
      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-lg">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-left text-xs border-collapse">
            <thead className="border-b border-border bg-muted/40 text-[10px] uppercase text-muted-foreground font-semibold">
              <tr>
                <th className="px-5 py-3.5">Địa chỉ proxy</th>
                <th className="px-4 py-3.5">Giao thức</th>
                <th className="px-4 py-3.5">Trạng thái</th>
                <th className="px-4 py-3.5">Độ trễ (Ping)</th>
                <th className="px-4 py-3.5">Quốc gia</th>
                <th className="px-4 py-3.5">Lần kiểm tra cuối</th>
                <th className="px-5 py-3.5 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {filtered.map((proxy) => (
                <tr key={proxy.id} className="transition-colors hover:bg-muted/30">
                  <td className="px-5 py-3.5 font-mono font-medium text-foreground">
                    {proxy.host}:{proxy.port}
                    {proxy.username && <span className="ml-2 text-[10px] text-muted-foreground">({proxy.username})</span>}
                  </td>
                  <td className="px-4 py-3.5">
                    <span className="rounded-md bg-secondary px-2 py-0.5 text-[10px] font-bold text-foreground border border-border">
                      {proxy.protocol}
                    </span>
                  </td>
                  <td className="px-4 py-3.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold border ${
                        proxy.status === 'ACTIVE'
                          ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                          : proxy.status === 'DEAD'
                          ? 'bg-destructive/10 text-destructive border-destructive/20'
                          : 'bg-amber-500/10 text-amber-400 border-amber-500/20'
                      }`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${proxy.status === 'ACTIVE' ? 'bg-emerald-400' : proxy.status === 'DEAD' ? 'bg-destructive' : 'bg-amber-400 animate-ping'}`}></span>
                      {proxy.status}
                    </span>
                  </td>
                  <td className="px-4 py-3.5 font-mono text-[11px]">
                    {proxy.status === 'ACTIVE' && typeof proxy.latencyMs === 'number' && proxy.latencyMs > 0 ? (
                      <span className={proxy.latencyMs < 300 ? 'text-emerald-400 font-semibold' : proxy.latencyMs < 800 ? 'text-amber-400' : 'text-destructive'}>
                        {proxy.latencyMs} ms
                      </span>
                    ) : (
                      <span className="text-muted-foreground">-</span>
                    )}
                  </td>
                  <td className="px-4 py-3.5 text-foreground font-medium">
                    {proxy.country || <span className="text-muted-foreground">-</span>}
                  </td>
                  <td className="px-4 py-3.5 font-mono text-[10px] text-muted-foreground">
                    {proxy.lastCheckAt ? new Date(proxy.lastCheckAt).toLocaleTimeString() : 'Chưa kiểm tra'}
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <div className="flex items-center justify-end gap-2">
                      {checkAccess.data?.can === true && (
                        <button
                          type="button"
                          disabled={checkingId === proxy.id}
                          onClick={() => void handleCheckProxy(proxy.id)}
                          className="h-7 px-2.5 rounded-lg border border-border bg-secondary hover:bg-secondary/80 text-foreground text-[11px] font-semibold flex items-center gap-1 disabled:opacity-50 transition-colors"
                        >
                          <RefreshCw className={`w-3 h-3 ${checkingId === proxy.id ? 'animate-spin' : ''}`} />
                          <span>Kiểm tra</span>
                        </button>
                      )}
                      {deleteAccess.data?.can === true && (
                        <button
                          type="button"
                          disabled={deletingId === proxy.id}
                          onClick={() => void handleDeleteProxy(proxy)}
                          className="p-1.5 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 disabled:opacity-50 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {!loading && filtered.length === 0 && (
          <div className="px-4 py-16 text-center text-sm text-muted-foreground">
            {proxies.length === 0 ? 'Chưa có proxy nào trên hệ thống.' : 'Không tìm thấy proxy phù hợp với tìm kiếm.'}
          </div>
        )}
        {loading && (
          <div className="flex items-center justify-center gap-2 px-4 py-16 text-sm text-muted-foreground">
            <RefreshCw className="h-4 w-4 animate-spin text-primary" /> Đang tải danh sách proxy...
          </div>
        )}
      </div>

      {/* ─── CREATE PROXY MODAL ─────────────────────────────── */}
      {isCreateOpen && createAccess.data?.can === true && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="w-full max-w-md space-y-4 rounded-2xl border border-border bg-card p-6 text-xs shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h3 className="text-sm font-bold text-foreground">Thêm Proxy Mới</h3>
              <button type="button" title="Đóng" onClick={() => setIsCreateOpen(false)} className="text-muted-foreground hover:text-foreground">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSubmit(handleCreateProxy)} className="space-y-4">
              <div className="grid grid-cols-3 gap-2.5">
                <label className="col-span-2 block font-medium">
                  Host / IP
                  <input
                    type="text"
                    placeholder="103.152.112.25"
                    {...register('host')}
                    className="mt-1 h-9 w-full rounded-lg border border-border bg-background px-3 font-mono text-xs focus:border-primary focus:outline-none"
                  />
                  {errors.host && <span className="mt-1 block text-destructive">{errors.host.message}</span>}
                </label>
                <label className="block font-medium">
                  Port
                  <input
                    type="number"
                    {...register('port', { valueAsNumber: true })}
                    className="mt-1 h-9 w-full rounded-lg border border-border bg-background px-3 font-mono text-xs focus:border-primary focus:outline-none"
                  />
                  {errors.port && <span className="mt-1 block text-destructive">{errors.port.message}</span>}
                </label>
              </div>

              <label className="block font-medium">
                Giao thức
                <select {...register('protocol')} className="mt-1 h-9 w-full rounded-lg border border-border bg-background px-3 text-xs focus:border-primary focus:outline-none">
                  {proxyProtocols.map((protocol) => <option key={protocol}>{protocol}</option>)}
                </select>
              </label>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="block font-medium">
                  Username (tùy chọn)
                  <input {...register('username')} className="mt-1 h-9 w-full rounded-lg border border-border bg-background px-3 text-xs focus:border-primary focus:outline-none" />
                </label>
                <label className="block font-medium">
                  Password (tùy chọn)
                  <input type="password" {...register('password')} className="mt-1 h-9 w-full rounded-lg border border-border bg-background px-3 text-xs focus:border-primary focus:outline-none" />
                  {errors.password && <span className="mt-1 block text-destructive">{errors.password.message}</span>}
                </label>
              </div>

              <label className="block font-medium">
                Quốc gia (tùy chọn)
                <input placeholder="US, VN, UK..." {...register('country')} className="mt-1 h-9 w-full rounded-lg border border-border bg-background px-3 text-xs focus:border-primary focus:outline-none" />
              </label>

              <div className="flex justify-end gap-2 border-t border-border pt-4">
                <button type="button" onClick={() => setIsCreateOpen(false)} className="h-9 px-4 rounded-xl bg-secondary text-secondary-foreground font-medium hover:bg-secondary/80">
                  Hủy
                </button>
                <button disabled={isSubmitting || createProxyMutation.mutation.isPending} type="submit" className="h-9 px-5 rounded-xl bg-primary font-semibold text-primary-foreground hover:bg-primary/90 shadow-md disabled:opacity-50">
                  {isSubmitting || createProxyMutation.mutation.isPending ? 'Đang kiểm tra...' : 'Lưu và Kiểm Tra'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ─── MULTI-FORMAT BULK IMPORT MODAL ────────────────── */}
      {isImportOpen && createAccess.data?.can === true && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="w-full max-w-lg space-y-4 rounded-2xl border border-border bg-card p-6 text-xs shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h3 className="text-sm font-bold text-foreground">Nhập Danh Sách Proxy Đa Định Dạng</h3>
                <p className="text-[11px] text-muted-foreground">Hỗ trợ nhận diện tự động URL scheme, IP:Port, User/Pass</p>
              </div>
              <button type="button" title="Đóng" onClick={() => setIsImportOpen(false)} className="text-muted-foreground hover:text-foreground">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleImportSubmit} className="space-y-4">
              <div className="p-3 rounded-xl bg-secondary/50 border border-border text-[11px] text-muted-foreground space-y-1">
                <p className="font-semibold text-foreground">Định dạng hỗ trợ mỗi dòng:</p>
                <p className="font-mono text-[10px] text-primary">1. ip:port:user:pass:country</p>
                <p className="font-mono text-[10px] text-primary">2. socks5://user:pass@ip:port</p>
                <p className="font-mono text-[10px] text-primary">3. ip:port (không mật khẩu)</p>
              </div>

              <label className="block">
                <div className="flex justify-between items-center mb-1.5">
                  <span className="font-semibold text-foreground">Dán danh sách Proxy vào đây:</span>
                  {bulkPreviewCount > 0 && (
                    <span className="font-bold text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-md">
                      ✓ Đã nhận diện {bulkPreviewCount} proxy
                    </span>
                  )}
                </div>
                <textarea
                  rows={8}
                  required
                  value={bulkText}
                  onChange={(event) => setBulkText(event.target.value)}
                  placeholder={`103.152.112.25:8080:user1:pass1:US\nsocks5://user2:pass2@198.51.100.42:1080\n172.67.180.12:3128`}
                  className="w-full rounded-xl border border-border bg-background p-3 font-mono text-xs focus:border-primary focus:outline-none"
                />
              </label>

              {importResult && (
                <div role="status" className="rounded-xl border border-border bg-background/80 p-3 whitespace-pre-line font-medium text-foreground">
                  {importResult}
                </div>
              )}

              <div className="flex justify-end gap-2 border-t border-border pt-4">
                <button type="button" onClick={() => setIsImportOpen(false)} className="h-9 px-4 rounded-xl bg-secondary font-medium text-foreground hover:bg-secondary/80">
                  Đóng
                </button>
                <button disabled={isImporting || bulkPreviewCount === 0} type="submit" className="h-9 px-5 rounded-xl bg-primary font-semibold text-primary-foreground hover:bg-primary/90 shadow-md disabled:opacity-50">
                  {isImporting ? 'Đang nạp...' : `Bắt Đầu Nhập (${bulkPreviewCount})`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
