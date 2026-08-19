import { Router } from 'express';
import { z } from 'zod';
import { AuthService } from '../services/auth.service';
import { authGuard, AuthenticatedRequest } from '../middleware/auth.guard';
import { prisma } from '../database/prisma';

export const authRouter = Router();

const loginSchema = z.object({
  email: z.string().email('Invalid email format'),
  password: z.string().min(6, 'Password must contain at least 6 characters').max(1024),
});

const refreshSchema = z.object({
  refreshToken: z.string().trim().min(1).max(4096),
});

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unexpected server error';
}

authRouter.post('/login', async (req, res) => {
  try {
    const validation = loginSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({ error: validation.error.issues[0]?.message ?? 'Invalid request' });
    }

    const result = await AuthService.login(validation.data.email, validation.data.password);
    return res.json(result);
  } catch (error: unknown) {
    return res.status(401).json({ error: errorMessage(error) });
  }
});

// Refresh tokens are rotated on every successful call. The old token is
// persisted as revoked and cannot be replayed.
authRouter.post('/refresh', async (req, res) => {
  try {
    const validation = refreshSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({ error: 'Refresh token is required' });
    }

    const result = await AuthService.refreshToken(validation.data.refreshToken);
    return res.json(result);
  } catch (error: unknown) {
    return res.status(401).json({ error: errorMessage(error) });
  }
});

authRouter.post('/logout', async (req, res) => {
  const validation = refreshSchema.safeParse(req.body);
  if (validation.success) {
    await AuthService.revokeRefreshToken(validation.data.refreshToken);
  }
  return res.status(204).send();
});

authRouter.get('/me', authGuard, async (req: AuthenticatedRequest, res) => {
  try {
    const userId = req.user?.userId;
    if (!userId) return res.status(401).json({ error: 'UNAUTHORIZED' });

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        username: true,
        role: true,
        isActive: true,
        lastLoginAt: true,
        createdAt: true,
      },
    });

    if (!user || !user.isActive) {
      return res.status(404).json({ error: 'USER_NOT_FOUND' });
    }

    return res.json({ user });
  } catch (error: unknown) {
    return res.status(500).json({ error: errorMessage(error) });
  }
});
