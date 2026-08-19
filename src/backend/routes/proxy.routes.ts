import { Router, type Response } from 'express';
import {
  Prisma,
  ProxyProtocol,
  ProxyStatus,
  UserRole,
} from '@prisma/client';
import { z } from 'zod';
import { ProxyCheckerService } from '../services/proxy-checker.service';
import { runProxyHealthCheck } from '../jobs/proxy-cron.worker';
import { encryptSecret } from '../utils/crypto';
import { rbacGuard } from '../middleware/rbac.guard';
import { prisma } from '../database/prisma';

const managementRoles = [UserRole.ADMIN, UserRole.MANAGER];

const publicProxySelect = {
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
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.ProxySelect;

const positivePageSchema = z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(1).max(1_000_000));

export const proxyListQuerySchema = z.object({
  page: positivePageSchema.default('1'),
  limit: positivePageSchema.pipe(z.number().max(200)).default('50'),
  status: z.nativeEnum(ProxyStatus).optional(),
}).strict();

export const proxyIdParamsSchema = z.object({
  id: z.string().trim().min(1).max(128),
}).strict();

export const proxyCreateInputSchema = z.object({
  host: z.string().trim().min(1).max(255).refine((value) => !/\s|:\/\//.test(value), 'Invalid proxy host'),
  port: z.number().int().min(1).max(65535),
  protocol: z.nativeEnum(ProxyProtocol).default(ProxyProtocol.HTTP),
  username: z.string().trim().min(1).max(512).optional(),
  password: z.string().min(1).max(4096).optional(),
  country: z.string().trim().min(2).max(100).optional(),
}).strict().refine(
  (value) => Boolean(value.username) === Boolean(value.password),
  { message: 'Proxy username and password must be provided together', path: ['password'] },
);

function validationError(res: Response, error: z.ZodError): Response {
  return res.status(400).json({ error: 'VALIDATION_ERROR', details: error.flatten() });
}

function internalError(res: Response, operation: string, error: unknown): Response {
  console.error(`[ProxyRoutes] ${operation} failed`, error instanceof Error ? error.message : 'Unknown error');
  return res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Proxy operation failed' });
}

export const proxyRouter = Router();

proxyRouter.get('/', async (req, res) => {
  const validation = proxyListQuerySchema.safeParse(req.query);
  if (!validation.success) return validationError(res, validation.error);
  const { page, limit, status } = validation.data;
  const where: Prisma.ProxyWhereInput = status ? { status } : {};

  try {
    const [items, total] = await prisma.$transaction([
      prisma.proxy.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        select: publicProxySelect,
      }),
      prisma.proxy.count({ where }),
    ]);
    return res.json({ items, total, page, totalPages: Math.ceil(total / limit) });
  } catch (error: unknown) {
    return internalError(res, 'list', error);
  }
});

proxyRouter.post('/', rbacGuard(managementRoles), async (req, res) => {
  const validation = proxyCreateInputSchema.safeParse(req.body);
  if (!validation.success) return validationError(res, validation.error);

  try {
    const { host, port, protocol, username, password, country } = validation.data;
    const proxy = await prisma.proxy.create({
      data: {
        host,
        port,
        protocol,
        username,
        password: password ? encryptSecret(password) : null,
        country,
        status: ProxyStatus.CHECKING,
      },
    });

    const result = await ProxyCheckerService.testProxy(proxy);
    const created = await prisma.proxy.update({
      where: { id: proxy.id },
      data: {
        status: result.isAlive ? ProxyStatus.ACTIVE : ProxyStatus.DEAD,
        latencyMs: result.latencyMs,
        lastCheckAt: new Date(),
        ...(result.isAlive
          ? { successCount: { increment: 1 } }
          : { failCount: { increment: 1 } }),
      },
      select: publicProxySelect,
    });

    return res.status(201).json(created);
  } catch (error: unknown) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return res.status(409).json({ error: 'PROXY_EXISTS', message: 'Proxy host and port already exist' });
    }
    return internalError(res, 'create', error);
  }
});

proxyRouter.post('/check-all', rbacGuard(managementRoles), async (_req, res) => {
  try {
    const totalChecked = await prisma.proxy.count();
    await runProxyHealthCheck();
    return res.json({ success: true, totalChecked });
  } catch (error: unknown) {
    return internalError(res, 'check all', error);
  }
});

proxyRouter.post('/:id/check', rbacGuard(managementRoles), async (req, res) => {
  const validation = proxyIdParamsSchema.safeParse(req.params);
  if (!validation.success) return validationError(res, validation.error);

  try {
    const proxy = await prisma.proxy.findUnique({ where: { id: validation.data.id } });
    if (!proxy) return res.status(404).json({ error: 'PROXY_NOT_FOUND', message: 'Proxy not found' });

    const result = await ProxyCheckerService.testProxy(proxy);
    const updated = await prisma.proxy.update({
      where: { id: proxy.id },
      data: {
        status: result.isAlive ? ProxyStatus.ACTIVE : ProxyStatus.DEAD,
        latencyMs: result.latencyMs,
        lastCheckAt: new Date(),
        ...(result.isAlive
          ? { successCount: { increment: 1 } }
          : { failCount: { increment: 1 } }),
      },
      select: publicProxySelect,
    });

    return res.json({ success: true, result, proxy: updated });
  } catch (error: unknown) {
    return internalError(res, 'check', error);
  }
});

proxyRouter.delete('/:id', rbacGuard(managementRoles), async (req, res) => {
  const validation = proxyIdParamsSchema.safeParse(req.params);
  if (!validation.success) return validationError(res, validation.error);

  try {
    await prisma.proxy.delete({ where: { id: validation.data.id }, select: { id: true } });
    return res.json({ success: true, message: 'Proxy deleted' });
  } catch (error: unknown) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
      return res.status(404).json({ error: 'PROXY_NOT_FOUND', message: 'Proxy not found' });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
      return res.status(409).json({ error: 'PROXY_IN_USE', message: 'Proxy is assigned to one or more profiles' });
    }
    return internalError(res, 'delete', error);
  }
});
