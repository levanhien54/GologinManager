import { ProxyStatus } from '@prisma/client';
import { ProxyCheckerService } from '../services/proxy-checker.service';
import { prisma } from '../database/prisma';

export interface ProxyHealthCheckResult {
  total: number;
  activeCount: number;
  deadCount: number;
  failedCount: number;
}

/** Runs one proxy health sweep. Scheduling is owned by Graphile Worker. */
export async function runProxyHealthCheck(): Promise<ProxyHealthCheckResult> {
  const proxies = await prisma.proxy.findMany();
  if (proxies.length === 0) return { total: 0, activeCount: 0, deadCount: 0, failedCount: 0 };

  const probeResults = await Promise.all(
    proxies.map(async (proxy) => {
      const result = await ProxyCheckerService.testProxy(proxy, 'https://api.ipify.org?format=json', 5000);
      return { proxyId: proxy.id, isAlive: result.isAlive, latencyMs: result.latencyMs };
    }),
  );

  let activeCount = 0;
  let deadCount = 0;
  let failedCount = 0;
  const now = new Date();

  for (const probe of probeResults) {
    try {
      if (probe.isAlive) {
        await prisma.proxy.update({
          where: { id: probe.proxyId },
          data: { status: ProxyStatus.ACTIVE, latencyMs: probe.latencyMs, lastCheckAt: now, successCount: { increment: 1 } },
        });
        activeCount += 1;
      } else {
        await prisma.proxy.update({
          where: { id: probe.proxyId },
          data: { status: ProxyStatus.DEAD, latencyMs: -1, lastCheckAt: now, failCount: { increment: 1 } },
        });
        deadCount += 1;
      }
    } catch (error: unknown) {
      failedCount += 1;
      console.error('[ProxyHealth] Proxy update failed:', error instanceof Error ? error.message : String(error));
    }
  }

  if (failedCount > 0) {
    console.error(`[ProxyHealth] Sweep completed with ${failedCount} DB update failures (no retry — already committed updates are durable)`);
  }
  console.log(`[ProxyHealth] Sweep complete: ${activeCount} live, ${deadCount} dead${failedCount ? `, ${failedCount} failed` : ''}`);
  return { total: proxies.length, activeCount, deadCount, failedCount };
}
