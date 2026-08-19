import type { AccessControlProvider } from '@refinedev/core';
import { UserRole } from '@shared/constants/enums';

interface StoredUser {
  role: UserRole;
}

const readRole = (): UserRole | null => {
  const serialized = localStorage.getItem('user');
  if (!serialized) return null;
  try {
    const candidate = JSON.parse(serialized) as Partial<StoredUser>;
    return candidate.role && Object.values(UserRole).includes(candidate.role) ? candidate.role : null;
  } catch {
    return null;
  }
};

const readActions = new Set(['list', 'show', 'getList', 'getOne']);
const operatorActions = new Set([...readActions, 'launch', 'stop', 'run', 'edit']);
const managerResources = new Set(['profiles', 'proxies', 'groups', 'audit-logs', 'sync', 'sessions']);

export const accessControlProvider: AccessControlProvider = {
  can: async ({ resource, action }) => {
    const role = readRole();
    if (!role) return { can: false, reason: 'Authentication is required' };
    if (role === UserRole.ADMIN) return { can: true };

    if (role === UserRole.MANAGER) {
      if (resource === 'users' || resource === 'settings') {
        return {
          can: false,
          reason: 'Managers cannot administer users or global system settings',
        };
      }
      return {
        can: resource !== undefined && managerResources.has(resource),
        reason: 'Resource not accessible by Manager',
      };
    }

    if (role === UserRole.OPERATOR) {
      if (resource === 'profiles') {
        return {
          can: operatorActions.has(action),
          reason: 'Operators can only view, launch, stop or update cookies/notes on assigned profiles',
        };
      }
      if (resource === 'groups' || resource === 'proxies') {
        return {
          can: readActions.has(action),
          reason: 'Operators have read-only access to groups and proxies',
        };
      }
      return {
        can: false,
        reason: 'Resource not accessible by Operator',
      };
    }

    // VIEWER: Read-only access
    if (role === UserRole.VIEWER) {
      const allowedResources = new Set(['profiles', 'groups', 'proxies', 'sessions', 'analytics']);
      const isAllowed = resource !== undefined && allowedResources.has(resource) && readActions.has(action);
      return {
        can: isAllowed,
        reason: 'Viewer role has read-only access and cannot launch or modify data',
      };
    }

    return {
      can: false,
      reason: 'Unknown user role',
    };
  },
  options: {
    buttons: { enableAccessControl: true, hideIfUnauthorized: true },
  },
};
