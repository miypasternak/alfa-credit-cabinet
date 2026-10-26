import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api, setUnauthorizedHandler, tokenStorage } from '@/api/client';
import type { CompanyShort, Session } from '@/api/types';
import { LAST_USER_KEY } from './authRedirect';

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
/**
 * Выход во всех вкладках. Токен у каждой вкладки свой (sessionStorage), поэтому о выходе вкладки сообщают друг другу:
 * BroadcastChannel, а где его нет — событие storage. Сервер при выходе отзывает все токены пользователя,
 * так что вкладка, пропустившая сигнал, выйдет при первой же проверке входа.
 */
const CHANNEL = 'alfa-auth';
const LOGOUT_KEY = 'alfa-auth-logout';
type LogoutSignal = { type: 'logout'; userId: string; at: number };

function broadcastLogout(userId: string) {
  const msg: LogoutSignal = { type: 'logout', userId, at: Date.now() };
  try {
    const ch = new BroadcastChannel(CHANNEL);
    ch.postMessage(msg);
    ch.close();
  } catch {
    /* нет BroadcastChannel — ниже запасной путь */
  }
  try {
    localStorage.setItem(LOGOUT_KEY, JSON.stringify(msg)); // другие вкладки получат событие storage
  } catch {
    /* noop */
  }
}

function onLogoutSignal(handler: (s: LogoutSignal) => void): () => void {
  let ch: BroadcastChannel | null = null;
  try {
    ch = new BroadcastChannel(CHANNEL);
    ch.onmessage = (e) => e.data?.type === 'logout' && handler(e.data as LogoutSignal);
  } catch {
    ch = null;
  }
  const onStorage = (e: StorageEvent) => {
    if (e.key !== LOGOUT_KEY || !e.newValue || ch) return; // при BroadcastChannel сигнал уже пришёл
    try {
      handler(JSON.parse(e.newValue) as LogoutSignal);
    } catch {
      /* noop */
    }
  };
  window.addEventListener('storage', onStorage);
  return () => {
    ch?.close();
    window.removeEventListener('storage', onStorage);
  };
}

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

  const sessionRef = useRef<Session | null>(null);
  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  /** Завершить вход только в этой вкладке (токен отозван, вышли в другой вкладке) */
  const endSession = useCallback(() => {
    const uid = sessionRef.current?.user.id;
    if (uid) {
      try {
        sessionStorage.setItem(LAST_USER_KEY, uid);
      } catch {
        /* noop */
      }
    }
    generation.current += 1;
    tokenStorage.clear();
    setSession(null);
    setCompanyIdState(null);
    qc.clear();
  }, [qc]);

  /** Кнопка «Выйти»: сервер отзывает все токены пользователя, остальные вкладки выходят сразу */
  const logout = useCallback(() => {
    const userId = sessionRef.current?.user.id;
    if (tokenStorage.get()) api.post('/auth/logout').catch(() => {}); // токен уже прочитан в запрос — можно стирать
    if (userId) broadcastLogout(userId);
    endSession();
  }, [endSession]);

  // сигнал из другой вкладки: выходим, только если там был тот же пользователь
  useEffect(
    () =>
      onLogoutSignal((sig) => {
        if (sessionRef.current?.user.id !== sig.userId) return;
        endSession();
        toast.info('Вы вышли из кабинета в другой вкладке', { description: 'Войдите снова, чтобы продолжить.' });
      }),
    [endSession],
  );

  // вкладка, которая спала и могла пропустить сигнал, проверяет вход, когда к ней вернулись (не чаще раза в 20 с)
  useEffect(() => {
    let last = 0;
    const check = () => {
      if (document.visibilityState !== 'visible' || !sessionRef.current || Date.now() - last < 20_000) return;
      last = Date.now();
      api.get('/auth/me').catch(() => {}); // 401 завершит вход через обработчик ниже
    };
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    return () => {
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
    };
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(endSession);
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
  }, [applySession, endSession]);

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
