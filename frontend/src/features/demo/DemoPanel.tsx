import { useState } from 'react';
import { useNavigate } from 'react-router';
import { ExternalLink, FlaskConical, Gauge, PlayCircle, RotateCcw, ServerCrash, UserRound } from 'lucide-react';
import { toast } from 'sonner';
import { useDemoSettings, useResetDemo, useUpdateDemoSettings } from '@/api/hooks';
import type { ProductCode, Purpose } from '@/api/types';
import { useAuth } from '@/app/auth';
import { useStartApplication } from '@/app/useStartApplication';
import { USERS } from '@/mocks/data/personas';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Separator } from '@/shared/ui/separator';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import { Switch } from '@/shared/ui/switch';
import { cn } from '@/shared/lib/utils';
import { AssistantStatusCard } from './AssistantStatusCard';

export const DEMO_ENABLED = import.meta.env.VITE_DEMO_MODE !== 'false';

/**
 * Демо-панель для жюри: смена персоны в один клик, подсказка сценария,
 * имитация сбоя БКИ, ускорение конвейера, сброс данных.
 * Включается переменной VITE_DEMO_MODE (по умолчанию включена).
 */
export function DemoPanel({ dark = false }: { dark?: boolean }) {
  const [open, setOpen] = useState(false);
  const { session, login, setCompanyId } = useAuth();
  const navigate = useNavigate();
  const { data: settings } = useDemoSettings();
  const update = useUpdateDemoSettings();
  const reset = useResetDemo();
  const { start, isPending } = useStartApplication();
  if (!DEMO_ENABLED) return null;

  const me = USERS.find((u) => u.id === session?.user.id);

  const loginAs = async (email: string) => {
    try {
      const s = await login(email, 'demo');
      navigate(s.user.role === 'analyst' ? '/bank' : '/app');
      toast.success(`Вы вошли как ${s.user.fullName}`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const runScenario = async () => {
    const sg = me?.persona?.suggested;
    if (!sg || !me) return;
    setOpen(false);
    setCompanyId(me.memberships[0].companyId);
    await start({ productCode: sg.productCode as ProductCode, amount: sg.amount, termMonths: sg.termMonths, purpose: sg.purpose as Purpose }, me.memberships[0].companyId);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Демо-режим"
        className={cn(
          'flex h-10 items-center gap-1.5 rounded-full border border-dashed px-3 max-sm:w-10 max-sm:justify-center max-sm:px-0 text-sm font-semibold transition-colors cursor-pointer',
          dark ? 'border-white/30 text-white hover:bg-white/10' : 'border-foreground/30 hover:bg-muted',
        )}
      >
        <FlaskConical className="size-4" /> <span className="hidden sm:inline">Демо</span>
      </button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left" className="w-full sm:max-w-sm overflow-y-auto" aria-describedby="demo-desc">
          <SheetHeader>
            <SheetTitle className="flex items-center gap-2"><FlaskConical className="size-4" /> Демо-режим</SheetTitle>
            <SheetDescription id="demo-desc">
              Панель для проверки прототипа. Данные синтетические, {import.meta.env.VITE_API_MODE === 'http' ? 'хранятся в базе стенда' : 'хранятся в этом браузере'}.
            </SheetDescription>
          </SheetHeader>
          <div className="space-y-5 p-5">
            {me?.persona && (
              <div className="rounded-2xl border bg-surface p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Сейчас: {me.fullName}</p>
                <p className="mt-1 text-sm font-semibold">{me.persona.company}</p>
                <p className="mt-2 text-sm"><span className="text-muted-foreground">Сценарий:</span> {me.persona.scenario}</p>
                <p className="mt-1 text-sm"><span className="text-muted-foreground">Ожидаемо:</span> {me.persona.expected}</p>
                {me.persona.suggested && (
                  <Button size="sm" className="mt-3 w-full" onClick={runScenario} disabled={isPending}>
                    <PlayCircle /> Начать заявку с этими параметрами
                  </Button>
                )}
              </div>
            )}

            <div>
              <p className="mb-2 flex items-center gap-2 text-sm font-semibold"><UserRound className="size-4" /> Войти как</p>
              <div className="space-y-1.5">
                {USERS.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => loginAs(u.email)}
                    className={cn('flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-sm hover:bg-muted cursor-pointer', u.id === me?.id && 'border-primary bg-primary/5')}
                  >
                    <span className="min-w-0">
                      <span className="block font-medium">{u.persona?.label} · {u.fullName}</span>
                      <span className="block truncate text-xs text-muted-foreground">{u.persona?.expected}</span>
                    </span>
                    <Badge variant={u.persona?.tone ?? 'neutral'} className="shrink-0">{u.role === 'analyst' ? 'банк' : 'клиент'}</Badge>
                  </button>
                ))}
              </div>
              <Button
                variant="outline"
                size="sm"
                className="mt-2 w-full"
                onClick={() => window.open('/login?as=analyst@demo.ru', '_blank', 'noopener')}
              >
                <ExternalLink /> Кабинет аналитика в новой вкладке
              </Button>
              <p className="mt-1.5 text-[11px] text-muted-foreground">У каждой вкладки своя сессия: решение аналитика сразу появится у клиента.</p>
              <Button variant="outline" size="sm" className="mt-2 w-full" onClick={() => window.open('/studio', '_blank', 'noopener')}>
                <FlaskConical /> Студия данных: создать своего клиента
              </Button>
            </div>

            <Separator />

            <div className="space-y-4">
              <label className="flex items-start justify-between gap-3">
                <span>
                  <span className="flex items-center gap-2 text-sm font-semibold"><ServerCrash className="size-4" /> БКИ недоступно</span>
                  <span className="block text-xs text-muted-foreground">Заявка не падает: конвейер повторяет запрос с увеличением задержки</span>
                </span>
                <Switch checked={!!settings?.bkiDown} onCheckedChange={(v) => update.mutate({ bkiDown: v })} aria-label="БКИ недоступно" />
              </label>
              <div>
                <p className="flex items-center gap-2 text-sm font-semibold"><Gauge className="size-4" /> Скорость конвейера</p>
                <div className="mt-2 flex gap-1.5">
                  {([1, 3, 10] as const).map((s) => (
                    <Button key={s} size="sm" variant={settings?.speed === s ? 'dark' : 'outline'} onClick={() => update.mutate({ speed: s })}>
                      ×{s}
                    </Button>
                  ))}
                </div>
              </div>
            </div>

            <Separator />

            {session?.user.role === 'client' && (
              <>
                <AssistantStatusCard open={open} />
                <Separator />
              </>
            )}

            <Button
              variant="outline"
              className="w-full"
              onClick={async () => {
                await reset.mutateAsync();
                toast.success('Демо-данные сброшены');
                navigate(session?.user.role === 'analyst' ? '/bank' : '/app');
              }}
            >
              <RotateCcw /> Сбросить демо-данные
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
