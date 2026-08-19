import { Router, type Response } from 'express';
import { Prisma, UserRole } from '@prisma/client';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../middleware/auth.guard';
import { prisma } from '../database/prisma';

const positivePageSchema = z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(1).max(1_000_000));
const optionalFilterSchema = z.string().trim().min(1).max(100).optional();
const sensitiveAuditKey = /password|passwd|secret|token|cookie|authorization|api[_-]?key|session[_-]?id/i;

export const auditListQuerySchema = z.object({
  page: positivePageSchema.default('1'),
  limit: positivePageSchema.pipe(z.number().max(200)).default('50'),
  action: optionalFilterSchema,
  entity: optionalFilterSchema,
  search: z.string().trim().min(1).max(200).optional(),
}).strict();

export function redactAuditDetails(value: Prisma.JsonValue): Prisma.JsonValue {
  if (Array.isArray(value)) return value.map((item) => redactAuditDetails(item));
  if (typeof value !== 'object' || value === null) return value;

  const objectValue: Prisma.JsonObject = value;
  const redacted: Prisma.JsonObject = {};
  for (const key of Object.keys(objectValue)) {
    const nestedValue = objectValue[key];
    if (nestedValue === undefined) continue;
    redacted[key] = sensitiveAuditKey.test(key)
      ? '[REDACTED]'
      : redactAuditDetails(nestedValue);
  }
  return redacted;
}

function validationError(res: Response, error: z.ZodError): Response {
  return res.status(400).json({ error: 'VALIDATION_ERROR', details: error.flatten() });
}

function internalError(res: Response, error: unknown): Response {
  console.error('[AuditRoutes] list failed', error instanceof Error ? error.message : 'Unknown error');
  return res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Unable to load audit logs' });
}

export const auditRouter = Router();

auditRouter.get('/', async (req: AuthenticatedRequest, res) => {
  if (!req.user) return res.status(401).json({ error: 'UNAUTHORIZED' });
  const validation = auditListQuerySchema.safeParse(req.query);
  if (!validation.success) return validationError(res, validation.error);
  const { action, entity, search, limit, page } = validation.data;
  const canViewAll = req.user.role === UserRole.ADMIN || req.user.role === UserRole.MANAGER;

  const where: Prisma.AuditLogWhereInput = {
    ...(canViewAll ? {} : { userId: req.user.userId }),
    ...(action ? { action } : {}),
    ...(entity ? { entity } : {}),
    ...(search ? {
      OR: [
        { action: { contains: search, mode: 'insensitive' } },
        { entityId: { contains: search, mode: 'insensitive' } },
        { user: { is: { username: { contains: search, mode: 'insensitive' } } } },
        { user: { is: { email: { contains: search, mode: 'insensitive' } } } },
      ],
    } : {}),
  };

  try {
    const [logs, total] = await prisma.$transaction([
      prisma.auditLog.findMany({
        where,
        take: limit,
        skip: (page - 1) * limit,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          action: true,
          entity: true,
          entityId: true,
          details: true,
          ipAddress: true,
          createdAt: true,
          user: { select: { id: true, username: true, email: true, role: true } },
        },
      }),
      prisma.auditLog.count({ where }),
    ]);

    const items = logs.map((log) => ({
      ...log,
      details: log.details === null ? null : redactAuditDetails(log.details),
    }));
    return res.json({ items, total, page, totalPages: Math.ceil(total / limit) });
  } catch (error: unknown) {
    return internalError(res, error);
  }
});
