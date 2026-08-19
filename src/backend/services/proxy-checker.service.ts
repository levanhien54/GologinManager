import axios from 'axios';
import { ProxyProtocol } from '@prisma/client';
import { SocksProxyAgent } from 'socks-proxy-agent';
import { HttpProxyAgent } from 'http-proxy-agent';
import { HttpsProxyAgent } from 'https-proxy-agent';
import { decryptSecret } from '../utils/crypto';

export interface ProxyTestResult {
  isAlive: boolean;
  latencyMs: number;
  ip?: string;
  country?: string;
  errorMessage?: string;
}

export interface ProxyConnectionConfig {
  protocol: ProxyProtocol;
  host: string;
  port: number;
  username?: string | null;
  password?: string | null;
}

function readIp(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const ip = (value as { ip?: unknown }).ip;
  return typeof ip === 'string' && ip.length <= 64 ? ip : undefined;
}

function safeConnectionError(error: unknown): string {
  if (!axios.isAxiosError(error)) return 'Proxy connection failed';
  if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') return 'Connection timed out';
  if (error.response) return 'Proxy endpoint returned an invalid response';
  return 'Proxy connection failed';
}

export class ProxyCheckerService {
  private static getAgent(proxy: ProxyConnectionConfig) {
    const rawPassword = proxy.password ? decryptSecret(proxy.password) : '';
    const auth = proxy.username && rawPassword
      ? `${encodeURIComponent(proxy.username)}:${encodeURIComponent(rawPassword)}@`
      : '';
    const proxyUrl = `${proxy.protocol.toLowerCase()}://${auth}${proxy.host}:${proxy.port}`;

    if (proxy.protocol === ProxyProtocol.SOCKS4 || proxy.protocol === ProxyProtocol.SOCKS5) {
      const socksAgent = new SocksProxyAgent(proxyUrl);
      return { httpAgent: socksAgent, httpsAgent: socksAgent };
    }

    return {
      httpAgent: new HttpProxyAgent(proxyUrl),
      httpsAgent: new HttpsProxyAgent(proxyUrl),
    };
  }

  static async testProxy(
    proxy: ProxyConnectionConfig,
    targetUrl = 'https://api.ipify.org?format=json',
    timeoutMs = 7000,
  ): Promise<ProxyTestResult> {
    const start = performance.now();
    try {
      const agents = this.getAgent(proxy);
      const response = await axios.get<unknown>(targetUrl, {
        ...agents,
        timeout: Math.min(Math.max(timeoutMs, 1000), 30_000),
        maxRedirects: 3,
        proxy: false,
      });
      const ip = readIp(response.data);

      return {
        isAlive: true,
        latencyMs: Math.round(performance.now() - start),
        ...(ip ? { ip } : {}),
      };
    } catch (error: unknown) {
      return {
        isAlive: false,
        latencyMs: -1,
        errorMessage: safeConnectionError(error),
      };
    }
  }
}
