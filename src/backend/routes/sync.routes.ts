import { Router, type Response } from 'express';
import { Prisma, UserRole } from '@prisma/client';
import { z } from 'zod';
import {
  cloudProfileSchema,
  GologinCloudError,
  gologinCloudService,
} from '../services/gologin-cloud.service';
import {
  ManualProfileCookieSyncError,
  queueManualProfileCookieSync,
} from '../services/manual-profile-cookie-sync.service';
import { rbacGuard } from '../middleware/rbac.guard';
import type { AuthenticatedRequest } from '../middleware/auth.guard';
import {
  FingerprintGeneratorUtil,
  type GeneratedFingerprint,
} from '../utils/fingerprint-generator';
import { prisma } from '../database/prisma';

const managementRoles = [UserRole.ADMIN, UserRole.MANAGER];

type SafeJsonValue = string | number | boolean | null | SafeJsonObject | SafeJsonValue[];
interface SafeJsonObject {
  [key: string]: SafeJsonValue;
}

export { cloudProfileSchema };

export const syncProfileIdParamsSchema = z.object({
  id: z.string().trim().min(1).max(128),
}).strict();

function isSafeJsonValue(value: unknown): value is SafeJsonValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) return value.every((item) => isSafeJsonValue(item));
  if (typeof value !== 'object') return false;
  return Object.values(value).every((item) => isSafeJsonValue(item));
}

function fingerprintJson(fingerprint: GeneratedFingerprint['fingerprintRaw']): Prisma.InputJsonObject {
  const serialized = JSON.stringify(fingerprint);
  const parsed: unknown = JSON.parse(serialized);
  if (!isSafeJsonValue(parsed) || Array.isArray(parsed) || parsed === null || typeof parsed !== 'object') {
    throw new Error('Generated fingerprint is not JSON-compatible');
  }
  return parsed;
}

function fingerprintFields(generated: GeneratedFingerprint): {
  os: string;
  userAgent: string;
  screenResolution: string;
  language: string;
  timezone: string;
  webglVendor: string;
  webglRenderer: string;
  fingerprintRaw: Prisma.InputJsonObject;
} {
  return {
    os: generated.os,
    userAgent: generated.userAgent,
    screenResolution: generated.resolution,
    language: generated.language,
    timezone: generated.timezone,
    webglVendor: generated.webglVendor,
    webglRenderer: generated.webglRenderer,
    fingerprintRaw: fingerprintJson(generated.fingerprintRaw),
  };
}

function primaryLocale(value?: string | null): string | undefined {
  const candidate = value?.split(',')[0]?.trim();
  if (!candidate || !/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/.test(candidate)) return undefined;
  return candidate;
}

function validationError(res: Response, error: z.ZodError): Response {
  return res.status(400).json({ error: 'VALIDATION_ERROR', details: error.flatten() });
}

function cloudError(res: Response, operation: string, error: unknown): Response {
  console.error(`[SyncRoutes] ${operation} failed`, error instanceof Error ? error.message : 'Unknown error');
  if (error instanceof GologinCloudError) {
    return res.status(error.statusCode).json({
      error: error.code === 'RATE_LIMIT_TOKEN_INVALIDATED'
        ? error.code
        : 'GOLOGIN_CLOUD_UNAVAILABLE',
      message: 'GoLogin Cloud request failed',
    });
  }
  return res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Profile synchronization failed' });
}

export const syncRouter = Router();

syncRouter.post('/pull', rbacGuard(managementRoles), async (req: AuthenticatedRequest, res) => {
  if (!req.user) return res.status(401).json({ error: 'UNAUTHORIZED' });

  try {
    const cloudResult = await gologinCloudService.getProfiles();
    const validation = z.array(cloudProfileSchema).safeParse(cloudResult);
    if (!validation.success) {
      console.error('[SyncRoutes] GoLogin Cloud returned an invalid profile collection');
      return res.status(502).json({
        error: 'INVALID_CLOUD_RESPONSE',
        message: 'GoLogin Cloud returned invalid profile data',
      });
    }

    let syncedCount = 0;
    for (const cloudProfile of validation.data) {
      const existing = await prisma.profile.findUnique({
        where: { gologinId: cloudProfile.id },
        select: { id: true, fingerprintRaw: true, language: true },
      });
      const locale = primaryLocale(cloudProfile.navigator?.language)
        || primaryLocale(existing?.language)
        || 'vi-VN';
      if (existing) {
        const generated = existing.fingerprintRaw
          ? undefined
          : FingerprintGeneratorUtil.generate(cloudProfile.os, locale);
        await prisma.profile.update({
          where: { id: existing.id },
          data: {
            name: cloudProfile.name,
            ...(cloudProfile.tags ? { tags: cloudProfile.tags } : {}),
            ...(generated ? fingerprintFields(generated) : {}),
          },
        });
      } else {
        const generated = FingerprintGeneratorUtil.generate(cloudProfile.os, locale);
        await prisma.profile.create({
          data: {
            gologinId: cloudProfile.id,
            name: cloudProfile.name,
            ...(cloudProfile.tags ? { tags: cloudProfile.tags } : {}),
            ...fingerprintFields(generated),
          },
        });
      }
      syncedCount += 1;
    }

    await prisma.auditLog.create({
      data: {
        action: 'SYNC_PROFILES_FROM_CLOUD',
        entity: 'PROFILE',
        entityId: 'bulk',
        userId: req.user.userId,
        details: { totalSynced: syncedCount },
      },
    });
    return res.json({ success: true, totalSynced: syncedCount });
  } catch (error: unknown) {
    return cloudError(res, 'pull', error);
  }
});

syncRouter.post('/push/:id', rbacGuard(managementRoles), async (req: AuthenticatedRequest, res) => {
  if (!req.user) return res.status(401).json({ error: 'UNAUTHORIZED' });
  const validation = syncProfileIdParamsSchema.safeParse(req.params);
  if (!validation.success) return validationError(res, validation.error);

  try {
    const result = await queueManualProfileCookieSync(
      prisma,
      validation.data.id,
      req.user.userId,
    );

    return res.status(202).json({
      success: true,
      queued: result.queued,
      cookiesQueued: result.cookiesQueued,
      jobDispatched: result.jobDispatched,
      queueAuditId: result.queueAuditId,
    });
  } catch (error: unknown) {
    if (error instanceof ManualProfileCookieSyncError) {
      return res.status(error.statusCode).json({ error: error.code, message: error.message });
    }
    return cloudError(res, 'push', error);
  }
});
