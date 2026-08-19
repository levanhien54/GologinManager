import { Prisma, ProxyStatus } from '@prisma/client';
import { prisma } from '../database/prisma';

const availableProxySelect = {
  id: true,
  host: true,
  port: true,
  protocol: true,
  username: true,
  status: true,
  country: true,
  city: true,
  provider: true,
  latencyMs: true,
  lastCheckAt: true,
  failCount: true,
  successCount: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.ProxySelect;

export type AvailableProxy = Prisma.ProxyGetPayload<{ select: typeof availableProxySelect }>;

export class ProxyPoolService {
  static async getBestAvailableProxy(preferredCountry?: string): Promise<AvailableProxy | null> {
    const normalizedCountry = preferredCountry?.trim();
    const where: Prisma.ProxyWhereInput = {
      status: ProxyStatus.ACTIVE,
      latencyMs: { gt: 0 },
      ...(normalizedCountry ? { country: normalizedCountry } : {}),
    };

    const proxy = await prisma.proxy.findFirst({
      where,
      orderBy: { latencyMs: 'asc' },
      select: availableProxySelect,
    });

    if (!proxy && normalizedCountry) {
      return prisma.proxy.findFirst({
        where: { status: ProxyStatus.ACTIVE, latencyMs: { gt: 0 } },
        orderBy: { latencyMs: 'asc' },
        select: availableProxySelect,
      });
    }

    return proxy;
  }

  static async autoAssignProxy(profileId: string, preferredCountry?: string): Promise<AvailableProxy | null> {
    const bestProxy = await this.getBestAvailableProxy(preferredCountry);
    if (!bestProxy) return null;

    await prisma.profile.update({
      where: { id: profileId },
      data: { proxyId: bestProxy.id },
    });

    return bestProxy;
  }

  static async failoverProxyIfDead(
    profileId: string,
    currentProxy: { id: string; status: ProxyStatus; country?: string | null } | null,
    tx: Prisma.TransactionClient = prisma,
  ): Promise<{ failoverOccurred: boolean; newProxyId?: string }> {
    if (!currentProxy || currentProxy.status !== ProxyStatus.DEAD) {
      return { failoverOccurred: false };
    }

    const fallbackProxy = await this.getBestAvailableProxy(currentProxy.country ?? undefined);
    if (!fallbackProxy || fallbackProxy.id === currentProxy.id) {
      return { failoverOccurred: false };
    }

    await tx.profile.update({
      where: { id: profileId },
      data: { proxyId: fallbackProxy.id },
    });

    return { failoverOccurred: true, newProxyId: fallbackProxy.id };
  }
}
