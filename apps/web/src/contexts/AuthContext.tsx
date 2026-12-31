'use client';

import type { AppRole } from '@aura/shared';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { apiClient, ApiClientError } from '@/lib/api-client';

export interface AuthUser {
  id: number;
  organizationId: number;
  organizationName: string;
  branchId: number | null;
  username: string | null;
  email: string;
  phone: string | null;
  firstName: string;
  lastName: string;
  role: AppRole;
  isActive: boolean;
  isVerified: boolean;
  onboardingCompleted: boolean;
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  refreshUser: () => Promise<AuthUser | null>;
  setUser: (user: AuthUser | null) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/** Provides verified server-backed session state across the application. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async (): Promise<AuthUser | null> => {
    try {
      const res = await apiClient.get<{ user: AuthUser }>('/auth/me');
      setUser(res.user);
      return res.user;
    } catch (err) {
      if (err instanceof ApiClientError && (err.status === 401 || err.status === 403)) {
        setUser(null);
        return null;
      }
      setUser((prev) => prev ?? null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  const logout = useCallback(async () => {
    try {
      await apiClient.post('/auth/logout', undefined, { skipRefresh: true });
    } catch {
      // Clear client state even if session already expired.
    } finally {
      setUser(null);
    }
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, refreshUser, setUser, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

/** Returns full auth context. */
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}

/** Returns current signed-in user or null. */
export function useAuthUser(): AuthUser | null {
  return useAuth().user;
}

/** Computes display initials for the signed-in user. */
export function getUserInitials(user: AuthUser | null): string {
  if (!user) return '?';
  const first = user.firstName.trim();
  const last = user.lastName.trim();
  if (first && last) return `${first[0]}${last[0]}`.toUpperCase();
  if (first) return first.slice(0, 2).toUpperCase();
  return user.email.slice(0, 2).toUpperCase();
}
