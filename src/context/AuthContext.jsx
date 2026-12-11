import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ROLE_HOME_ROUTES, authApi } from '../services/api';

const AuthContext = createContext(null);

function resolveUserDisplay(user) {
  if (!user) return null;
  const trimmedName = typeof user.fullName === 'string' ? user.fullName.trim() : '';
  return {
    ...user,
    fullName: trimmedName || user.email,
  };
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [isInitializing, setIsInitializing] = useState(true);

  useEffect(() => {
    let active = true;
    async function restoreSession() {
      try {
        const stored = await authApi.getCurrentSession();
        if (active) {
          setSession(stored);
        }
      } finally {
        if (active) {
          setIsInitializing(false);
        }
      }
    }
    restoreSession();
    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async (credentials) => {
    const nextSession = await authApi.login(credentials);
    setSession(nextSession);
    return nextSession;
  }, []);

  const register = useCallback(async (payload) => {
    const nextSession = await authApi.register(payload);
    setSession(nextSession);
    return nextSession;
  }, []);

  const logout = useCallback(async () => {
    await authApi.logout();
    setSession(null);
  }, []);

  const resolvedUser = useMemo(() => resolveUserDisplay(session?.user ?? null), [session?.user]);
  const homeRoute = useMemo(
    () => ROLE_HOME_ROUTES[resolvedUser?.role] || '/login',
    [resolvedUser?.role]
  );

  const value = useMemo(
    () => ({
      user: resolvedUser,
      role: resolvedUser?.role || null,
      homeRoute,
      token: session?.token ?? null,
      isAuthenticated: Boolean(session?.token && resolvedUser),
      isInitializing,
      login,
      register,
      logout,
    }),
    [resolvedUser, homeRoute, session?.token, isInitializing, login, register, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth debe utilizarse dentro de un AuthProvider.');
  }
  return context;
}
