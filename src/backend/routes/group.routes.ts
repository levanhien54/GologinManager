import { Router, type Response } from 'express';
import { Prisma, UserRole } from '@prisma/client';
import { z } from 'zod';
import { rbacGuard } from '../middleware/rbac.guard';
import { prisma } from '../database/prisma';

const managementRoles = [UserRole.ADMIN, UserRole.MANAGER];
const positivePageSchema = z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(1).max(1_000_000));

export const groupListQuerySchema = z.object({
  page: positivePageSchema.default('1'),
  limit: positivePageSchema.pipe(z.number().max(200)).default('100'),
}).strict();

export const groupCreateInputSchema = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(10_000).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#3b82f6'),
}).strict();

export const groupIdParamsSchema = z.object({
  id: z.string().trim().min(1).max(128),
}).strict();

function validationError(res: Response, error: z.ZodError): Response {
  return res.status(400).json({ error: 'VALIDATION_ERROR', details: error.flatten() });
}

function internalError(res: Response, operation: string, error: unknown): Response {
  console.error(`[GroupRoutes] ${operation} failed`, error instanceof Error ? error.message : 'Unknown error');
  return res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Group operation failed' });
}

export const groupRouter = Router();

groupRouter.get('/', async (req, res) => {
  const validation = groupListQuerySchema.safeParse(req.query);
  if (!validation.success) return validationError(res, validation.error);
  const { page, limit } = validation.data;

  try {
    const [items, total] = await prisma.$transaction([
      prisma.profileGroup.findMany({
        orderBy: { createdAt: 'asc' },
        skip: (page - 1) * limit,
        take: limit,
        include: { _count: { select: { profiles: true } } },
      }),
      prisma.profileGroup.count(),
    ]);
    return res.json({ items, total, page, totalPages: Math.ceil(total / limit) });
  } catch (error: unknown) {
    return internalError(res, 'list', error);
  }
});

groupRouter.post('/', rbacGuard(managementRoles), async (req, res) => {
  const validation = groupCreateInputSchema.safeParse(req.body);
  if (!validation.success) return validationError(res, validation.error);

  try {
    const group = await prisma.profileGroup.create({
      data: {
        name: validation.data.name,
        description: validation.data.description || null,
        color: validation.data.color,
      },
    });
    return res.status(201).json(group);
  } catch (error: unknown) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return res.status(409).json({ error: 'GROUP_EXISTS', message: 'A group with this name already exists' });
    }
    return internalError(res, 'create', error);
  }
});

groupRouter.delete('/:id', rbacGuard(managementRoles), async (req, res) => {
  const validation = groupIdParamsSchema.safeParse(req.params);
  if (!validation.success) return validationError(res, validation.error);

  try {
    await prisma.profileGroup.delete({ where: { id: validation.data.id }, select: { id: true } });
    return res.json({ success: true, message: 'Group deleted' });
  } catch (error: unknown) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
      return res.status(404).json({ error: 'GROUP_NOT_FOUND', message: 'Group not found' });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
      return res.status(409).json({ error: 'GROUP_IN_USE', message: 'Group still contains profiles' });
    }
    return internalError(res, 'delete', error);
  }
});
