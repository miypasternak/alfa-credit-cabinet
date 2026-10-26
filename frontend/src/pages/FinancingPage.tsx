import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { ArrowLeft, ArrowRight, Banknote, CalendarClock, Check, Factory, HandCoins, Loader2, Package, Receipt, Sparkles, Store, TrendingDown, Truck, Wrench } from 'lucide-react';
import { useOverview, useProducts, useRecommend } from '@/api/hooks';
import type { Product, ProductCode, Purpose, Recommendation } from '@/api/types';
import { useCompany } from '@/app/auth';
import { useStartApplication } from '@/app/useStartApplication';
import { useAssistantPanel } from '@/features/assistant/AssistantProvider';
import { Calculator } from '@/features/calculator/Calculator';
import { MoneyInput } from '@/shared/components/MoneyInput';
import { PageHeader } from '@/shared/components/misc';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Card, CardContent } from '@/shared/ui/card';
import { Skeleton } from '@/shared/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/shared/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { formatMoney, formatMoneyShort, formatTerm } from '@/shared/lib/format';
import { cn } from '@/shared/lib/utils';

const PURPOSES: { id: Purpose; label: string; hint: string; icon: typeof Package }[] = [
  { id: 'stock', label: 'Закупить товар или сырьё', hint: 'партия, сезон, склад', icon: Package },
  { id: 'cash_gap', label: 'Закрыть кассовый разрыв', hint: 'клиенты платят с задержкой', icon: HandCoins },
  { id: 'payroll_taxes', label: 'Зарплата и налоги', hint: 'выплатить вовремя', icon: Receipt },
  { id: 'equipment', label: 'Оборудование или транспорт', hint: 'станок, техника, авто', icon: Factory },
  { id: 'contracts', label: 'Исполнить контракты', hint: 'тендеры, маркетплейсы', icon: Truck },
  { id: 'expansion', label: 'Развитие бизнеса', hint: 'новая точка, ремонт', icon: Store },
];

const TERMS = [
  { label: 'до 6 месяцев', v: 6 },
  { label: 'около года', v: 12 },
  { label: '2 года', v: 24 },
  { label: '3–5 лет', v: 48 },
];
const URGENCY = [
  { id: 'today', label: 'Сегодня-завтра' },
  { id: 'week', label: 'В течение недели' },
  { id: 'month', label: 'Не срочно' },
] as const;

function RecommendationCard({ rec, onRestart }: { rec: Recommendation; onRestart: () => void }) {
  const { start, isPending } = useStartApplication();
  const [, setParams] = useSearchParams();
  const { data: products } = useProducts();
  return (
    <Card className="overflow-hidden animate-fade-up">
      <div className="grid md:grid-cols-[1.3fr_1fr]">
        <CardContent className="space-y-4">
          <Badge><Sparkles /> Рекомендуем</Badge>
          <h3 className="text-2xl font-black">{rec.productTitle}</h3>
          <ul className="space-y-2">
            {rec.why.map((w) => <li key={w} className="flex gap-2 text-sm"><Check className="mt-0.5 size-4 shrink-0 text-st-success" />{w}</li>)}
          </ul>
          {rec.alternatives.length > 0 && (
            <p className="text-sm text-muted-foreground">
              Также подойдёт: {rec.alternatives.map((a) => products?.find((p) => p.code === a)?.title).filter(Boolean).join(', ')}
            </p>
          )}
          <Button variant="ghost" size="sm" onClick={onRestart}><ArrowLeft /> Изменить ответы</Button>
        </CardContent>
        <div className="flex flex-col justify-between gap-5 bg-surface p-6 border-t md:border-t-0 md:border-l">
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between"><dt className="text-muted-foreground">Сумма</dt><dd className="font-semibold tnum">{formatMoney(rec.amount)}</dd></div>
            <div className="flex justify-between"><dt className="text-muted-foreground">Срок</dt><dd className="font-semibold">{formatTerm(rec.termMonths)}</dd></div>
            <div className="flex justify-between"><dt className="text-muted-foreground">Ставка</dt><dd className="font-semibold">от {rec.rate}%</dd></div>
            <div className="flex justify-between border-t pt-2"><dt className="text-muted-foreground">Платёж</dt><dd className="text-lg font-black tnum">≈ {formatMoney(rec.monthlyPayment)}</dd></div>
          </dl>
          <div className="space-y-2">
            <Button className="w-full" size="lg" disabled={isPending} onClick={() => start({ productCode: rec.productCode, amount: rec.amount, termMonths: rec.termMonths })}>
              {isPending ? <Loader2 className="animate-spin" /> : null} Оформить заявку <ArrowRight />
            </Button>
            <Button variant="outline" className="w-full" onClick={() => setParams({ tab: 'calc', product: rec.productCode, amount: String(rec.amount), term: String(rec.termMonths) })}>
              Изменить в калькуляторе
            </Button>
          </div>
        </div>
      </div>
    </Card>
  );
}

function Wizard() {
  const company = useCompany();
  const [step, setStep] = useState(1);
  const [purpose, setPurpose] = useState<Purpose | null>(null);
  const [amount, setAmount] = useState(2_000_000);
  const [term, setTerm] = useState(12);
  const [urgency, setUrgency] = useState<'today' | 'week' | 'month'>('week');
  const rec = useRecommend();
  const { open } = useAssistantPanel();
  const cash = useOverview(company?.id).data?.cashForecast;

  if (rec.data) return <RecommendationCard rec={rec.data} onRestart={() => { rec.reset(); setStep(1); }} />;

  return (
    <Card>
      <CardContent className="space-y-6">
        <div className="flex items-center gap-2" aria-label={`Шаг ${step} из 3`}>
          {[1, 2, 3].map((s) => <span key={s} className={cn('h-1.5 flex-1 rounded-full transition-colors', s <= step ? 'bg-primary' : 'bg-muted')} />)}
        </div>

        {step === 1 && (
          <div className="space-y-4 animate-fade-up">
            <div>
              <h2 className="text-xl font-bold">На что нужны деньги?</h2>
              <p className="text-sm text-muted-foreground">От цели зависит, какой продукт выгоднее</p>
            </div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {PURPOSES.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => { setPurpose(p.id); setStep(2); }}
                  className={cn('flex items-center gap-3 rounded-2xl border p-4 text-left transition-all hover:border-foreground/30 hover:bg-muted/50 cursor-pointer', purpose === p.id && 'border-primary bg-primary/5')}
                >
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted"><p.icon className="size-5" /></span>
                  <span><span className="block text-sm font-semibold">{p.label}</span><span className="block text-xs text-muted-foreground">{p.hint}</span></span>
                </button>
              ))}
            </div>
            <button type="button" onClick={() => open()} className="flex items-center gap-2 text-sm text-primary hover:underline cursor-pointer">
              <Sparkles className="size-4" /> Не подходит ни один вариант? Опишите задачу помощнику
            </button>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4 animate-fade-up">
            <div>
              <h2 className="text-xl font-bold">Сколько нужно?</h2>
              <p className="text-sm text-muted-foreground">Примерно — точную сумму можно поменять позже</p>
            </div>
            <div className="max-w-sm"><MoneyInput value={amount} max={100_000_000} onChange={setAmount} aria-label="Сумма" /></div>
            {purpose === 'cash_gap' && cash && cash.recommendedOverdraft > 0 && (
              <button type="button" onClick={() => setAmount(cash.recommendedOverdraft)} className="flex w-full max-w-md cursor-pointer items-start gap-2 rounded-2xl border border-st-progress/30 bg-st-progress-bg p-3 text-left text-sm text-st-progress hover:border-st-progress/60">
                <TrendingDown className="mt-0.5 size-4 shrink-0" />
                <span>По прогнозу вашего счёта до резерва в две недели расходов не хватает {formatMoney(cash.need)}. <b>Подставить {formatMoney(cash.recommendedOverdraft)}</b></span>
              </button>
            )}
            <div className="flex flex-wrap gap-2">
              {[500_000, 1_000_000, 3_000_000, 10_000_000, 25_000_000].map((v) => (
                <button key={v} type="button" onClick={() => setAmount(v)} className={cn('rounded-full border px-3.5 py-1.5 text-sm cursor-pointer hover:bg-muted', amount === v && 'border-foreground bg-foreground text-background hover:bg-foreground')}>
                  {formatMoneyShort(v)}
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => setStep(1)}><ArrowLeft /> Назад</Button>
              <Button onClick={() => setStep(3)} disabled={amount < 100_000}>Дальше <ArrowRight /></Button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-5 animate-fade-up">
            <div>
              <h2 className="text-xl font-bold">Когда сможете вернуть?</h2>
              <p className="text-sm text-muted-foreground">Чем дольше срок — тем меньше ежемесячный платёж</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {TERMS.map((t) => (
                <button key={t.v} type="button" onClick={() => setTerm(t.v)} className={cn('flex items-center gap-2 rounded-2xl border px-4 py-3 text-sm font-medium cursor-pointer hover:bg-muted', term === t.v && 'border-foreground bg-foreground text-background hover:bg-foreground')}>
                  <CalendarClock className="size-4" /> {t.label}
                </button>
              ))}
            </div>
            <div>
              <p className="mb-2 text-sm font-semibold">Как срочно нужны деньги?</p>
              <div className="flex flex-wrap gap-2">
                {URGENCY.map((u) => (
                  <button key={u.id} type="button" onClick={() => setUrgency(u.id)} className={cn('rounded-full border px-3.5 py-1.5 text-sm cursor-pointer hover:bg-muted', urgency === u.id && 'border-foreground bg-foreground text-background hover:bg-foreground')}>
                    {u.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => setStep(2)}><ArrowLeft /> Назад</Button>
              <Button disabled={rec.isPending} onClick={() => purpose && rec.mutate({ purpose, amount, termMonths: term, urgency, companyId: company.id })}>
                {rec.isPending ? <Loader2 className="animate-spin" /> : <Sparkles />} Подобрать
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function CompareTable() {
  const { data: products } = useProducts();
  if (!products) return <Skeleton className="h-80" />;
  const rows: [string, (p: Product) => React.ReactNode][] = [
    ['Ставка', (p) => <b>от {p.rateFrom}%</b>],
    ['Сумма', (p) => `${formatMoneyShort(p.minAmount)} – ${formatMoneyShort(p.maxAmount)}`],
    ['Срок', (p) => `до ${p.maxTermMonths} мес.`],
    ['Залог', (p) => (p.requiresPledge ? 'приобретаемое имущество' : 'не нужен')],
    ['Решение', (p) => p.decisionTime],
    ['Как получаете', (p) => (p.code === 'overdraft' ? 'автоматически при нехватке на счёте' : p.code === 'credit_line' ? 'траншами по запросу' : 'всю сумму сразу')],
    ['Лучше всего для', (p) => p.recommendedFor],
  ];
  return (
    <Card>
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="w-40" />
            {products.map((p) => <TableHead key={p.code} className="text-foreground text-sm">{p.title}</TableHead>)}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(([label, fn]) => (
            <TableRow key={label}>
              <TableCell className="text-muted-foreground">{label}</TableCell>
              {products.map((p) => <TableCell key={p.code} className="whitespace-normal align-top min-w-40">{fn(p)}</TableCell>)}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  );
}

export function FinancingPage() {
  const [params, setParams] = useSearchParams();
  const { data: products } = useProducts();
  const { start, isPending } = useStartApplication();
  const tab = params.get('tab') ?? (params.get('product') ? 'calc' : 'wizard');
  const product = params.get('product') as ProductCode | null;

  return (
    <div>
      <PageHeader title="Подбор финансирования" description="Ответьте на 3 вопроса, рассчитайте платёж сами или опишите задачу помощнику" />
      <Tabs value={tab} onValueChange={(v) => setParams((p) => { p.set('tab', v); return p; })}>
        <TabsList>
          <TabsTrigger value="wizard"><Sparkles /> Помогите выбрать</TabsTrigger>
          <TabsTrigger value="calc"><Banknote /> Калькулятор</TabsTrigger>
          <TabsTrigger value="compare"><Wrench /> Сравнить продукты</TabsTrigger>
        </TabsList>
        <TabsContent value="wizard"><Wizard /></TabsContent>
        <TabsContent value="calc">
          {products ? (
            <Calculator
              key={`${product}-${params.get('amount')}-${params.get('term')}`}
              products={products}
              initial={{ productCode: product ?? undefined, amount: Number(params.get('amount')) || undefined, termMonths: Number(params.get('term')) || undefined }}
              onApply={(v) => start(v)}
              pending={isPending}
            />
          ) : <Skeleton className="h-[440px]" />}
        </TabsContent>
        <TabsContent value="compare"><CompareTable /></TabsContent>
      </Tabs>
    </div>
  );
}
