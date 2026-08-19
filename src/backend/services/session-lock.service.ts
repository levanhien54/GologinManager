import { randomUUID } from 'node:crypto';
import { Prisma, ProfileStatus, ProxyStatus, UserRole, type PrismaClient, type SessionLock } from '@prisma/client';
import { prisma } from '../database/prisma';
import { ProxyPoolService } from './proxy-pool.service';

const DEFAULT_TTL_SECONDS = 120;
const CLEANUP_TRANSACTION_ATTEMPTS = 3;
const FORCE_UNLOCK_TRANSACTION_ATTEMPTS = 3;
const ABORT_TRANSACTION_ATTEMPTS = 3;

export interface SessionActor {
  userId: string;
  role: UserRole;
}

export interface AcquireSessionInput extends SessionActor {
  profileId: string;
  clientId: string;
  clientIp?: string;
  sourceIp?: string;
}

export interface AcquiredSession {
  sessionId: string;
  profile: Prisma.ProfileGetPayload<{ include: { proxy: true } }>;
  expiresAt: Date;
}

export type SessionLockErrorCode =
  | 'PROFILE_NOT_FOUND'
  | 'PROFILE_LOCKED'
  | 'PROFILE_FORBIDDEN'
  | 'PROFILE_UNAVAILABLE'
  | 'SESSION_EXPIRED'
  | 'SESSION_NOT_OWNER'
  | 'QUOTA_EXCEEDED'
  | 'PROFILE_FROZEN'
  | 'OUTSIDE_WORKING_HOURS'
  | 'UNREGISTERED_DEVICE'
  | 'IP_NOT_ALLOWED'
  | 'PERMISSION_EXPIRED'
  | 'CONCURRENT_LAUNCH_QUOTA_EXCEEDED';

export class SessionLockError extends Error {
  constructor(
    public readonly code: SessionLockErrorCode,
    message: string,
    public readonly statusCode: 403 | 404 | 409 | 429,
    public readonly lock?: unknown,
  ) {
    super(message);
    this.name = 'SessionLockError';
  }
}

function parseTimeToMinutes(timeStr: string): number {
  const [h, m] = timeStr.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function isWithinAllowedWindow(currentMinutes: number, startMinutes: number, endMinutes: number): boolean {
  if (startMinutes === endMinutes) return true;
  if (startMinutes < endMinutes) {
    return currentMinutes >= startMinutes && currentMinutes <= endMinutes;
  }
  return currentMinutes >= startMinutes || currentMinutes <= endMinutes;
}

function ttlMs(): number {
  const configured = Number(process.env.SESSION_LOCK_TTL_SECONDS ?? DEFAULT_TTL_SECONDS);
  if (!Number.isFinite(configured) || configured < 30 || configured > 3600) return DEFAULT_TTL_SECONDS * 1000;
  return Math.floor(configured * 1000);
}

export function nextSessionExpiry(now = new Date()): Date {
  return new Date(now.getTime() + ttlMs());
}

export function isPrivilegedRole(role: UserRole): boolean {
  return role === UserRole.ADMIN || role === UserRole.MANAGER;
}

export async function assertCanLaunch(
  db: Prisma.TransactionClient | PrismaClient,
  actor: SessionActor,
  profileId: string,
  clientContext?: { clientId?: string; clientIp?: string; sourceIp?: string },
): Promise<void> {
  if (actor.role === UserRole.VIEWER) {
    throw new SessionLockError('PROFILE_FORBIDDEN', 'Viewers cannot launch browser sessions', 403);
  }
  if (isPrivilegedRole(actor.role)) return;

  // 1. Fetch User Record with Security Policy (if exists in db)
  const user = db.user ? await db.user.findUnique({
    where: { id: actor.userId },
    select: {
      isActive: true,
      maxConcurrentProfiles: true,
      allowedHoursStart: true,
      allowedHoursEnd: true,
      allowedDays: true,
      hardwareId: true,
      ipWhitelist: true,
    },
  }) : null;

  if (user && !user.isActive) {
    throw new SessionLockError('PROFILE_FORBIDDEN', 'Tài khoản người dùng đã bị vô hiệu hóa.', 403);
  }

  const now = new Date();

  if (user) {
    // 2. Check Allowed Working Days (0 = Sun, 1 = Mon ... 6 = Sat)
    const currentDay = now.getDay();
    if (user.allowedDays && user.allowedDays.length > 0 && !user.allowedDays.includes(currentDay)) {
      throw new SessionLockError(
        'OUTSIDE_WORKING_HOURS',
        'Hôm nay không nằm trong lịch làm việc được phép mở Profile của bạn.',
        403,
      );
    }

    // 3. Check Allowed Working Hours
    if (user.allowedHoursStart && user.allowedHoursEnd) {
      const currentMinutes = now.getHours() * 60 + now.getMinutes();
      const startMinutes = parseTimeToMinutes(user.allowedHoursStart);
      const endMinutes = parseTimeToMinutes(user.allowedHoursEnd);
      if (!isWithinAllowedWindow(currentMinutes, startMinutes, endMinutes)) {
        throw new SessionLockError(
          'OUTSIDE_WORKING_HOURS',
          `Chỉ được phép mở Profile trong khung giờ làm việc ${user.allowedHoursStart} - ${user.allowedHoursEnd}.`,
          403,
        );
      }
    }

    // 4. Check Hardware ID (Machine Binding)
    if (user.hardwareId && clientContext?.clientId) {
      if (clientContext.clientId !== user.hardwareId) {
        throw new SessionLockError(
          'UNREGISTERED_DEVICE',
          'Thiết bị máy tính này chưa được đăng ký trong hệ thống để mở Profile.',
          403,
        );
      }
    }

    // 5. Check IP Whitelist
    const effectiveIp = clientContext?.clientIp || clientContext?.sourceIp;
    if (user.ipWhitelist && user.ipWhitelist.length > 0 && effectiveIp) {
      const isWhitelisted = user.ipWhitelist.some((ip) => ip === effectiveIp);
      if (!isWhitelisted) {
        throw new SessionLockError(
          'IP_NOT_ALLOWED',
          `Địa chỉ IP (${effectiveIp}) không nằm trong danh sách IP văn phòng được phép.`,
          403,
        );
      }
    }
  }

  // 6. Check Specific Profile Permission & Temporary Access Expiry (TTL)
  const permission = await db.profilePermission.findUnique({
    where: { userId_profileId: { userId: actor.userId, profileId } },
    select: { canLaunch: true, expiresAt: true },
  });
  if (!permission?.canLaunch) {
    throw new SessionLockError('PROFILE_FORBIDDEN', 'You do not have permission to launch this profile', 403);
  }
  if (permission.expiresAt && permission.expiresAt.getTime() <= now.getTime()) {
    throw new SessionLockError('PERMISSION_EXPIRED', 'Quyền truy cập tạm thời vào Profile này đã hết hạn.', 403);
  }
}

/**
 * Acquire a profile lock atomically. Expired rows are removed in the same
 * serializable transaction; an active unique row can therefore never be
 * silently overwritten by a concurrent client.
 */
export async function acquireSession(input: AcquireSessionInput): Promise<AcquiredSession> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await prisma.$transaction(async (tx) => {
        const profile = await tx.profile.findUnique({
          where: { id: input.profileId },
          include: { proxy: true },
        });
        if (!profile) {
          throw new SessionLockError('PROFILE_NOT_FOUND', 'Profile not found', 404);
        }
        if (profile.status === ProfileStatus.INACTIVE || profile.status === ProfileStatus.ERROR) {
          throw new SessionLockError(
            'PROFILE_UNAVAILABLE',
            `Profile cannot be launched while its status is ${profile.status}`,
            409,
          );
        }
        if (profile.status === ProfileStatus.LOCKED && !isPrivilegedRole(input.role)) {
          throw new SessionLockError(
            'PROFILE_FROZEN',
            'Profile này đã bị Admin đóng băng, bạn không có quyền mở.',
            403,
          );
        }

        await assertCanLaunch(tx, input, input.profileId, {
          clientId: input.clientId,
          clientIp: input.clientIp,
          sourceIp: input.sourceIp,
        });

        // Check Operator Dynamic Concurrent Quota
        if (input.role === UserRole.OPERATOR) {
          const userRec = tx.user ? await tx.user.findUnique({
            where: { id: input.userId },
            select: { maxConcurrentProfiles: true },
          }) : null;
          const maxQuota = userRec?.maxConcurrentProfiles ?? 10;
          const activeUserSessionsCount = await tx.sessionLock.count({
            where: { userId: input.userId, expiresAt: { gt: new Date() } },
          });
          if (activeUserSessionsCount >= maxQuota) {
            throw new SessionLockError(
              'CONCURRENT_LAUNCH_QUOTA_EXCEEDED',
              `Tài khoản của bạn đã đạt giới hạn tối đa ${maxQuota} profile mở cùng lúc. Vui lòng đóng bớt profile cũ để tiếp tục.`,
              429,
            );
          }
        }

        const now = new Date();
        await tx.sessionLock.deleteMany({
          where: { profileId: input.profileId, expiresAt: { lte: now } },
        });

        const sessionId = `ses_${randomUUID()}`;
        const expiresAt = nextSessionExpiry(now);
        await tx.sessionLock.create({
          data: {
            profileId: input.profileId,
            userId: input.userId,
            clientId: input.clientId,
            ipAddress: input.clientIp,
            sessionId,
            lockedAt: now,
            heartbeatAt: now,
            expiresAt,
          },
        });

        let effectiveProfile = profile;
        if (profile.proxy && profile.proxy.status === ProxyStatus.DEAD) {
          const failover = await ProxyPoolService.failoverProxyIfDead(profile.id, profile.proxy, tx);
          if (failover.failoverOccurred && failover.newProxyId) {
            const reloaded = await tx.profile.findUnique({
              where: { id: input.profileId },
              include: { proxy: true },
            });
            if (reloaded) {
              effectiveProfile = reloaded;
              await tx.auditLog.create({
                data: {
                  action: 'PROXY_AUTO_FAILOVER',
                  entity: 'PROFILE',
                  entityId: input.profileId,
                  userId: input.userId,
                  ipAddress: input.clientIp,
                  details: {
                    previousProxyId: profile.proxy.id,
                    newProxyId: failover.newProxyId,
                    reason: 'DEAD_PROXY_AUTO_REPLACED',
                  },
                },
              });
            }
          }
        }

        await tx.profile.update({
          where: { id: input.profileId },
          data: {
            status: ProfileStatus.LOCKED,
            lastUsedAt: now,
            lastSessionId: sessionId,
            lastSessionUserId: input.userId,
            lastSessionClientId: input.clientId,
          },
        });
        await tx.auditLog.create({
          data: {
            action: 'START_SESSION',
            entity: 'PROFILE',
            entityId: input.profileId,
            userId: input.userId,
            ipAddress: input.clientIp,
            details: { clientId: input.clientId, sessionId },
          },
        });

        return { sessionId, profile: effectiveProfile, expiresAt };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error: unknown) {
      // PostgreSQL serialization failures are safe to retry once. Unique
      // violations indicate another active owner and are surfaced as 409.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034' && attempt === 0) {
        continue;
      }
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const lock = await prisma.sessionLock.findUnique({
          where: { profileId: input.profileId },
          include: { user: { select: { id: true, username: true, email: true } } },
        });
        throw new SessionLockError('PROFILE_LOCKED', 'Profile is already in use', 409, lock);
      }
      throw error;
    }
  }
  throw new Error('Unable to acquire profile session lock');
}

export async function heartbeatSession(
  profileId: string,
  actor: SessionActor,
  sessionId: string,
  clientId?: string,
): Promise<Date> {
  const now = new Date();
  const expiresAt = nextSessionExpiry(now);
  const updated = await prisma.sessionLock.updateMany({
    where: {
      profileId,
      sessionId,
      userId: actor.userId,
      ...(clientId ? { clientId } : {}),
      expiresAt: { gt: now },
    },
    data: { heartbeatAt: now, expiresAt },
  });
  if (updated.count !== 1) {
    const lock = await prisma.sessionLock.findUnique({ where: { profileId } });
    if (!lock) throw new SessionLockError('SESSION_EXPIRED', 'Session has expired', 404);
    throw new SessionLockError('SESSION_NOT_OWNER', 'Session is not owned by this client', 409, lock);
  }
  return expiresAt;
}

export async function assertSessionOwner(
  profileId: string,
  actor: SessionActor,
  sessionId: string,
  clientId?: string,
): Promise<SessionLock> {
  const lock = await prisma.sessionLock.findUnique({ where: { profileId } });
  if (!lock) throw new SessionLockError('SESSION_EXPIRED', 'Session has expired', 404);
  if (
    lock.sessionId !== sessionId ||
    lock.userId !== actor.userId ||
    (clientId !== undefined && lock.clientId !== clientId) ||
    lock.expiresAt <= new Date()
  ) {
    throw new SessionLockError('SESSION_NOT_OWNER', 'Session is not owned by this client', 409, lock);
  }
  return lock;
}

export async function abortOwnedSession(
  profileId: string,
  actor: SessionActor,
  sessionId: string,
  clientId: string,
  reason: 'client_abort' | 'launch_payload_rejected' = 'client_abort',
): Promise<void> {
  for (let attempt = 0; attempt < ABORT_TRANSACTION_ATTEMPTS; attempt += 1) {
    try {
      await prisma.$transaction(async (tx) => {
        const released = await tx.sessionLock.deleteMany({
          where: { profileId, sessionId, userId: actor.userId, clientId },
        });
        if (released.count !== 1) {
          const lock = await tx.sessionLock.findUnique({ where: { profileId } });
          if (!lock) throw new SessionLockError('SESSION_EXPIRED', 'Session has expired', 404);
          throw new SessionLockError('SESSION_NOT_OWNER', 'Session is not owned by this client', 409, lock);
        }

        await tx.profile.updateMany({
          where: { id: profileId, sessionLock: { is: null } },
          data: {
            status: ProfileStatus.ACTIVE,
            lastSessionId: null,
            lastSessionUserId: null,
            lastSessionClientId: null,
          },
        });
        await tx.auditLog.create({
          data: {
            action: 'ABORT_SESSION',
            entity: 'PROFILE',
            entityId: profileId,
            userId: actor.userId,
            details: { sessionId, clientId, reason },
          },
        });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      return;
    } catch (error: unknown) {
      if (isSerializationConflict(error) && attempt + 1 < ABORT_TRANSACTION_ATTEMPTS) {
        continue;
      }
      throw error;
    }
  }
}

export function forceUnlockAllowed(actor: SessionActor, sessionId: string): boolean {
  return sessionId === 'force_unlock' && isPrivilegedRole(actor.role);
}

interface StaleSessionCandidate {
  id: string;
  profileId: string;
  sessionId: string;
}

function isSerializationConflict(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034';
}

async function releaseStaleSession(
  lock: StaleSessionCandidate,
  now: Date,
): Promise<boolean> {
  for (let attempt = 0; attempt < CLEANUP_TRANSACTION_ATTEMPTS; attempt += 1) {
    try {
      return await prisma.$transaction(async (tx) => {
        const staleLock = await tx.sessionLock.findFirst({
          where: {
            id: lock.id,
            profileId: lock.profileId,
            expiresAt: { lte: now },
          },
          select: { id: true },
        });
        if (!staleLock) return false;

        const deleted = await tx.sessionLock.deleteMany({
          where: { id: staleLock.id, expiresAt: { lte: now } },
        });
        if (deleted.count !== 1) return false;

        // This predicate read is deliberately inside the serializable
        // transaction. A concurrent replacement lease either remains visible
        // here or forces a P2034 retry; it cannot be left with an ACTIVE profile.
        const replacementLock = await tx.sessionLock.findUnique({
          where: { profileId: lock.profileId },
          select: { id: true },
        });
        if (!replacementLock) {
          await tx.profile.updateMany({
            where: {
              id: lock.profileId,
              status: ProfileStatus.LOCKED,
              sessionLock: { is: null },
            },
            data: { status: ProfileStatus.ACTIVE },
          });
        }

        return true;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error: unknown) {
      if (isSerializationConflict(error) && attempt + 1 < CLEANUP_TRANSACTION_ATTEMPTS) {
        continue;
      }
      throw error;
    }
  }

  return false;
}

export interface CleanupResult {
  count: number;
  sessionIds: string[];
}

export async function reclaimExpiredAutomationClaims(now = new Date()): Promise<{ count: number }> {
  const reclaimed = await prisma.automationTask.updateMany({
    where: { status: 'RUNNING', claimExpiresAt: { lte: now } },
    data: {
      status: 'PENDING',
      claimedById: null,
      claimedClientId: null,
      claimedSessionId: null,
      claimHeartbeatAt: null,
      claimExpiresAt: null,
      dispatchReadyAt: now,
    },
  });
  return { count: reclaimed.count };
}

/** Releases leases left behind by crashed clients. Safe to run concurrently. */
export async function cleanupStaleSessions(now = new Date()): Promise<CleanupResult> {
  const staleLocks = await prisma.sessionLock.findMany({
    where: { expiresAt: { lte: now } },
    select: { id: true, profileId: true, sessionId: true },
  });
  const released: string[] = [];
  for (const lock of staleLocks) {
    if (await releaseStaleSession(lock, now)) released.push(lock.sessionId);
  }
  return { count: released.length, sessionIds: released };
}

export async function forceUnlockSession(profileId: string, actor: SessionActor): Promise<boolean> {
  if (!isPrivilegedRole(actor.role)) {
    throw new SessionLockError('PROFILE_FORBIDDEN', 'Only managers can force unlock sessions', 403);
  }
  for (let attempt = 0; attempt < FORCE_UNLOCK_TRANSACTION_ATTEMPTS; attempt += 1) {
    try {
      return await prisma.$transaction(async (tx) => {
        const deleted = await tx.sessionLock.deleteMany({ where: { profileId } });
        const updated = await tx.profile.updateMany({
          where: { id: profileId },
          data: {
            lastSessionId: null,
            lastSessionUserId: null,
            lastSessionClientId: null,
          },
        });
        if (deleted.count > 0) {
          await tx.profile.updateMany({
            where: {
              id: profileId,
              status: ProfileStatus.LOCKED,
              sessionLock: { is: null },
            },
            data: { status: ProfileStatus.ACTIVE },
          });
        }
        if (updated.count === 0) return false;
        await tx.auditLog.create({
          data: {
            action: 'FORCE_UNLOCK_SESSION',
            entity: 'PROFILE',
            entityId: profileId,
            userId: actor.userId,
            details: { role: actor.role, released: deleted.count > 0 },
          },
        });
        return deleted.count > 0;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error: unknown) {
      if (isSerializationConflict(error) && attempt + 1 < FORCE_UNLOCK_TRANSACTION_ATTEMPTS) {
        continue;
      }
      throw error;
    }
  }
  return false;
}

export { prisma as sessionLockPrisma };
