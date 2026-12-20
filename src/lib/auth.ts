import { Amplify } from 'aws-amplify';
import type { UserRole } from '../types';

export const COGNITO_GROUP_TO_ROLE: Record<string, UserRole> = {
  Admins: 'admin',
  Shelters: 'shelter',
  Volunteers: 'volunteer',
  Donors: 'donor',
};

const ROLE_PRIORITY: UserRole[] = ['admin', 'shelter', 'volunteer', 'donor'];

export const ROLE_DEFAULT_ROUTE: Record<UserRole, string> = {
  admin: '/app',
  donor: '/app/donor',
  shelter: '/app/shelter',
  volunteer: '/app/volunteer',
};

export function getAuthConfig() {
  const userPoolId = import.meta.env.VITE_COGNITO_USER_POOL_ID || '';
  const userPoolClientId = import.meta.env.VITE_COGNITO_USER_POOL_CLIENT_ID || '';
  const region = import.meta.env.VITE_AWS_REGION || 'ap-southeast-2';
  const configured = Boolean(userPoolId && userPoolClientId);
  return { userPoolId, userPoolClientId, region, configured };
}

export function configureAmplifyAuth(): boolean {
  const { userPoolId, userPoolClientId, configured } = getAuthConfig();
  if (!configured) {
    return false;
  }
  Amplify.configure({
    Auth: {
      Cognito: {
        userPoolId,
        userPoolClientId,
        loginWith: {
          email: true,
        },
      },
    },
  });
  return true;
}

export function resolveRoleFromGroups(groups: unknown): UserRole | null {
  if (!Array.isArray(groups)) return null;
  const matched = new Set<UserRole>();
  for (const g of groups) {
    if (typeof g === 'string' && g in COGNITO_GROUP_TO_ROLE) {
      matched.add(COGNITO_GROUP_TO_ROLE[g]);
    }
  }
  for (const role of ROLE_PRIORITY) {
    if (matched.has(role)) return role;
  }
  return null;
}
