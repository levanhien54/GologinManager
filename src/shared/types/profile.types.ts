import { ProfileStatus, ProxyProtocol, ProxyStatus, UserRole } from '../constants/enums';

export interface UserDTO {
  id: string;
  email: string;
  username: string;
  role: UserRole;
  isActive: boolean;
  lastLoginAt?: string;
  createdAt: string;
}

export interface ProxyDTO {
  id: string;
  host: string;
  port: number;
  protocol: ProxyProtocol;
  username?: string | null;
  hasAuth?: boolean;
  status: ProxyStatus;
  country?: string | null;
  city?: string | null;
  provider?: string | null;
  latencyMs?: number | null;
  lastCheckAt?: string | null;
  failCount: number;
  successCount: number;
  createdAt: string;
}

export interface ProfileGroupDTO {
  id: string;
  name: string;
  description?: string | null;
  color?: string | null;
  profileCount?: number;
}

export interface ProfileDTO {
  id: string;
  gologinId: string;
  name: string;
  status: ProfileStatus;
  notes?: string | null;
  uploadFolderPath?: string | null;
  tags: string[];
  os?: string | null;
  browserType?: string | null;
  userAgent?: string | null;
  screenResolution?: string | null;
  language?: string | null;
  timezone?: string | null;
  webglVendor?: string | null;
  webglRenderer?: string | null;
  proxyId?: string | null;
  proxy?: ProxyDTO | null;
  groupId?: string | null;
  group?: ProfileGroupDTO | null;
  sessionLock?: {
    userId: string;
    username: string;
    clientId: string;
    lockedAt: string;
    heartbeatAt?: string;
    expiresAt: string;
  } | null;
  lastUsedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}
