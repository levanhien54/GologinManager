import { runProxyHealthCheck } from '../jobs/proxy-cron.worker';

export interface BenchmarkResult {
  totalChecked: number;
  healthyCount: number;
  deadCount: number;
}

/**
 * Proxy health sweep delegate. Does NOT install a competing timer;
 * Graphile Worker owns all scheduling (see background.worker.ts crontab).
 * This service is for manual on-demand sweeps and legacy compatibility.
 */
export class ProxyBenchmarkerService {
  private static isRunning = false;

  /**
   * Quét và kiểm tra độ trễ của toàn bộ Proxy trong hệ thống.
   * Delegates to the canonical health sweep worker.
   */
  static async benchmarkAllProxies(): Promise<BenchmarkResult> {
    if (this.isRunning) return { totalChecked: 0, healthyCount: 0, deadCount: 0 };
    this.isRunning = true;

    try {
      const result = await runProxyHealthCheck();
      return {
        totalChecked: result.total,
        healthyCount: result.activeCount,
        deadCount: result.deadCount,
      };
    } finally {
      this.isRunning = false;
    }
  }
}
