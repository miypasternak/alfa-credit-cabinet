import { AlertTriangle, CheckCircle2, CircleAlert, FileSearch, Loader2, Scale, UserRoundSearch, XCircle } from 'lucide-react';
import { gradeVariant } from '@/entities/application/grade';
import { TurnoverChart } from '@/shared/components/charts';
import { MoneyInput } from '@/shared/components/MoneyInput';
import { Badge } from '@/shared/ui/badge';
import { Card, CardContent } from '@/shared/ui/card';
import { Label } from '@/shared/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { cn } from '@/shared/lib/utils';
import { formatMoney, formatPercent } from '@/shared/lib/format';
import type { ApplicationDraft, StudioCatalog, StudioPreview as Preview } from './api';

const SEGMENT = { micro: 'микробизнес', small: 'малый бизнес', medium: 'средний бизнес' };

const OUTCOME = {
  APPROVED: { icon: CheckCircle2, cls: 'border-st-success/40 bg-st-success-bg text-st-success' },
  COUNTER_OFFER: { icon: Scale, cls: 'border-st-action/40 bg-st-action-bg text-st-action' },
  MANUAL_REVIEW: { icon: UserRoundSearch, cls: 'border-st-progress/40 bg-st-progress-bg text-st-progress' },
  REJECTED: { icon: XCircle, cls: 'border-st-negative/40 bg-st-negative-bg text-st-negative' },
};

type Props = {
  preview: Preview | undefined;
  loading: boolean;
  error: unknown;
  catalog: StudioCatalog;
  application: ApplicationDraft;
  onApplication: (a: ApplicationDraft) => void;
};

/** Предпросмотр: тот же скоринг и кредитная политика, что в настоящем процессе — «входные данные → факторы → решение» */
export function StudioPreview({ preview: p, loading, error, catalog, application, onApplication }: Props) {
  const product = catalog.products.find((x) => x.code === application.productCode)!;
  if (!p) {
    return (
      <Card><CardContent className="grid h-64 place-items-center text-sm text-muted-foreground">
        {error ? <span className="text-st-negative">{(error as Error).message}</span> : <Loader2 className="animate-spin" />}
      </CardContent></Card>
    );
  }
  const o = p.outcome;
  const O = OUTCOME[o.status];
  return (
    <div className={cn('space-y-4 transition-opacity', loading && 'opacity-60')} aria-live="polite" aria-busy={loading}>
      {error ? (
        <p className="flex items-start gap-2 rounded-xl border border-st-negative/40 bg-st-negative-bg px-3 py-2 text-sm text-st-negative" role="alert">
          <CircleAlert className="mt-0.5 size-4 shrink-0" /> {(error as Error).message}
        </p>
      ) : null}

      <Card>
        <CardContent className="space-y-3 py-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate font-semibold">{p.company.name}</p>
              <p className="text-xs text-muted-foreground">
                ИНН {p.company.inn} · ОГРН {p.company.ogrn}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {p.company.okved} · {SEGMENT[p.company.segment]} · {p.company.employees} чел. · {p.company.region}
              </p>
            </div>
            <div className="text-right">
              <p className="text-3xl font-bold tnum leading-none">{p.score}</p>
              <Badge variant={gradeVariant[p.grade]} className="mt-1.5">грейд {p.grade}</Badge>
            </div>
          </div>
          {p.hasAccount ? (
            <>
              <p className="text-xs font-medium text-muted-foreground">
                Поступления на счёт · в среднем {formatMoney(p.avgInflow)} · динамика {p.trendPct > 0 ? '+' : ''}{formatPercent(p.trendPct)}
              </p>
              <TurnoverChart data={p.turnover} height={130} />
            </>
          ) : (
            <p className="rounded-xl bg-muted px-3 py-2 text-xs text-muted-foreground">Счёта в банке нет — оборотов не видно, выручка берётся из анкеты.</p>
          )}
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            <div><dt className="text-xs text-muted-foreground">Выручка для оценки</dt><dd className="font-semibold tnum">{formatMoney(p.revenue)} <span className="text-xs font-normal text-muted-foreground">({p.revenueSource.toLowerCase()})</span></dd></div>
            <div><dt className="text-xs text-muted-foreground">Платежи по кредитам</dt><dd className="font-semibold tnum">{formatMoney(p.loansMonthlyPayments)} · {formatPercent(p.dtiPct)}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Безопасный платёж</dt><dd className="font-semibold tnum">{formatMoney(p.safePayment)}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Предодобрено</dt><dd className="font-semibold tnum">{p.preApproved ? formatMoney(p.preApproved.amount) : <span className="text-xs font-normal text-muted-foreground">{p.preApprovedUnavailableReason}</span>}</dd></div>
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="py-5">
          <p className="mb-2 text-sm font-semibold">Скоринг по факторам <span className="font-normal text-muted-foreground">· база 600</span></p>
          <ul className="divide-y text-sm">
            {p.factors.map((f) => (
              <li key={f.code} className="flex items-center justify-between gap-3 py-1.5">
                <span className="min-w-0">
                  <span className="block truncate">{f.label}</span>
                  <span className="text-xs text-muted-foreground">{f.value} · {f.source}</span>
                </span>
                <span className={cn('shrink-0 font-semibold tnum', f.points > 0 ? 'text-st-success' : f.points < 0 ? 'text-st-negative' : 'text-muted-foreground')}>
                  {f.points > 0 ? '+' : ''}{f.points}
                </span>
              </li>
            ))}
          </ul>
          {p.stopFactors.length > 0 && (
            <div className="mt-3 rounded-xl bg-st-negative-bg px-3 py-2 text-sm text-st-negative">
              <p className="flex items-center gap-1.5 font-semibold"><AlertTriangle className="size-4" /> Стоп-факторы</p>
              <ul className="mt-1 list-inside list-disc text-xs">{p.stopFactors.map((s) => <li key={s}>{s}</li>)}</ul>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-3 py-5">
          <p className="text-sm font-semibold">Что будет с заявкой</p>
          <div className="grid grid-cols-[1fr_1fr] gap-2 sm:grid-cols-[1.4fr_1fr_0.8fr]">
            <div className="col-span-2 sm:col-span-1">
              <Label htmlFor="pv-product" className="mb-1 block text-xs text-muted-foreground">Продукт</Label>
              <Select value={application.productCode} onValueChange={(v) => {
                const np = catalog.products.find((x) => x.code === v)!;
                onApplication({ productCode: np.code, amount: Math.min(Math.max(application.amount, np.minAmount), np.maxAmount), termMonths: Math.min(Math.max(application.termMonths, np.minTermMonths), np.maxTermMonths) });
              }}>
                <SelectTrigger id="pv-product"><SelectValue /></SelectTrigger>
                <SelectContent>{catalog.products.map((x) => <SelectItem key={x.code} value={x.code}>{x.title}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="pv-amount" className="mb-1 block text-xs text-muted-foreground">Сумма</Label>
              <MoneyInput id="pv-amount" max={product.maxAmount} value={application.amount} onChange={(v) => onApplication({ ...application, amount: Math.min(v || product.minAmount, product.maxAmount) })} className="text-sm" />
            </div>
            <div>
              <Label htmlFor="pv-term" className="mb-1 block text-xs text-muted-foreground">Срок, мес.</Label>
              <Select value={String(application.termMonths)} onValueChange={(v) => onApplication({ ...application, termMonths: Number(v) })}>
                <SelectTrigger id="pv-term"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {[3, 6, 12, 18, 24, 36, 48, 60, 84].filter((t) => t >= product.minTermMonths && t <= product.maxTermMonths).map((t) => <SelectItem key={t} value={String(t)}>{t}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>

          {o.needsDocuments && (
            <p className="flex items-start gap-2 rounded-xl border border-dashed px-3 py-2 text-xs text-muted-foreground">
              <FileSearch className="mt-0.5 size-4 shrink-0" /> Сначала система запросит документы — бизнесу меньше года.
            </p>
          )}
          <div className={cn('rounded-2xl border p-4', O.cls)}>
            <p className="flex items-center gap-2 font-semibold"><O.icon className="size-5" /> {o.title}</p>
            {o.offer && (
              <p className="mt-1 text-sm font-semibold tnum text-foreground">
                {formatMoney(o.offer.amount)} на {o.offer.termMonths} мес. · {formatPercent(o.offer.rate)} · платёж {formatMoney(o.offer.monthlyPayment)}
              </p>
            )}
            <p className="mt-1.5 text-sm text-foreground/80">{o.explanation}</p>
          </div>
          {o.reasons.length > 0 && (
            <ul className="space-y-1 text-xs">
              {o.reasons.map((r) => (
                <li key={r.text} className={cn('flex gap-1.5', r.kind === 'negative' ? 'text-st-negative' : r.kind === 'positive' ? 'text-st-success' : 'text-muted-foreground')}>
                  <span aria-hidden>{r.kind === 'negative' ? '−' : r.kind === 'positive' ? '+' : '·'}</span>
                  <span className="text-foreground/80">{r.text}</span>
                </li>
              ))}
            </ul>
          )}
          {[...o.notes, ...p.warnings].map((n) => <p key={n} className="text-xs text-muted-foreground">• {n}</p>)}
        </CardContent>
      </Card>
    </div>
  );
}
