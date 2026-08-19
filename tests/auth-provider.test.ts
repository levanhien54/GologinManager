import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UserRole } from '../src/shared/constants/enums';

const authMocks = vi.hoisted(() => ({
  invoke: vi.fn(),
}));

vi.mock('../src/desktop/renderer/src/providers/http-auth', () => ({
  attachAuthInterceptors: vi.fn(),
  electronApi: () => ({ invoke: authMocks.invoke }),
  refreshAccessToken: vi.fn(),
}));

import { customAuthProvider } from '../src/desktop/renderer/src/providers/auth-provider';
import { accessControlProvider } from '../src/desktop/renderer/src/providers/access-control-provider';

function createStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => { values.delete(key); },
    setItem: (key, value) => { values.set(key, value); },
  };
}

beforeEach(() => {
  authMocks.invoke.mockReset();
  vi.stubGlobal('localStorage', createStorage());
  localStorage.setItem('access_token', 'access-token');
  localStorage.setItem('user', JSON.stringify({ id: 'user-1', role: UserRole.ADMIN }));
});

describe('renderer logout boundary', () => {
  it('keeps renderer credentials when main blocks logout', async () => {
    authMocks.invoke.mockRejectedValue(new Error('session state is not durable'));

    const result = await customAuthProvider.logout?.({});

    expect(result).toMatchObject({ success: false });
    expect(localStorage.getItem('access_token')).toBe('access-token');
    expect(localStorage.getItem('user')).not.toBeNull();
  });

  it('clears renderer credentials only after main confirms logout', async () => {
    authMocks.invoke.mockResolvedValue({ success: true });

    const result = await customAuthProvider.logout?.({});

    expect(result).toMatchObject({ success: true, redirectTo: '/login' });
    expect(localStorage.getItem('access_token')).toBeNull();
    expect(localStorage.getItem('user')).toBeNull();
  });
});

describe('accessControlProvider RBAC matrix', () => {
  it('grants full access to ADMIN role', async () => {
    localStorage.setItem('user', JSON.stringify({ id: 'admin-1', role: UserRole.ADMIN }));

    expect(await accessControlProvider.can({ resource: 'users', action: 'create' })).toEqual({ can: true });
    expect(await accessControlProvider.can({ resource: 'profiles', action: 'delete' })).toEqual({ can: true });
    expect(await accessControlProvider.can({ resource: 'settings', action: 'edit' })).toEqual({ can: true });
  });

  it('allows MANAGER to manage profiles, proxies, groups, audit-logs but blocks users and settings', async () => {
    localStorage.setItem('user', JSON.stringify({ id: 'manager-1', role: UserRole.MANAGER }));

    expect(await accessControlProvider.can({ resource: 'profiles', action: 'create' })).toEqual({ can: true, reason: 'Resource not accessible by Manager' });
    expect(await accessControlProvider.can({ resource: 'proxies', action: 'delete' })).toEqual({ can: true, reason: 'Resource not accessible by Manager' });
    expect(await accessControlProvider.can({ resource: 'groups', action: 'edit' })).toEqual({ can: true, reason: 'Resource not accessible by Manager' });
    expect(await accessControlProvider.can({ resource: 'users', action: 'list' })).toEqual({ can: false, reason: 'Managers cannot administer users or global system settings' });
    expect(await accessControlProvider.can({ resource: 'settings', action: 'edit' })).toEqual({ can: false, reason: 'Managers cannot administer users or global system settings' });
  });

  it('allows OPERATOR to view, launch, stop and edit assigned profiles, but restricts other resources', async () => {
    localStorage.setItem('user', JSON.stringify({ id: 'operator-1', role: UserRole.OPERATOR }));

    expect(await accessControlProvider.can({ resource: 'profiles', action: 'launch' })).toEqual({ can: true, reason: 'Operators can only view, launch, stop or update cookies/notes on assigned profiles' });
    expect(await accessControlProvider.can({ resource: 'profiles', action: 'stop' })).toEqual({ can: true, reason: 'Operators can only view, launch, stop or update cookies/notes on assigned profiles' });
    expect(await accessControlProvider.can({ resource: 'profiles', action: 'edit' })).toEqual({ can: true, reason: 'Operators can only view, launch, stop or update cookies/notes on assigned profiles' });
    expect(await accessControlProvider.can({ resource: 'groups', action: 'list' })).toEqual({ can: true, reason: 'Operators have read-only access to groups and proxies' });
    expect(await accessControlProvider.can({ resource: 'users', action: 'list' })).toEqual({ can: false, reason: 'Resource not accessible by Operator' });
    expect(await accessControlProvider.can({ resource: 'proxies', action: 'create' })).toEqual({ can: false, reason: 'Operators have read-only access to groups and proxies' });
  });

  it('restricts VIEWER to read-only access and blocks launch/create/delete', async () => {
    localStorage.setItem('user', JSON.stringify({ id: 'viewer-1', role: UserRole.VIEWER }));

    expect(await accessControlProvider.can({ resource: 'profiles', action: 'list' })).toEqual({ can: true, reason: 'Viewer role has read-only access and cannot launch or modify data' });
    expect(await accessControlProvider.can({ resource: 'proxies', action: 'list' })).toEqual({ can: true, reason: 'Viewer role has read-only access and cannot launch or modify data' });
    expect(await accessControlProvider.can({ resource: 'profiles', action: 'launch' })).toEqual({ can: false, reason: 'Viewer role has read-only access and cannot launch or modify data' });
    expect(await accessControlProvider.can({ resource: 'profiles', action: 'delete' })).toEqual({ can: false, reason: 'Viewer role has read-only access and cannot launch or modify data' });
    expect(await accessControlProvider.can({ resource: 'users', action: 'list' })).toEqual({ can: false, reason: 'Viewer role has read-only access and cannot launch or modify data' });
  });
});
