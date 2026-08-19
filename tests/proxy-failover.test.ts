import { describe, expect, it, vi, beforeEach } from 'vitest';
import { ProxyStatus } from '@prisma/client';
import { ProxyPoolService } from '../src/backend/services/proxy-pool.service';
import { prisma } from '../src/backend/database/prisma';

vi.mock('../src/backend/database/prisma', () => ({
  prisma: {
    proxy: {
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    profile: {
      update: vi.fn(),
    },
  },
}));

describe('Proxy Pool & Failover Service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('selects best active proxy sorted by lowest latency', async () => {
    const mockBestProxy = {
      id: 'proxy-fast',
      host: '1.2.3.4',
      port: 8080,
      protocol: 'HTTP',
      status: ProxyStatus.ACTIVE,
      country: 'US',
      latencyMs: 120,
    };

    (prisma.proxy.findFirst as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(mockBestProxy);

    const result = await ProxyPoolService.getBestAvailableProxy('US');
    expect(result).toEqual(mockBestProxy);
    expect(prisma.proxy.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: ProxyStatus.ACTIVE,
          country: 'US',
        }),
        orderBy: { latencyMs: 'asc' },
      }),
    );
  });

  it('performs auto-failover when current profile proxy is DEAD', async () => {
    const mockFallbackProxy = {
      id: 'proxy-replacement-99',
      host: '5.6.7.8',
      port: 8080,
      protocol: 'HTTP',
      status: ProxyStatus.ACTIVE,
      country: 'VN',
      latencyMs: 85,
    };

    (prisma.proxy.findFirst as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(mockFallbackProxy);
    (prisma.profile.update as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 'profile-1',
      proxyId: 'proxy-replacement-99',
    });

    const deadProxy = {
      id: 'proxy-dead-1',
      status: ProxyStatus.DEAD,
      country: 'VN',
    };

    const failoverResult = await ProxyPoolService.failoverProxyIfDead('profile-1', deadProxy);
    expect(failoverResult.failoverOccurred).toBe(true);
    expect(failoverResult.newProxyId).toBe('proxy-replacement-99');
    expect(prisma.profile.update).toHaveBeenCalledWith({
      where: { id: 'profile-1' },
      data: { proxyId: 'proxy-replacement-99' },
    });
  });

  it('does NOT perform failover when current proxy is ACTIVE', async () => {
    const activeProxy = {
      id: 'proxy-healthy-1',
      status: ProxyStatus.ACTIVE,
      country: 'VN',
    };

    const failoverResult = await ProxyPoolService.failoverProxyIfDead('profile-1', activeProxy);
    expect(failoverResult.failoverOccurred).toBe(false);
    expect(prisma.profile.update).not.toHaveBeenCalled();
  });
});
