import { Router } from 'express';
import { z } from 'zod';
import { Prisma, ProfileStatus, UserRole } from '@prisma/client';
import {
  LaunchPayloadValidationError,
  sanitizeLaunchPayload,
} from '../services/payload-sanitizer.service';
import { FingerprintGeneratorUtil } from '../utils/fingerprint-generator';
import { TikTokProfileService } from '../services/tiktok-profile.service';
import {
  createProfileSchema,
  abortSessionSchema,
  batchStartProfilesSchema,
  batchStopProfilesSchema,
  heartbeatSessionSchema,
  profileIdParamSchema,
  profileListQuerySchema,
  reFingerprintSchema,
  setProfileCookiesSchema,
  startSessionSchema,
  stopSessionSchema,
  updateProfileSchema,
  batchReFingerprintSchema,
  batchFreezeSchema,
  batchAssignProxySchema,
  batchAssignGroupSchema,
  batchUpdateTagsSchema,
} from '@shared/schemas/profile.schema';
import { sanitizeCookies } from '../services/cookie-sanitizer.service';
import { AuthenticatedRequest } from '../middleware/auth.guard';
import {
  acquireSession,
  abortOwnedSession,
  assertSessionOwner,
  heartbeatSession,
  forceUnlockSession,
  SessionLockError,
} from '../services/session-lock.service';
import { gologinCloudService, GologinCloudError } from '../services/gologin-cloud.service';
import { ProfileActionError } from '../services/tiktok-profile.service';
import {
  SessionStopError,
  sessionStopService,
} from '../services/session-stop.service';
import { prisma } from '../database/prisma';
import { encryptSecret } from '../utils/crypto';

export const profileRouter = Router();

// Encrypts TikTok credential fields for at-rest storage. Null and empty strings
// remain unchanged; every nonempty input is encrypted with AES-256-GCM.
export function encryptTikTokCredentials(input: {
  twoFactorSecret?: string | null;
  accountPassword?: string | null;
  recoveryEmail?: string | null;
}): {
  twoFactorSecret?: string | null;
  accountPassword?: string | null;
  recoveryEmail?: string | null;
} {
  const result: {
    twoFactorSecret?: string | null;
    accountPassword?: string | null;
    recoveryEmail?: string | null;
  } = {};

  if (typeof input.twoFactorSecret !== 'undefined') {
    result.twoFactorSecret = input.twoFactorSecret !== '' && input.twoFactorSecret !== null
      ? encryptSecret(input.twoFactorSecret)
      : input.twoFactorSecret;
  }
  if (typeof input.accountPassword !== 'undefined') {
    result.accountPassword = input.accountPassword !== '' && input.accountPassword !== null
      ? encryptSecret(input.accountPassword)
      : input.accountPassword;
  }
  if (typeof input.recoveryEmail !== 'undefined') {
    result.recoveryEmail = input.recoveryEmail !== '' && input.recoveryEmail !== null
      ? encryptSecret(input.recoveryEmail)
      : input.recoveryEmail;
  }

  return result;
}

const publicProfileSelect = {
  id: true,
  gologinId: true,
  name: true,
  status: true,
  notes: true,
  uploadFolderPath: true,
  tags: true,
  os: true,
  browserType: true,
  userAgent: true,
  screenResolution: true,
  language: true,
  timezone: true,
  webglVendor: true,
  webglRenderer: true,
  fingerprintRaw: true,
  avatarUrl: true,
  tiktokUsername: true,
  tiktokNickname: true,
  accountType: true,
  country: true,
  email: true,
  followerCount: true,
  likeCount: true,
  totalViewCount: true,
  thirtyDaysViewCount: true,
  videoCount: true,
  earnedAmount: true,
  balanceAmount: true,
  commissionAmount: true,
  rpm: true,
  paypalEmail: true,
  vatStatus: true,
  kycStatus: true,
  tiktokStatus: true,
  loggedStatus: true,
  lastCheckedAt: true,
  projectName: true,
  violationCount: true,
  reApplyDate: true,
  privacyStatus: true,
  shopLinked: true,
  cookieStatus: true,
  proxyId: true,
  groupId: true,
  lastUsedAt: true,
  createdAt: true,
  updatedAt: true,
  proxy: {
    select: {
      id: true,
      host: true,
      port: true,
      protocol: true,
      username: true,
      status: true,
      country: true,
      city: true,
      provider: true,
      latencyMs: true,
      lastCheckAt: true,
      failCount: true,
      successCount: true,
    },
  },
  group: {
    select: {
      id: true,
      name: true,
      description: true,
      color: true,
    },
  },
  sessionLock: {
    select: {
      userId: true,
      clientId: true,
      lockedAt: true,
      heartbeatAt: true,
      expiresAt: true,
      user: { select: { username: true } },
    },
  },
} satisfies Prisma.ProfileSelect;

type PublicProfile = Prisma.ProfileGetPayload<{ select: typeof publicProfileSelect }>;
type ProfileCapability = 'view' | 'edit' | 'delete';

function serializePublicProfile(profile: PublicProfile) {
  const publicProxy = profile.proxy
    ? (() => {
        const { username, ...proxy } = profile.proxy;
        return { ...proxy, hasAuth: Boolean(username) };
      })()
    : null;

  return {
    ...profile,
    proxy: publicProxy,
    sessionLock: profile.sessionLock
      ? {
          userId: profile.sessionLock.userId,
          username: profile.sessionLock.user.username,
          clientId: profile.sessionLock.clientId,
          lockedAt: profile.sessionLock.lockedAt,
          heartbeatAt: profile.sessionLock.heartbeatAt,
          expiresAt: profile.sessionLock.expiresAt,
        }
      : null,
  };
}

function publicLockInfo(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const lock = value as Record<string, unknown>;
  return {
    profileId: lock.profileId,
    lockedAt: lock.lockedAt,
    expiresAt: lock.expiresAt,
  };
}

function actorFromRequest(req: AuthenticatedRequest): { userId: string; role: UserRole } | null {
  const user = req.user;
  return user ? { userId: user.userId, role: user.role } : null;
}

function parseProfileId(req: AuthenticatedRequest): string | null {
  const validation = profileIdParamSchema.safeParse(req.params);
  return validation.success ? validation.data.id : null;
}

async function canAccessProfile(
  actor: { userId: string; role: UserRole },
  profileId: string,
  capability: ProfileCapability,
): Promise<boolean> {
  if (actor.role === UserRole.ADMIN || actor.role === UserRole.MANAGER) return true;
  if (actor.role === UserRole.VIEWER) return capability === 'view';

  const permission = await prisma.profilePermission.findUnique({
    where: { userId_profileId: { userId: actor.userId, profileId } },
    select: { canLaunch: true, canEdit: true, canDelete: true },
  });
  if (!permission) return false;
  if (capability === 'edit') return permission.canEdit;
  if (capability === 'delete') return permission.canDelete;
  return permission.canLaunch || permission.canEdit || permission.canDelete;
}

function routeError(error: unknown): { status: number; body: Record<string, unknown> } {
  if (error instanceof LaunchPayloadValidationError) {
    return {
      status: 409,
      body: { error: 'PROFILE_LAUNCH_INVALID', message: error.message },
    };
  }
  if (error instanceof GologinCloudError) {
    return {
      status: error.statusCode,
      body: { error: 'GOLOGIN_CLOUD_ERROR', message: error.message },
    };
  }
  if (error instanceof ProfileActionError) {
    return {
      status: error.statusCode,
      body: { error: error.code, message: error.message },
    };
  }
  if (error instanceof SessionLockError) {
    return {
      status: error.statusCode,
      body: {
        error: error.code,
        message: error.message,
        ...(error.lock ? { lockInfo: publicLockInfo(error.lock) } : {}),
      },
    };
  }
  if (error instanceof SessionStopError) {
    return {
      status: error.statusCode,
      body: { error: error.code, message: error.message },
    };
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2025') {
      return { status: 404, body: { error: 'PROFILE_NOT_FOUND', message: 'Profile not found' } };
    }
    if (error.code === 'P2002') {
      return { status: 409, body: { error: 'CONFLICT', message: 'A unique field already exists' } };
    }
    if (error.code === 'P2003') {
      return { status: 400, body: { error: 'INVALID_REFERENCE', message: 'Proxy or group does not exist' } };
    }
  }
  console.error('[Profiles] Request failed', error instanceof Error ? error.message : 'Unknown error');
  return {
    status: 500,
    body: { error: 'INTERNAL_SERVER_ERROR', message: 'Unexpected server error' },
  };
}

interface ProfileUpdateFields {
  name?: string;
  notes?: string;
  uploadFolderPath?: string | null;
  tags?: string[];
  proxyId?: string | null;
  groupId?: string | null;
}

async function updateProfileRecord(
  profileId: string,
  userId: string,
  input: ProfileUpdateFields,
): Promise<ReturnType<typeof serializePublicProfile>> {
  const profile = await prisma.$transaction(async (tx) => {
    const existing = await tx.profile.findUnique({
      where: { id: profileId },
      select: { id: true, sessionLock: { select: { id: true } } },
    });
    if (!existing) throw new ProfileActionError('PROFILE_NOT_FOUND', 'Profile not found', 404);
    if (existing.sessionLock) {
      throw new ProfileActionError(
        'PROFILE_LOCKED',
        'Close the active browser session before editing this profile',
        409,
      );
    }

    const updated = await tx.profile.update({
      where: { id: profileId },
      data: input,
      select: publicProfileSelect,
    });
    await tx.auditLog.create({
      data: {
        action: 'UPDATE_PROFILE',
        entity: 'PROFILE',
        entityId: profileId,
        userId,
        details: { fields: Object.keys(input) },
      },
    });
    return updated;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

  return serializePublicProfile(profile);
}

async function archiveProfileRecord(
  profileId: string,
  userId: string,
): Promise<ReturnType<typeof serializePublicProfile>> {
  const profile = await prisma.$transaction(async (tx) => {
    const existing = await tx.profile.findUnique({
      where: { id: profileId },
      select: { id: true, sessionLock: { select: { id: true } } },
    });
    if (!existing) throw new ProfileActionError('PROFILE_NOT_FOUND', 'Profile not found', 404);
    if (existing.sessionLock) {
      throw new ProfileActionError(
        'PROFILE_LOCKED',
        'Close the active browser session before archiving this profile',
        409,
      );
    }

    const archived = await tx.profile.update({
      where: { id: profileId },
      data: {
        status: ProfileStatus.INACTIVE,
      },
      select: publicProfileSelect,
    });
    await tx.auditLog.create({
      data: {
        action: 'ARCHIVE_PROFILE',
        entity: 'PROFILE',
        entityId: profileId,
        userId,
        details: { cloudProfilePreserved: true },
      },
    });
    return archived;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

  return serializePublicProfile(profile);
}

// 1. Local-first profile listing.
profileRouter.get('/', async (req: AuthenticatedRequest, res) => {
  const queryInput = Object.fromEntries(
    Object.entries(req.query).filter(([, value]) => typeof value === 'string'),
  );
  const validation = profileListQuerySchema.safeParse(queryInput);
  if (!validation.success) return res.status(400).json({ error: validation.error.issues });

  try {
    const { status, tag, search, groupId, page, limit } = validation.data;
    const where: Prisma.ProfileWhereInput = {};
    if (status) {
      where.status = status;
    }
    if (tag) where.tags = { has: tag };
    if (groupId && groupId !== 'all') where.groupId = groupId;
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { gologinId: { contains: search, mode: 'insensitive' } },
      ];
    }
    if (req.user?.role === UserRole.OPERATOR) {
      where.permissions = {
        some: {
          userId: req.user.userId,
          OR: [{ canLaunch: true }, { canEdit: true }, { canDelete: true }],
        },
      };
    }

    const [profiles, total] = await prisma.$transaction([
      prisma.profile.findMany({
        where,
        select: publicProfileSelect,
        orderBy: [
          { updatedAt: 'desc' },
          { id: 'desc' },
        ],
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.profile.count({ where }),
    ]);
    const items = profiles.map(serializePublicProfile);
    return res.json({ items, total, page, limit, totalPages: Math.ceil(total / limit) });
  } catch (error: unknown) {
    const failure = routeError(error);
    return res.status(failure.status).json(failure.body);
  }
});

profileRouter.get('/:id', async (req: AuthenticatedRequest, res) => {
  const actor = actorFromRequest(req);
  if (!actor) return res.status(401).json({ error: 'UNAUTHORIZED' });
  const profileId = parseProfileId(req);
  if (!profileId) return res.status(400).json({ error: 'PROFILE_ID_REQUIRED' });

  try {
    if (!await canAccessProfile(actor, profileId, 'view')) {
      return res.status(403).json({ error: 'FORBIDDEN' });
    }
    const profile = await prisma.profile.findUnique({
      where: { id: profileId },
      select: publicProfileSelect,
    });
    if (!profile) return res.status(404).json({ error: 'PROFILE_NOT_FOUND' });
    return res.json(serializePublicProfile(profile));
  } catch (error: unknown) {
    const failure = routeError(error);
    return res.status(failure.status).json(failure.body);
  }
});

profileRouter.put('/:id', async (req: AuthenticatedRequest, res) => {
  const actor = actorFromRequest(req);
  if (!actor) return res.status(401).json({ error: 'UNAUTHORIZED' });
  const profileId = parseProfileId(req);
  if (!profileId) return res.status(400).json({ error: 'PROFILE_ID_REQUIRED' });
  const validation = updateProfileSchema.safeParse(req.body);
  if (!validation.success) return res.status(400).json({ error: validation.error.issues });

  try {
    if (!await canAccessProfile(actor, profileId, 'edit')) {
      return res.status(403).json({ error: 'FORBIDDEN' });
    }
    return res.json(await updateProfileRecord(profileId, actor.userId, validation.data));
  } catch (error: unknown) {
    const failure = routeError(error);
    return res.status(failure.status).json(failure.body);
  }
});

// Deletion is intentionally recoverable: the local row is archived while the
// GoLogin cloud profile remains untouched. A separate audited purge workflow
// is required before destructive cloud deletion can be enabled.
profileRouter.delete('/:id', async (req: AuthenticatedRequest, res) => {
  const actor = actorFromRequest(req);
  if (!actor) return res.status(401).json({ error: 'UNAUTHORIZED' });
  const profileId = parseProfileId(req);
  if (!profileId) return res.status(400).json({ error: 'PROFILE_ID_REQUIRED' });

  try {
    if (!await canAccessProfile(actor, profileId, 'delete')) {
      return res.status(403).json({ error: 'FORBIDDEN' });
    }
    const profile = await archiveProfileRecord(profileId, actor.userId);
    return res.json({ ...profile, archived: true });
  } catch (error: unknown) {
    const failure = routeError(error);
    return res.status(failure.status).json(failure.body);
  }
});

// 2. Create the GoLogin profile first, then persist the local source of truth.
profileRouter.post('/', async (req, res) => {
  const actor = (req as AuthenticatedRequest).user;
  if (!actor || (actor.role !== UserRole.ADMIN && actor.role !== UserRole.MANAGER)) {
    return res.status(403).json({ error: 'FORBIDDEN' });
  }
  try {
    const validation = createProfileSchema.safeParse(req.body);
    if (!validation.success) return res.status(400).json({ error: validation.error.issues });

    const { name, os, tags, proxyId, groupId, notes, uploadFolderPath } = validation.data;
    const fp = FingerprintGeneratorUtil.generate(os, 'vi-VN');
    const cloudProfile = await gologinCloudService.createProfile(name, os, notes);
    try {
      const profile = await prisma.$transaction(async (tx) => {
        const created = await tx.profile.create({
          data: {
            name,
            notes,
            uploadFolderPath,
            gologinId: cloudProfile.id,
            os,
            browserType: 'Orbita 133',
            userAgent: fp.userAgent,
            language: fp.language,
            timezone: fp.timezone,
            webglVendor: fp.webglVendor,
            webglRenderer: fp.webglRenderer,
            fingerprintRaw: fp.fingerprintRaw,
            tags,
            proxyId: proxyId ?? null,
            groupId: groupId ?? null,
            status: ProfileStatus.ACTIVE,
          },
          select: publicProfileSelect,
        });
        await tx.auditLog.create({
          data: {
            action: 'CREATE_PROFILE',
            entity: 'PROFILE',
            entityId: created.id,
            userId: actor.userId,
            details: { gologinId: cloudProfile.id, os },
          },
        });
        return created;
      });
      return res.status(201).json(serializePublicProfile(profile));
    } catch (databaseError: unknown) {
      try {
        await gologinCloudService.deleteProfile(cloudProfile.id);
      } catch (cleanupError: unknown) {
        console.error(
          `[Profiles] Failed to compensate cloud profile ${cloudProfile.id}`,
          cleanupError instanceof Error ? cleanupError.message : cleanupError,
        );
      }
      throw databaseError;
    }
  } catch (error: unknown) {
    const failure = routeError(error);
    return res.status(failure.status).json(failure.body);
  }
});

// 3. Start a session and issue a clean launch payload.
profileRouter.post('/:id/start-session', async (req: AuthenticatedRequest, res) => {
  const actor = actorFromRequest(req);
  if (!actor) return res.status(401).json({ error: 'UNAUTHORIZED' });
  const profileId = parseProfileId(req);
  if (!profileId) return res.status(400).json({ error: 'PROFILE_ID_REQUIRED' });

  const validation = startSessionSchema.safeParse(req.body);
  if (!validation.success) return res.status(400).json({ error: validation.error.issues });

  try {
    const acquired = await acquireSession({
      profileId,
      userId: actor.userId,
      role: actor.role,
      clientId: validation.data.clientId,
      clientIp: validation.data.clientIp,
    });
    let launchPayload: ReturnType<typeof sanitizeLaunchPayload>;
    try {
      launchPayload = sanitizeLaunchPayload(acquired.profile, acquired.profile.proxy, acquired.sessionId);
    } catch (error: unknown) {
      await abortOwnedSession(
        profileId,
        actor,
        acquired.sessionId,
        validation.data.clientId,
        'launch_payload_rejected',
      ).catch((cleanupError: unknown) => {
        console.error(
          `[Profiles] Failed to release rejected launch lease for ${profileId}`,
          cleanupError instanceof Error ? cleanupError.message : 'Unknown cleanup error',
        );
      });
      throw error;
    }
    return res.json({
      success: true,
      sessionId: acquired.sessionId,
      expiresAt: acquired.expiresAt,
      launchPayload,
    });
  } catch (error: unknown) {
    const failure = routeError(error);
    return res.status(failure.status).json(failure.body);
  }
});

// 4. Extend a lease only when the caller owns the exact session row.
profileRouter.put('/:id/heartbeat', async (req: AuthenticatedRequest, res) => {
  const actor = actorFromRequest(req);
  if (!actor) return res.status(401).json({ error: 'UNAUTHORIZED' });
  const profileId = parseProfileId(req);
  if (!profileId) return res.status(400).json({ error: 'PROFILE_ID_REQUIRED' });

  const validation = heartbeatSessionSchema.safeParse(req.body);
  if (!validation.success) return res.status(400).json({ error: validation.error.issues });
  try {
    const expiresAt = await heartbeatSession(
      profileId,
      actor,
      validation.data.sessionId,
      validation.data.clientId,
    );
    return res.json({ success: true, expiresAt });
  } catch (error: unknown) {
    const failure = routeError(error);
    return res.status(failure.status).json(failure.body);
  }
});

// 5. Commit final browser state and release the lease exactly once.
profileRouter.post('/:id/stop-session', async (req: AuthenticatedRequest, res) => {
  const actor = actorFromRequest(req);
  if (!actor) return res.status(401).json({ error: 'UNAUTHORIZED' });
  const profileId = parseProfileId(req);
  if (!profileId) return res.status(400).json({ error: 'PROFILE_ID_REQUIRED' });

  const validation = stopSessionSchema.safeParse(req.body);
  if (!validation.success) return res.status(400).json({ error: validation.error.issues });

  try {
    const result = await sessionStopService.finalize({
      profileId,
      userId: actor.userId,
      ...validation.data,
    });
    return res.json({ success: true, ...result });
  } catch (error: unknown) {
    const failure = routeError(error);
    return res.status(failure.status).json(failure.body);
  }
});

// Launch failures release the lease without interpreting missing state as an
// empty cookie jar.
profileRouter.post('/:id/abort-session', async (req: AuthenticatedRequest, res) => {
  const actor = actorFromRequest(req);
  if (!actor) return res.status(401).json({ error: 'UNAUTHORIZED' });
  const profileId = parseProfileId(req);
  if (!profileId) return res.status(400).json({ error: 'PROFILE_ID_REQUIRED' });

  const validation = abortSessionSchema.safeParse(req.body);
  if (!validation.success) return res.status(400).json({ error: validation.error.issues });
  const { sessionId, clientId } = validation.data;

  try {
    await assertSessionOwner(profileId, actor, sessionId, clientId);
    await abortOwnedSession(profileId, actor, sessionId, clientId);
    return res.json({ success: true });
  } catch (error: unknown) {
    const failure = routeError(error);
    return res.status(failure.status).json(failure.body);
  }
});

profileRouter.post('/:id/force-unlock', async (req: AuthenticatedRequest, res) => {
  const actor = actorFromRequest(req);
  if (!actor) return res.status(401).json({ error: 'UNAUTHORIZED' });
  const profileId = parseProfileId(req);
  if (!profileId) return res.status(400).json({ error: 'PROFILE_ID_REQUIRED' });
  try {
    const released = await forceUnlockSession(profileId, actor);
    return res.json({ success: true, released });
  } catch (error: unknown) {
    const failure = routeError(error);
    return res.status(failure.status).json(failure.body);
  }
});

// 6. Batch actions. Each profile still goes through the same atomic lock and
// permission checks as a single launch.
profileRouter.post('/batch-start', async (req: AuthenticatedRequest, res) => {
  const actor = actorFromRequest(req);
  if (!actor) return res.status(401).json({ error: 'UNAUTHORIZED' });
  const validation = batchStartProfilesSchema.safeParse(req.body);
  if (!validation.success) return res.status(400).json({ error: validation.error.issues });

  const { profileIds, clientId, clientIp } = validation.data;
  const results = await Promise.allSettled(profileIds.map(async (profileId) => {
    const acquired = await acquireSession({
      profileId,
      userId: actor.userId,
      role: actor.role,
      clientId,
      clientIp,
    });
    try {
      return sanitizeLaunchPayload(acquired.profile, acquired.profile.proxy, acquired.sessionId);
    } catch (error: unknown) {
      await abortOwnedSession(
        profileId,
        actor,
        acquired.sessionId,
        clientId,
        'launch_payload_rejected',
      ).catch((cleanupError: unknown) => {
        console.error(
          `[Profiles] Failed to release rejected batch launch lease for ${profileId}`,
          cleanupError instanceof Error ? cleanupError.message : 'Unknown cleanup error',
        );
      });
      throw error;
    }
  }));
  return res.json({
    success: true,
    results: results.map((result) => result.status === 'fulfilled'
      ? { status: 'fulfilled', value: result.value }
      : { status: 'rejected', reason: result.reason instanceof Error ? result.reason.message : 'Launch failed' }),
  });
});

profileRouter.post('/batch-stop', async (req: AuthenticatedRequest, res) => {
  const actor = actorFromRequest(req);
  if (!actor) return res.status(401).json({ error: 'UNAUTHORIZED' });
  if (actor.role !== UserRole.ADMIN && actor.role !== UserRole.MANAGER) {
    return res.status(403).json({ error: 'FORBIDDEN' });
  }
  const validation = batchStopProfilesSchema.safeParse(req.body);
  if (!validation.success) return res.status(400).json({ error: validation.error.issues });

  const uniqueProfileIds = [...new Set(validation.data.profileIds)];
  const stopped = await Promise.all(
    uniqueProfileIds.map((profileId) => forceUnlockSession(profileId, actor)),
  );
  const stoppedCount = stopped.filter(Boolean).length;
  return res.json({
    success: true,
    stopped: stoppedCount,
    processed: uniqueProfileIds.length,
    message: `Stopped ${stoppedCount} active profiles`,
  });
});

// 7. Browser-state actions. All mutations require per-profile edit access and
// are rejected while the profile has a live workstation session.
profileRouter.post('/:id/re-fingerprint', async (req: AuthenticatedRequest, res) => {
  const actor = actorFromRequest(req);
  if (!actor) return res.status(401).json({ error: 'UNAUTHORIZED' });
  const profileId = parseProfileId(req);
  if (!profileId) return res.status(400).json({ error: 'PROFILE_ID_REQUIRED' });
  const validation = reFingerprintSchema.safeParse(req.body);
  if (!validation.success) return res.status(400).json({ error: validation.error.issues });

  try {
    if (!await canAccessProfile(actor, profileId, 'edit')) {
      return res.status(403).json({ error: 'FORBIDDEN' });
    }
    return res.json(await TikTokProfileService.reFingerprint(
      profileId,
      actor.userId,
      validation.data.os,
    ));
  } catch (error: unknown) {
    const failure = routeError(error);
    return res.status(failure.status).json(failure.body);
  }
});

profileRouter.get('/:id/cookies', async (req: AuthenticatedRequest, res) => {
  const actor = actorFromRequest(req);
  if (!actor) return res.status(401).json({ error: 'UNAUTHORIZED' });
  const profileId = parseProfileId(req);
  if (!profileId) return res.status(400).json({ error: 'PROFILE_ID_REQUIRED' });

  try {
    if (!await canAccessProfile(actor, profileId, 'view')) {
      return res.status(403).json({ error: 'FORBIDDEN' });
    }
    const profile = await prisma.profile.findUnique({
      where: { id: profileId },
      select: { id: true, name: true, cachedCookies: true, cookieStatus: true },
    });
    if (!profile) return res.status(404).json({ error: 'PROFILE_NOT_FOUND' });

    const cookies = sanitizeCookies(profile.cachedCookies);
    return res.json({
      success: true,
      profileId: profile.id,
      profileName: profile.name,
      cookieStatus: profile.cookieStatus,
      count: cookies.length,
      cookies,
    });
  } catch (error: unknown) {
    const failure = routeError(error);
    return res.status(failure.status).json(failure.body);
  }
});

profileRouter.post('/:id/set-cookies', async (req: AuthenticatedRequest, res) => {
  const actor = actorFromRequest(req);
  if (!actor) return res.status(401).json({ error: 'UNAUTHORIZED' });
  const profileId = parseProfileId(req);
  if (!profileId) return res.status(400).json({ error: 'PROFILE_ID_REQUIRED' });
  const validation = setProfileCookiesSchema.safeParse(req.body);
  if (!validation.success) return res.status(400).json({ error: validation.error.issues });

  try {
    if (!await canAccessProfile(actor, profileId, 'edit')) {
      return res.status(403).json({ error: 'FORBIDDEN' });
    }
    return res.json(await TikTokProfileService.setCookies(
      profileId,
      actor.userId,
      validation.data.cookies,
    ));
  } catch (error: unknown) {
    const failure = routeError(error);
    return res.status(failure.status).json(failure.body);
  }
});

profileRouter.post('/:id/clear-cache', async (req: AuthenticatedRequest, res) => {
  const actor = actorFromRequest(req);
  if (!actor) return res.status(401).json({ error: 'UNAUTHORIZED' });
  const profileId = parseProfileId(req);
  if (!profileId) return res.status(400).json({ error: 'PROFILE_ID_REQUIRED' });
  if (!await canAccessProfile(actor, profileId, 'edit')) {
    return res.status(403).json({ error: 'FORBIDDEN' });
  }
  return res.status(409).json({
    error: 'DESKTOP_ACTION_REQUIRED',
    message: 'Browser cache exists on the workstation and must be cleared through desktop IPC',
  });
});

profileRouter.post('/:id/reset-browser', async (req: AuthenticatedRequest, res) => {
  const actor = actorFromRequest(req);
  if (!actor) return res.status(401).json({ error: 'UNAUTHORIZED' });
  const profileId = parseProfileId(req);
  if (!profileId) return res.status(400).json({ error: 'PROFILE_ID_REQUIRED' });

  try {
    if (!await canAccessProfile(actor, profileId, 'edit')) {
      return res.status(403).json({ error: 'FORBIDDEN' });
    }
    return res.json(await TikTokProfileService.resetBrowser(profileId, actor.userId));
  } catch (error: unknown) {
    const failure = routeError(error);
    return res.status(failure.status).json(failure.body);
  }
});

profileRouter.post('/:id/kill-cookies', async (req: AuthenticatedRequest, res) => {
  const actor = actorFromRequest(req);
  if (!actor) return res.status(401).json({ error: 'UNAUTHORIZED' });
  const profileId = parseProfileId(req);
  if (!profileId) return res.status(400).json({ error: 'PROFILE_ID_REQUIRED' });

  try {
    if (!await canAccessProfile(actor, profileId, 'edit')) {
      return res.status(403).json({ error: 'FORBIDDEN' });
    }
    return res.json(await TikTokProfileService.killCookies(profileId, actor.userId));
  } catch (error: unknown) {
    const failure = routeError(error);
    return res.status(failure.status).json(failure.body);
  }
});

profileRouter.post('/batch-re-fingerprint', async (req: AuthenticatedRequest, res) => {
  const actor = actorFromRequest(req);
  if (!actor) return res.status(401).json({ error: 'UNAUTHORIZED' });
  if (actor.role !== UserRole.ADMIN && actor.role !== UserRole.MANAGER) {
    return res.status(403).json({ error: 'FORBIDDEN', message: 'Only Admin and Manager can batch re-fingerprint profiles' });
  }

  const validation = batchReFingerprintSchema.safeParse(req.body);
  if (!validation.success) return res.status(400).json({ error: validation.error.issues });

  try {
    const result = await TikTokProfileService.batchReFingerprint(
      validation.data.profileIds,
      actor.userId,
      validation.data.os,
    );
    return res.json(result);
  } catch (error: unknown) {
    const failure = routeError(error);
    return res.status(failure.status).json(failure.body);
  }
});

profileRouter.post('/:id/freeze', async (req: AuthenticatedRequest, res) => {
  const actor = actorFromRequest(req);
  if (!actor) return res.status(401).json({ error: 'UNAUTHORIZED' });
  if (actor.role !== UserRole.ADMIN && actor.role !== UserRole.MANAGER) {
    return res.status(403).json({ error: 'FORBIDDEN', message: 'Only Admin and Manager can freeze profiles' });
  }
  const profileId = parseProfileId(req);
  if (!profileId) return res.status(400).json({ error: 'PROFILE_ID_REQUIRED' });

  try {
    const result = await TikTokProfileService.freezeProfile(profileId, actor.userId);
    return res.json(result);
  } catch (error: unknown) {
    const failure = routeError(error);
    return res.status(failure.status).json(failure.body);
  }
});

profileRouter.post('/:id/unfreeze', async (req: AuthenticatedRequest, res) => {
  const actor = actorFromRequest(req);
  if (!actor) return res.status(401).json({ error: 'UNAUTHORIZED' });
  if (actor.role !== UserRole.ADMIN && actor.role !== UserRole.MANAGER) {
    return res.status(403).json({ error: 'FORBIDDEN', message: 'Only Admin and Manager can unfreeze profiles' });
  }
  const profileId = parseProfileId(req);
  if (!profileId) return res.status(400).json({ error: 'PROFILE_ID_REQUIRED' });

  try {
    const result = await TikTokProfileService.unfreezeProfile(profileId, actor.userId);
    return res.json(result);
  } catch (error: unknown) {
    const failure = routeError(error);
    return res.status(failure.status).json(failure.body);
  }
});

profileRouter.post('/batch-freeze', async (req: AuthenticatedRequest, res) => {
  const actor = actorFromRequest(req);
  if (!actor) return res.status(401).json({ error: 'UNAUTHORIZED' });
  if (actor.role !== UserRole.ADMIN && actor.role !== UserRole.MANAGER) {
    return res.status(403).json({ error: 'FORBIDDEN', message: 'Only Admin and Manager can batch freeze profiles' });
  }

  const validation = batchFreezeSchema.safeParse(req.body);
  if (!validation.success) return res.status(400).json({ error: validation.error.issues });

  try {
    const result = await TikTokProfileService.batchFreezeProfiles(
      validation.data.profileIds,
      validation.data.freeze,
      actor.userId,
    );
    return res.json(result);
  } catch (error: unknown) {
    const failure = routeError(error);
    return res.status(failure.status).json(failure.body);
  }
});

profileRouter.post('/batch-assign-proxy', async (req: AuthenticatedRequest, res) => {
  const actor = actorFromRequest(req);
  if (!actor) return res.status(401).json({ error: 'UNAUTHORIZED' });
  if (actor.role !== UserRole.ADMIN && actor.role !== UserRole.MANAGER) {
    return res.status(403).json({ error: 'FORBIDDEN', message: 'Only Admin and Manager can batch assign proxies' });
  }

  const validation = batchAssignProxySchema.safeParse(req.body);
  if (!validation.success) return res.status(400).json({ error: validation.error.issues });

  const { profileIds, proxyId, autoAssignFromPool } = validation.data;
  const uniqueIds = [...new Set(profileIds)];

  try {
    if (autoAssignFromPool) {
      const activeProxies = await prisma.proxy.findMany({
        where: { status: 'ACTIVE' },
        select: { id: true },
      });
      if (activeProxies.length === 0) {
        return res.status(400).json({
          error: 'NO_ACTIVE_PROXIES',
          message: 'Không có Proxy nào đang ở trạng thái ACTIVE trong hệ thống',
        });
      }

      await prisma.$transaction(async (tx) => {
        for (let i = 0; i < uniqueIds.length; i++) {
          const pid = uniqueIds[i];
          const assignedProxy = activeProxies[i % activeProxies.length];
          await tx.profile.update({
            where: { id: pid },
            data: { proxyId: assignedProxy.id },
          });
        }
        await tx.auditLog.create({
          data: {
            action: 'BATCH_ASSIGN_PROXY_POOL',
            entity: 'PROFILE',
            entityId: uniqueIds[0] || 'batch',
            userId: actor.userId,
            details: { profileCount: uniqueIds.length, autoPool: true },
          },
        });
      });

      return res.json({
        success: true,
        updatedCount: uniqueIds.length,
        message: `Đã phân bổ tự động proxy từ pool cho ${uniqueIds.length} profile`,
      });
    }

    if (proxyId) {
      const exists = await prisma.proxy.findUnique({ where: { id: proxyId } });
      if (!exists) {
        return res.status(404).json({ error: 'PROXY_NOT_FOUND', message: 'Proxy không tồn tại' });
      }
    }

    const updated = await prisma.profile.updateMany({
      where: { id: { in: uniqueIds } },
      data: { proxyId: proxyId ?? null },
    });

    await prisma.auditLog.create({
      data: {
        action: proxyId ? 'BATCH_ASSIGN_PROXY' : 'BATCH_UNASSIGN_PROXY',
        entity: 'PROFILE',
        entityId: proxyId || 'unassigned',
        userId: actor.userId,
        details: { profileIds: uniqueIds, proxyId },
      },
    });

    return res.json({
      success: true,
      updatedCount: updated.count,
      message: proxyId
        ? `Đã gán proxy thành công cho ${updated.count} profile`
        : `Đã gỡ proxy thành công khỏi ${updated.count} profile`,
    });
  } catch (error: unknown) {
    const failure = routeError(error);
    return res.status(failure.status).json(failure.body);
  }
});

profileRouter.post('/batch-assign-group', async (req: AuthenticatedRequest, res) => {
  const actor = actorFromRequest(req);
  if (!actor) return res.status(401).json({ error: 'UNAUTHORIZED' });
  if (actor.role !== UserRole.ADMIN && actor.role !== UserRole.MANAGER) {
    return res.status(403).json({ error: 'FORBIDDEN', message: 'Only Admin and Manager can batch assign groups' });
  }

  const validation = batchAssignGroupSchema.safeParse(req.body);
  if (!validation.success) return res.status(400).json({ error: validation.error.issues });

  const { profileIds, groupId } = validation.data;
  const uniqueIds = [...new Set(profileIds)];

  try {
    if (groupId) {
      const groupExists = await prisma.profileGroup.findUnique({ where: { id: groupId } });
      if (!groupExists) {
        return res.status(404).json({ error: 'GROUP_NOT_FOUND', message: 'Nhóm profile không tồn tại' });
      }
    }

    const updated = await prisma.profile.updateMany({
      where: { id: { in: uniqueIds } },
      data: { groupId: groupId ?? null },
    });

    await prisma.auditLog.create({
      data: {
        action: groupId ? 'BATCH_ASSIGN_GROUP' : 'BATCH_UNASSIGN_GROUP',
        entity: 'PROFILE',
        entityId: groupId || 'unassigned',
        userId: actor.userId,
        details: { profileIds: uniqueIds, groupId },
      },
    });

    return res.json({
      success: true,
      updatedCount: updated.count,
      message: groupId
        ? `Đã chuyển ${updated.count} profile vào nhóm thành công`
        : `Đã gỡ ${updated.count} profile khỏi nhóm`,
    });
  } catch (error: unknown) {
    const failure = routeError(error);
    return res.status(failure.status).json(failure.body);
  }
});

profileRouter.post('/batch-update-tags', async (req: AuthenticatedRequest, res) => {
  const actor = actorFromRequest(req);
  if (!actor) return res.status(401).json({ error: 'UNAUTHORIZED' });

  const validation = batchUpdateTagsSchema.safeParse(req.body);
  if (!validation.success) return res.status(400).json({ error: validation.error.issues });

  const { profileIds, tags, mode } = validation.data;
  const uniqueIds = [...new Set(profileIds)];

  try {
    const profiles = await prisma.profile.findMany({
      where: { id: { in: uniqueIds } },
      select: { id: true, tags: true },
    });

    await prisma.$transaction(async (tx) => {
      for (const p of profiles) {
        let newTags: string[] = [];
        const existingTags = Array.isArray(p.tags) ? (p.tags as string[]) : [];
        if (mode === 'SET') {
          newTags = [...new Set(tags)];
        } else if (mode === 'ADD') {
          newTags = [...new Set([...existingTags, ...tags])];
        } else if (mode === 'REMOVE') {
          newTags = existingTags.filter((t) => !tags.includes(t));
        }

        await tx.profile.update({
          where: { id: p.id },
          data: { tags: newTags },
        });
      }

      await tx.auditLog.create({
        data: {
          action: 'BATCH_UPDATE_TAGS',
          entity: 'PROFILE',
          entityId: uniqueIds[0] || 'batch',
          userId: actor.userId,
          details: { profileCount: uniqueIds.length, tags, mode },
        },
      });
    });

    return res.json({
      success: true,
      updatedCount: profiles.length,
      message: `Đã cập nhật tags thành công cho ${profiles.length} profile`,
    });
  } catch (error: unknown) {
    const failure = routeError(error);
    return res.status(failure.status).json(failure.body);
  }
});

profileRouter.post('/:id/sync-tiktok', async (req: AuthenticatedRequest, res) => {
  const actor = actorFromRequest(req);
  if (!actor) return res.status(401).json({ error: 'UNAUTHORIZED' });
  const profileId = parseProfileId(req);
  if (!profileId) return res.status(400).json({ error: 'PROFILE_ID_REQUIRED' });
  if (!await canAccessProfile(actor, profileId, 'edit')) {
    return res.status(403).json({ error: 'FORBIDDEN' });
  }

  try {
    const profile = await prisma.profile.update({
      where: { id: profileId },
      data: {
        lastCheckedAt: new Date(),
      },
      select: publicProfileSelect,
    });

    return res.json({
      success: true,
      message: 'Đã ghi nhận yêu cầu đồng bộ. CDP Passive Sniffer sẽ cập nhật số liệu khi profile được mở trên Desktop.',
      profile: serializePublicProfile(profile),
    });
  } catch (error: unknown) {
    const failure = routeError(error);
    return res.status(failure.status).json(failure.body);
  }
});


// Compatibility alias for the existing desktop edit modal. It follows the
// same validation, permission and locking rules as PUT /profiles/:id.
profileRouter.put('/:id/tiktok-info', async (req: AuthenticatedRequest, res) => {
  const actor = actorFromRequest(req);
  if (!actor) return res.status(401).json({ error: 'UNAUTHORIZED' });
  const profileId = parseProfileId(req);
  if (!profileId) return res.status(400).json({ error: 'PROFILE_ID_REQUIRED' });
  const validation = updateProfileSchema.safeParse(req.body);
  if (!validation.success) return res.status(400).json({ error: validation.error.issues });

  try {
    if (!await canAccessProfile(actor, profileId, 'edit')) {
      return res.status(403).json({ error: 'FORBIDDEN' });
    }
    const profile = await updateProfileRecord(profileId, actor.userId, validation.data);
    return res.json({ success: true, profile });
  } catch (error: unknown) {
    const failure = routeError(error);
    return res.status(failure.status).json(failure.body);
  }
});

// ─── PROFILE PERMISSIONS (FINE-GRAINED RBAC & ASSIGNMENT) ─────

const assignPermissionSchema = z.object({
  userId: z.string().min(1, 'userId is required'),
  canLaunch: z.boolean().default(true),
  canEdit: z.boolean().default(false),
  canDelete: z.boolean().default(false),
});

const batchAssignSchema = z.object({
  profileIds: z.array(z.string().min(1)).min(1, 'At least 1 profileId is required'),
  userId: z.string().min(1, 'userId is required'),
  canLaunch: z.boolean().default(true),
  canEdit: z.boolean().default(false),
  canDelete: z.boolean().default(false),
});

profileRouter.get('/:id/permissions', async (req: AuthenticatedRequest, res) => {
  const actor = actorFromRequest(req);
  if (!actor) return res.status(401).json({ error: 'UNAUTHORIZED' });
  const profileId = parseProfileId(req);
  if (!profileId) return res.status(400).json({ error: 'PROFILE_ID_REQUIRED' });

  try {
    if (actor.role !== UserRole.ADMIN && actor.role !== UserRole.MANAGER) {
      if (!await canAccessProfile(actor, profileId, 'view')) {
        return res.status(403).json({ error: 'FORBIDDEN' });
      }
    }

    const permissions = await prisma.profilePermission.findMany({
      where: { profileId },
      include: {
        user: { select: { id: true, username: true, email: true, role: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    return res.json({ permissions });
  } catch (error: unknown) {
    const failure = routeError(error);
    return res.status(failure.status).json(failure.body);
  }
});

profileRouter.post('/:id/permissions', async (req: AuthenticatedRequest, res) => {
  const actor = actorFromRequest(req);
  if (!actor) return res.status(401).json({ error: 'UNAUTHORIZED' });
  if (actor.role !== UserRole.ADMIN && actor.role !== UserRole.MANAGER) {
    return res.status(403).json({ error: 'FORBIDDEN', message: 'Only Admin and Manager can assign profile permissions' });
  }

  const profileId = parseProfileId(req);
  if (!profileId) return res.status(400).json({ error: 'PROFILE_ID_REQUIRED' });

  const validation = assignPermissionSchema.safeParse(req.body);
  if (!validation.success) return res.status(400).json({ error: validation.error.issues });

  try {
    const permission = await prisma.profilePermission.upsert({
      where: {
        userId_profileId: {
          userId: validation.data.userId,
          profileId,
        },
      },
      update: {
        canLaunch: validation.data.canLaunch,
        canEdit: validation.data.canEdit,
        canDelete: validation.data.canDelete,
      },
      create: {
        userId: validation.data.userId,
        profileId,
        canLaunch: validation.data.canLaunch,
        canEdit: validation.data.canEdit,
        canDelete: validation.data.canDelete,
      },
      include: {
        user: { select: { id: true, username: true, email: true, role: true } },
      },
    });

    await prisma.auditLog.create({
      data: {
        action: 'ASSIGN_PROFILE_PERMISSION',
        entity: 'PROFILE',
        entityId: profileId,
        userId: actor.userId,
        details: { targetUserId: validation.data.userId, permissions: validation.data },
      },
    });

    return res.json({ success: true, permission });
  } catch (error: unknown) {
    const failure = routeError(error);
    return res.status(failure.status).json(failure.body);
  }
});

profileRouter.delete('/:id/permissions/:userId', async (req: AuthenticatedRequest, res) => {
  const actor = actorFromRequest(req);
  if (!actor) return res.status(401).json({ error: 'UNAUTHORIZED' });
  if (actor.role !== UserRole.ADMIN && actor.role !== UserRole.MANAGER) {
    return res.status(403).json({ error: 'FORBIDDEN', message: 'Only Admin and Manager can revoke profile permissions' });
  }

  const profileId = parseProfileId(req);
  if (!profileId) return res.status(400).json({ error: 'PROFILE_ID_REQUIRED' });
  const targetUserId = typeof req.params.userId === 'string' ? req.params.userId : null;
  if (!targetUserId) return res.status(400).json({ error: 'USER_ID_REQUIRED' });

  try {
    await prisma.profilePermission.deleteMany({
      where: {
        profileId,
        userId: targetUserId,
      },
    });

    await prisma.auditLog.create({
      data: {
        action: 'REVOKE_PROFILE_PERMISSION',
        entity: 'PROFILE',
        entityId: profileId,
        userId: actor.userId,
        details: { targetUserId },
      },
    });

    return res.json({ success: true, message: 'Profile permission revoked' });
  } catch (error: unknown) {
    const failure = routeError(error);
    return res.status(failure.status).json(failure.body);
  }
});

profileRouter.post('/batch-assign', async (req: AuthenticatedRequest, res) => {
  const actor = actorFromRequest(req);
  if (!actor) return res.status(401).json({ error: 'UNAUTHORIZED' });
  if (actor.role !== UserRole.ADMIN && actor.role !== UserRole.MANAGER) {
    return res.status(403).json({ error: 'FORBIDDEN', message: 'Only Admin and Manager can batch assign profiles' });
  }

  const validation = batchAssignSchema.safeParse(req.body);
  if (!validation.success) return res.status(400).json({ error: validation.error.issues });

  try {
    const { profileIds, userId, canLaunch, canEdit, canDelete } = validation.data;

    await prisma.$transaction(
      profileIds.map((pId: string) =>
        prisma.profilePermission.upsert({
          where: {
            userId_profileId: { userId, profileId: pId },
          },
          update: { canLaunch, canEdit, canDelete },
          create: { userId, profileId: pId, canLaunch, canEdit, canDelete },
        }),
      ),
    );

    await prisma.auditLog.create({
      data: {
        action: 'BATCH_ASSIGN_PROFILE_PERMISSIONS',
        entity: 'PROFILE',
        entityId: profileIds[0],
        userId: actor.userId,
        details: { targetUserId: userId, totalAssigned: profileIds.length, profileIds },
      },
    });

    return res.json({ success: true, totalAssigned: profileIds.length });
  } catch (error: unknown) {
    const failure = routeError(error);
    return res.status(failure.status).json(failure.body);
  }
});

const updateTikTokStatsSchema = z.object({
  avatarUrl: z.string().max(1000).optional().nullable(),
  tiktokUsername: z.string().max(100).optional().nullable(),
  tiktokNickname: z.string().max(100).optional().nullable(),
  accountType: z.string().max(100).optional().nullable(),
  country: z.string().max(20).optional().nullable(),
  email: z.string().max(200).optional().nullable(),
  notes: z.string().max(10000).optional().nullable(),
  uploadFolderPath: z.string().max(1000).optional().nullable(),
  projectName: z.string().max(200).optional().nullable(),
  twoFactorSecret: z.string().max(200).optional().nullable(),
  accountPassword: z.string().max(200).optional().nullable(),
  recoveryEmail: z.string().max(200).optional().nullable(),
  followerCount: z.number().int().nonnegative().optional(),
  likeCount: z.number().int().nonnegative().optional(),
  totalViewCount: z.number().int().nonnegative().optional(),
  thirtyDaysViewCount: z.number().int().nonnegative().optional(),
  videoCount: z.number().int().nonnegative().optional(),
  earnedAmount: z.number().nonnegative().optional(),
  balanceAmount: z.number().nonnegative().optional(),
  commissionAmount: z.number().nonnegative().optional(),
  rpm: z.number().nonnegative().optional(),
  paypalEmail: z.string().max(200).optional().nullable(),
  vatStatus: z.string().max(100).optional().nullable(),
  kycStatus: z.enum(['CHUA_KYC', 'DANG_DUYET', 'DA_KYC', 'KYC_FAILED']).optional(),
  tiktokStatus: z.enum(['CHUA_CHECK', 'LIVE', 'DIE', 'CHECKPOINT', 'DANG_NUOI', 'READY_UPLOAD', 'LOGGED_OUT', 'APPEALING']).optional(),
  loggedStatus: z.enum(['LOGGED_IN', 'LOGGED_OUT', 'UNKNOWN']).optional(),
  lastCheckedAt: z.union([z.string().datetime(), z.date()]).optional().nullable(),
  violationCount: z.number().int().nonnegative().optional(),
  reApplyDate: z.string().max(100).optional().nullable(),
  privacyStatus: z.string().max(50).optional().nullable(),
  shopLinked: z.boolean().optional(),
  cookieStatus: z.enum(['LIVE', 'EXPIRED', 'UNSET']).optional(),
});

profileRouter.put('/:id/tiktok-stats', async (req: AuthenticatedRequest, res) => {
  const actor = actorFromRequest(req);
  if (!actor) return res.status(401).json({ error: 'UNAUTHORIZED' });
  const profileId = parseProfileId(req);
  if (!profileId) return res.status(400).json({ error: 'PROFILE_ID_REQUIRED' });

  const allowed = await canAccessProfile(actor, profileId, 'edit');
  if (!allowed) return res.status(403).json({ error: 'FORBIDDEN' });

  const validation = updateTikTokStatsSchema.safeParse(req.body);
  if (!validation.success) return res.status(400).json({ error: validation.error.issues });

  try {
    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.profile.findUnique({
        where: { id: profileId },
        select: { id: true, followerCount: true, totalViewCount: true, earnedAmount: true, balanceAmount: true, rpm: true },
      });
      if (!existing) throw new ProfileActionError('PROFILE_NOT_FOUND', 'Profile not found', 404);

      const parsedLastChecked = validation.data.lastCheckedAt
        ? new Date(validation.data.lastCheckedAt)
        : undefined;

      const encryptedCredentials = encryptTikTokCredentials({
        twoFactorSecret: validation.data.twoFactorSecret,
        accountPassword: validation.data.accountPassword,
        recoveryEmail: validation.data.recoveryEmail,
      });

      const profile: PublicProfile = await tx.profile.update({
        where: { id: profileId },
        data: {
          ...(typeof validation.data.avatarUrl !== 'undefined' ? { avatarUrl: validation.data.avatarUrl } : {}),
          ...(typeof validation.data.tiktokUsername !== 'undefined' ? { tiktokUsername: validation.data.tiktokUsername } : {}),
          ...(typeof validation.data.tiktokNickname !== 'undefined' ? { tiktokNickname: validation.data.tiktokNickname } : {}),
          ...(typeof validation.data.accountType !== 'undefined' ? { accountType: validation.data.accountType } : {}),
          ...(typeof validation.data.country !== 'undefined' ? { country: validation.data.country } : {}),
          ...(typeof validation.data.email !== 'undefined' ? { email: validation.data.email } : {}),
          ...(typeof encryptedCredentials.twoFactorSecret !== 'undefined' ? { twoFactorSecret: encryptedCredentials.twoFactorSecret } : {}),
          ...(typeof encryptedCredentials.accountPassword !== 'undefined' ? { accountPassword: encryptedCredentials.accountPassword } : {}),
          ...(typeof encryptedCredentials.recoveryEmail !== 'undefined' ? { recoveryEmail: encryptedCredentials.recoveryEmail } : {}),
          ...(typeof validation.data.followerCount !== 'undefined' ? { followerCount: validation.data.followerCount } : {}),
          ...(typeof validation.data.likeCount !== 'undefined' ? { likeCount: validation.data.likeCount } : {}),
          ...(typeof validation.data.totalViewCount !== 'undefined' ? { totalViewCount: validation.data.totalViewCount } : {}),
          ...(typeof validation.data.thirtyDaysViewCount !== 'undefined' ? { thirtyDaysViewCount: validation.data.thirtyDaysViewCount } : {}),
          ...(typeof validation.data.videoCount !== 'undefined' ? { videoCount: validation.data.videoCount } : {}),
          ...(typeof validation.data.earnedAmount !== 'undefined' ? { earnedAmount: validation.data.earnedAmount } : {}),
          ...(typeof validation.data.balanceAmount !== 'undefined' ? { balanceAmount: validation.data.balanceAmount } : {}),
          ...(typeof validation.data.commissionAmount !== 'undefined' ? { commissionAmount: validation.data.commissionAmount } : {}),
          ...(typeof validation.data.rpm !== 'undefined' ? { rpm: validation.data.rpm } : {}),
          ...(typeof validation.data.paypalEmail !== 'undefined' ? { paypalEmail: validation.data.paypalEmail } : {}),
          ...(typeof validation.data.vatStatus !== 'undefined' ? { vatStatus: validation.data.vatStatus } : {}),
          ...(typeof validation.data.kycStatus !== 'undefined' ? { kycStatus: validation.data.kycStatus } : {}),
          ...(typeof validation.data.tiktokStatus !== 'undefined' ? { tiktokStatus: validation.data.tiktokStatus } : {}),
          ...(typeof validation.data.loggedStatus !== 'undefined' ? { loggedStatus: validation.data.loggedStatus } : {}),
          ...(parsedLastChecked ? { lastCheckedAt: parsedLastChecked } : {}),
          ...(typeof validation.data.violationCount !== 'undefined' ? { violationCount: validation.data.violationCount } : {}),
          ...(typeof validation.data.reApplyDate !== 'undefined' ? { reApplyDate: validation.data.reApplyDate } : {}),
          ...(typeof validation.data.privacyStatus === 'string' ? { privacyStatus: validation.data.privacyStatus } : {}),
          ...(typeof validation.data.shopLinked !== 'undefined' ? { shopLinked: validation.data.shopLinked } : {}),
          ...(typeof validation.data.cookieStatus === 'string' ? { cookieStatus: validation.data.cookieStatus } : {}),
          ...(typeof validation.data.notes === 'string' ? { notes: validation.data.notes } : {}),
          ...(typeof validation.data.uploadFolderPath === 'string' ? { uploadFolderPath: validation.data.uploadFolderPath } : {}),
          ...(typeof validation.data.projectName !== 'undefined' ? { projectName: validation.data.projectName } : {}),
        },
        select: publicProfileSelect,
      });

      // Record snapshot if metrics are updated
      if (
        typeof validation.data.followerCount !== 'undefined' ||
        typeof validation.data.earnedAmount !== 'undefined' ||
        typeof validation.data.balanceAmount !== 'undefined' ||
        typeof validation.data.totalViewCount !== 'undefined' ||
        typeof validation.data.rpm !== 'undefined'
      ) {
        await tx.profileMetricSnapshot.create({
          data: {
            profileId,
            followerCount: validation.data.followerCount ?? existing.followerCount,
            totalViewCount: validation.data.totalViewCount ?? existing.totalViewCount,
            earnedAmount: validation.data.earnedAmount ?? existing.earnedAmount,
            balanceAmount: validation.data.balanceAmount ?? existing.balanceAmount,
            rpm: validation.data.rpm ?? existing.rpm,
          },
        });
      }

      await tx.auditLog.create({
        data: {
          action: 'UPDATE_TIKTOK_STATS',
          entity: 'PROFILE',
          entityId: profileId,
          userId: actor.userId,
          details: { updatedFields: Object.keys(validation.data) },
        },
      });

      return profile;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    return res.json({ success: true, profile: serializePublicProfile(updated) });
  } catch (error: unknown) {
    const failure = routeError(error);
    return res.status(failure.status).json(failure.body);
  }
});



