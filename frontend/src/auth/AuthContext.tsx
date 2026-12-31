import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { api, AuthApi, TOKEN_KEY } from '../api';
import type { User } from '../api/types';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string, factor?: string) => Promise<boolean>;
  register: (input: {
    fullName: string;
    email: string;
    password: string;
  }) => Promise<void>;
  acceptInvite: (
    token: string,
    fullName: string,
    password: string,
  ) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      setUser(await AuthApi.me());
    } catch {
      localStorage.removeItem(TOKEN_KEY);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const onStorage = (event: StorageEvent) => {
      if (event.key === TOKEN_KEY || event.key === null) window.location.reload();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [refresh]);

  const login = useCallback(async (email: string, password: string, factor?: string) => {
    const res = await AuthApi.login(email, password, factor);
    if ("requiresFactor" in res) return false;
    localStorage.setItem(TOKEN_KEY, res.accessToken);
    setUser(res.user);
    return true;
  }, []);

  const register = useCallback(
    async (input: {
      fullName: string;
      email: string;
      password: string;
    }) => {
      const res = await AuthApi.register(input);
      localStorage.setItem(TOKEN_KEY, res.accessToken);
      setUser(res.user);
    },
    [],
  );

  const acceptInvite = useCallback(
    async (token: string, fullName: string, password: string) => {
      const res = await AuthApi.acceptInvite({ token, fullName, password });
      localStorage.setItem(TOKEN_KEY, res.accessToken);
      setUser(res.user);
    },
    [],
  );

  const logout = useCallback(async () => {
    if (localStorage.getItem(TOKEN_KEY)) {
      try { await api.post('/security/logout', {}, { timeout: 5000 }); }
      catch { /* Always clear local credentials, even when offline. */ }
    }
    localStorage.removeItem(TOKEN_KEY);
    queryClient.clear();
    setUser(null);
  }, [queryClient]);

  const value = useMemo(
    () => ({ user, loading, login, register, acceptInvite, logout, refresh }),
    [user, loading, login, register, acceptInvite, logout, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
