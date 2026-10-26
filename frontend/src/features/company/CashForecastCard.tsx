import { Link } from 'react-router';
import { ArrowRight, ChevronDown, ShieldAlert, ShieldCheck, TriangleAlert } from 'lucide-react';
import type { CashForecast } from '@/api/types';
import { Button } from '@/shared/ui/button';
import { Card, CardContent } from '@/shared/ui/card';
import { formatMoney, formatMoneyShort } from '@/shared/lib/format';
import { cn } from '@/shared/lib/utils';

const STATUS = {
  ok: { label: 'Запаса хватает', icon: ShieldCheck, cls: 'bg-st-success-bg text-st-success', bar: 'bg-st-success' },
  thin: { label: 'Тонкий запас', icon: ShieldAlert, cls: 'bg-st-action-bg text-st-action', bar: 'bg-st-action' },
  gap: { label: 'Возможен разрыв', icon: TriangleAlert, cls: 'bg-st-negative-bg text-st-negative', bar: 'bg-st-negative' },
} as const;

const monthLabel = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString('ru-RU', { month: 'long' }).replace(/^./, (c) => c.toUpperCase());

/**
 * Прогноз денег на счёте на 3 месяца: остаток в осторожном сценарии против резерва (две недели расходов).
 * Клиент — с подсказкой овердрафта; аналитик (compact) — без кнопки.
 */
export function CashForecastCard({ forecast, compact = false }: { forecast: CashForecast; compact?: boolean }) {
  if (forecast.status === 'unknown') {
    return compact ? <p className="text-sm text-muted-foreground">{forecast.explanation[0]}</p> : null;
  }
  const st = STATUS[forecast.status];
  const rows = [
    { key: 'now', label: 'Сейчас', value: forecast.balance },
    ...forecast.months.map((m) => ({ key: m.month, label: monthLabel(m.month), value: m.balanceLow })),
  ];
  const scale = Math.max(forecast.reserve, ...rows.map((r) => Math.abs(r.value))) * 1.1 || 1;
  const reservePct = (forecast.reserve / scale) * 100;
  const body = (
    <>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className={cn('font-semibold', compact ? 'text-sm' : 'text-base')}>Прогноз денег на счёте · 3 месяца</p>
          <p className="text-xs text-muted-foreground">Осторожный сценарий: поступления на {forecast.shortfallPct.toLocaleString('ru-RU')}% ниже среднего</p>
        </div>
        <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold', st.cls)}>
          <st.icon className="size-3.5" /> {st.label}
        </span>
      </div>

      <ul className="mt-4 space-y-2" aria-label="Остаток на счёте по месяцам">
        {rows.map((r) => {
          const w = (Math.max(0, r.value) / scale) * 100;
          const below = r.value < forecast.reserve;
          return (
            <li key={r.key} className="grid grid-cols-[72px_minmax(0,1fr)_88px] items-center gap-3 text-sm">
              <span className="text-muted-foreground">{r.label}</span>
              <span className="relative h-2.5 rounded-full bg-muted">
                <span className={cn('absolute inset-y-0 left-0 rounded-full', below ? st.bar : 'bg-st-success')} style={{ width: `${w}%` }} />
                <span className="absolute -inset-y-1 w-0.5 rounded bg-foreground/60" style={{ left: `${reservePct}%` }} aria-hidden />
              </span>
              <span className={cn('text-right font-semibold tnum', r.value < 0 && 'text-st-negative')}>{formatMoneyShort(r.value)}</span>
            </li>
          );
        })}
      </ul>
      <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
        <span className="inline-block h-3 w-0.5 rounded bg-foreground/60" aria-hidden /> резерв — две недели расходов, {formatMoney(forecast.reserve)}
      </p>

      {forecast.need > 0 && (
        <p className="mt-3 text-sm">
          Не хватает до резерва <b className="tnum">{formatMoney(forecast.need)}</b>
          {forecast.recommendedOverdraft > 0 && (
            <> — закроет овердрафт на <b className="tnum">{formatMoney(forecast.recommendedOverdraft)}</b>: деньги берутся автоматически, проценты — только за дни пользования.</>
          )}
        </p>
      )}

      <details className="group mt-3 text-sm">
        <summary className="flex cursor-pointer list-none items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground">
          Как считали <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" />
        </summary>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-muted-foreground">
          {forecast.explanation.map((e) => <li key={e}>{e}</li>)}
          <li>Это ориентир по оборотам счёта, а не решение банка.</li>
        </ul>
      </details>

      {!compact && forecast.recommendedOverdraft > 0 && (
        <Button asChild className="mt-4" size="sm">
          <Link to={`/app/financing?product=overdraft&amount=${forecast.recommendedOverdraft}`}>Подобрать овердрафт <ArrowRight /></Link>
        </Button>
      )}
    </>
  );
  return compact ? <div>{body}</div> : <Card data-testid="cash-forecast"><CardContent>{body}</CardContent></Card>;
}
