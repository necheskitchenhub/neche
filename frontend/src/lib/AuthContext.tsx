import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { authApi, clearAuth, getCachedUser, getToken, setCachedUser, setToken } from './api';
import type { AuthUser, Role } from './api';

type AuthContextValue = {
  user: AuthUser | null;
  token: string | null;
  ready: boolean;
  login: (email: string, password: string) => Promise<AuthUser>;
  register: (name: string, email: string, password: string, phone: string, otpVerificationToken: string, birthMonth?: number, birthYear?: number) => Promise<AuthUser>;
  logout: () => void;
  refreshUser: () => Promise<AuthUser | null>;
  hasRole: (...roles: Role[]) => boolean;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setTokenState] = useState<string | null>(() => getToken());
  const [user, setUserState] = useState<AuthUser | null>(() => getCachedUser());
  const ready = true;

  // Hydrate immediately from localStorage (no blocking loading screen),
  // then verify/refresh the user profile from /api/auth/me in the background.
  // If the server returns 401, apiRequest dispatches 'neche-auth-expired' and clears auth.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!getToken()) {
        if (!cancelled) { setUserState(null); setTokenState(null); }
        return;
      }
      try {
        const me = await authApi.me();
        if (!cancelled) {
          setCachedUser(me.user);
          setUserState(me.user);
        }
      } catch {
        // Invalid/expired tokens trigger 'neche-auth-expired' in apiRequest.
        // If token is already cleared, sync React state; otherwise keep cached session during transient network errors.
        if (!cancelled && !getToken()) {
          setUserState(null);
          setTokenState(null);
        }
      }
    })();
    const onExpired = () => { setUserState(null); setTokenState(null); };
    window.addEventListener('neche-auth-expired', onExpired);
    return () => { cancelled = true; window.removeEventListener('neche-auth-expired', onExpired); };
  }, []);

  const apply = useCallback((t: string, u: AuthUser) => {
    setToken(t); setCachedUser(u); setTokenState(t); setUserState(u);
    return u;
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const res = await authApi.login(email, password);
    return apply(res.token, res.user);
  }, [apply]);

  const register = useCallback(async (name: string, email: string, password: string, phone: string, otpVerificationToken: string, birthMonth?: number, birthYear?: number) => {
    const res = await authApi.register(name, email, password, phone, otpVerificationToken, birthMonth, birthYear);
    return apply(res.token, res.user);
  }, [apply]);

  const logout = useCallback(() => {
    clearAuth(); setTokenState(null); setUserState(null);
  }, []);

  const refreshUser = useCallback(async () => {
    if (!getToken()) return null;
    const me = await authApi.me();
    setCachedUser(me.user);
    setUserState(me.user);
    return me.user;
  }, []);

  const hasRole = useCallback((...roles: Role[]) => {
    if (!user) return false;
    return user.role === 'super-admin' || roles.includes(user.role);
  }, [user]);

  return (
    <AuthContext.Provider value={{ user, token, ready, login, register, logout, refreshUser, hasRole }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

export const roleHome = (role: Role) => (role === 'customer' ? '/dashboard' : `/admin/${role}`);
