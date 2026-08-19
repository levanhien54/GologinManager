export interface CookieItem {
  name: string;
  value: string;
  domain: string;
  path: string;
  expires?: number;
  httpOnly: boolean;
  secure: boolean;
  sameSite?: 'Strict' | 'Lax' | 'None';
}

export interface LaunchFingerprint {
  screen: {
    width: number;
    height: number;
    [key: string]: unknown;
  };
  navigator: {
    userAgent: string;
    language: string;
    [key: string]: unknown;
  };
  videoCard: {
    vendor: string;
    renderer: string;
    [key: string]: unknown;
  };
  videoCodecs: Record<string, string>;
  audioCodecs: Record<string, string>;
  pluginsData: Record<string, unknown>;
  multimediaDevices: Record<string, unknown> | string[];
  fonts: string[];
  mockWebRTC: boolean;
  battery?: Record<string, unknown>;
  slim?: boolean;
  [key: string]: unknown;
}

export interface CleanLaunchPayload {
  sessionId: string;
  profileId: string;
  gologinProfileId: string;
  name: string;
  browserArgs: {
    userAgent: string;
    windowSize: { width: number; height: number };
    locale: string;
    timezone: string;
    webrtcMode: 'disabled' | 'mimic' | 'real';
    webglVendor: string;
    webglRenderer: string;
    extraFlags: string[];
    extensionPaths?: string[];
    fingerprint: LaunchFingerprint;
  };
  proxyConfig: {
    mode: 'http' | 'https' | 'socks4' | 'socks5' | 'direct';
    serverUrl: string;
    auth?: {
      username: string;
      password: string;
    };
  };
  cookies: CookieItem[];
  localStorage?: Record<string, Record<string, string>>;
}

export interface SessionLockInfo {
  profileId: string;
  userId: string;
  username: string;
  clientId: string;
  lockedAt: string;
  expiresAt: string;
}

export interface StopSessionPayload {
  stopRequestId: string;
  sessionId: string;
  clientId: string;
  cookies?: CookieItem[];
  localStorage?: Record<string, Record<string, string>>;
  durationSeconds?: number;
}
