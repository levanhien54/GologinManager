import ExcelJS from 'exceljs';
import Papa from 'papaparse';
import { z } from 'zod';

export interface CsvProfileRow {
  name: string;
  os?: string;
  notes?: string;
  tags?: string;
  proxyHost?: string;
  proxyPort?: number;
}

export interface CsvProxyRow {
  host: string;
  port: number;
  protocol: string;
  username?: string;
  password?: string;
  country?: string;
}

export interface ExportProfileRow {
  id: string;
  name: string;
  status: string;
  os?: string | null;
  notes?: string | null;
  uploadFolderPath?: string | null;
  tags?: readonly string[];
  avatarUrl?: string | null;
  tiktokUsername?: string | null;
  tiktokNickname?: string | null;
  accountType?: string | null;
  country?: string | null;
  email?: string | null;
  twoFactorSecret?: string | null;
  accountPassword?: string | null;
  recoveryEmail?: string | null;
  followerCount?: number;
  likeCount?: number;
  totalViewCount?: number;
  thirtyDaysViewCount?: number;
  videoCount?: number;
  earnedAmount?: number;
  balanceAmount?: number;
  commissionAmount?: number;
  rpm?: number;
  paypalEmail?: string | null;
  vatStatus?: string | null;
  kycStatus?: string;
  violationCount?: number;
  reApplyDate?: string | null;
  privacyStatus?: string;
  shopLinked?: boolean;
  cookieStatus?: string;
  proxy?: {
    protocol: string;
    host: string;
    port: number;
    country?: string | null;
  } | null;
  lastUsedAt?: string | Date | null;
}

export interface ExportProxyRow {
  host: string;
  port: number;
  protocol: string;
  username?: string | null;
  status: string;
  latencyMs?: number | null;
  country?: string | null;
}

const csvProfileRowSchema = z.object({
  name: z.string().trim().min(1).max(100),
  os: z.string().trim().max(20).optional(),
  notes: z.string().max(10000).optional(),
  tags: z.string().max(10000).optional(),
  proxyHost: z.string().trim().max(255).optional(),
  proxyPort: z.coerce.number().int().min(1).max(65535).optional(),
});

export class DataImportExportUtil {
  static parseProfilesCsv(csvContent: string): Promise<CsvProfileRow[]> {
    return new Promise((resolve, reject) => {
      Papa.parse<CsvProfileRow>(csvContent, {
        header: true,
        skipEmptyLines: true,
        dynamicTyping: true,
        complete: (results) => {
          if (results.errors.length > 0) {
            reject(new Error(results.errors.map((error) => error.message).join('; ')));
            return;
          }
          const parsed = csvProfileRowSchema.array().safeParse(results.data);
          if (!parsed.success) {
            reject(new Error(`Invalid profile CSV: ${parsed.error.issues[0]?.message ?? 'unknown error'}`));
            return;
          }
          resolve(parsed.data);
        },
        error: (error: Error) => reject(error),
      });
    });
  }

  static parseProxiesText(content: string): CsvProxyRow[] {
    const lines = content.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const results: CsvProxyRow[] = [];

    for (let index = 0; index < lines.length; index++) {
      const line = lines[index];
      // 1. Check if line starts with URL scheme
      if (/^(http|https|socks4|socks5):\/\//i.test(line)) {
        try {
          const url = new URL(line);
          const protocol = url.protocol.replace(':', '').toUpperCase();
          const host = url.hostname;
          const port = parseInt(url.port, 10);
          if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
            throw new Error('Invalid host or port');
          }
          const username = url.username ? decodeURIComponent(url.username) : undefined;
          const password = url.password ? decodeURIComponent(url.password) : undefined;
          results.push({
            host,
            port,
            protocol,
            username,
            password,
          });
          continue;
        } catch {
          throw new Error(`Invalid proxy URL at line ${index + 1}: ${line}`);
        }
      }

      // 2. Delimited format (split by ':' or '|' or '\t')
      const delimiter = line.includes('|') ? '|' : line.includes('\t') ? '\t' : ':';
      const parts = line.split(delimiter).map((p) => p.trim()).filter((p) => p.length > 0);

      if (parts.length < 2) {
        throw new Error(`Invalid proxy format at line ${index + 1}: ${line}`);
      }

      const host = parts[0];
      const port = parseInt(parts[1], 10);
      if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error(`Invalid proxy host/port at line ${index + 1}: ${line}`);
      }

      let username: string | undefined;
      let password: string | undefined;
      let country: string | undefined;
      let protocol = 'HTTP';

      if (parts.length >= 4) {
        username = parts[2];
        password = parts[3];
        if (parts.length >= 5) {
          if (['HTTP', 'HTTPS', 'SOCKS4', 'SOCKS5'].includes(parts[4].toUpperCase())) {
            protocol = parts[4].toUpperCase();
          } else {
            country = parts[4];
          }
        }
      } else if (parts.length === 3) {
        country = parts[2];
      }

      results.push({
        host,
        port,
        protocol,
        ...(username ? { username } : {}),
        ...(password ? { password } : {}),
        ...(country ? { country } : {}),
      });
    }
    return results;
  }

  static async exportProfilesToExcel(
    profiles: readonly ExportProfileRow[],
  ): Promise<ArrayBuffer> {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('TikTok_Profiles');
    worksheet.columns = [
      { header: 'STT', key: 'stt', width: 8 },
      { header: 'Tên Hồ Sơ', key: 'name', width: 22 },
      { header: 'ID TikTok (@handle)', key: 'tiktokUsername', width: 20 },
      { header: 'Quốc Gia', key: 'country', width: 12 },
      { header: 'Loại Kênh', key: 'accountType', width: 16 },
      { header: 'Trạng Thái', key: 'status', width: 12 },
      { header: 'Cookie', key: 'cookieStatus', width: 10 },
      { header: 'KYC', key: 'kycStatus', width: 14 },
      { header: 'Followers', key: 'followerCount', width: 14 },
      { header: 'Views (30d)', key: 'thirtyDaysViewCount', width: 14 },
      { header: 'Số Dư ($Balance)', key: 'balanceAmount', width: 16 },
      { header: 'Thu Nhập ($Earned)', key: 'earnedAmount', width: 16 },
      { header: 'RPM ($/1k)', key: 'rpm', width: 12 },
      { header: 'Paypal', key: 'paypalEmail', width: 22 },
      { header: 'VAT / Thuế', key: 'vatStatus', width: 14 },
      { header: 'Số Gậy VVP', key: 'violationCount', width: 12 },
      { header: 'Proxy', key: 'proxy', width: 26 },
      { header: 'Email Liên Kết', key: 'email', width: 22 },
      { header: 'Mã 2FA Secret', key: 'twoFactorSecret', width: 20 },
      { header: 'Mật Khẩu', key: 'accountPassword', width: 16 },
      { header: 'Thư Mục Upload', key: 'uploadFolderPath', width: 28 },
      { header: 'Ghi Chú', key: 'notes', width: 25 },
      { header: 'Nhãn (Tags)', key: 'tags', width: 20 },
      { header: 'Lần Dùng Cuối', key: 'lastUsedAt', width: 20 },
    ];
    this.styleHeader(worksheet);

    profiles.forEach((profile, index) => {
      worksheet.addRow({
        stt: index + 1,
        name: profile.name,
        tiktokUsername: profile.tiktokUsername ? `@${profile.tiktokUsername}` : '—',
        country: profile.country || profile.proxy?.country || 'US',
        accountType: profile.accountType || 'Creator Beta',
        status: profile.status,
        cookieStatus: profile.cookieStatus || 'LIVE',
        kycStatus: profile.kycStatus || 'CHUA_KYC',
        followerCount: profile.followerCount || 0,
        thirtyDaysViewCount: profile.thirtyDaysViewCount || 0,
        balanceAmount: typeof profile.balanceAmount === 'number' ? `$${profile.balanceAmount.toFixed(2)}` : '$0.00',
        earnedAmount: typeof profile.earnedAmount === 'number' ? `$${profile.earnedAmount.toFixed(2)}` : '$0.00',
        rpm: typeof profile.rpm === 'number' ? `$${profile.rpm.toFixed(2)}` : '$0.00',
        paypalEmail: profile.paypalEmail || '—',
        vatStatus: profile.vatStatus || '—',
        violationCount: profile.violationCount || 0,
        proxy: profile.proxy
          ? `${profile.proxy.protocol}://${profile.proxy.host}:${profile.proxy.port}`
          : 'Direct',
        email: profile.email || '—',
        twoFactorSecret: profile.twoFactorSecret || '—',
        accountPassword: profile.accountPassword || '—',
        uploadFolderPath: profile.uploadFolderPath || '—',
        notes: profile.notes || '—',
        tags: profile.tags?.join(', ') || '—',
        lastUsedAt: profile.lastUsedAt
          ? new Date(profile.lastUsedAt).toLocaleString('vi-VN')
          : 'Never',
      });
    });
    return workbook.xlsx.writeBuffer();
  }

  static async exportProxiesToExcel(
    proxies: readonly ExportProxyRow[],
  ): Promise<ArrayBuffer> {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Proxies');
    worksheet.columns = [
      { header: 'Host', key: 'host', width: 20 },
      { header: 'Port', key: 'port', width: 10 },
      { header: 'Protocol', key: 'protocol', width: 12 },
      { header: 'Username', key: 'username', width: 18 },
      { header: 'Status', key: 'status', width: 12 },
      { header: 'Latency (ms)', key: 'latencyMs', width: 15 },
      { header: 'Country', key: 'country', width: 12 },
    ];
    this.styleHeader(worksheet);

    proxies.forEach((proxy) => {
      worksheet.addRow({
        host: proxy.host,
        port: proxy.port,
        protocol: proxy.protocol,
        username: proxy.username || '',
        status: proxy.status,
        latencyMs: proxy.latencyMs ?? -1,
        country: proxy.country || 'Unknown',
      });
    });
    return workbook.xlsx.writeBuffer();
  }

  static async exportAuditLogsToExcel(
    logs: readonly {
      id: string;
      action: string;
      entity: string;
      entityId: string;
      username: string;
      userRole: string;
      ipAddress?: string | null;
      createdAt: string;
      durationFormatted?: string;
    }[],
  ): Promise<ArrayBuffer> {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Nhat_Ky_Van_Hanh');
    worksheet.columns = [
      { header: 'Thời Gian', key: 'createdAt', width: 22 },
      { header: 'Nhân Viên (User)', key: 'username', width: 18 },
      { header: 'Vai Trò', key: 'userRole', width: 14 },
      { header: 'Hành Động', key: 'action', width: 25 },
      { header: 'Đối Tượng (Entity)', key: 'entity', width: 16 },
      { header: 'Mã Đối Tượng (ID)', key: 'entityId', width: 26 },
      { header: 'Thời Lượng Mở', key: 'durationFormatted', width: 18 },
      { header: 'Địa Chỉ IP', key: 'ipAddress', width: 18 },
    ];
    this.styleHeader(worksheet);

    logs.forEach((log) => {
      worksheet.addRow({
        createdAt: new Date(log.createdAt).toLocaleString('vi-VN'),
        username: log.username,
        userRole: log.userRole,
        action: log.action,
        entity: log.entity,
        entityId: log.entityId,
        durationFormatted: log.durationFormatted || '-',
        ipAddress: log.ipAddress || '-',
      });
    });
    return workbook.xlsx.writeBuffer();
  }

  private static styleHeader(worksheet: ExcelJS.Worksheet): void {
    const headerRow = worksheet.getRow(1);
    headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    headerRow.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF1E40AF' },
    };
  }
}
