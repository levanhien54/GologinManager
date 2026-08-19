/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_GATEWAY_URL: string;
  readonly VITE_APP_NAME: string;
  readonly VITE_APP_ENV: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

interface Window {
  readonly electronAPI?: {
    invoke?: (channel: string, data?: unknown) => Promise<unknown>;
    onTikTokStatsUpdated?: (listener: (payload: { profileId: string; stats: Record<string, unknown> }) => void) => (() => void);
    onEmergencyStop?: (listener: () => void) => (() => void);
    onUpdaterAvailable?: (listener: (info: { version: string; releaseDate?: string }) => void) => (() => void);
  };
}
