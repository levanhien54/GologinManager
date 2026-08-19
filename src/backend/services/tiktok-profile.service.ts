import { Prisma } from '@prisma/client';
import { Cookie } from 'tough-cookie';
import { cookieItemSchema } from '@shared/schemas/profile.schema';
import type { CookieItem } from '@shared/types/session.types';
import {
  FingerprintGeneratorUtil,
  type ProfileOperatingSystem,
} from '../utils/fingerprint-generator';
import { hashCookies, normalizeCookies } from './cookie-state.service';
import {
  markProfileCookieSyncPending,
  nudgeProfileCookieSync,
} from './profile-cloud-sync-outbox.service';
import { prisma } from '../database/prisma';

const cookieArraySchema = cookieItemSchema.array().max(10000);
const revokedSessionLineage = {
  lastSessionId: null,
  lastSessionUserId: null,
  lastSessionClientId: null,
} as const;

type ProfileActionErrorCode =
  | 'PROFILE_NOT_FOUND'
  | 'PROFILE_LOCKED'
  | 'INVALID_COOKIES';

export class ProfileActionError extends Error {
  constructor(
    readonly code: ProfileActionErrorCode,
    message: string,
    readonly statusCode: 400 | 404 | 409 | 503,
  ) {
    super(message);
    this.name = 'ProfileActionError';
  }
}

function invalidCookies(message: string): never {
  throw new ProfileActionError('INVALID_COOKIES', message, 400);
}

function parseCookieArray(value: unknown): CookieItem[] {
  const parsed = cookieArraySchema.safeParse(value);
  if (!parsed.success) invalidCookies('Cookie payload is not a valid CDP cookie array');
  return normalizeCookies(parsed.data);
}

/**
 * Accepts the two formats exposed by the desktop import UI. Every resulting
 * cookie still passes through tough-cookie and the gateway RFC6265 normalizer.
 */
export function parseTikTokCookies(rawCookies: string | readonly CookieItem[]): CookieItem[] {
  if (typeof rawCookies !== 'string') return parseCookieArray(rawCookies);

  const value = rawCookies.trim();
  if (!value) invalidCookies('Cookie input cannot be empty');

  if (value.startsWith('[')) {
    let decoded: unknown;
    try {
      decoded = JSON.parse(value) as unknown;
    } catch {
      invalidCookies('Cookie JSON is malformed');
    }
    return parseCookieArray(decoded);
  }

  const parts = value.split(';').map((part) => part.trim()).filter(Boolean);
  if (parts.length === 0 || parts.length > 10000) {
    invalidCookies('Cookie header must contain between 1 and 10000 cookies');
  }

  const cookies = parts.map((part) => {
    const parsed = Cookie.parse(part);
    if (!parsed?.key) invalidCookies('Cookie header contains an invalid entry');
    return {
      name: parsed.key,
      value: parsed.value,
      domain: '.tiktok.com',
      path: '/',
      secure: true,
      httpOnly: false,
    } satisfies CookieItem;
  });
  return normalizeCookies(cookies);
}

async function assertProfileUnlocked(
  tx: Prisma.TransactionClient,
  profileId: string,
): Promise<void> {
  const profile = await tx.profile.findUnique({
    where: { id: profileId },
    select: { id: true, sessionLock: { select: { id: true } } },
  });
  if (!profile) throw new ProfileActionError('PROFILE_NOT_FOUND', 'Profile not found', 404);
  if (profile.sessionLock) {
    throw new ProfileActionError(
      'PROFILE_LOCKED',
      'Close the active browser session before changing its browser state',
      409,
    );
  }
}

export class TikTokProfileService {
  static async reFingerprint(
    profileId: string,
    userId: string,
    os: ProfileOperatingSystem = 'win',
  ): Promise<{ success: true; profileId: string }> {
    const freshFingerprint = FingerprintGeneratorUtil.generate(os);
    await prisma.$transaction(async (tx) => {
      await assertProfileUnlocked(tx, profileId);
      await tx.profile.update({
        where: { id: profileId },
        data: {
          ...revokedSessionLineage,
          os: freshFingerprint.os,
          userAgent: freshFingerprint.userAgent,
          screenResolution: freshFingerprint.resolution,
          language: freshFingerprint.language,
          timezone: freshFingerprint.timezone,
          webglVendor: freshFingerprint.webglVendor,
          webglRenderer: freshFingerprint.webglRenderer,
          fingerprintRaw: freshFingerprint.fingerprintRaw as unknown as Prisma.InputJsonValue,
        },
      });
      await tx.auditLog.create({
        data: {
          action: 'RE_FINGERPRINT_PROFILE',
          entity: 'PROFILE',
          entityId: profileId,
          userId,
          details: { os },
        },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    return { success: true, profileId };
  }

  static async setCookies(
    profileId: string,
    userId: string,
    rawCookies: string | readonly CookieItem[],
  ): Promise<{
    success: true;
    profileId: string;
    cookieCount: number;
    cookieSyncPending: true;
    cookieSyncQueued: boolean;
  }> {
    const cookies = parseTikTokCookies(rawCookies);
    const cookieHash = hashCookies(cookies);

    await prisma.$transaction(async (tx) => {
      await assertProfileUnlocked(tx, profileId);
      await tx.profile.update({
        where: { id: profileId },
        data: {
          ...revokedSessionLineage,
          cachedCookies: cookies as unknown as Prisma.InputJsonValue,
          cookieHash,
        },
      });
      await tx.auditLog.create({
        data: {
          action: 'SET_PROFILE_COOKIES',
          entity: 'PROFILE',
          entityId: profileId,
          userId,
          details: { cookieCount: cookies.length },
        },
      });
      await markProfileCookieSyncPending(tx, profileId, cookieHash);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    const cookieSyncQueued = await nudgeProfileCookieSync(profileId, cookieHash);

    return {
      success: true,
      profileId,
      cookieCount: cookies.length,
      cookieSyncPending: true,
      cookieSyncQueued,
    };
  }

  static async resetBrowser(
    profileId: string,
    userId: string,
  ): Promise<{
    success: true;
    profileId: string;
    cookieSyncPending: true;
    cookieSyncQueued: boolean;
  }> {
    const freshFingerprint = FingerprintGeneratorUtil.generate('win');
    const emptyCookieHash = hashCookies([]);

    await prisma.$transaction(async (tx) => {
      await assertProfileUnlocked(tx, profileId);
      await tx.profile.update({
        where: { id: profileId },
        data: {
          ...revokedSessionLineage,
          os: freshFingerprint.os,
          userAgent: freshFingerprint.userAgent,
          screenResolution: freshFingerprint.resolution,
          language: freshFingerprint.language,
          timezone: freshFingerprint.timezone,
          webglVendor: freshFingerprint.webglVendor,
          webglRenderer: freshFingerprint.webglRenderer,
          fingerprintRaw: freshFingerprint.fingerprintRaw as unknown as Prisma.InputJsonValue,
          cachedCookies: [],
          cachedLocalStorage: Prisma.JsonNull,
          cookieHash: emptyCookieHash,
        },
      });
      await tx.auditLog.create({
        data: {
          action: 'RESET_PROFILE_BROWSER_STATE',
          entity: 'PROFILE',
          entityId: profileId,
          userId,
          details: { os: freshFingerprint.os, cookiesCleared: true },
        },
      });
      await markProfileCookieSyncPending(tx, profileId, emptyCookieHash);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    const cookieSyncQueued = await nudgeProfileCookieSync(profileId, emptyCookieHash);

    return { success: true, profileId, cookieSyncPending: true, cookieSyncQueued };
  }

  static async killCookies(
    profileId: string,
    userId: string,
  ): Promise<{
    success: true;
    profileId: string;
    cookieSyncPending: true;
    cookieSyncQueued: boolean;
  }> {
    const emptyCookieHash = hashCookies([]);
    await prisma.$transaction(async (tx) => {
      await assertProfileUnlocked(tx, profileId);
      await tx.profile.update({
        where: { id: profileId },
        data: {
          ...revokedSessionLineage,
          cachedCookies: [],
          cookieHash: emptyCookieHash,
        },
      });
      await tx.auditLog.create({
        data: {
          action: 'CLEAR_PROFILE_COOKIES',
          entity: 'PROFILE',
          entityId: profileId,
          userId,
          details: { cookieCount: 0 },
        },
      });
      await markProfileCookieSyncPending(tx, profileId, emptyCookieHash);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    const cookieSyncQueued = await nudgeProfileCookieSync(profileId, emptyCookieHash);

    return { success: true, profileId, cookieSyncPending: true, cookieSyncQueued };
  }

  static async batchReFingerprint(
    profileIds: string[],
    userId: string,
    os: ProfileOperatingSystem = 'win',
  ): Promise<{ success: true; totalUpdated: number; failed: string[] }> {
    let totalUpdated = 0;
    const failed: string[] = [];

    for (const pId of profileIds) {
      try {
        await this.reFingerprint(pId, userId, os);
        totalUpdated += 1;
      } catch {
        failed.push(pId);
      }
    }

    return { success: true, totalUpdated, failed };
  }

  static async freezeProfile(
    profileId: string,
    userId: string,
  ): Promise<{ success: true; profileId: string; status: 'LOCKED' }> {
    await prisma.$transaction(async (tx) => {
      await assertProfileUnlocked(tx, profileId);
      await tx.profile.update({
        where: { id: profileId },
        data: { status: 'LOCKED' },
      });

      await tx.auditLog.create({
        data: {
          action: 'FREEZE_PROFILE',
          entity: 'PROFILE',
          entityId: profileId,
          userId,
          details: { status: 'LOCKED' },
        },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    return { success: true, profileId, status: 'LOCKED' };
  }

  static async unfreezeProfile(
    profileId: string,
    userId: string,
  ): Promise<{ success: true; profileId: string; status: 'ACTIVE' }> {
    await prisma.$transaction(async (tx) => {
      await assertProfileUnlocked(tx, profileId);
      await tx.profile.update({
        where: { id: profileId },
        data: { status: 'ACTIVE' },
      });

      await tx.auditLog.create({
        data: {
          action: 'UNFREEZE_PROFILE',
          entity: 'PROFILE',
          entityId: profileId,
          userId,
          details: { status: 'ACTIVE' },
        },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    return { success: true, profileId, status: 'ACTIVE' };
  }

  static async batchFreezeProfiles(
    profileIds: string[],
    freeze: boolean,
    userId: string,
  ): Promise<{ success: true; totalUpdated: number }> {
    const targetStatus = freeze ? 'LOCKED' : 'ACTIVE';
    const result = await prisma.$transaction(async (tx) => {
      const unlockedProfiles = await tx.profile.findMany({
        where: {
          id: { in: profileIds },
          sessionLock: { is: null },
        },
        select: { id: true },
      });
      const unlockedProfileIds = unlockedProfiles.map((profile) => profile.id);
      const updated = unlockedProfileIds.length > 0
        ? await tx.profile.updateMany({
            where: { id: { in: unlockedProfileIds } },
            data: { status: targetStatus },
          })
        : { count: 0 };

      await tx.auditLog.create({
        data: {
          action: freeze ? 'BATCH_FREEZE_PROFILES' : 'BATCH_UNFREEZE_PROFILES',
          entity: 'PROFILE',
          entityId: profileIds[0] || 'batch',
          userId,
          details: { count: updated.count, freeze, profileIds: unlockedProfileIds },
        },
      });

      return updated;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    return { success: true, totalUpdated: result.count };
  }
}
