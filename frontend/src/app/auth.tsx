import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, setUnauthorizedHandler, tokenStorage } from '@/api/client';
import type { CompanyShort, Session } from '@/api/types';

interface AuthValue {
  session: Session | null;
  loading: boolean;
  company: CompanyShort | null;
  setCompanyId: (id: string) => void;
  login: (email: string, password: string) => Promise<Session>;
  logout: () => void;
}

const AuthContext = createContext<AuthValue | null>(null);
const companyKey = (userId: string) => `alfa-company:${userId}`;

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(() => !!tokenStorage.get());
  const [companyId, setCompanyIdState] = useState<string | null>(null);
  // «Поколение» сессии: ответ /auth/me для старой сессии не должен перезаписать новый вход
  const generation = useRef(0);

  const applySession = useCallback((s: Session) => {
    setSession(s);
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(companyKey(s.user.id));
    } catch {
      /* noop */
    }
    setCompanyIdState(s.companies.find((c) => c.id === stored)?.id ?? s.companies[0]?.id ?? null);
  }, []);

  const logout = useCallback(() => {
    generation.current += 1;
    tokenStorage.clear();
    setSession(null);
    setCompanyIdState(null);
    qc.clear();
  }, [qc]);

  useEffect(() => {
    setUnauthorizedHandler(logout);
    if (!tokenStorage.get()) return;
    const g = generation.current;
    api
      .get<Session>('/auth/me')
      .then((s) => {
        if (g === generation.current) applySession(s);
      })
      .catch(() => {
        if (g === generation.current) tokenStorage.clear();
      })
      .finally(() => setLoading(false));
  }, [applySession, logout]);

  const login = useCallback(
    async (email: string, password: string) => {
      const s = await api.post<Session>('/auth/login', { email, password });
      generation.current += 1;
      await qc.cancelQueries();
      qc.clear();
      tokenStorage.set(s.token);
      applySession(s);
      return s;
    },
    [applySession, qc],
  );

  const setCompanyId = useCallback(
    (id: string) => {
      setCompanyIdState(id);
      if (session) {
        try {
          localStorage.setItem(companyKey(session.user.id), id);
        } catch {
          /* noop */
        }
      }
    },
    [session],
  );

  const value = useMemo<AuthValue>(
    () => ({
      session,
      loading,
      company: session?.companies.find((c) => c.id === companyId) ?? null,
      setCompanyId,
      login,
      logout,
    }),
    [session, loading, companyId, setCompanyId, login, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth вне AuthProvider');
  return ctx;
}

/** Текущая компания в кабинете клиента (гарантированно есть внутри ClientShell) */
// eslint-disable-next-line react-refresh/only-export-components
export function useCompany() {
  const { company } = useAuth();
  if (!company) throw new Error('Компания не выбрана');
  return company;
}
