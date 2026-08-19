import https from 'node:https';
import http from 'node:http';
import { HttpsProxyAgent } from 'https-proxy-agent';
import { SocksProxyAgent } from 'socks-proxy-agent';
import * as proxyChain from 'proxy-chain';
import type { CleanLaunchPayload } from '../../../shared/types/session.types';

export interface EgressInspectionResult {
  success: boolean;
  ip?: string;
  country?: string;
  latencyMs?: number;
  error?: string;
  isDirect: boolean;
}

/**
 * Dịch vụ kiểm tra IP đầu ra thực tế và phát hiện rò rỉ IP qua kết nối Proxy
 */
export class EgressIpInspectorService {
  public static async inspectEgressIp(
    proxyConfig?: CleanLaunchPayload['proxyConfig'],
    timeoutMs = 6000
  ): Promise<EgressInspectionResult> {
    const startTime = Date.now();

    if (!proxyConfig || proxyConfig.mode === 'direct' || !proxyConfig.serverUrl) {
      // Direct connection check
      try {
        const ip = await this.fetchIpDirect(timeoutMs);
        return {
          success: true,
          ip,
          latencyMs: Date.now() - startTime,
          isDirect: true,
        };
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Không thể kiểm tra IP trực tiếp';
        return {
          success: false,
          error: message,
          isDirect: true,
        };
      }
    }

    let localProxyUrl: string | null = null;
    let agent: http.Agent | https.Agent;

    try {
      if (proxyConfig.auth) {
        const upstream = `${proxyConfig.mode}://${proxyConfig.auth.username}:${proxyConfig.auth.password}@${proxyConfig.serverUrl.replace(/^.*:\/\//, '')}`;
        localProxyUrl = await proxyChain.anonymizeProxy(upstream);
        agent = new HttpsProxyAgent(localProxyUrl);
      } else {
        if (proxyConfig.mode.startsWith('socks')) {
          agent = new SocksProxyAgent(proxyConfig.serverUrl);
        } else {
          agent = new HttpsProxyAgent(proxyConfig.serverUrl);
        }
      }

      const ip = await this.fetchIpWithAgent(agent, timeoutMs);
      const latencyMs = Date.now() - startTime;

      return {
        success: true,
        ip,
        latencyMs,
        isDirect: false,
      };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Kiểm tra IP qua Proxy thất bại';
      return {
        success: false,
        error: message,
        latencyMs: Date.now() - startTime,
        isDirect: false,
      };
    } finally {
      if (localProxyUrl) {
        await proxyChain.closeAnonymizedProxy(localProxyUrl, true).catch(() => {});
      }
    }
  }

  private static fetchIpDirect(timeoutMs: number): Promise<string> {
    return new Promise((resolve, reject) => {
      const req = https.get('https://api.ipify.org?format=json', { timeout: timeoutMs }, (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          try {
            const parsed = JSON.parse(data);
            resolve(parsed.ip || data.trim());
          } catch {
            resolve(data.trim());
          }
        });
      });

      req.on('error', reject);
      req.on('timeout', () => {
        req.destroy();
        reject(new Error('Hết thời gian chờ phản hồi IP'));
      });
    });
  }

  private static fetchIpWithAgent(agent: http.Agent | https.Agent, timeoutMs: number): Promise<string> {
    return new Promise((resolve, reject) => {
      const req = https.get(
        'https://api.ipify.org?format=json',
        { agent, timeout: timeoutMs },
        (res) => {
          let data = '';
          res.on('data', (chunk) => (data += chunk));
          res.on('end', () => {
            try {
              const parsed = JSON.parse(data);
              resolve(parsed.ip || data.trim());
            } catch {
              resolve(data.trim());
            }
          });
        }
      );

      req.on('error', reject);
      req.on('timeout', () => {
        req.destroy();
        reject(new Error('Hết thời gian chờ phản hồi Proxy IP'));
      });
    });
  }
}
