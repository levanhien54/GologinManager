import { Router, type Response } from 'express';
import { UserRole, GologinAccountStatus } from '@prisma/client';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../middleware/auth.guard';
import { rbacGuard } from '../middleware/rbac.guard';
import { gologinAccountPoolService } from '../services/gologin-account-pool.service';

export const gologinAccountRouter = Router();

// Tất cả các endpoints đều bắt buộc quyền ADMIN
gologinAccountRouter.use(rbacGuard([UserRole.ADMIN]));

const createAccountSchema = z.object({
  name: z.string().trim().min(1, 'Tên tài khoản không được để trống').max(100),
  email: z.string().trim().email('Email không đúng định dạng').max(254),
  apiKey: z.string().trim().min(10, 'GoLogin API Key phải có ít nhất 10 ký tự'),
  maxProfilesQuota: z.number().int().min(1).max(50000).optional(),
}).strict();

const updateAccountSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  email: z.string().trim().email().max(254).optional(),
  apiKey: z.string().trim().min(10).optional(),
  isActive: z.boolean().optional(),
  maxProfilesQuota: z.number().int().min(1).max(50000).optional(),
  status: z.nativeEnum(GologinAccountStatus).optional(),
}).strict();

/**
 * GET /api/v1/gologin-accounts
 * Lấy danh sách tất cả Master Accounts (đã mask API key)
 */
gologinAccountRouter.get('/', async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const accounts = await gologinAccountPoolService.listAccounts();
    return res.json({ data: accounts });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return res.status(500).json({ error: 'INTERNAL_ERROR', message });
  }
});

/**
 * POST /api/v1/gologin-accounts
 * Thêm một Master Account mới
 */
gologinAccountRouter.post('/', async (req: AuthenticatedRequest, res: Response) => {
  const parsed = createAccountSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
  }

  try {
    const account = await gologinAccountPoolService.createAccount(parsed.data);
    return res.status(201).json({
      data: {
        id: account.id,
        name: account.name,
        email: account.email,
        status: account.status,
        isActive: account.isActive,
        maxProfilesQuota: account.maxProfilesQuota,
        createdAt: account.createdAt,
      },
      message: 'Thêm tài khoản GoLogin Master thành công',
    });
  } catch (error: unknown) {
    const isPrismaError = error && typeof error === 'object' && 'code' in error;
    if (isPrismaError && (error as { code: string }).code === 'P2002') {
      return res.status(409).json({ error: 'DUPLICATE_EMAIL', message: 'Email này đã tồn tại trong hệ thống' });
    }
    const message = error instanceof Error ? error.message : 'Unknown error';
    return res.status(500).json({ error: 'INTERNAL_ERROR', message });
  }
});

/**
 * PUT /api/v1/gologin-accounts/:id
 * Cập nhật thông tin Master Account
 */
gologinAccountRouter.put('/:id', async (req: AuthenticatedRequest, res: Response) => {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const parsed = updateAccountSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
  }

  try {
    const updated = await gologinAccountPoolService.updateAccount(id, parsed.data);
    return res.json({
      data: {
        id: updated.id,
        name: updated.name,
        email: updated.email,
        status: updated.status,
        isActive: updated.isActive,
        maxProfilesQuota: updated.maxProfilesQuota,
        updatedAt: updated.updatedAt,
      },
      message: 'Cập nhật tài khoản thành công',
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return res.status(500).json({ error: 'INTERNAL_ERROR', message });
  }
});

/**
 * DELETE /api/v1/gologin-accounts/:id
 * Xóa một Master Account
 */
gologinAccountRouter.delete('/:id', async (req: AuthenticatedRequest, res: Response) => {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  try {
    await gologinAccountPoolService.deleteAccount(id);
    return res.json({ message: 'Xóa tài khoản GoLogin thành công' });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return res.status(400).json({ error: 'DELETE_FAILED', message });
  }
});

/**
 * POST /api/v1/gologin-accounts/:id/test
 * Kiểm tra kết nối API Key lên GoLogin Cloud
 */
gologinAccountRouter.post('/:id/test', async (req: AuthenticatedRequest, res: Response) => {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  try {
    const result = await gologinAccountPoolService.verifyAccount(id);
    return res.json(result);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return res.status(500).json({ error: 'VERIFICATION_FAILED', message });
  }
});
