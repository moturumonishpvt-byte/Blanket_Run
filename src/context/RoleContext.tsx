import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { fetchAuthSession, fetchUserAttributes, signOut as amplifySignOut } from 'aws-amplify/auth';
import { useQueryClient } from '@tanstack/react-query';
import type { UserRole } from '../types';
import { getAuthConfig, resolveRoleFromGroups } from '../lib/auth';

export interface ActiveActor {
  sub: string;
  role: UserRole;
  name: string;
  title: string;
  email: string;
  groups: string[];
  volunteerId?: string;
  shelterId?: string;
}

const ROLE_TITLES: Record<UserRole, string> = {
  admin: 'Operations Administrator',
  donor: 'Verified Donor',
  shelter: 'Shelter Coordinator',
  volunteer: 'Dispatch Volunteer',
};

interface RoleContextValue {
  role: UserRole;
  actor: ActiveActor;
  isAuthenticated: boolean;
  isLoading: boolean;
  isConfigured: boolean;
  authError: string | null;
  signOut: () => Promise<void>;
  refreshSession: () => Promise<UserRole | null>;
}

const UNAUTH_ACTOR: ActiveActor = {
  sub: '',
  role: 'donor',
  name: 'Guest',
  title: 'Not signed in',
  email: '',
  groups: [],
};

const RoleContext = createContext<RoleContextValue | null>(null);

export function RoleProvider({ children }: { children: React.ReactNode }) {
  const client = useQueryClient();
  const { configured } = getAuthConfig();
  const [actor, setActor] = useState<ActiveActor>(UNAUTH_ACTOR);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoading, setIsLoading] = useState(configured);
  const [authError, setAuthError] = useState<string | null>(null);

  const refreshSession = useCallback(async (): Promise<UserRole | null> => {
    if (!configured) {
      setIsAuthenticated(false);
      setActor(UNAUTH_ACTOR);
      setIsLoading(false);
      return null;
    }

    setIsLoading(true);
    try {
      const session = await fetchAuthSession();
      const accessToken = session.tokens?.accessToken;
      if (!accessToken) {
        setIsAuthenticated(false);
        setActor(UNAUTH_ACTOR);
        setAuthError(null);
        return null;
      }

      const payload = accessToken.payload;
      const sub = typeof payload.sub === 'string' ? payload.sub : '';
      const rawGroups = payload['cognito:groups'];
      const groups = Array.isArray(rawGroups)
        ? rawGroups.filter((g): g is string => typeof g === 'string')
        : [];
      const resolvedRole = resolveRoleFromGroups(groups);

      if (!sub || !resolvedRole) {
        setIsAuthenticated(false);
        setActor(UNAUTH_ACTOR);
        setAuthError('Signed-in account has no recognized Blanket Run Cognito group.');
        return null;
      }

      let email = '';
      let displayName = typeof payload.username === 'string' ? payload.username : sub;
      try {
        const attrs = await fetchUserAttributes();
        email = attrs.email || '';
        displayName = attrs.name || attrs.email || displayName;
      } catch {
        // Attributes are display-only; identity remains `sub` from verified access token.
      }

      setActor({
        sub,
        role: resolvedRole,
        name: displayName,
        title: ROLE_TITLES[resolvedRole],
        email,
        groups,
        volunteerId: resolvedRole === 'volunteer' ? sub : undefined,
        shelterId: resolvedRole === 'shelter' ? sub : undefined,
      });
      client.clear();
      setIsAuthenticated(true);
      setAuthError(null);
      return resolvedRole;
    } catch {
      setIsAuthenticated(false);
      setActor(UNAUTH_ACTOR);
      setAuthError('Your session expired. Please sign in again.');
      return null;
    } finally {
      setIsLoading(false);
    }
  }, [configured, client]);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  const signOut = useCallback(async () => {
    try {
      if (configured) {
        await amplifySignOut();
      }
    } finally {
      client.clear();
      setIsAuthenticated(false);
      setActor(UNAUTH_ACTOR);
      setAuthError(null);
    }
  }, [configured, client]);

  useEffect(() => {
    let expired = false;
    const expire = () => {
      if (!expired && isAuthenticated) {
        expired = true;
        void signOut().finally(() => setAuthError('Session expired. Please sign in again.'));
      }
    };
    window.addEventListener('blanket-session-expired', expire);
    const unsubscribe = client.getQueryCache().subscribe(({ query }) => {
      const error = query.state.error as { status?: number } | null;
      if (error?.status === 401) expire();
    });
    return () => {
      window.removeEventListener('blanket-session-expired', expire);
      unsubscribe();
    };
  }, [client, isAuthenticated, signOut]);

  return (
    <RoleContext.Provider
      value={{
        role: actor.role,
        actor,
        isAuthenticated,
        isLoading,
        isConfigured: configured,
        authError,
        signOut,
        refreshSession,
      }}
    >
      {children}
    </RoleContext.Provider>
  );
}

export function useRole() {
  const ctx = useContext(RoleContext);
  if (!ctx) throw new Error('useRole must be used within RoleProvider');
  return ctx;
}
