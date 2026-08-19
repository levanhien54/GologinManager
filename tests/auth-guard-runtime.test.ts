import type { NextFunction, Response } from 'express';
import { UserRole } from '@prisma/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthService, type AccessTokenClaims } from '../src/backend/services/auth.service';
import {
  authGuard,
  type AuthenticatedRequest,
} from '../src/backend/middleware/auth.guard';
import { prisma } from '../src/backend/database/prisma';

const tokenClaims: AccessTokenClaims = {
  sub: 'user-1',
  userId: 'user-1',
  email: 'old@example.com',
  role: UserRole.ADMIN,
  tokenType: 'access',
  iat: 1,
  exp: 2,
};

function requestWithToken(): AuthenticatedRequest {
  return { headers: { authorization: 'Bearer valid-token' } } as AuthenticatedRequest;
}

function responseMock(): {
  response: Response;
  status: ReturnType<typeof vi.fn>;
  json: ReturnType<typeof vi.fn>;
} {
  const json = vi.fn();
  const status = vi.fn().mockReturnValue({ json });
  return {
    response: { status, json } as unknown as Response,
    status,
    json,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('authGuard runtime account checks', () => {
  it('uses the current database role and email instead of stale JWT claims', async () => {
    vi.spyOn(AuthService, 'verifyAccessToken').mockReturnValue(tokenClaims);
    vi.spyOn(prisma.user, 'findUnique').mockResolvedValue({
      id: 'user-1',
      email: 'current@example.com',
      role: UserRole.VIEWER,
      isActive: true,
    } as never);
    const req = requestWithToken();
    const { response } = responseMock();
    const next = vi.fn();

    await authGuard(req, response, next as unknown as NextFunction);

    expect(next).toHaveBeenCalledOnce();
    expect(next).toHaveBeenCalledWith();
    expect(req.user?.role).toBe(UserRole.VIEWER);
    expect(req.user?.email).toBe('current@example.com');
  });

  it('rejects a valid token when the database account is inactive', async () => {
    vi.spyOn(AuthService, 'verifyAccessToken').mockReturnValue(tokenClaims);
    vi.spyOn(prisma.user, 'findUnique').mockResolvedValue({
      id: 'user-1',
      email: 'current@example.com',
      role: UserRole.ADMIN,
      isActive: false,
    } as never);
    const req = requestWithToken();
    const { response, status, json } = responseMock();
    const next = vi.fn();

    await authGuard(req, response, next as unknown as NextFunction);

    expect(status).toHaveBeenCalledWith(401);
    expect(json).toHaveBeenCalledWith(expect.objectContaining({ error: 'UNAUTHORIZED' }));
    expect(next).not.toHaveBeenCalled();
  });
});
