import axios from 'axios';
import { GologinAccountStatus, PrismaClient } from '@prisma/client';
import { prisma } from '../database/prisma';
import { encryptSecret, decryptSecret } from '../utils/crypto';
import { getGologinMasterApiKey } from '../config/env';

export interface GologinAccountListItem {
  id: string;
  name: string;
  email: string;
  status: GologinAccountStatus;
  isActive: boolean;
  maxProfilesQuota: number;
  currentProfileCount: number;
  dailyLaunchCount: number;
  lastUsedAt: Date | null;
  rateLimitResetAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  maskedApiKey: string;
}

export interface AcquiredGologinAccount {
  id: string;
  name: string;
  email: string;
  apiKey: string;
}

export interface CreateGologinAccountInput {
  name: string;
  email: string;
  apiKey: string;
  maxProfilesQuota?: number;
}

export interface UpdateGologinAccountInput {
  name?: string;
  email?: string;
  apiKey?: string;
  isActive?: boolean;
  maxProfilesQuota?: number;
  status?: GologinAccountStatus;
}

export class GologinAccountPoolService {
  constructor(private readonly db: PrismaClient = prisma) {}

  private maskApiKey(key: string): string {
    if (!key || key.length < 8) return '****';
    return `${key.slice(0, 4)}...${key.slice(-4)}`;
  }

  async listAccounts(): Promise<GologinAccountListItem[]> {
    const accounts = await this.db.gologinMasterAccount.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        _count: {
          select: { profiles: true },
        },
      },
    });

    return accounts.map((acc) => {
      let masked = '****';
      try {
        const decrypted = decryptSecret(acc.encryptedApiKey);
        masked = this.maskApiKey(decrypted);
      } catch {
        masked = '[Mã hóa lỗi]';
      }

      return {
        id: acc.id,
        name: acc.name,
        email: acc.email,
        status: acc.status,
        isActive: acc.isActive,
        maxProfilesQuota: acc.maxProfilesQuota,
        currentProfileCount: acc._count.profiles,
        dailyLaunchCount: acc.dailyLaunchCount,
        lastUsedAt: acc.lastUsedAt,
        rateLimitResetAt: acc.rateLimitResetAt,
        createdAt: acc.createdAt,
        updatedAt: acc.updatedAt,
        maskedApiKey: masked,
      };
    });
  }

  async getAccountById(id: string) {
    return this.db.gologinMasterAccount.findUnique({
      where: { id },
    });
  }

  async createAccount(input: CreateGologinAccountInput) {
    const trimmedKey = input.apiKey.trim();
    if (!trimmedKey) {
      throw new Error('API Key không được để trống');
    }

    const encryptedApiKey = encryptSecret(trimmedKey);
    return this.db.gologinMasterAccount.create({
      data: {
        name: input.name.trim(),
        email: input.email.trim().toLowerCase(),
        encryptedApiKey,
        maxProfilesQuota: input.maxProfilesQuota ?? 1000,
        status: GologinAccountStatus.HEALTHY,
        isActive: true,
      },
    });
  }

  async updateAccount(id: string, input: UpdateGologinAccountInput) {
    const updateData: {
      name?: string;
      email?: string;
      encryptedApiKey?: string;
      isActive?: boolean;
      maxProfilesQuota?: number;
      status?: GologinAccountStatus;
    } = {};

    if (input.name !== undefined) updateData.name = input.name.trim();
    if (input.email !== undefined) updateData.email = input.email.trim().toLowerCase();
    if (input.apiKey !== undefined && input.apiKey.trim() !== '') {
      updateData.encryptedApiKey = encryptSecret(input.apiKey.trim());
    }
    if (input.isActive !== undefined) updateData.isActive = input.isActive;
    if (input.maxProfilesQuota !== undefined) updateData.maxProfilesQuota = input.maxProfilesQuota;
    if (input.status !== undefined) updateData.status = input.status;

    return this.db.gologinMasterAccount.update({
      where: { id },
      data: updateData,
    });
  }

  async deleteAccount(id: string): Promise<{ success: boolean }> {
    const profileCount = await this.db.profile.count({
      where: { gologinAccountId: id },
    });

    if (profileCount > 0) {
      throw new Error(`Không thể xóa tài khoản đang liên kết với ${profileCount} profile. Vui lòng chuyển profile sang tài khoản khác trước.`);
    }

    await this.db.gologinMasterAccount.delete({
      where: { id },
    });

    return { success: true };
  }

  /**
   * Cân bằng tải để lấy một Master Key sẵn sàng (Least-Loaded hoặc Round-Robin).
   * Tự động fallback về biến môi trường GOLOGIN_MASTER_API_KEY nếu chưa có tài khoản nào trong DB.
   */
  async acquireActiveAccount(strategy: 'LEAST_LOADED' | 'ROUND_ROBIN' = 'LEAST_LOADED'): Promise<AcquiredGologinAccount> {
    const now = new Date();

    // 1. Tự động phục hồi các tài khoản đã hết thời gian Rate-Limited
    await this.db.gologinMasterAccount.updateMany({
      where: {
        status: GologinAccountStatus.RATE_LIMITED,
        rateLimitResetAt: { lte: now },
      },
      data: {
        status: GologinAccountStatus.HEALTHY,
        rateLimitResetAt: null,
      },
    });

    // 2. Tìm tất cả tài khoản đang ACTIVE và HEALTHY
    const candidateAccounts = await this.db.gologinMasterAccount.findMany({
      where: {
        isActive: true,
        status: GologinAccountStatus.HEALTHY,
      },
      include: {
        _count: {
          select: { profiles: true },
        },
      },
    });

    // 3. Nếu không có tài khoản nào trong DB, Fallback về biến môi trường
    if (candidateAccounts.length === 0) {
      const fallbackKey = getGologinMasterApiKey() || '';
      return {
        id: 'ENV_FALLBACK',
        name: 'Environment Master Account',
        email: 'master@env.local',
        apiKey: fallbackKey,
      };
    }

    // 4. Áp dụng chiến thuật chọn Key
    let selectedAccount = candidateAccounts[0];

    if (strategy === 'LEAST_LOADED') {
      // Ưu tiên account có tỷ lệ sử dụng ít nhất
      selectedAccount = candidateAccounts.reduce((prev, curr) => {
        const prevRatio = prev._count.profiles / Math.max(prev.maxProfilesQuota, 1);
        const currRatio = curr._count.profiles / Math.max(curr.maxProfilesQuota, 1);
        return currRatio < prevRatio ? curr : prev;
      });
    } else {
      // Round-Robin theo thời gian sử dụng gần nhất
      selectedAccount = candidateAccounts.reduce((prev, curr) => {
        const prevTime = prev.lastUsedAt ? prev.lastUsedAt.getTime() : 0;
        const currTime = curr.lastUsedAt ? curr.lastUsedAt.getTime() : 0;
        return currTime < prevTime ? curr : prev;
      });
    }

    // 5. Cập nhật lastUsedAt và tăng launchCount
    await this.db.gologinMasterAccount.update({
      where: { id: selectedAccount.id },
      data: {
        lastUsedAt: now,
        dailyLaunchCount: { increment: 1 },
      },
    }).catch(() => {
      // Non-blocking update failure
    });

    const decryptedKey = decryptSecret(selectedAccount.encryptedApiKey);

    return {
      id: selectedAccount.id,
      name: selectedAccount.name,
      email: selectedAccount.email,
      apiKey: decryptedKey,
    };
  }

  /**
   * Đánh dấu một Master Key bị rate-limited khi GoLogin Cloud trả về HTTP 429.
   * Tự động cách ly trong 15 phút.
   */
  async reportRateLimit(accountId: string, backoffMinutes = 15): Promise<void> {
    if (accountId === 'ENV_FALLBACK') return;

    const resetAt = new Date(Date.now() + backoffMinutes * 60 * 1000);
    await this.db.gologinMasterAccount.update({
      where: { id: accountId },
      data: {
        status: GologinAccountStatus.RATE_LIMITED,
        rateLimitResetAt: resetAt,
      },
    }).catch(() => {});
  }

  /**
   * Kiểm tra kết nối API Key trực tiếp với GoLogin Cloud
   */
  async verifyAccount(id: string): Promise<{
    valid: boolean;
    profileCount?: number;
    email?: string;
    message?: string;
  }> {
    let apiKey = '';
    if (id === 'ENV_FALLBACK') {
      apiKey = getGologinMasterApiKey() || '';
    } else {
      const account = await this.db.gologinMasterAccount.findUnique({
        where: { id },
      });
      if (!account) throw new Error('Không tìm thấy tài khoản GoLogin');
      apiKey = decryptSecret(account.encryptedApiKey);
    }

    try {
      const baseUrl = process.env.GOLOGIN_API_BASE_URL || 'https://api.gologin.com';
      const response = await axios.get(`${baseUrl}/browser/v2`, {
        headers: {
          Authorization: `Bearer ${apiKey}`,
        },
        params: { page: 1, limit: 1 },
        timeout: 10000,
      });

      const count = response.data?.allProfilesCount ?? response.data?.profiles?.length ?? 0;

      if (id !== 'ENV_FALLBACK') {
        await this.db.gologinMasterAccount.update({
          where: { id },
          data: {
            status: GologinAccountStatus.HEALTHY,
            rateLimitResetAt: null,
          },
        }).catch(() => {});
      }

      return {
        valid: true,
        profileCount: count,
        message: 'Kết nối GoLogin Cloud thành công!',
      };
    } catch (error: unknown) {
      const status = axios.isAxiosError(error) ? error.response?.status : undefined;
      let errMsg = error instanceof Error ? error.message : 'Unknown error';

      if (status === 401 || status === 403) {
        errMsg = 'API Key không hợp lệ hoặc đã hết hạn';
        if (id !== 'ENV_FALLBACK') {
          await this.db.gologinMasterAccount.update({
            where: { id },
            data: { status: GologinAccountStatus.EXPIRED },
          }).catch(() => {});
        }
      } else if (status === 429) {
        errMsg = 'Tài khoản đang bị GoLogin giới hạn tốc độ (Rate Limit 429)';
        if (id !== 'ENV_FALLBACK') {
          await this.reportRateLimit(id);
        }
      }

      return {
        valid: false,
        message: errMsg,
      };
    }
  }
}

export const gologinAccountPoolService = new GologinAccountPoolService();
