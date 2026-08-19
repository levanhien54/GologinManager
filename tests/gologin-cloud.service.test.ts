import PQueue from 'p-queue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CookieItem } from '@shared/types/session.types';
import {
  GologinCloudService,
  type GologinCloudDependencies,
} from '@backend/services/gologin-cloud.service';
import {
  GologinCloudTokenInvalidatedError,
  hashGologinCloudToken,
  type GologinCloudRequestGuard,
} from '@backend/services/gologin-cloud-guard.service';
import { GologinCloudRequestOutcome } from '@backend/repositories/gologin-cloud-guard.repository';

const originalMasterApiKey = process.env.GOLOGIN_MASTER_API_KEY;

function createHarness() {
  const restClient = {
    getProfilesPage: vi.fn(async (): Promise<{ profiles: unknown[]; allProfilesCount: number }> => ({
      profiles: [],
      allProfilesCount: 0,
    })),
    createProfile: vi.fn(async () => ({ id: 'created-profile' })),
    deleteProfiles: vi.fn(async () => undefined),
    replaceProfileCookies: vi.fn(async () => undefined),
  };
  const dependencies = {
    createRestClient: vi.fn((_token: string) => restClient),
  } satisfies GologinCloudDependencies;
  const invalidatedTokenHashes = new Set<string>();
  const requestGuard = {
    reserve: vi.fn(async (token: string) => {
      if (invalidatedTokenHashes.has(hashGologinCloudToken(token))) {
        throw new GologinCloudTokenInvalidatedError();
      }
      return {
        tokenHash: hashGologinCloudToken(token),
        reservationId: 'mock-reservation',
        reservedAt: new Date(),
      };
    }),
    complete: vi.fn(async (reservation, outcome) => {
      if (outcome === GologinCloudRequestOutcome.TOKEN_INVALIDATED) {
        invalidatedTokenHashes.add(reservation.tokenHash);
      }
    }),
    invalidate: vi.fn(async (token: string) => {
      invalidatedTokenHashes.add(hashGologinCloudToken(token));
    }),
  } satisfies GologinCloudRequestGuard & { invalidate: (token: string) => Promise<void> };
  const service = new GologinCloudService(
    dependencies,
    new PQueue({ concurrency: 1 }),
    requestGuard,
  );

  return { dependencies, requestGuard, restClient, service };
}

afterEach(() => {
  if (originalMasterApiKey === undefined) {
    delete process.env.GOLOGIN_MASTER_API_KEY;
  } else {
    process.env.GOLOGIN_MASTER_API_KEY = originalMasterApiKey;
  }
});

describe('GologinCloudService boundaries', () => {
  it('reads the master API key lazily and retries after late environment loading', async () => {
    delete process.env.GOLOGIN_MASTER_API_KEY;
    const { dependencies, restClient, service } = createHarness();

    await expect(service.deleteProfile('profile-before-env')).rejects.toEqual(
      expect.objectContaining({
        message: 'GOLOGIN_MASTER_API_KEY is not configured',
        statusCode: 503,
      }),
    );
    expect(dependencies.createRestClient).not.toHaveBeenCalled();

    process.env.GOLOGIN_MASTER_API_KEY = '  late-loaded-token  ';
    await service.deleteProfile('profile-after-env');

    expect(dependencies.createRestClient).toHaveBeenCalledOnce();
    expect(dependencies.createRestClient).toHaveBeenCalledWith('late-loaded-token');
    expect(restClient.deleteProfiles).toHaveBeenCalledWith(['profile-after-env']);
  });

  it('recreates the REST client when the configured token changes', async () => {
    const { dependencies, service } = createHarness();
    process.env.GOLOGIN_MASTER_API_KEY = 'first-token';
    await service.createProfile('First profile');

    process.env.GOLOGIN_MASTER_API_KEY = 'second-token';
    await service.createProfile('Second profile');

    expect(dependencies.createRestClient).toHaveBeenNthCalledWith(1, 'first-token');
    expect(dependencies.createRestClient).toHaveBeenNthCalledWith(2, 'second-token');
  });

  it('maps shared cookies to the exact GoLogin REST payload', async () => {
    process.env.GOLOGIN_MASTER_API_KEY = 'cookie-token';
    const { restClient, service } = createHarness();
    const cookies: CookieItem[] = [
      {
        name: 'strict-cookie',
        value: 'one',
        domain: '.example.com',
        path: '/',
        expires: 1_800_000_000,
        httpOnly: true,
        secure: true,
        sameSite: 'Strict',
      },
      {
        name: 'lax-cookie',
        value: 'two',
        domain: 'example.com',
        path: '/account',
        httpOnly: false,
        secure: true,
        sameSite: 'Lax',
      },
      {
        name: 'none-cookie',
        value: 'three',
        domain: 'example.com',
        path: '/',
        expires: 0,
        httpOnly: false,
        secure: true,
        sameSite: 'None',
      },
    ];

    await service.updateCookies('cloud-profile', cookies);

    expect(restClient.replaceProfileCookies).toHaveBeenCalledOnce();
    expect(restClient.replaceProfileCookies).toHaveBeenCalledWith('cloud-profile', [
      {
        url: 'https://example.com/',
        name: 'strict-cookie',
        value: 'one',
        domain: '.example.com',
        path: '/',
        session: false,
        hostOnly: false,
        expirationDate: 1_800_000_000,
        httpOnly: true,
        secure: true,
        sameSite: 'strict',
      },
      {
        url: 'https://example.com/account',
        name: 'lax-cookie',
        value: 'two',
        domain: 'example.com',
        path: '/account',
        session: true,
        hostOnly: true,
        httpOnly: false,
        secure: true,
        sameSite: 'lax',
      },
      {
        url: 'https://example.com/',
        name: 'none-cookie',
        value: 'three',
        domain: 'example.com',
        path: '/',
        session: false,
        hostOnly: true,
        expirationDate: 0,
        httpOnly: false,
        secure: true,
        sameSite: 'no_restriction',
      },
    ]);
    expect(cookies[0]).toHaveProperty('expires', 1_800_000_000);
    expect(cookies[0]).not.toHaveProperty('expirationDate');
  });

  it('replaces the cloud cookie jar even when the local jar is empty', async () => {
    process.env.GOLOGIN_MASTER_API_KEY = 'cookie-token';
    const { restClient, service } = createHarness();

    await service.updateCookies('cloud-profile', []);

    expect(restClient.replaceProfileCookies).toHaveBeenCalledWith('cloud-profile', []);
  });

  it('loads every profile page and normalizes the official object OS shape', async () => {
    process.env.GOLOGIN_MASTER_API_KEY = 'profile-token';
    const { restClient, service } = createHarness();
    const firstPage = Array.from({ length: 30 }, (_, index) => ({
      id: `profile-${index}`,
      name: `Profile ${index}`,
      os: index === 0 ? {} : 'win',
      navigator: index === 0 ? { platform: 'Win32', language: 'en-US' } : undefined,
    }));
    (restClient.getProfilesPage as ReturnType<typeof vi.fn>).mockImplementation(async (_page?: unknown) => {
      const page = _page as number;
      return page === 1
      ? { profiles: firstPage, allProfilesCount: 31 }
      : {
          profiles: [{
            id: 'profile-android',
            name: 'Android profile',
            os: { type: 'android' },
            navigator: { platform: 'Linux armv8l' },
          }],
          allProfilesCount: 31,
        };
    });

    const profiles = await service.getProfiles();
    expect(profiles).toHaveLength(31);
    expect(profiles[0]).toEqual({
      id: 'profile-0',
      name: 'Profile 0',
      os: 'win',
      navigator: { language: 'en-US' },
    });
    expect(profiles[30]).toEqual({
      id: 'profile-android',
      name: 'Android profile',
      os: 'android',
      navigator: {},
    });
    expect(restClient.getProfilesPage).toHaveBeenNthCalledWith(1, 1);
    expect(restClient.getProfilesPage).toHaveBeenNthCalledWith(2, 2);
  });

  it('preserves every operating-system value in the current OpenAPI contract', async () => {
    process.env.GOLOGIN_MASTER_API_KEY = 'profile-token';
    const { restClient, service } = createHarness();
    restClient.getProfilesPage.mockResolvedValue({
      profiles: [
        { id: 'android-cloud', name: 'Android Cloud', os: 'android-cloud' },
        { id: 'ios', name: 'iOS', os: 'ios' },
      ],
      allProfilesCount: 2,
    });

    await expect(service.getProfiles()).resolves.toEqual([
      { id: 'android-cloud', name: 'Android Cloud', os: 'android-cloud' },
      { id: 'ios', name: 'iOS', os: 'ios' },
    ]);
  });

  it('uses the documented REST create and bulk-delete contracts', async () => {
    process.env.GOLOGIN_MASTER_API_KEY = 'mutation-token';
    const { requestGuard, restClient, service } = createHarness();

    await expect(service.createProfile('Created', 'ios', 'notes')).resolves.toEqual({
      id: 'created-profile',
    });
    await service.deleteProfile('profile-to-delete');

    expect(restClient.createProfile).toHaveBeenCalledWith({ name: 'Created', os: 'ios', notes: 'notes' });
    expect(restClient.deleteProfiles).toHaveBeenCalledWith(['profile-to-delete']);
    expect(requestGuard.reserve).toHaveBeenNthCalledWith(1, 'mutation-token');
    expect(requestGuard.reserve).toHaveBeenNthCalledWith(2, 'mutation-token');
  });

  it('opens a circuit after a 429 because GoLogin invalidates that token', async () => {
    process.env.GOLOGIN_MASTER_API_KEY = 'rate-limited-token';
    const { requestGuard, restClient, service } = createHarness();
    restClient.getProfilesPage.mockRejectedValue({
      isAxiosError: true,
      message: 'Request failed with status code 429',
      response: { status: 429, data: {} },
    });

    await expect(service.getProfiles()).rejects.toMatchObject({
      code: 'RATE_LIMIT_TOKEN_INVALIDATED',
      statusCode: 503,
    });
    expect(requestGuard.complete).toHaveBeenCalledWith(
      expect.objectContaining({ tokenHash: hashGologinCloudToken('rate-limited-token') }),
      GologinCloudRequestOutcome.TOKEN_INVALIDATED,
    );
    await expect(service.getProfiles()).rejects.toThrow('invalidated');
    expect(restClient.getProfilesPage).toHaveBeenCalledOnce();

    process.env.GOLOGIN_MASTER_API_KEY = 'replacement-token';
    restClient.getProfilesPage.mockResolvedValue({ profiles: [], allProfilesCount: 0 });
    await expect(service.getProfiles()).resolves.toEqual([]);
    expect(restClient.getProfilesPage).toHaveBeenCalledTimes(2);
  });
});
