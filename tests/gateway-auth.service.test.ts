import axios, { type AxiosResponse } from 'axios';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const credentialMocks = vi.hoisted(() => ({
  clear: vi.fn(),
  readCredential: vi.fn(),
  readToken: vi.fn(),
  saveCredential: vi.fn(),
}));

vi.mock('../src/desktop/main/utils/secure-token.store', () => ({
  clearRefreshToken: credentialMocks.clear,
  readRefreshCredential: credentialMocks.readCredential,
  readRefreshToken: credentialMocks.readToken,
  saveRefreshCredential: credentialMocks.saveCredential,
}));

import { GatewayAuthService } from '../src/desktop/main/services/gateway-auth.service';

function response(data: unknown): AxiosResponse<unknown> {
  return { data } as AxiosResponse<unknown>;
}

function axiosFailure(status?: number): Error {
  return Object.assign(new Error(status === undefined ? 'network failed' : `HTTP ${status}`), {
    isAxiosError: true,
    ...(status === undefined ? {} : { response: { status, data: {} } }),
  });
}

function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
} {
  let resolvePromise: ((value: T) => void) | undefined;
  let rejectPromise: ((reason: unknown) => void) | undefined;
  const promise = new Promise<T>((resolve, reject) => {
    resolvePromise = resolve;
    rejectPromise = reject;
  });
  return {
    promise,
    resolve: (value) => resolvePromise?.(value),
    reject: (reason) => rejectPromise?.(reason),
  };
}

beforeEach(() => {
  vi.restoreAllMocks();
  credentialMocks.clear.mockReset();
  credentialMocks.readCredential.mockReset().mockReturnValue({
    refreshToken: 'refresh-old',
    ownerUserId: 'user-1',
  });
  credentialMocks.readToken.mockReset().mockReturnValue('refresh-old');
  credentialMocks.saveCredential.mockReset();
});

describe('GatewayAuthService secure credentials', () => {
  it('binds a rotated refresh token to the authenticated user id', async () => {
    const post = vi.spyOn(axios, 'post').mockResolvedValue(response({
      accessToken: 'access-login',
      refreshToken: 'refresh-login',
      user: {
        id: 'user-1',
        email: 'owner@example.test',
        username: 'owner',
        role: 'ADMIN',
      },
    }));
    const service = new GatewayAuthService();

    await expect(service.login({ email: 'owner@example.test', password: 'secret1' }))
      .resolves.toMatchObject({ accessToken: 'access-login', user: { id: 'user-1' } });

    expect(credentialMocks.saveCredential).toHaveBeenCalledWith({
      refreshToken: 'refresh-login',
      ownerUserId: 'user-1',
    });
    expect(post).toHaveBeenCalledWith(
      expect.stringContaining('/auth/login'),
      { email: 'owner@example.test', password: 'secret1' },
      { timeout: 15_000 },
    );
  });

  it('preserves the credential owner across refresh rotation', async () => {
    vi.spyOn(axios, 'post').mockResolvedValue(response({
      accessToken: 'access-new',
      refreshToken: 'refresh-new',
    }));
    const service = new GatewayAuthService();

    await expect(service.refresh()).resolves.toEqual({ accessToken: 'access-new' });

    expect(credentialMocks.saveCredential).toHaveBeenCalledWith({
      refreshToken: 'refresh-new',
      ownerUserId: 'user-1',
    });
    expect(service.getCredentialOwnerUserId()).toBe('user-1');
  });

  it.each([undefined, 429, 500])(
    'does not clear a refresh credential after transient status %s',
    async (status) => {
      vi.spyOn(axios, 'post').mockRejectedValue(axiosFailure(status));
      const service = new GatewayAuthService();

      await expect(service.refresh()).rejects.toThrow();

      expect(credentialMocks.clear).not.toHaveBeenCalled();
    },
  );

  it.each([400, 401, 403])(
    'clears a rejected refresh credential after status %s',
    async (status) => {
      vi.spyOn(axios, 'post').mockRejectedValue(axiosFailure(status));
      const service = new GatewayAuthService();

      await expect(service.refresh()).rejects.toThrow();

      expect(credentialMocks.clear).toHaveBeenCalledOnce();
    },
  );

  it('does not recreate a credential when an older refresh resolves after logout', async () => {
    let currentCredential: { refreshToken: string; ownerUserId: string } | null = {
      refreshToken: 'refresh-old',
      ownerUserId: 'user-1',
    };
    credentialMocks.readCredential.mockImplementation(() => currentCredential);
    credentialMocks.clear.mockImplementation(() => { currentCredential = null; });
    credentialMocks.saveCredential.mockImplementation((credential) => {
      currentCredential = credential;
    });
    const pendingRefresh = deferred<AxiosResponse<unknown>>();
    vi.spyOn(axios, 'post')
      .mockReturnValueOnce(pendingRefresh.promise)
      .mockResolvedValueOnce(response({ success: true }));
    const service = new GatewayAuthService();

    const refreshing = service.refresh();
    await service.logout();
    pendingRefresh.resolve(response({
      accessToken: 'access-stale',
      refreshToken: 'refresh-stale',
    }));

    await expect(refreshing).rejects.toThrow('credential changed');
    expect(currentCredential).toBeNull();
    expect(credentialMocks.saveCredential).not.toHaveBeenCalled();
  });

  it('does not let an older refresh overwrite a newly logged-in owner', async () => {
    let currentCredential: { refreshToken: string; ownerUserId: string } | null = {
      refreshToken: 'refresh-old',
      ownerUserId: 'user-1',
    };
    credentialMocks.readCredential.mockImplementation(() => currentCredential);
    credentialMocks.saveCredential.mockImplementation((credential) => {
      currentCredential = credential;
    });
    const pendingRefresh = deferred<AxiosResponse<unknown>>();
    vi.spyOn(axios, 'post')
      .mockReturnValueOnce(pendingRefresh.promise)
      .mockResolvedValueOnce(response({
        accessToken: 'access-login',
        refreshToken: 'refresh-login',
        user: {
          id: 'user-2',
          email: 'new-owner@example.test',
          username: 'new-owner',
          role: 'ADMIN',
        },
      }));
    const service = new GatewayAuthService();

    const refreshing = service.refresh();
    await service.login({ email: 'new-owner@example.test', password: 'secret1' });
    pendingRefresh.resolve(response({
      accessToken: 'access-stale',
      refreshToken: 'refresh-stale',
    }));

    await expect(refreshing).rejects.toThrow('credential changed');
    expect(currentCredential).toEqual({
      refreshToken: 'refresh-login',
      ownerUserId: 'user-2',
    });
  });
});
