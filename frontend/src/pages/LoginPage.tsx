import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { ArrowLeft, ArrowRight, FlaskConical, Loader2, LogIn } from 'lucide-react';
import { toast } from 'sonner';
import type { Session } from '@/api/types';
import { useAuth } from '@/app/auth';
import { safeNext } from '@/app/authRedirect';
import { intentStorage } from '@/app/intent';
import { api } from '@/api/client';
import type { Application } from '@/api/types';
import { USERS } from '@/mocks/data/personas';
import { Logo } from '@/shared/components/Logo';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Label } from '@/shared/ui/label';
import { cn } from '@/shared/lib/utils';
import { firstName } from '@/shared/lib/person';

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const auto = useRef(false);

  const afterLogin = async (s: Session) => {
    if (s.user.role === 'analyst') return navigate('/bank', { replace: true });
    const intent = intentStorage.take();
    if (intent && s.companies[0]) {
      const app = await api.post<Application>('/applications', { companyId: s.companies[0].id, ...intent });
      return navigate(`/app/apply/${app.id}`, { replace: true });
    }
    navigate(safeNext(params.get('next'), s.user.id), { replace: true });
  };

  const doLogin = async (e: string, p: string) => {
    setError(null);
    setPending(e);
    try {
      const s = await login(e, p);
      toast.success(`Здравствуйте, ${firstName(s.user.fullName)}!`);
      await afterLogin(s);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPending(null);
    }
  };

  // ?as=analyst@demo.ru — быстрый вход из демо-панели в новой вкладке
  useEffect(() => {
    const as = params.get('as');
    if (as && !auto.current) {
      auto.current = true;
      void doLogin(as, 'demo');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="grid min-h-screen lg:grid-cols-[1fr_1.1fr]">
      <div className="flex flex-col px-6 py-8 sm:px-12">
        <div className="flex items-center justify-between">
          <Logo />
          <Button variant="ghost" size="sm" asChild><Link to="/"><ArrowLeft /> На главную</Link></Button>
        </div>
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
          <h1 className="text-3xl font-black">Вход в кабинет</h1>
          <p className="mt-2 text-sm text-muted-foreground">Для проверки прототипа выберите демо-аккаунт справа или введите email и пароль <b>demo</b>.</p>
          <form
            className="mt-8 space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void doLogin(email, password);
            }}
          >
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input id="email" type="email" maxLength={254} autoComplete="username" placeholder="coffee@demo.ru" value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={!!error || undefined} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Пароль</Label>
              <Input id="password" type="password" maxLength={128} autoComplete="current-password" placeholder="demo" value={password} onChange={(e) => setPassword(e.target.value)} aria-invalid={!!error || undefined} required />
            </div>
            {error && <p className="text-sm text-st-negative" role="alert">{error}</p>}
            <Button type="submit" size="lg" className="w-full" disabled={!!pending}>
              {pending === email ? <Loader2 className="animate-spin" /> : <LogIn />} Войти
            </Button>
            <p className="text-center text-xs text-muted-foreground">
              Входя, вы соглашаетесь с{' '}
              <Link to="/privacy" className="font-medium text-foreground underline underline-offset-4 hover:no-underline">условиями обработки персональных данных</Link>
            </p>
          </form>
        </div>
      </div>

      <div className="bg-surface px-6 py-10 sm:px-12 lg:border-l lg:py-16">
        <p className="text-xs font-bold uppercase tracking-wider text-primary">Демо-аккаунты</p>
        <h2 className="mt-2 text-2xl font-black">Каждая персона — своя ветка процесса</h2>
        <p className="mt-2 max-w-lg text-sm text-muted-foreground">Синтетические компании с заранее известным исходом. Нажмите на карточку, чтобы войти.</p>
        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          {USERS.map((u) => (
            <button
              key={u.id}
              type="button"
              onClick={() => doLogin(u.email, 'demo')}
              disabled={!!pending}
              className={cn('group flex flex-col rounded-2xl border bg-card p-4 text-left transition-all hover:-translate-y-0.5 hover:shadow-lg cursor-pointer disabled:opacity-60', u.role === 'analyst' && 'sm:col-span-2 bg-alfa-dark text-white border-alfa-dark')}
            >
              <div className="flex items-center justify-between gap-2">
                <Badge variant={u.persona?.tone ?? 'neutral'}>{u.persona?.label}</Badge>
                {pending === u.email ? <Loader2 className="size-4 animate-spin" /> : <ArrowRight className="size-4 opacity-40 transition-transform group-hover:translate-x-0.5 group-hover:opacity-100" />}
              </div>
              <p className="mt-3 font-semibold">{u.fullName}</p>
              <p className={cn('text-xs', u.role === 'analyst' ? 'text-neutral-400' : 'text-muted-foreground')}>{u.persona?.company}</p>
              <p className="mt-3 text-sm leading-snug"><span className={u.role === 'analyst' ? 'text-neutral-400' : 'text-muted-foreground'}>Итог: </span>{u.persona?.expected}</p>
              <p className={cn('mt-2 text-[11px]', u.role === 'analyst' ? 'text-neutral-500' : 'text-muted-foreground')}>{u.email}</p>
            </button>
          ))}
        </div>
        {import.meta.env.VITE_DEMO_MODE !== 'false' && import.meta.env.VITE_API_MODE !== 'mock' && (
          <Link to="/studio" className="mt-3 flex items-center gap-3 rounded-2xl border border-dashed bg-card p-4 text-left transition-colors hover:border-primary">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><FlaskConical className="size-5" /></span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">Создать своего клиента</span>
              <span className="block text-xs text-muted-foreground">Студия синтетических данных: свой бизнес, обороты, кредитная история — и сразу видно, что решит банк</span>
            </span>
            <ArrowRight className="size-4 text-muted-foreground" />
          </Link>
        )}
      </div>
    </div>
  );
}
