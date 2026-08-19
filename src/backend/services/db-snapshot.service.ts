import { prisma } from '../database/prisma';

type ProfileSnapshot = {
  id: string;
  name: string;
  gologinId: string;
  userAgent: string | null;
  screenResolution: string | null;
  os: string | null;
  browserType: string | null;
  language: string | null;
  timezone: string | null;
  webglVendor: string | null;
  webglRenderer: string | null;
  status: string;
  createdAt: Date;
  updatedAt: Date;
};

type ProxySnapshot = {
  id: string;
  host: string;
  port: number;
  protocol: string;
  username: string | null;
  status: string;
  latencyMs: number | null;
  country: string | null;
  createdAt: Date;
};

type GroupSnapshot = {
  id: string;
  name: string;
  color: string | null;
  createdAt: Date;
};

type UserSnapshot = {
  id: string;
  username: string;
  email: string | null;
  role: string;
  maxConcurrentProfiles: number;
  allowedHoursStart: string | null;
  allowedHoursEnd: string | null;
  allowedDays: number[];
  hardwareId: string | null;
  ipWhitelist: string[];
  createdAt: Date;
};

type GologinAccountSnapshot = {
  id: string;
  name: string;
  email: string;
  isActive: boolean;
  status: string;
  currentProfileCount: number;
  maxProfilesQuota: number;
  createdAt: Date;
};

export interface DatabaseSnapshot {
  exportedAt: string;
  version: string;
  summary: {
    profilesCount: number;
    proxiesCount: number;
    groupsCount: number;
    usersCount: number;
    gologinAccountsCount: number;
  };
  data: {
    profiles: ProfileSnapshot[];
    proxies: ProxySnapshot[];
    groups: GroupSnapshot[];
    users: UserSnapshot[];
    gologinAccounts: GologinAccountSnapshot[];
  };
}

export class DatabaseSnapshotService {
  /**
   * Tạo bản sao lưu toàn diện (Snapshot Backup) của toàn bộ dữ liệu cấu hình máy chủ.
   */
  static async exportSnapshot(): Promise<DatabaseSnapshot> {
    const [profiles, proxies, groups, users, gologinAccounts] = await Promise.all([
      prisma.profile.findMany({
        select: {
          id: true,
          name: true,
          gologinId: true,
          userAgent: true,
          screenResolution: true,
          os: true,
          browserType: true,
          language: true,
          timezone: true,
          webglVendor: true,
          webglRenderer: true,
          status: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
      prisma.proxy.findMany({
        select: {
          id: true,
          host: true,
          port: true,
          protocol: true,
          username: true,
          status: true,
          latencyMs: true,
          country: true,
          createdAt: true,
        },
      }),
      prisma.profileGroup.findMany({
        select: {
          id: true,
          name: true,
          color: true,
          createdAt: true,
        },
      }),
      prisma.user.findMany({
        select: {
          id: true,
          username: true,
          email: true,
          role: true,
          maxConcurrentProfiles: true,
          allowedHoursStart: true,
          allowedHoursEnd: true,
          allowedDays: true,
          hardwareId: true,
          ipWhitelist: true,
          createdAt: true,
        },
      }),
      prisma.gologinMasterAccount.findMany({
        select: {
          id: true,
          name: true,
          email: true,
          isActive: true,
          status: true,
          currentProfileCount: true,
          maxProfilesQuota: true,
          createdAt: true,
        },
      }),
    ]);

    return {
      exportedAt: new Date().toISOString(),
      version: '3.0.0',
      summary: {
        profilesCount: profiles.length,
        proxiesCount: proxies.length,
        groupsCount: groups.length,
        usersCount: users.length,
        gologinAccountsCount: gologinAccounts.length,
      },
      data: {
        profiles,
        proxies,
        groups,
        users,
        gologinAccounts,
      },
    };
  }
}
