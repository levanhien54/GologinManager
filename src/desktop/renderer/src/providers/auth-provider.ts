import type { AuthProvider } from '@refinedev/core';
import { UserRole } from '@shared/constants/enums';
import { electronApi, refreshAccessToken } from './http-auth';
import { gatewayClient } from './gateway-client';

interface StoredUser {
  id: string;
  email: string;
  username: string;
  role: UserRole;
}

function readStoredUser(): StoredUser | null {
  const serialized = localStorage.getItem('user');
  if (!serialized) return null;
  try {
    const value = JSON.parse(serialized) as Partial<StoredUser>;
    if (
      typeof value.id !== 'string' ||
      typeof value.email !== 'string' ||
      typeof value.username !== 'string' ||
      !value.role ||
      !Object.values(UserRole).includes(value.role)
    ) return null;
    return value as StoredUser;
  } catch {
    return null;
  }
}

function readLoginResult(value: unknown): { accessToken: string; user: StoredUser } | null {
  if (typeof value !== 'object' || value === null) return null;
  const candidate = value as { accessToken?: unknown; user?: unknown };
  if (typeof candidate.accessToken !== 'string' || typeof candidate.user !== 'object' || !candidate.user) return null;
  const user = candidate.user as Partial<StoredUser>;
  if (
    typeof user.id !== 'string' ||
    typeof user.email !== 'string' ||
    typeof user.username !== 'string' ||
    !user.role ||
    !Object.values(UserRole).includes(user.role)
  ) return null;
  return { accessToken: candidate.accessToken, user: user as StoredUser };
}

export const customAuthProvider: AuthProvider = {
  login: async ({ email, password }) => {
    try {
      const result = readLoginResult(await electronApi()?.invoke('auth:login', { email, password }));
      if (!result) throw new Error('Phản hồi đăng nhập không hợp lệ');
      localStorage.setItem('access_token', result.accessToken);
      localStorage.setItem('user', JSON.stringify(result.user));
      return { success: true, redirectTo: '/' };
    } catch (error: unknown) {
      return {
        success: false,
        error: {
          message: error instanceof Error ? error.message : 'Không thể kết nối máy chủ',
          name: 'Auth Error',
        },
      };
    }
  },

  logout: async () => {
    try {
      const api = electronApi();
      if (!api) throw new Error('Desktop authentication bridge is unavailable');
      const result: unknown = await api.invoke('auth:logout');
      if (
        typeof result !== 'object'
        || result === null
        || (result as { success?: unknown }).success !== true
      ) {
        throw new Error('Desktop rejected logout while a browser session is still active');
      }
      localStorage.removeItem('access_token');
      localStorage.removeItem('user');
      return { success: true, redirectTo: '/login' };
    } catch (error: unknown) {
      return {
        success: false,
        error: {
          message: error instanceof Error ? error.message : 'Unable to log out safely',
          name: 'Logout Error',
        },
      };
    }
  },

  check: async () => {
    try {
      if (!localStorage.getItem('access_token')) await refreshAccessToken();
      await gatewayClient.get('/auth/me');
      return { authenticated: true };
    } catch {
      return { authenticated: false, redirectTo: '/login' };
    }
  },

  getPermissions: async () => readStoredUser()?.role ?? null,
  getIdentity: async () => readStoredUser(),
  onError: async (error) => error?.status === 401
    ? { logout: true, redirectTo: '/login' }
    : { error },
};
