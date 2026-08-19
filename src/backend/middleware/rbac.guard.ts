import { Response, NextFunction } from 'express';
import { AuthenticatedRequest } from './auth.guard';
import { UserRole } from '@prisma/client';

export function rbacGuard(allowedRoles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const userRole = req.user?.role;
    if (!userRole) {
      return res.status(401).json({ error: 'UNAUTHORIZED', message: 'Yêu cầu đăng nhập' });
    }

    if (!allowedRoles.includes(userRole)) {
      return res.status(403).json({
        error: 'FORBIDDEN',
        message: `Bạn không có quyền thực hiện hành động này. Vai trò yêu cầu: ${allowedRoles.join(', ')}`,
      });
    }

    next();
  };
}
