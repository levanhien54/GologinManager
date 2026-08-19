import { NextFunction, Request, Response } from 'express';
import { UserRole } from '@prisma/client';
import { AccessTokenClaims, AuthService } from '../services/auth.service';
import { prisma } from '../database/prisma';

export interface AuthenticatedRequest extends Request {
  user?: AccessTokenClaims;
}

export async function authGuard(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'UNAUTHORIZED', message: 'Authentication token is required' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'UNAUTHORIZED', message: 'Authentication token is required' });
    return;
  }

  let decoded: AccessTokenClaims;
  try {
    decoded = AuthService.verifyAccessToken(token);
    // Keep this explicit check here so malformed role claims cannot be used by
    // downstream RBAC middleware even if a future token schema is relaxed.
    if (decoded.sub !== decoded.userId || !Object.values(UserRole).includes(decoded.role)) {
      throw new Error('Invalid role claim');
    }
  } catch {
    res.status(401).json({ error: 'TOKEN_EXPIRED', message: 'Token is expired or invalid' });
    return;
  }

  try {
    const currentUser = await prisma.user.findUnique({
      where: { id: decoded.userId },
      select: { id: true, email: true, role: true, isActive: true },
    });
    if (!currentUser?.isActive) {
      res.status(401).json({ error: 'UNAUTHORIZED', message: 'Account is inactive or no longer exists' });
      return;
    }

    // Downstream RBAC always receives the current database role. This makes a
    // role downgrade or account update effective before the JWT expires.
    req.user = {
      ...decoded,
      sub: currentUser.id,
      userId: currentUser.id,
      email: currentUser.email,
      role: currentUser.role,
    };
    next();
  } catch (error: unknown) {
    next(error);
  }
}
