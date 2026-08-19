import { createHash, randomUUID } from 'node:crypto';
import { User, UserRole } from '@prisma/client';
import bcrypt from 'bcryptjs';
import jwt, { JwtPayload, SignOptions } from 'jsonwebtoken';
import { z } from 'zod';
import { prisma } from '../database/prisma';

const ACCESS_TTL_SECONDS = 15 * 60;
const REFRESH_TTL_SECONDS = 7 * 24 * 60 * 60;
const JWT_ISSUER = 'gologin-manager-gateway';
const JWT_AUDIENCE = 'gologin-manager-client';
const JWT_ALGORITHM = 'HS256' as const;

const accessClaimsSchema = z.object({
  sub: z.string().min(1),
  userId: z.string().min(1),
  email: z.string().email(),
  role: z.nativeEnum(UserRole),
  tokenType: z.literal('access'),
  iat: z.number(),
  exp: z.number(),
});

const refreshClaimsSchema = z.object({
  sub: z.string().min(1),
  userId: z.string().min(1),
  email: z.string().email(),
  role: z.nativeEnum(UserRole),
  tokenType: z.literal('refresh'),
  jti: z.string().uuid(),
  iat: z.number(),
  exp: z.number(),
});

export interface AccessTokenClaims {
  sub: string;
  userId: string;
  email: string;
  role: UserRole;
  tokenType: 'access';
  iat: number;
  exp: number;
}

export interface RefreshTokenClaims {
  sub: string;
  userId: string;
  email: string;
  role: UserRole;
  tokenType: 'refresh';
  jti: string;
  iat: number;
  exp: number;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  user: {
    id: string;
    email: string;
    username: string;
    role: UserRole;
  };
}

export interface RotatedRefreshTokens {
  accessToken: string;
  refreshToken: string;
}

function getSecret(name: 'JWT_ACCESS_SECRET' | 'JWT_REFRESH_SECRET'): string {
  const configured = process.env[name];
  // Tests deliberately use an isolated, deterministic secret. There is no
  // fallback outside NODE_ENV=test; production must configure both secrets.
  if (!configured && process.env.NODE_ENV === 'test') {
    return `test-only-${name.toLowerCase()}-secret-0123456789abcdef`;
  }
  if (!configured || configured.length < 32) {
    throw new Error(`${name} must be configured with at least 32 characters`);
  }
  return configured;
}

function getJwtSecrets(): { access: string; refresh: string } {
  const access = getSecret('JWT_ACCESS_SECRET');
  const refresh = getSecret('JWT_REFRESH_SECRET');
  if (access === refresh) {
    throw new Error('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be different');
  }
  return { access, refresh };
}

function tokenHash(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

function baseClaims(user: Pick<User, 'id' | 'email' | 'role'>, tokenType: 'access' | 'refresh') {
  return {
    sub: user.id,
    userId: user.id,
    email: user.email,
    role: user.role,
    tokenType,
  } as const;
}

function signToken(
  payload: Record<string, unknown>,
  secret: string,
  expiresIn: number,
  jwtid?: string,
): string {
  const options: SignOptions = {
    algorithm: JWT_ALGORITHM,
    expiresIn,
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
    ...(jwtid ? { jwtid } : {}),
  };
  return jwt.sign(payload, secret, options);
}

function verifyClaims<T>(
  token: string,
  secret: string,
  schema: z.ZodType<T>,
): T {
  const verified = jwt.verify(token, secret, {
    algorithms: [JWT_ALGORITHM],
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
  });
  if (typeof verified === 'string') throw new Error('Malformed JWT payload');
  const parsed = schema.safeParse(verified as JwtPayload);
  if (!parsed.success) throw new Error('Malformed JWT claims');
  return parsed.data;
}

export class AuthService {
  static async login(email: string, plainPassword: string): Promise<AuthTokens> {
    const normalizedEmail = email.toLowerCase().trim();
    const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });

    if (!user || !user.isActive) {
      throw new Error('Invalid email or password');
    }

    const isMatch = await bcrypt.compare(plainPassword, user.passwordHash);
    if (!isMatch) {
      throw new Error('Invalid email or password');
    }

    const { access, refresh } = getJwtSecrets();
    const refreshJti = randomUUID();
    const accessToken = signToken(baseClaims(user, 'access'), access, ACCESS_TTL_SECONDS);
    const refreshToken = signToken(baseClaims(user, 'refresh'), refresh, REFRESH_TTL_SECONDS, refreshJti);
    const expiresAt = new Date(Date.now() + REFRESH_TTL_SECONDS * 1000);

    await prisma.$transaction([
      prisma.user.update({
        where: { id: user.id },
        data: { lastLoginAt: new Date() },
      }),
      prisma.refreshToken.create({
        data: {
          jti: refreshJti,
          tokenHash: tokenHash(refreshToken),
          userId: user.id,
          expiresAt,
        },
      }),
    ]);

    return {
      accessToken,
      refreshToken,
      user: {
        id: user.id,
        email: user.email,
        username: user.username,
        role: user.role,
      },
    };
  }

  static async refreshToken(oldRefreshToken: string): Promise<RotatedRefreshTokens> {
    try {
      const { access, refresh } = getJwtSecrets();
      const decoded = verifyClaims(oldRefreshToken, refresh, refreshClaimsSchema);
      const now = new Date();
      const stored = await prisma.refreshToken.findUnique({
        where: { tokenHash: tokenHash(oldRefreshToken) },
      });

      if (
        !stored ||
        stored.jti !== decoded.jti ||
        stored.revokedAt !== null ||
        stored.expiresAt <= now
      ) {
        throw new Error('Refresh token is revoked or expired');
      }

      const user = await prisma.user.findUnique({ where: { id: decoded.userId } });
      if (!user || !user.isActive) throw new Error('Account is inactive');

      const nextJti = randomUUID();
      const accessToken = signToken(baseClaims(user, 'access'), access, ACCESS_TTL_SECONDS);
      const refreshToken = signToken(baseClaims(user, 'refresh'), refresh, REFRESH_TTL_SECONDS, nextJti);
      const expiresAt = new Date(Date.now() + REFRESH_TTL_SECONDS * 1000);

      // updateMany is a compare-and-swap: concurrent refresh requests can
      // rotate a token only once, preventing replay of the old token.
      const rotated = await prisma.$transaction(async (tx) => {
        const revoked = await tx.refreshToken.updateMany({
          where: {
            id: stored.id,
            jti: decoded.jti,
            revokedAt: null,
            expiresAt: { gt: now },
          },
          data: { revokedAt: now },
        });
        if (revoked.count !== 1) throw new Error('Refresh token was already rotated');

        await tx.refreshToken.create({
          data: {
            jti: nextJti,
            tokenHash: tokenHash(refreshToken),
            userId: user.id,
            expiresAt,
          },
        });
        return { accessToken, refreshToken };
      });

      return rotated;
    } catch {
      throw new Error('Refresh token is invalid, revoked, or expired');
    }
  }

  static async revokeRefreshToken(refreshToken: string): Promise<void> {
    const { refresh } = getJwtSecrets();
    try {
      const decoded = verifyClaims(refreshToken, refresh, refreshClaimsSchema);
      await prisma.refreshToken.updateMany({
        where: { tokenHash: tokenHash(refreshToken), jti: decoded.jti, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    } catch {
      // Logout is idempotent and must not disclose whether a token existed.
    }
  }

  static verifyAccessToken(token: string): AccessTokenClaims {
    const { access } = getJwtSecrets();
    return verifyClaims(token, access, accessClaimsSchema);
  }
}
