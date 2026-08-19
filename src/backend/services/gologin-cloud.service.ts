import axios from 'axios';
import PQueue from 'p-queue';
import { z } from 'zod';
import { GologinCloudRequestOutcome } from '../repositories/gologin-cloud-guard.repository';
import type { CookieItem } from '@shared/types/session.types';
import { getGologinMasterApiKey } from '../config/env';
import {
  GologinCloudTokenInvalidatedError,
  gologinCloudRequestGuard,
  type GologinCloudRequestGuard,
} from './gologin-cloud-guard.service';

const profileOperatingSystemSchema = z.enum([
  'win',
  'mac',
  'lin',
  'android',
  'android-cloud',
  'ios',
]);

export const cloudProfileSchema = z.object({
  id: z.string().trim().min(1).max(128),
  name: z.string().trim().min(1).max(100),
  os: profileOperatingSystemSchema,
  tags: z.array(z.string().trim().min(1).max(100)).max(100).optional(),
  navigator: z.object({
    userAgent: z.string().trim().min(1).optional(),
    language: z.string().trim().min(1).optional(),
  }).optional(),
}).strip();

const cloudProfileSourceSchema = z.object({
  id: z.string().trim().min(1).max(128),
  name: z.string().trim().min(1).max(100),
  os: z.unknown(),
  tags: z.array(z.string().trim().min(1).max(100)).max(100).optional(),
  navigator: z.object({
    userAgent: z.string().trim().min(1).optional(),
    language: z.string().trim().min(1).optional(),
    platform: z.string().trim().min(1).optional(),
  }).passthrough().optional(),
}).passthrough();

const cloudProfilePageSchema = z.object({
  profiles: z.array(z.unknown()),
  allProfilesCount: z.number().int().nonnegative(),
}).passthrough();

export type CloudProfile = z.infer<typeof cloudProfileSchema>;

interface GologinCookie {
  url: string;
  name: string;
  value: string;
  domain: string;
  path: string;
  session: boolean;
  hostOnly: boolean;
  expirationDate?: number;
  httpOnly: boolean;
  secure: boolean;
  sameSite?: 'strict' | 'lax' | 'no_restriction';
}

interface CreateCloudProfileInput {
  name: string;
  os: CloudProfile['os'];
  notes?: string;
}

export interface GologinCloudRestClient {
  getProfilesPage: (page: number) => Promise<unknown>;
  createProfile: (profile: CreateCloudProfileInput) => Promise<unknown>;
  deleteProfiles: (profileIds: readonly string[]) => Promise<void>;
  replaceProfileCookies: (profileId: string, cookies: readonly GologinCookie[]) => Promise<void>;
}

export interface GologinCloudDependencies {
  createRestClient: (token: string) => GologinCloudRestClient;
}

interface TokenBoundClient<T> {
  token: string;
  client: T;
}

const GOLOGIN_SAME_SITE = {
  Strict: 'strict',
  Lax: 'lax',
  None: 'no_restriction',
} as const satisfies Record<
  NonNullable<CookieItem['sameSite']>,
  NonNullable<GologinCookie['sameSite']>
>;

const PROFILE_PAGE_SIZE = 30;
const MAX_PROFILE_PAGES = 10_000;
const cloudQueue = new PQueue({ concurrency: 1, interval: 2000, intervalCap: 1 });
const createdProfileSchema = z.object({ id: z.string().trim().min(1).max(128) }).passthrough();

export class GologinCloudError extends Error {
  constructor(
    message: string,
    readonly statusCode = 502,
    readonly code: 'CLOUD_ERROR' | 'RATE_LIMIT_TOKEN_INVALIDATED' = 'CLOUD_ERROR',
  ) {
    super(message);
    this.name = 'GologinCloudError';
  }
}

function operatingSystemFromLabel(value: string | undefined): CloudProfile['os'] | undefined {
  if (!value) return undefined;
  const label = value.trim().toLowerCase();
  const direct = profileOperatingSystemSchema.safeParse(label);
  if (direct.success) return direct.data;
  if (label === 'win32' || label.includes('windows')) return 'win';
  if (label === 'macintel' || label.includes('macos') || label.includes('darwin')) return 'mac';
  if (label.includes('ios') || label.includes('iphone') || label.includes('ipad')) return 'ios';
  if (label.includes('android') || /^linux (?:arm|aarch64)/.test(label)) return 'android';
  if (label === 'linux' || label.startsWith('linux ')) return 'lin';
  return undefined;
}

function operatingSystemFromSource(value: unknown, navigatorPlatform?: string): CloudProfile['os'] {
  if (typeof value === 'string') {
    const direct = operatingSystemFromLabel(value);
    if (direct) return direct;
  }
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const source = value as Record<string, unknown>;
    for (const key of ['os', 'type', 'name', 'value', 'platform']) {
      const candidate = source[key];
      if (typeof candidate !== 'string') continue;
      const normalized = operatingSystemFromLabel(candidate);
      if (normalized) return normalized;
    }
  }
  const fromNavigator = operatingSystemFromLabel(navigatorPlatform);
  if (fromNavigator) return fromNavigator;
  throw new GologinCloudError('GoLogin returned a profile with an unsupported operating system');
}

function toCloudProfile(value: unknown): CloudProfile {
  const parsed = cloudProfileSourceSchema.safeParse(value);
  if (!parsed.success) {
    throw new GologinCloudError('GoLogin returned invalid profile data');
  }
  const source = parsed.data;
  return cloudProfileSchema.parse({
    id: source.id,
    name: source.name,
    os: operatingSystemFromSource(source.os, source.navigator?.platform),
    ...(source.tags ? { tags: source.tags } : {}),
    ...(source.navigator
      ? {
          navigator: {
            ...(source.navigator.userAgent ? { userAgent: source.navigator.userAgent } : {}),
            ...(source.navigator.language ? { language: source.navigator.language } : {}),
          },
        }
      : {}),
  });
}

function toCloudProfilePage(value: unknown): { profiles: CloudProfile[]; allProfilesCount: number } {
  const parsed = cloudProfilePageSchema.safeParse(value);
  if (!parsed.success) {
    throw new GologinCloudError('GoLogin returned an invalid profile page');
  }
  return {
    profiles: parsed.data.profiles.map(toCloudProfile),
    allProfilesCount: parsed.data.allProfilesCount,
  };
}

function cookieUrl(cookie: CookieItem): string {
  const host = cookie.domain.replace(/^\./, '').trim();
  if (!host) {
    throw new GologinCloudError(`Cookie ${cookie.name} does not contain a domain required by GoLogin`);
  }
  const url = new URL(`${cookie.secure ? 'https' : 'http'}://${host}`);
  url.pathname = cookie.path;
  return url.toString();
}

function toGologinCookies(cookies: readonly CookieItem[]): GologinCookie[] {
  return cookies.map((cookie) => {
    const sameSite = cookie.sameSite ? GOLOGIN_SAME_SITE[cookie.sameSite] : undefined;
    return {
      url: cookieUrl(cookie),
      name: cookie.name,
      value: cookie.value,
      domain: cookie.domain,
      path: cookie.path,
      session: cookie.expires === undefined,
      hostOnly: !cookie.domain.startsWith('.'),
      ...(cookie.expires === undefined ? {} : { expirationDate: cookie.expires }),
      httpOnly: cookie.httpOnly,
      secure: cookie.secure,
      ...(sameSite === undefined ? {} : { sameSite }),
    } satisfies GologinCookie;
  });
}

function createRestClient(token: string): GologinCloudRestClient {
  const client = axios.create({
    baseURL: 'https://api.gologin.com',
    timeout: 30_000,
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });
  return {
    getProfilesPage: async (page) => {
      const response = await client.get('/browser/v2', { params: { page } });
      return response.data as unknown;
    },
    createProfile: async (profile) => {
      const response = await client.post('/browser/custom', profile);
      return response.data as unknown;
    },
    deleteProfiles: async (profileIds) => {
      await client.delete('/browser', {
        data: { profilesToDelete: profileIds },
      });
    },
    replaceProfileCookies: async (profileId, cookies) => {
      await client.post(
        `/browser/${encodeURIComponent(profileId)}/cookies`,
        cookies,
        { params: { fromUser: true, cleanCookies: true } },
      );
    },
  };
}

const defaultDependencies: GologinCloudDependencies = {
  createRestClient,
};

function normalizeCloudError(error: unknown): GologinCloudError {
  if (error instanceof GologinCloudError) return error;
  if (error instanceof GologinCloudTokenInvalidatedError) {
    return new GologinCloudError(error.message, 503, 'RATE_LIMIT_TOKEN_INVALIDATED');
  }
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    const responseBody = error.response?.data;
    if (typeof responseBody === 'string' && /(?:error\s*code\s*:?\s*1015|cloudflare)/i.test(responseBody)) {
      return new GologinCloudError('GoLogin temporarily rate-limited the Gateway IP address', 503);
    }
    if (status === 429) {
      return new GologinCloudError(
        'GoLogin rate limit was exceeded; replace the invalidated master API token before retrying',
        503,
        'RATE_LIMIT_TOKEN_INVALIDATED',
      );
    }
    if (status === 401 || status === 403) {
      return new GologinCloudError('GoLogin rejected the configured master API token', 503);
    }
  }
  return new GologinCloudError('GoLogin Cloud request failed');
}

export class GologinCloudService {
  private restClient: TokenBoundClient<GologinCloudRestClient> | undefined;

  constructor(
    private readonly dependencies: GologinCloudDependencies = defaultDependencies,
    private readonly queue: PQueue = cloudQueue,
    private readonly requestGuard: GologinCloudRequestGuard = gologinCloudRequestGuard,
  ) {}

  private getToken(): string {
    const token = getGologinMasterApiKey();
    if (!token) {
      throw new GologinCloudError('GOLOGIN_MASTER_API_KEY is not configured', 503);
    }
    return token;
  }

  private getRestClient(token: string): GologinCloudRestClient {
    if (this.restClient?.token !== token) {
      this.restClient = { token, client: this.dependencies.createRestClient(token) };
    }
    return this.restClient.client;
  }

  private async enqueue<T>(request: (client: GologinCloudRestClient) => Promise<T>): Promise<T> {
    try {
      return await this.queue.add(async () => {
        const token = this.getToken();
        const reservation = await this.requestGuard.reserve(token);
        let result: T;
        try {
          result = await request(this.getRestClient(token));
        } catch (error: unknown) {
          const cloudError = normalizeCloudError(error);
          await this.requestGuard.complete(
            reservation,
            cloudError.code === 'RATE_LIMIT_TOKEN_INVALIDATED'
              ? GologinCloudRequestOutcome.TOKEN_INVALIDATED
              : GologinCloudRequestOutcome.FAILED,
          );
          throw cloudError;
        }
        await this.requestGuard.complete(
          reservation,
          GologinCloudRequestOutcome.SUCCEEDED,
        );
        return result;
      }, { throwOnTimeout: true });
    } catch (error: unknown) {
      throw normalizeCloudError(error);
    }
  }

  async getProfiles(): Promise<CloudProfile[]> {
    const profiles = new Map<string, CloudProfile>();
    let page = 1;

    while (page <= MAX_PROFILE_PAGES) {
      const response = await this.enqueue((client) => client.getProfilesPage(page));
      const profilePage = toCloudProfilePage(response);
      for (const profile of profilePage.profiles) profiles.set(profile.id, profile);

      // allProfilesCount is not a snapshot and can change between page calls.
      // A short page is the only stable end-of-pagination signal.
      if (profilePage.profiles.length < PROFILE_PAGE_SIZE) return [...profiles.values()];
      page += 1;
    }

    throw new GologinCloudError('GoLogin profile pagination exceeded the safety limit');
  }

  async createProfile(
    name: string,
    os: CloudProfile['os'] = 'win',
    notes?: string,
  ): Promise<{ id: string }> {
    return this.enqueue(async (client) => {
      const response = await client.createProfile({
        name,
        os,
        ...(notes ? { notes } : {}),
      });
      const parsed = createdProfileSchema.safeParse(response);
      if (!parsed.success) throw new GologinCloudError('GoLogin did not return a valid profile id');
      return { id: parsed.data.id };
    });
  }

  async deleteProfile(gologinId: string): Promise<void> {
    await this.enqueue((client) => client.deleteProfiles([gologinId]));
  }

  async updateCookies(gologinId: string, cookies: readonly CookieItem[]): Promise<void> {
    const outboundCookies = toGologinCookies(cookies);
    await this.enqueue((client) => client.replaceProfileCookies(gologinId, outboundCookies));
  }
}

export const gologinCloudService = new GologinCloudService();
