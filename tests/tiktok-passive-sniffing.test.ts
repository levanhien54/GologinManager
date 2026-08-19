import { describe, it, expect, vi } from 'vitest';

vi.mock('electron', () => ({
  BrowserWindow: {
    getAllWindows: () => [],
  },
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (plaintext: string) => Buffer.from(plaintext, 'utf8'),
    decryptString: (encrypted: Buffer) => encrypted.toString('utf8'),
  },
}));

vi.mock('electron-store', () => ({
  default: class MockStore {
    get() {
      return {};
    }
    set() {}
  },
}));

vi.mock('../src/desktop/main/utils/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { TikTokPassiveSniffingService } from '../src/desktop/main/services/tiktok-passive-sniffing.service';

describe('TikTok Passive CDP Sniffing Service', () => {
  it('should accurately detect matching TikTok stats endpoints', () => {
    expect(TikTokPassiveSniffingService.isMatchingTikTokEndpoint('https://www.tiktok.com/api/user/detail/?aid=1988&uniqueId=test_creator')).toBe(true);
    expect(TikTokPassiveSniffingService.isMatchingTikTokEndpoint('https://www.tiktok.com/creator-center/api/creator_plus/dashboard/overview')).toBe(true);
    expect(TikTokPassiveSniffingService.isMatchingTikTokEndpoint('https://seller-us.tiktok.com/seller/api/v1/affiliate/overview')).toBe(true);
    expect(TikTokPassiveSniffingService.isMatchingTikTokEndpoint('https://www.tiktok.com/api/v1/creator_rewards/overview')).toBe(true);
    expect(TikTokPassiveSniffingService.isMatchingTikTokEndpoint('https://www.google.com/search?q=tiktok')).toBe(false);
    expect(TikTokPassiveSniffingService.isMatchingTikTokEndpoint('https://www.tiktok.com/static/style.css')).toBe(false);
    expect(TikTokPassiveSniffingService.isMatchingTikTokEndpoint('https://evil-example.com/redirect?tiktok.com/api/user/detail/')).toBe(false);
  });

  it('should parse TikTok User Detail payload correctly', () => {
    const rawPayload = {
      userInfo: {
        user: {
          id: '1234567890',
          uniqueId: 'viral_creator_us',
          nickname: 'Viral US Studio',
          avatarLarger: 'https://p16-sign-va.tiktokcdn.com/avatar1.jpeg',
          verified: true,
        },
        stats: {
          followerCount: 245000,
          followingCount: 120,
          heartCount: 3800000,
          videoCount: 142,
        },
      },
    };

    const stats = TikTokPassiveSniffingService.parseTikTokResponseBody(
      'https://www.tiktok.com/api/user/detail/?aid=1988',
      rawPayload,
    );

    expect(stats).not.toBeNull();
    expect(stats?.tiktokUsername).toBe('viral_creator_us');
    expect(stats?.tiktokNickname).toBe('Viral US Studio');
    expect(stats?.avatarUrl).toBe('https://p16-sign-va.tiktokcdn.com/avatar1.jpeg');
    expect(stats?.kycStatus).toBe('DA_KYC');
    expect(stats?.followerCount).toBe(245000);
    expect(stats?.likeCount).toBe(3800000);
    expect(stats?.videoCount).toBe(142);
    expect(stats?.cookieStatus).toBe('LIVE');
    expect(typeof stats?.lastCheckedAt).toBe('string');
  });

  it('should parse Creator Rewards & Financial Dashboard payload correctly', () => {
    const rawPayload = {
      data: {
        total_view_count: 5200000,
        thirty_days_views: 1850000,
        balance: 1420.50,
        total_earned: 9680.00,
        rpm: 0.85,
        commission: 340.20,
      },
    };

    const stats = TikTokPassiveSniffingService.parseTikTokResponseBody(
      'https://www.tiktok.com/creator-center/api/creator_rewards/overview',
      rawPayload,
    );

    expect(stats).not.toBeNull();
    expect(stats?.totalViewCount).toBe(5200000);
    expect(stats?.thirtyDaysViewCount).toBe(1850000);
    expect(stats?.balanceAmount).toBe(1420.50);
    expect(stats?.earnedAmount).toBe(9680.00);
    expect(stats?.rpm).toBe(0.85);
    expect(stats?.commissionAmount).toBe(340.20);
  });

  it('should parse Seller Center / Affiliate Shop payload correctly', () => {
    const rawPayload = {
      data: {
        shop_id: 'shop_us_999',
        violation_count: 1,
      },
    };

    const stats = TikTokPassiveSniffingService.parseTikTokResponseBody(
      'https://seller-us.tiktok.com/seller/api/v1/affiliate/overview',
      rawPayload,
    );

    expect(stats).not.toBeNull();
    expect(stats?.shopLinked).toBe(true);
    expect(stats?.violationCount).toBe(1);
  });

  it('should return null for empty seller data', () => {
    const stats = TikTokPassiveSniffingService.parseTikTokResponseBody(
      'https://seller-us.tiktok.com/seller/api/v1/affiliate/overview',
      { data: {} },
    );

    expect(stats).toBeNull();
  });

  it('should return null safely for non-matching or empty JSON', () => {
    expect(TikTokPassiveSniffingService.parseTikTokResponseBody('https://www.tiktok.com/api/unrelated', {})).toBeNull();
    expect(TikTokPassiveSniffingService.parseTikTokResponseBody('https://www.tiktok.com/api/user/detail/', null as unknown as Record<string, unknown>)).toBeNull();
  });
});
