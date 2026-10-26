import { Link } from 'react-router';
import { AlertCircle, ArrowRight, FileText, Info, Plus, Sparkles, TrendingDown, TrendingUp, Wallet } from 'lucide-react';
import { useApplications, useFeed, useLoans, useOverview } from '@/api/hooks';
import { useAuth, useCompany } from '@/app/auth';
import { useStartApplication } from '@/app/useStartApplication';
import { ApplicationCard } from '@/entities/application/components';
import { isActive, STATUS_META } from '@/entities/application/statusMeta';
import { useAssistantPanel } from '@/features/assistant/AssistantProvider';
import { FeedCard } from '@/features/feed/FeedCard';
import { TurnoverChart } from '@/shared/components/charts';
import { EmptyState, ErrorState } from '@/shared/components/misc';
import { Button } from '@/shared/ui/button';
import { Card, CardContent } from '@/shared/ui/card';
import { Skeleton } from '@/shared/ui/skeleton';
import { formatDate, formatMoney, formatMoneyShort } from '@/shared/lib/format';
import { CashForecastCard } from '@/features/company/CashForecastCard';
import { firstName } from '@/shared/lib/person';

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'Доброй ночи' : h < 12 ? 'Доброе утро' : h < 18 ? 'Добрый день' : 'Добрый вечер';
}

export function DashboardPage() {
  const { session } = useAuth();
  const company = useCompany();
  const overview = useOverview(company.id);
  const apps = useApplications(company.id, 'active');
  const loans = useLoans(company.id);
  const feed = useFeed(company.id);
  const { open } = useAssistantPanel();
  const { start, isPending } = useStartApplication();

  const needAction = (apps.data ?? []).filter((a) => STATUS_META[a.status].needsClientAction);
  const active = (apps.data ?? []).filter((a) => isActive(a.status) && !STATUS_META[a.status].needsClientAction);
  const ov = overview.data;
  const activeLoans = (loans.data ?? []).filter((l) => l.outstanding > 0);

  return (
    <div className="space-y-6">
      <div className="animate-fade-up">
        <h1 className="text-2xl sm:text-[28px] font-extrabold">{greeting()}, {firstName(session?.user.fullName)}!</h1>
        <p className="mt-1 text-sm text-muted-foreground">{company.name} · {company.okvedName}</p>
      </div>

      {needAction.length > 0 && (
        <section aria-labelledby="need-action" className="space-y-2">
          <h2 id="need-action" className="flex items-center gap-2 text-sm font-semibold text-st-action"><AlertCircle className="size-4" /> Требует вашего действия</h2>
          {needAction.map((a) => {
            const m = STATUS_META[a.status];
            return (
              <Link key={a.id} to={a.status === 'DRAFT' ? `/app/apply/${a.id}` : `/app/applications/${a.id}`} className="group flex flex-col gap-3 rounded-2xl border border-st-action/30 bg-st-action-bg p-4 sm:flex-row sm:items-center sm:justify-between transition-shadow hover:shadow-md">
                <div>
                  <p className="font-semibold">Заявка №{a.number} · {m.title}</p>
                  <p className="text-sm text-muted-foreground">{a.productTitle}, {formatMoney(a.offer?.amount ?? a.amount)}. {m.hint}</p>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-full bg-foreground px-4 py-2 text-sm font-semibold text-background sm:self-auto">
                  {m.actionLabel} <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
                </span>
              </Link>
            );
          })}
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="min-w-0 space-y-6">
          <div className="grid gap-4 md:grid-cols-2">
            {/* Предодобренный лимит */}
            <Card className="relative overflow-hidden border-0 bg-alfa-dark text-white">
              <div className="pointer-events-none absolute -right-16 -top-16 size-48 rounded-full bg-primary/40 blur-3xl" aria-hidden />
              <CardContent className="relative flex h-full flex-col">
                {overview.isLoading ? <Skeleton className="h-28 bg-white/10" /> : ov?.preApproved ? (
                  <>
                    <p className="text-sm text-neutral-400">Вам предварительно доступно</p>
                    <p className="mt-1 text-3xl font-black tnum font-[family-name:var(--font-heading)]">до {formatMoneyShort(ov.preApproved.amount)}</p>
                    <p className="mt-2 flex gap-1.5 text-xs text-neutral-400"><Info className="mt-px size-3.5 shrink-0" />{ov.preApproved.basis}</p>
                    <div className="mt-auto flex flex-wrap gap-2 pt-5">
                      <Button disabled={isPending} onClick={() => start({ productCode: ov.preApproved!.productCode, amount: ov.preApproved!.amount, termMonths: ov.preApproved!.termMonths })}>
                        Оформить <ArrowRight />
                      </Button>
                      <Button variant="outline" className="border-white/20 bg-transparent text-white hover:bg-white/10" asChild>
                        <Link to="/app/financing">Подобрать другое</Link>
                      </Button>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="text-sm text-neutral-400">Финансирование</p>
                    <p className="mt-1 text-xl font-bold">Подберём условия под вашу задачу</p>
                    <p className="mt-2 text-xs text-neutral-400">{ov?.preApprovedUnavailableReason}</p>
                    <div className="mt-auto pt-5">
                      <Button asChild><Link to="/app/financing">Подобрать финансирование <ArrowRight /></Link></Button>
                    </div>
                  </>
                )}
              </CardContent>
            </Card>

            {/* Счёт и обороты */}
            <Card>
              <CardContent>
                {overview.error ? (
                  <div className="flex h-40 flex-col items-start justify-center gap-2">
                    <p className="font-semibold">Данные по счёту временно недоступны</p>
                    <p className="text-sm text-muted-foreground">{(overview.error as Error).message}</p>
                    <Button variant="outline" size="sm" onClick={() => overview.refetch()}>Повторить</Button>
                  </div>
                ) : overview.isLoading || !ov ? <Skeleton className="h-40" /> : (
                  <>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm text-muted-foreground">Остаток на расчётном счёте</p>
                        <p className="mt-0.5 text-2xl font-black tnum font-[family-name:var(--font-heading)]">{formatMoney(ov.accountBalance)}</p>
                      </div>
                      <span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold ${ov.turnoverTrendPct >= 0 ? 'bg-st-success-bg text-st-success' : 'bg-st-negative-bg text-st-negative'}`}>
                        {ov.turnoverTrendPct >= 0 ? <TrendingUp className="size-3.5" /> : <TrendingDown className="size-3.5" />}
                        {ov.turnoverTrendPct > 0 ? '+' : ''}{ov.turnoverTrendPct.toLocaleString('ru-RU')}% за квартал
                      </span>
                    </div>
                    <p className="mt-3 text-xs text-muted-foreground">Поступления по месяцам · в среднем {formatMoneyShort(ov.avgMonthlyInflow)}</p>
                    <TurnoverChart data={ov.turnover} height={120} />
                  </>
                )}
              </CardContent>
            </Card>
          </div>

          {ov?.cashForecast && ov.cashForecast.status !== 'unknown' && <CashForecastCard forecast={ov.cashForecast} />}

          <section>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-bold">Заявки в работе</h2>
              <Button variant="ghost" size="sm" asChild><Link to="/app/applications">Все заявки <ArrowRight /></Link></Button>
            </div>
            {apps.isLoading ? <div className="grid gap-3 md:grid-cols-2"><Skeleton className="h-36" /><Skeleton className="h-36" /></div>
              : apps.error ? <ErrorState error={apps.error} onRetry={() => apps.refetch()} />
              : active.length === 0 && needAction.length === 0 ? (
                <EmptyState icon={<FileText />} title="Активных заявок нет" description="Подберите финансирование — заявка займёт пару минут, данные компании подставятся автоматически." action={<Button asChild><Link to="/app/financing"><Plus /> Новая заявка</Link></Button>} />
              ) : active.length === 0 ? (
                <p className="rounded-2xl border border-dashed p-5 text-sm text-muted-foreground">Остальные заявки ждут вашего действия — они выше.</p>
              ) : (
                <div className="grid gap-3 md:grid-cols-2">{active.map((a) => <ApplicationCard key={a.id} app={a} />)}</div>
              )}
          </section>

          {activeLoans.length > 0 && (
            <section>
              <h2 className="mb-3 text-lg font-bold">Действующие кредиты</h2>
              <div className="grid gap-3 md:grid-cols-2">
                {activeLoans.map((l) => (
                  <Link key={l.id} to={`/app/loans/${l.id}`} className="rounded-2xl border bg-card p-5 transition-shadow hover:shadow-md">
                    <div className="flex items-center gap-3">
                      <span className="grid size-10 place-items-center rounded-xl bg-muted"><Wallet className="size-5" /></span>
                      <div>
                        <p className="font-semibold">{l.productTitle}</p>
                        <p className="text-xs text-muted-foreground">Договор {l.contractNumber}</p>
                      </div>
                    </div>
                    <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
                      <div><p className="text-xs text-muted-foreground">Остаток долга</p><p className="font-semibold tnum">{formatMoney(l.outstanding)}</p></div>
                      <div><p className="text-xs text-muted-foreground">Платёж {formatDate(l.nextPaymentDate)}</p><p className="font-semibold tnum">{formatMoney(l.nextPaymentAmount)}</p></div>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}
        </div>

        <aside className="space-y-3" aria-labelledby="feed-title">
          <div className="flex items-center justify-between">
            <h2 id="feed-title" className="text-lg font-bold">Лента для вас</h2>
            <Button variant="ghost" size="sm" asChild><Link to="/app/feed">Вся лента</Link></Button>
          </div>
          <button type="button" onClick={() => open()} className="flex w-full items-center gap-3 rounded-2xl border border-primary/20 bg-primary/5 p-4 text-left transition-colors hover:bg-primary/10 cursor-pointer">
            <Sparkles className="size-5 shrink-0 text-primary" />
            <span className="text-sm"><b>Опишите задачу своими словами</b><br /><span className="text-muted-foreground">Помощник подберёт продукт и посчитает платёж</span></span>
          </button>
          {feed.isLoading ? Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-28" />) : (feed.data ?? []).slice(0, 5).map((f) => <FeedCard key={f.id} item={f} compact />)}
        </aside>
      </div>
    </div>
  );
}

