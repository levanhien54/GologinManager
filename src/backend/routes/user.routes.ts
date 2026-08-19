import { Router, type Response } from 'express';
import { Prisma, UserRole } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../middleware/auth.guard';
import { rbacGuard } from '../middleware/rbac.guard';
import { prisma } from '../database/prisma';

const SERIALIZABLE_ATTEMPTS = 3;
const positivePageSchema = z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(1).max(1_000_000));
const usernameSchema = z.string().trim().min(3).max(64).regex(/^[a-zA-Z0-9._-]+$/);
const emailSchema = z.string().trim().email().max(254).transform((value) => value.toLowerCase());
const passwordSchema = z.string().min(12).max(128);

export const userListQuerySchema = z.object({
  page: positivePageSchema.default('1'),
  limit: positivePageSchema.pipe(z.number().max(200)).default('50'),
  search: z.string().trim().min(1).max(200).optional(),
  role: z.nativeEnum(UserRole).optional(),
  isActive: z.enum(['true', 'false']).transform((value) => value === 'true').optional(),
}).strict();

export const userCreateInputSchema = z.object({
  username: usernameSchema,
  email: emailSchema,
  password: passwordSchema,
  role: z.nativeEnum(UserRole).default(UserRole.OPERATOR),
  maxConcurrentProfiles: z.number().int().min(1).max(200).default(10).optional(),
  allowedHoursStart: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
  allowedHoursEnd: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
  allowedDays: z.array(z.number().int().min(0).max(6)).default([1, 2, 3, 4, 5, 6]).optional(),
  hardwareId: z.string().trim().max(256).nullable().optional(),
  ipWhitelist: z.array(z.string().trim().max(128)).default([]).optional(),
}).strict();

export const userUpdateInputSchema = z.object({
  username: usernameSchema.optional(),
  email: emailSchema.optional(),
  password: passwordSchema.optional(),
  role: z.nativeEnum(UserRole).optional(),
  isActive: z.boolean().optional(),
  maxConcurrentProfiles: z.number().int().min(1).max(200).optional(),
  allowedHoursStart: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
  allowedHoursEnd: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
  allowedDays: z.array(z.number().int().min(0).max(6)).optional(),
  hardwareId: z.string().trim().max(256).nullable().optional(),
  ipWhitelist: z.array(z.string().trim().max(128)).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, {
  message: 'At least one user field is required',
});

export const userIdParamsSchema = z.object({
  id: z.string().trim().min(1).max(128),
}).strict();

const publicUserSelect = {
  id: true,
  username: true,
  email: true,
  role: true,
  isActive: true,
  maxConcurrentProfiles: true,
  allowedHoursStart: true,
  allowedHoursEnd: true,
  allowedDays: true,
  hardwareId: true,
  ipWhitelist: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserSelect;

function validationError(res: Response, error: z.ZodError): Response {
  return res.status(400).json({ error: 'VALIDATION_ERROR', details: error.flatten() });
}

function internalError(res: Response, operation: string, error: unknown): Response {
  console.error(`[UserRoutes] ${operation} failed`, error instanceof Error ? error.message : 'Unknown error');
  return res.status(500).json({ error: 'INTERNAL_ERROR', message: 'User operation failed' });
}

class UserMutationError extends Error {
  constructor(
    readonly code: 'USER_NOT_FOUND' | 'SELF_LOCKOUT' | 'SELF_DELETE' | 'LAST_ADMIN' | 'USER_HAS_ACTIVE_SESSIONS',
    message: string,
    readonly statusCode: 404 | 409,
  ) {
    super(message);
    this.name = 'UserMutationError';
  }
}

async function runSerializable<T>(
  operation: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  for (let attempt = 0; attempt < SERIALIZABLE_ATTEMPTS; attempt += 1) {
    try {
      return await prisma.$transaction(operation, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (error: unknown) {
      const shouldRetry = error instanceof Prisma.PrismaClientKnownRequestError
        && error.code === 'P2034'
        && attempt + 1 < SERIALIZABLE_ATTEMPTS;
      if (shouldRetry) continue;
      throw error;
    }
  }
  throw new Error('Serializable user transaction exhausted');
}

function mutationError(res: Response, error: unknown): Response | undefined {
  if (!(error instanceof UserMutationError)) return undefined;
  return res.status(error.statusCode).json({ error: error.code, message: error.message });
}

export const userRouter = Router();
userRouter.use(rbacGuard([UserRole.ADMIN]));

userRouter.get('/', async (req, res) => {
  const validation = userListQuerySchema.safeParse(req.query);
  if (!validation.success) return validationError(res, validation.error);
  const { page, limit, search, role, isActive } = validation.data;
  const where: Prisma.UserWhereInput = {
    ...(role ? { role } : {}),
    ...(isActive === undefined ? {} : { isActive }),
    ...(search ? {
      OR: [
        { username: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
      ],
    } : {}),
  };

  try {
    const [items, total] = await prisma.$transaction([
      prisma.user.findMany({
        where,
        select: {
          ...publicUserSelect,
          _count: { select: { permissions: true, sessionLocks: true, tasks: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.user.count({ where }),
    ]);
    return res.json({ items, total, page, totalPages: Math.ceil(total / limit) });
  } catch (error: unknown) {
    return internalError(res, 'list', error);
  }
});

userRouter.post('/', async (req, res) => {
  const validation = userCreateInputSchema.safeParse(req.body);
  if (!validation.success) return validationError(res, validation.error);

  try {
    const {
      username,
      email,
      password,
      role,
      maxConcurrentProfiles,
      allowedHoursStart,
      allowedHoursEnd,
      allowedDays,
      hardwareId,
      ipWhitelist,
    } = validation.data;
    const existingUser = await prisma.user.findFirst({
      where: { OR: [{ username }, { email }] },
      select: { id: true },
    });
    if (existingUser) {
      return res.status(409).json({ error: 'USER_EXISTS', message: 'Username or email already exists' });
    }

    const user = await prisma.user.create({
      data: {
        username,
        email,
        passwordHash: await bcrypt.hash(password, 12),
        role,
        ...(maxConcurrentProfiles !== undefined ? { maxConcurrentProfiles } : {}),
        ...(allowedHoursStart !== undefined ? { allowedHoursStart } : {}),
        ...(allowedHoursEnd !== undefined ? { allowedHoursEnd } : {}),
        ...(allowedDays !== undefined ? { allowedDays } : {}),
        ...(hardwareId !== undefined ? { hardwareId } : {}),
        ...(ipWhitelist !== undefined ? { ipWhitelist } : {}),
      },
      select: publicUserSelect,
    });
    return res.status(201).json(user);
  } catch (error: unknown) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return res.status(409).json({ error: 'USER_EXISTS', message: 'Username or email already exists' });
    }
    return internalError(res, 'create', error);
  }
});

userRouter.put('/:id', async (req: AuthenticatedRequest, res) => {
  if (!req.user) return res.status(401).json({ error: 'UNAUTHORIZED' });
  const params = userIdParamsSchema.safeParse(req.params);
  if (!params.success) return validationError(res, params.error);
  const validation = userUpdateInputSchema.safeParse(req.body);
  if (!validation.success) return validationError(res, validation.error);

  try {
    const {
      username,
      email,
      password,
      role,
      isActive,
      maxConcurrentProfiles,
      allowedHoursStart,
      allowedHoursEnd,
      allowedDays,
      hardwareId,
      ipWhitelist,
    } = validation.data;
    const data: Prisma.UserUpdateInput = {
      ...(username ? { username } : {}),
      ...(email ? { email } : {}),
      ...(role ? { role } : {}),
      ...(isActive === undefined ? {} : { isActive }),
      ...(password ? { passwordHash: await bcrypt.hash(password, 12) } : {}),
      ...(maxConcurrentProfiles !== undefined ? { maxConcurrentProfiles } : {}),
      ...(allowedHoursStart !== undefined ? { allowedHoursStart } : {}),
      ...(allowedHoursEnd !== undefined ? { allowedHoursEnd } : {}),
      ...(allowedDays !== undefined ? { allowedDays } : {}),
      ...(hardwareId !== undefined ? { hardwareId } : {}),
      ...(ipWhitelist !== undefined ? { ipWhitelist } : {}),
    };

    const updatedUser = await runSerializable(async (tx) => {
      const target = await tx.user.findUnique({
        where: { id: params.data.id },
        select: { id: true, role: true, isActive: true },
      });
      if (!target) throw new UserMutationError('USER_NOT_FOUND', 'User not found', 404);

      const removesAdminAccess = role !== undefined && role !== UserRole.ADMIN;
      const disablesAccount = isActive === false;
      if (target.id === req.user?.userId && (removesAdminAccess || disablesAccount)) {
        throw new UserMutationError('SELF_LOCKOUT', 'You cannot remove your own administrator access', 409);
      }
      if (target.role === UserRole.ADMIN && target.isActive && (removesAdminAccess || disablesAccount)) {
        const activeAdmins = await tx.user.count({
          where: { role: UserRole.ADMIN, isActive: true },
        });
        if (activeAdmins <= 1) {
          throw new UserMutationError('LAST_ADMIN', 'At least one active administrator is required', 409);
        }
      }

      const updated = await tx.user.update({
        where: { id: target.id },
        data,
        select: publicUserSelect,
      });
      if (isActive === false || password !== undefined) {
        await tx.refreshToken.updateMany({
          where: { userId: target.id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      return updated;
    });
    return res.json(updatedUser);
  } catch (error: unknown) {
    const handled = mutationError(res, error);
    if (handled) return handled;
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
      return res.status(404).json({ error: 'USER_NOT_FOUND', message: 'User not found' });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return res.status(409).json({ error: 'USER_EXISTS', message: 'Username or email already exists' });
    }
    return internalError(res, 'update', error);
  }
});

userRouter.delete('/:id', async (req: AuthenticatedRequest, res) => {
  if (!req.user) return res.status(401).json({ error: 'UNAUTHORIZED' });
  const validation = userIdParamsSchema.safeParse(req.params);
  if (!validation.success) return validationError(res, validation.error);

  try {
    await runSerializable(async (tx) => {
      const target = await tx.user.findUnique({
        where: { id: validation.data.id },
        select: {
          id: true,
          role: true,
          isActive: true,
          _count: { select: { sessionLocks: true } },
        },
      });
      if (!target) throw new UserMutationError('USER_NOT_FOUND', 'User not found', 404);
      if (target.id === req.user?.userId) {
        throw new UserMutationError('SELF_DELETE', 'You cannot delete your own account', 409);
      }
      if (target._count.sessionLocks > 0) {
        throw new UserMutationError(
          'USER_HAS_ACTIVE_SESSIONS',
          'Stop active sessions before deleting this user',
          409,
        );
      }
      if (target.role === UserRole.ADMIN && target.isActive) {
        const activeAdmins = await tx.user.count({
          where: { role: UserRole.ADMIN, isActive: true },
        });
        if (activeAdmins <= 1) {
          throw new UserMutationError('LAST_ADMIN', 'At least one active administrator is required', 409);
        }
      }

      await tx.user.delete({ where: { id: target.id }, select: { id: true } });
    });
    return res.json({ success: true, message: 'User deleted' });
  } catch (error: unknown) {
    const handled = mutationError(res, error);
    if (handled) return handled;
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
      return res.status(404).json({ error: 'USER_NOT_FOUND', message: 'User not found' });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
      return res.status(409).json({ error: 'USER_IN_USE', message: 'Deactivate this user to preserve related records' });
    }
    return internalError(res, 'delete', error);
  }
});
