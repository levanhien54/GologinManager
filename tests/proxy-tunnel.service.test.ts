import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CleanLaunchPayload } from '../src/shared/types/session.types';

const proxyChainMocks = vi.hoisted(() => ({
  anonymizeProxy: vi.fn(),
  closeAnonymizedProxy: vi.fn(),
}));

vi.mock('proxy-chain', () => ({
  default: proxyChainMocks,
}));

import { ProxyTunnelService } from '../src/desktop/main/services/proxy-tunnel.service';

type ProxyConfig = CleanLaunchPayload['proxyConfig'];

beforeEach(() => {
  proxyChainMocks.anonymizeProxy.mockReset();
  proxyChainMocks.closeAnonymizedProxy.mockReset().mockResolvedValue(undefined);
});

describe('ProxyTunnelService', () => {
  it('explicitly disables profile proxies only for a consistent direct configuration', async () => {
    await expect(ProxyTunnelService.createLocalTunnel({
      mode: 'direct',
      serverUrl: '',
    })).resolves.toEqual({
      localProxyArg: '--no-proxy-server',
      chromiumProxyHost: null,
      closeTunnel: null,
    });

    await expect(ProxyTunnelService.createLocalTunnel({
      mode: 'direct',
      serverUrl: 'http://127.0.0.1:8080',
    })).rejects.toThrow('Direct proxy mode cannot include');
    await expect(ProxyTunnelService.createLocalTunnel({
      mode: 'direct',
      serverUrl: ' ',
    })).rejects.toThrow('Direct proxy mode cannot include');
    await expect(ProxyTunnelService.createLocalTunnel({
      mode: 'direct',
      serverUrl: '',
      auth: { username: 'ignored', password: 'ignored' },
    })).rejects.toThrow('Direct proxy mode cannot include');
  });

  it.each([
    { mode: 'http', serverUrl: '', expected: 'required' },
    { mode: 'http', serverUrl: 'not-a-url', expected: 'invalid' },
    { mode: 'http', serverUrl: 'socks5://proxy.test:1080', expected: 'does not match' },
    { mode: 'https', serverUrl: 'https://user:secret@proxy.test:8443', expected: 'invalid' },
    { mode: 'socks5', serverUrl: 'socks5://proxy.test:1080/path', expected: 'invalid' },
  ] as const)('rejects invalid non-direct endpoint $serverUrl', async ({ mode, serverUrl, expected }) => {
    await expect(ProxyTunnelService.createLocalTunnel({ mode, serverUrl })).rejects.toThrow(expected);
    expect(proxyChainMocks.anonymizeProxy).not.toHaveBeenCalled();
  });

  it('rejects unsupported modes without including the supplied URL in the error', async () => {
    const invalidConfig = {
      mode: 'ftp',
      serverUrl: 'ftp://proxy-user:proxy-secret@proxy.test:21',
    } as unknown as ProxyConfig;

    const error = await ProxyTunnelService.createLocalTunnel(invalidConfig).catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe('Unsupported proxy mode');
    expect((error as Error).message).not.toContain('proxy-secret');
  });

  it.each([
    { username: '', password: 'secret' },
    { username: 'proxy-user', password: '' },
    { username: 'proxy-user\n', password: 'secret' },
  ])('rejects incomplete or unsafe authentication', async (auth) => {
    await expect(ProxyTunnelService.createLocalTunnel({
      mode: 'http',
      serverUrl: 'http://proxy.test:8080',
      auth,
    })).rejects.toThrow('Proxy authentication');
    expect(proxyChainMocks.anonymizeProxy).not.toHaveBeenCalled();
  });

  it('passes a canonical unauthenticated proxy URL directly to Chromium', async () => {
    await expect(ProxyTunnelService.createLocalTunnel({
      mode: 'HTTP' as unknown as 'http',
      serverUrl: 'http://proxy.test:8080',
    })).rejects.toThrow('Unsupported proxy mode');

    await expect(ProxyTunnelService.createLocalTunnel({
      mode: 'http',
      serverUrl: 'http://PROXY.test:8080',
    })).resolves.toEqual({
      localProxyArg: '--proxy-server=http://proxy.test:8080',
      chromiumProxyHost: 'proxy.test',
      closeTunnel: null,
    });
  });

  it('encodes credentials, returns a credential-free local URL, and closes it', async () => {
    proxyChainMocks.anonymizeProxy.mockResolvedValue('http://127.0.0.1:45678');
    const launched = await ProxyTunnelService.createLocalTunnel({
      mode: 'socks5',
      serverUrl: 'socks5://proxy.test:1080',
      auth: { username: 'name@example.test', password: 'p@ss:/?#word' },
    });

    const upstream = proxyChainMocks.anonymizeProxy.mock.calls[0]?.[0] as string;
    const parsedUpstream = new URL(upstream);
    expect(parsedUpstream.protocol).toBe('socks5:');
    expect(parsedUpstream.hostname).toBe('proxy.test');
    expect(decodeURIComponent(parsedUpstream.username)).toBe('name@example.test');
    expect(decodeURIComponent(parsedUpstream.password)).toBe('p@ss:/?#word');
    expect(launched.localProxyArg).toBe('--proxy-server=http://127.0.0.1:45678');
    expect(launched.chromiumProxyHost).toBe('127.0.0.1');

    await launched.closeTunnel?.();
    expect(proxyChainMocks.closeAnonymizedProxy).toHaveBeenCalledWith(
      'http://127.0.0.1:45678',
      true,
    );
  });

  it('redacts dependency failures that contain upstream credentials', async () => {
    proxyChainMocks.anonymizeProxy.mockRejectedValue(
      new Error('Cannot use http://proxy-user:proxy-secret@proxy.test:8080'),
    );

    const error = await ProxyTunnelService.createLocalTunnel({
      mode: 'http',
      serverUrl: 'http://proxy.test:8080',
      auth: { username: 'proxy-user', password: 'proxy-secret' },
    }).catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe('Failed to create authenticated proxy tunnel');
    expect((error as Error).message).not.toContain('proxy-secret');
  });

  it('rejects an unsafe local proxy response and redacts close failures', async () => {
    proxyChainMocks.anonymizeProxy.mockResolvedValueOnce('http://user:secret@127.0.0.1:45678');
    await expect(ProxyTunnelService.createLocalTunnel({
      mode: 'http',
      serverUrl: 'http://proxy.test:8080',
      auth: { username: 'proxy-user', password: 'proxy-secret' },
    })).rejects.toThrow('Failed to create authenticated proxy tunnel');

    proxyChainMocks.anonymizeProxy.mockResolvedValueOnce('http://127.0.0.1:45678');
    proxyChainMocks.closeAnonymizedProxy.mockRejectedValue(
      new Error('Failed for proxy-user:proxy-secret'),
    );
    const launched = await ProxyTunnelService.createLocalTunnel({
      mode: 'http',
      serverUrl: 'http://proxy.test:8080',
      auth: { username: 'proxy-user', password: 'proxy-secret' },
    });
    const error = await launched.closeTunnel?.().catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe('Failed to close local proxy tunnel');
    expect((error as Error).message).not.toContain('proxy-secret');
  });
});
