import axios from 'axios';
import type { Page, CDPSession } from 'puppeteer-core';
import { BrowserWindow } from 'electron';
import { gatewayAuthService } from './gateway-auth.service';
import { logger } from '../utils/logger';
import type { TikTokProfileMetadata } from '@shared/types/tiktok.types';

export interface SniffedTikTokStats extends Partial<TikTokProfileMetadata> {
  lastCheckedAt?: string;
}

interface PendingRequest {
  profileId: string;
  url: string;
}

interface PageSnifferAttachment {
  cdp: CDPSession;
  page: Page;
  profileId: string;
  pendingRequests: Map<string, PendingRequest>;
  disposed: boolean;
  cleanup: () => void;
}

const SUPPORTED_TIKTOK_PATHS = [
  '/api/user/detail/',
  '/node/share/user/',
  '/creator-center/api/',
  '/creator_rewards/overview',
  '/i18n_creator/overview',
  '/creator_plus/dashboard',
  '/seller/api/',
  '/affiliate/overview',
] as const;

const SUPPORTED_TIKTOK_HOSTS = ['tiktok.com', 'tiktokv.com'] as const;
const SUPPORTED_RESPONSE_TYPES = ['application/json', 'text/json'];

export class TikTokPassiveSniffingService {
  private static readonly attachments = new WeakMap<Page, PageSnifferAttachment>();

  static async attachSniffer(page: Page, profileId: string): Promise<void> {
    const existing = this.attachments.get(page);
    if (existing && !existing.disposed) return;

    try {
      const cdp = await page.createCDPSession();
      if (!cdp || typeof cdp.send !== 'function') return;

      await cdp.send('Network.enable');

      const attachment: PageSnifferAttachment = {
        cdp,
        page,
        profileId,
        pendingRequests: new Map<string, PendingRequest>(),
        disposed: false,
        cleanup: () => undefined,
      };

      const onResponseReceived = (params: {
        requestId: string;
        response?: { url?: string; status?: number; mimeType?: string };
      }): void => {
        if (attachment.disposed) return;
        const url = params.response?.url || '';
        const status = params.response?.status;
        const mimeType = params.response?.mimeType;
        if (!this.isMatchingTikTokEndpoint(url)) return;
        if (typeof status !== 'number' || status < 200 || status >= 300) return;
        if (!this.isSupportedJsonMimeType(mimeType)) return;
        attachment.pendingRequests.set(params.requestId, { profileId, url });
      };

      const onLoadingFinished = (params: { requestId: string }): void => {
        if (attachment.disposed) return;
        const pending = attachment.pendingRequests.get(params.requestId);
        if (!pending) return;
        attachment.pendingRequests.delete(params.requestId);
        void this.extractAndSyncResponse(attachment, params.requestId, pending.profileId, pending.url);
      };

      const onLoadingFailed = (params: { requestId: string }): void => {
        attachment.pendingRequests.delete(params.requestId);
      };

      if (typeof cdp.on === 'function') {
        cdp.on('Network.responseReceived', onResponseReceived);
        cdp.on('Network.loadingFinished', onLoadingFinished);
        cdp.on('Network.loadingFailed', onLoadingFailed);
      }

      const cleanup = (): void => {
        if (attachment.disposed) return;
        attachment.disposed = true;
        attachment.pendingRequests.clear();
        if (typeof cdp.off === 'function') {
          cdp.off('Network.responseReceived', onResponseReceived);
          cdp.off('Network.loadingFinished', onLoadingFinished);
          cdp.off('Network.loadingFailed', onLoadingFailed);
        }
        this.attachments.delete(page);
      };

      attachment.cleanup = cleanup;
      this.attachments.set(page, attachment);

      if (typeof page?.once === 'function') {
        page.once('close', cleanup);
      }
    } catch (error: unknown) {
      logger.error('Failed to attach TikTok passive CDP sniffer', {
        profileId,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  static detachSniffer(page: Page): void {
    this.attachments.get(page)?.cleanup();
  }

  static isMatchingTikTokEndpoint(url: string): boolean {
    if (!url || typeof url !== 'string') return false;
    try {
      const parsed = new URL(url);
      const hostname = parsed.hostname.toLowerCase();
      const pathname = parsed.pathname.toLowerCase();
      const isSupportedHost = SUPPORTED_TIKTOK_HOSTS.some((domain) => hostname === domain || hostname.endsWith(`.${domain}`));
      if (!isSupportedHost) return false;
      return SUPPORTED_TIKTOK_PATHS.some((path) => pathname.includes(path));
    } catch {
      return false;
    }
  }

  private static isSupportedJsonMimeType(mimeType: string | undefined): boolean {
    if (typeof mimeType !== 'string' || mimeType.length === 0) return false;
    const lower = mimeType.toLowerCase();
    return SUPPORTED_RESPONSE_TYPES.some((supported) => lower.includes(supported)) || lower.includes('+json');
  }

  static parseTikTokResponseBody(url: string, rawJson: Record<string, unknown>): SniffedTikTokStats | null {
    if (!rawJson || typeof rawJson !== 'object') return null;
    const lower = url.toLowerCase();
    const stats: SniffedTikTokStats = {
      lastCheckedAt: new Date().toISOString(),
      cookieStatus: 'LIVE',
    };

    let hasExtractedData = false;

    if (lower.includes('/api/user/detail/') || lower.includes('/node/share/user/')) {
      const userInfo = (rawJson.userInfo || rawJson.user || rawJson.data) as Record<string, unknown> | undefined;
      if (userInfo && typeof userInfo === 'object') {
        const user = (userInfo.user || userInfo) as Record<string, unknown>;
        const userStats = (userInfo.stats || userInfo.userStats || {}) as Record<string, unknown>;

        if (typeof user.uniqueId === 'string' && user.uniqueId) {
          stats.tiktokUsername = user.uniqueId;
          hasExtractedData = true;
        }
        if (typeof user.nickname === 'string') {
          stats.tiktokNickname = user.nickname;
          hasExtractedData = true;
        }
        if (typeof user.avatarLarger === 'string' || typeof user.avatarMedium === 'string' || typeof user.avatarThumb === 'string') {
          stats.avatarUrl = (user.avatarLarger || user.avatarMedium || user.avatarThumb) as string;
          hasExtractedData = true;
        }
        if (user.verified === true) {
          stats.kycStatus = 'DA_KYC';
          hasExtractedData = true;
        }

        if (typeof userStats.followerCount === 'number') {
          stats.followerCount = userStats.followerCount;
          hasExtractedData = true;
        }
        if (typeof userStats.heartCount === 'number' || typeof userStats.heart === 'number') {
          stats.likeCount = (userStats.heartCount ?? userStats.heart) as number;
          hasExtractedData = true;
        }
        if (typeof userStats.videoCount === 'number') {
          stats.videoCount = userStats.videoCount;
          hasExtractedData = true;
        }
      }
    }

    if (
      lower.includes('/creator-center/api/') ||
      lower.includes('/creator_rewards/overview') ||
      lower.includes('/i18n_creator/overview') ||
      lower.includes('/creator_plus/dashboard')
    ) {
      const data = (rawJson.data || rawJson.result || rawJson) as Record<string, unknown>;
      if (data && typeof data === 'object') {
        if (typeof data.total_view_count === 'number' || typeof data.video_views === 'number') {
          stats.totalViewCount = (data.total_view_count ?? data.video_views) as number;
          hasExtractedData = true;
        }
        if (typeof data.thirty_days_views === 'number' || typeof data.month_views === 'number') {
          stats.thirtyDaysViewCount = (data.thirty_days_views ?? data.month_views) as number;
          hasExtractedData = true;
        }
        if (typeof data.balance === 'number' || typeof data.available_balance === 'number') {
          stats.balanceAmount = (data.balance ?? data.available_balance) as number;
          hasExtractedData = true;
        }
        if (typeof data.total_earned === 'number' || typeof data.estimated_revenue === 'number') {
          stats.earnedAmount = (data.total_earned ?? data.estimated_revenue) as number;
          hasExtractedData = true;
        }
        if (typeof data.rpm === 'number' || typeof data.effective_rpm === 'number') {
          stats.rpm = (data.rpm ?? data.effective_rpm) as number;
          hasExtractedData = true;
        }
        if (typeof data.commission === 'number') {
          stats.commissionAmount = data.commission as number;
          hasExtractedData = true;
        }
      }
    }

    if (lower.includes('/seller/api/') || lower.includes('/affiliate/overview')) {
      const shopData = (rawJson.data || rawJson.shop || rawJson) as Record<string, unknown>;
      if (shopData && typeof shopData === 'object' && Object.keys(shopData).length > 0) {
        stats.shopLinked = true;
        if (typeof shopData.violation_count === 'number' || typeof shopData.points === 'number') {
          stats.violationCount = (shopData.violation_count ?? shopData.points) as number;
        }
        hasExtractedData = true;
      }
    }

    return hasExtractedData ? stats : null;
  }

  private static async extractAndSyncResponse(
    attachment: PageSnifferAttachment,
    requestId: string,
    profileId: string,
    url: string,
  ): Promise<void> {
    try {
      const response = await attachment.cdp.send('Network.getResponseBody', { requestId }) as {
        body?: string;
        base64Encoded?: boolean;
      };
      if (attachment.disposed || !response.body) return;

      const body = response.base64Encoded
        ? Buffer.from(response.body, 'base64').toString('utf8')
        : response.body;

      let json: Record<string, unknown>;
      try {
        json = JSON.parse(body);
      } catch {
        return;
      }

      const extracted = this.parseTikTokResponseBody(url, json);
      if (!extracted || attachment.disposed) return;

      await this.sendStatsToGatewayWithRetry(profileId, extracted);
    } catch (error: unknown) {
      logger.error('Failed to parse or sync TikTok CDP response', {
        profileId,
        url,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  private static statsOutbox = new Map<string, { stats: SniffedTikTokStats; attempts: number }>();
  private static outboxTimer: NodeJS.Timeout | null = null;

  static async sendStatsToGatewayWithRetry(profileId: string, stats: SniffedTikTokStats): Promise<void> {
    try {
      const auth = await gatewayAuthService.refresh();
      await axios.put(
        `${gatewayAuthService.baseUrl}/profiles/${profileId}/tiktok-stats`,
        stats,
        {
          headers: {
            Authorization: `Bearer ${auth.accessToken}`,
          },
          timeout: 10_000,
        },
      );

      // Remove from outbox on success
      this.statsOutbox.delete(profileId);

      // Broadcast realtime event to all open renderer windows
      const windows = BrowserWindow.getAllWindows();
      for (const win of windows) {
        if (!win.isDestroyed()) {
          win.webContents.send('tiktok:statsUpdated', {
            profileId,
            stats,
          });
        }
      }

      logger.info('TikTok passive CDP stats synced successfully', {
        profileId,
        fieldsUpdated: Object.keys(stats),
      });
    } catch (error: unknown) {
      logger.warn('Failed to sync TikTok stats to Gateway, enqueuing to outbox retry', {
        profileId,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      const current = this.statsOutbox.get(profileId);
      this.statsOutbox.set(profileId, {
        stats: { ...(current?.stats || {}), ...stats },
        attempts: (current?.attempts || 0) + 1,
      });
      this.scheduleOutboxDrain();
    }
  }

  private static scheduleOutboxDrain(): void {
    if (this.outboxTimer) return;
    this.outboxTimer = setTimeout(async () => {
      this.outboxTimer = null;
      if (this.statsOutbox.size === 0) return;

      const entries = [...this.statsOutbox.entries()];
      for (const [pId, item] of entries) {
        if (item.attempts > 10) {
          this.statsOutbox.delete(pId);
          continue;
        }
        await this.sendStatsToGatewayWithRetry(pId, item.stats);
      }

      if (this.statsOutbox.size > 0) {
        this.scheduleOutboxDrain();
      }
    }, 10_000);
    this.outboxTimer.unref();
  }
}

