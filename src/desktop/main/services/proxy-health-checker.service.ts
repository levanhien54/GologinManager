import net from 'node:net';
import { performance } from 'node:perf_hooks';
import type { CleanLaunchPayload } from '@shared/types/session.types';
import { logger } from '../utils/logger';

export interface ProxyHealthStatus {
  isAlive: boolean;
  latencyMs: number;
  error?: string;
}

export class ProxyHealthCheckerService {
  /**
   * Kiểm tra nhanh tình trạng Proxy trước khi mở Profile (Pre-Launch Ping).
   * Timeout mặc định: 3000ms.
   */
  static async checkProxyHealth(
    proxyConfig: CleanLaunchPayload['proxyConfig'],
    timeoutMs = 3000,
  ): Promise<ProxyHealthStatus> {
    if (!proxyConfig || proxyConfig.mode === 'direct' || !proxyConfig.serverUrl) {
      return { isAlive: true, latencyMs: 0 };
    }

    try {
      const url = new URL(proxyConfig.serverUrl);
      const host = url.hostname;
      const port = Number(url.port) || (url.protocol === 'https:' ? 443 : 80);

      if (!host || !port) {
        return { isAlive: false, latencyMs: 0, error: 'Địa chỉ Proxy không hợp lệ' };
      }

      const start = performance.now();
      const isAlive = await this.testTcpConnection(host, port, timeoutMs);
      const latencyMs = Math.round(performance.now() - start);

      if (!isAlive) {
        return {
          isAlive: false,
          latencyMs,
          error: `Không thể kết nối tới Proxy ${host}:${port} (Timeout ${timeoutMs}ms)`,
        };
      }

      return { isAlive: true, latencyMs };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.warn('[ProxyHealthCheck] Kiểm tra Proxy thất bại', { error: msg });
      return { isAlive: false, latencyMs: 0, error: msg };
    }
  }

  private static testTcpConnection(host: string, port: number, timeoutMs: number): Promise<boolean> {
    return new Promise((resolve) => {
      const socket = new net.Socket();
      let resolved = false;

      const finish = (result: boolean) => {
        if (!resolved) {
          resolved = true;
          socket.destroy();
          resolve(result);
        }
      };

      socket.setTimeout(timeoutMs);
      socket.once('connect', () => finish(true));
      socket.once('timeout', () => finish(false));
      socket.once('error', () => finish(false));

      socket.connect(port, host);
    });
  }
}
