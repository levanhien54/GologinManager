import * as proxyChain from 'proxy-chain';
import type { CleanLaunchPayload } from '@shared/types/session.types';

type ProxyConfig = CleanLaunchPayload['proxyConfig'];
type NetworkProxyMode = Exclude<ProxyConfig['mode'], 'direct'>;

interface ProxyAuth {
  username: string;
  password: string;
}

export interface ProxyTunnelResult {
  localProxyArg: string;
  chromiumProxyHost: string | null;
  closeTunnel: (() => Promise<void>) | null;
}

const NETWORK_PROXY_MODES: readonly NetworkProxyMode[] = [
  'http',
  'https',
  'socks4',
  'socks5',
];

function isNetworkProxyMode(value: string): value is NetworkProxyMode {
  return NETWORK_PROXY_MODES.some((mode) => mode === value);
}

function containsControlCharacters(value: string): boolean {
  return [...value].some((character) => {
    const codePoint = character.codePointAt(0);
    return codePoint !== undefined && (codePoint <= 31 || codePoint === 127);
  });
}

function parseProxyAuth(value: unknown): ProxyAuth | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'object' || value === null) {
    throw new Error('Proxy authentication is invalid');
  }

  const candidate = value as Record<string, unknown>;
  const { username, password } = candidate;
  if (typeof username !== 'string' || typeof password !== 'string'
    || username.length === 0 || password.length === 0) {
    throw new Error('Proxy authentication requires a non-empty username and password');
  }
  if (containsControlCharacters(username) || containsControlCharacters(password)) {
    throw new Error('Proxy authentication contains invalid control characters');
  }

  return { username, password };
}

function parseProxyServer(mode: NetworkProxyMode, value: unknown): URL {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error('Proxy server URL is required for non-direct mode');
  }
  if (value !== value.trim()) {
    throw new Error('Proxy server URL is invalid');
  }

  let server: URL;
  try {
    server = new URL(value);
  } catch {
    throw new Error('Proxy server URL is invalid');
  }

  if (server.protocol !== `${mode}:`) {
    throw new Error('Proxy server protocol does not match proxy mode');
  }
  const hasUnexpectedPath = server.pathname !== '' && server.pathname !== '/';
  if (!server.hostname || server.username || server.password
    || hasUnexpectedPath || server.search || server.hash) {
    throw new Error('Proxy server URL is invalid');
  }

  return server;
}

function proxyOrigin(server: URL): string {
  return `${server.protocol}//${server.host}`;
}

function parseLocalProxy(value: unknown): { origin: string; hostname: string } {
  if (typeof value !== 'string') throw new Error('Invalid local proxy');

  let localProxy: URL;
  try {
    localProxy = new URL(value);
  } catch {
    throw new Error('Invalid local proxy');
  }

  if (!['http:', 'https:'].includes(localProxy.protocol)
    || !localProxy.hostname || localProxy.username || localProxy.password
    || localProxy.pathname !== '/' || localProxy.search || localProxy.hash) {
    throw new Error('Invalid local proxy');
  }

  return {
    origin: proxyOrigin(localProxy),
    hostname: localProxy.hostname,
  };
}

export class ProxyTunnelService {
  static async createLocalTunnel(proxyConfig: ProxyConfig): Promise<ProxyTunnelResult> {
    const { mode, serverUrl } = proxyConfig;
    if (mode === 'direct') {
      if (typeof serverUrl !== 'string' || serverUrl !== '' || proxyConfig.auth !== undefined) {
        throw new Error('Direct proxy mode cannot include a server URL or authentication');
      }
      return {
        localProxyArg: '--no-proxy-server',
        chromiumProxyHost: null,
        closeTunnel: null,
      };
    }

    if (!isNetworkProxyMode(mode)) throw new Error('Unsupported proxy mode');

    const server = parseProxyServer(mode, serverUrl);
    const auth = parseProxyAuth(proxyConfig.auth);
    if (!auth) {
      return {
        localProxyArg: `--proxy-server=${proxyOrigin(server)}`,
        chromiumProxyHost: server.hostname,
        closeTunnel: null,
      };
    }

    const upstream = new URL(server);
    upstream.username = auth.username;
    upstream.password = auth.password;

    let anonymizedProxy: { origin: string; hostname: string };
    try {
      anonymizedProxy = parseLocalProxy(await proxyChain.anonymizeProxy(upstream.toString()));
    } catch {
      throw new Error('Failed to create authenticated proxy tunnel');
    }

    return {
      localProxyArg: `--proxy-server=${anonymizedProxy.origin}`,
      chromiumProxyHost: anonymizedProxy.hostname,
      closeTunnel: async () => {
        try {
          await proxyChain.closeAnonymizedProxy(anonymizedProxy.origin, true);
        } catch {
          throw new Error('Failed to close local proxy tunnel');
        }
      },
    };
  }
}
