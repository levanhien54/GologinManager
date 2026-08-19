import type { AxiosInstance, InternalAxiosRequestConfig } from 'axios';

export interface ElectronApi {
  invoke: (channel: string, data?: unknown) => Promise<unknown>;
  onTikTokStatsUpdated?: (listener: (payload: { profileId: string; stats: Record<string, unknown> }) => void) => (() => void);
  onEmergencyStop?: (listener: () => void) => (() => void);
  onUpdaterAvailable?: (listener: (info: { version: string; releaseDate?: string }) => void) => (() => void);
}

interface RetriableRequest extends InternalAxiosRequestConfig {
  authRetried?: boolean;
}

const configuredInstances = new WeakSet<AxiosInstance>();
let refreshInFlight: Promise<string> | null = null;

export function electronApi(): ElectronApi | undefined {
  return (window as unknown as { electronAPI?: ElectronApi }).electronAPI;
}

export async function refreshAccessToken(): Promise<string> {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      const result = await electronApi()?.invoke('auth:refresh');
      const accessToken = typeof result === 'object' && result !== null
        ? (result as { accessToken?: unknown }).accessToken
        : undefined;
      if (typeof accessToken !== 'string' || accessToken.length === 0) {
        throw new Error('Access token refresh failed');
      }
      localStorage.setItem('access_token', accessToken);
      return accessToken;
    })().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

export function attachAuthInterceptors(instance: AxiosInstance): void {
  if (configuredInstances.has(instance)) return;
  configuredInstances.add(instance);

  instance.interceptors.request.use((config) => {
    const token = localStorage.getItem('access_token');
    if (token) config.headers.set('Authorization', `Bearer ${token}`);
    return config;
  });

  instance.interceptors.response.use(undefined, async (error: unknown) => {
    const candidate = error as {
      response?: { status?: number };
      config?: RetriableRequest;
    };
    const request = candidate.config;
    if (candidate.response?.status !== 401 || !request || request.authRetried) {
      return Promise.reject(error);
    }

    request.authRetried = true;
    try {
      const token = await refreshAccessToken();
      request.headers.set('Authorization', `Bearer ${token}`);
      return instance.request(request);
    } catch {
      localStorage.removeItem('access_token');
      localStorage.removeItem('user');
      window.dispatchEvent(new Event('auth:expired'));
      return Promise.reject(error);
    }
  });
}
