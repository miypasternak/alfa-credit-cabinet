import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router';
import { z } from 'zod';
import { ArrowLeft, ArrowRight, Check, CheckCircle2, CloudOff, Loader2, Pencil, Send, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { useApplication, useApplicationAction, usePatchApplication, useProducts } from '@/api/hooks';
import { ApiError } from '@/api/client';
import type { Application, ApplicationPatch, Product, Purpose } from '@/api/types';
import { MoneyInput } from '@/shared/components/MoneyInput';
import { IntInput } from '@/shared/components/IntInput';
import { ConsentLink } from '@/entities/privacy/ConsentLink';
import { DEBT_TOO_BIG, LIMITS, REVENUE_TOO_BIG } from '@/shared/lib/limits';
import { ErrorState, InfoTip, KV, PageSkeleton, SourceBadge } from '@/shared/components/misc';
import { Alert, AlertDescription, AlertTitle } from '@/shared/ui/alert';
import { Button } from '@/shared/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/card';
import { Checkbox } from '@/shared/ui/checkbox';
import { Input } from '@/shared/ui/input';
import { Label } from '@/shared/ui/label';
import { Slider } from '@/shared/ui/slider';
import { Textarea } from '@/shared/ui/textarea';
import { calculateFinancials, clamp } from '@/shared/lib/finance';
import { formatDate, formatMoney, formatMoneyShort, pluralMonths } from '@/shared/lib/format';
import { cn } from '@/shared/lib/utils';
import { PURPOSE_LABELS } from '@/entities/product/labels';
import { CLIENT, useDocumentTitle } from '@/shared/lib/title';
import { isEntrepreneur, legalLabels } from '@/entities/company/legal';

const STEPS = ['Параметры', 'Компания', 'Финансы', 'Проверка'];

type Form = Pick<Application, 'productCode' | 'amount' | 'termMonths' | 'purpose' | 'purposeText' | 'companyConfirmed' | 'financials' | 'contact' | 'consentBki' | 'consentPersonalData'>;

const pick = (a: Application): Form => ({
  productCode: a.productCode, amount: a.amount, termMonths: a.termMonths, purpose: a.purpose, purposeText: a.purposeText,
  companyConfirmed: a.companyConfirmed, financials: a.financials, contact: a.contact, consentBki: a.consentBki, consentPersonalData: a.consentPersonalData,
});

function stepSchema(step: number, p: Product) {
  switch (step) {
    case 1:
      return z.object({
        amount: z.number().min(p.minAmount, `Минимум для продукта — ${formatMoney(p.minAmount)}`).max(p.maxAmount, `Максимум для продукта — ${formatMoney(p.maxAmount)}`),
        termMonths: z.number().min(p.minTermMonths).max(p.maxTermMonths),
        purpose: z.string({ error: 'Выберите цель — от неё зависят условия' }).nullable().refine((v) => !!v, 'Выберите цель — от неё зависят условия'),
      });
    case 2:
      return z.object({
        companyConfirmed: z.literal(true, { error: 'Подтвердите, что данные компании верны' }),
        contact: z.object({
          fullName: z.string().trim().min(3, 'Укажите ФИО').max(LIMITS.name, 'Не больше 200 символов'),
          position: z.string().trim().min(2, 'Укажите должность').max(LIMITS.name, 'Не больше 200 символов'),
        }),
      });
    case 3:
      return z.object({
        financials: z.object({
          monthlyRevenue: z.number().positive('Укажите выручку в месяц').max(LIMITS.monthlyMoney, REVENUE_TOO_BIG),
          currentDebtPayment: z.number().min(0).max(LIMITS.monthlyMoney, DEBT_TOO_BIG),
        }),
        consentBki: z.literal(true, { error: 'Без согласия банк не сможет запросить кредитную историю' }),
        consentPersonalData: z.literal(true, { error: 'Нужно согласие на обработку данных' }),
      });
    default:
      return z.object({});
  }
}

/** Черновик сохраняем без значений, которые уже отмечены ошибкой на экране: сервер их не примет,
 *  а «Не удалось сохранить» сбивает с толку — человек и так видит, что поправить */
function savable(f: Form): Partial<Form> {
  const { financials, ...rest } = f;
  if (financials && (financials.monthlyRevenue > LIMITS.monthlyMoney || financials.currentDebtPayment > LIMITS.monthlyMoney)) return rest;
  return f;
}

function errorsOf(step: number, p: Product, f: Form) {
  const r = stepSchema(step, p).safeParse(f);
  if (r.success) return {};
  const out: Record<string, string> = {};
  for (const i of r.error.issues) {
    const key = String(i.path.at(-1) ?? i.path[0]);
    out[key] ??= i.message;
  }
  return out;
}

const FIELD_STEP: Record<string, number> = {
  amount: 1, termMonths: 1, purpose: 1, companyConfirmed: 2, fullName: 2, position: 2, monthlyRevenue: 3, currentDebtPayment: 3, consentBki: 3, consentPersonalData: 3,
};

export function ApplyWizardPage() {
  const { id = '' } = useParams();
  const { data: app, error, isLoading, refetch } = useApplication(id);
  useDocumentTitle(app && `Заявка №${app.number} — заполнение · ${CLIENT}`);
  const { data: products } = useProducts();
  if (isLoading || !products) return <PageSkeleton />;
  if (error || !app) return <ErrorState error={error} onRetry={refetch} back={{ to: '/app/applications', label: 'К списку заявок' }} />;
  if (app.status !== 'DRAFT') return <Navigate to={`/app/applications/${app.id}`} replace />;
  return <Wizard app={app} products={products} />;
}

function Field({ label, error, hint, children, htmlFor, extra }: { label: React.ReactNode; error?: string; hint?: React.ReactNode; children: React.ReactNode; htmlFor?: string; extra?: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label htmlFor={htmlFor}>{label}</Label>
        {extra}
      </div>
      {children}
      {error ? <p className="text-xs text-st-negative" role="alert">{error}</p> : hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function Wizard({ app, products }: { app: Application; products: Product[] }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const step = clamp(Number(params.get('step')) || app.draftStep || 1, 1, 4);
  const [form, setForm] = useState<Form>(() => pick(app));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const patch = usePatchApplication(app.id);
  const action = useApplicationAction(app.id);
  const dirty = useRef(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const submitting = useRef(false);
  const idemKey = useRef<string>(sessionStorageKey(app.id));
  const product = products.find((p) => p.code === form.productCode) ?? products[0];
  const L = legalLabels(isEntrepreneur(app.company?.inn));
  const bankRevenue = useRef(app.financials?.monthlyRevenueSource === 'bank' ? app.financials.monthlyRevenue : null).current;
  const fin = useMemo(() => calculateFinancials(form.amount, form.termMonths, product.rateFrom), [form.amount, form.termMonths, product.rateFrom]);

  const update = (p: Partial<Form>) => {
    dirty.current = true;
    setForm((f) => ({ ...f, ...p }));
    setErrors((e) => {
      const n = { ...e };
      for (const k of Object.keys(p)) delete n[k];
      if (p.financials) { delete n.monthlyRevenue; delete n.currentDebtPayment; }
      if (p.contact) { delete n.fullName; delete n.position; }
      return n;
    });
  };

  // Автосохранение черновика (debounce)
  useEffect(() => {
    if (!dirty.current || submitting.current) return;
    setSaveState('saving');
    saveTimer.current = setTimeout(() => {
      if (submitting.current) return; // после отправки черновик менять нельзя (сервер ответит 409)
      patch.mutate(savable(form) as ApplicationPatch, { onSuccess: () => setSaveState('saved'), onError: () => setSaveState('error') });
    }, 650);
    return () => clearTimeout(saveTimer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form]);

  /** Явное сохранение (переход по шагам, отправка): отменяет отложенное, чтобы не было лишнего запроса */
  const flush = async (extra?: ApplicationPatch) => {
    clearTimeout(saveTimer.current);
    setSaveState('saving');
    try {
      await patch.mutateAsync({ ...savable(form), ...extra });
      setSaveState('saved');
    } catch {
      setSaveState('error');
    }
  };

  const go = async (to: number) => {
    if (to > step) {
      for (let s = step; s < to; s++) {
        const e = errorsOf(s, product, form);
        if (Object.keys(e).length) {
          setErrors(e);
          if (s !== step) setParams({ step: String(s) });
          return;
        }
      }
    }
    await flush({ draftStep: to });
    setParams({ step: String(to) });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const submit = async () => {
    await flush();
    submitting.current = true;
    try {
      await action.mutateAsync({ path: 'submit', idempotencyKey: idemKey.current });
      toast.success('Заявка отправлена', { description: 'Следите за проверкой — статус обновляется сам.' });
      navigate(`/app/applications/${app.id}`);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'validation_error' && e.details) {
        const d = e.details as Record<string, string>;
        setErrors(d);
        const first = Math.min(...Object.keys(d).map((k) => FIELD_STEP[k] ?? 4));
        setParams({ step: String(first) });
      }
      submitting.current = false;
      toast.error((e as Error).message);
    }
  };

  const purposes = Object.entries(PURPOSE_LABELS) as [Purpose, string][];

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <Button variant="ghost" size="sm" asChild className="-ml-3 mb-1"><Link to="/app/applications"><ArrowLeft /> К заявкам</Link></Button>
          <h1 className="text-2xl font-extrabold">Заявка №{app.number}</h1>
          <p className="text-sm text-muted-foreground">Черновик сохраняется автоматически — можно вернуться в любой момент</p>
        </div>
        <SaveIndicator state={saveState} />
      </div>

      {/* Шаги */}
      <ol className="mb-6 grid grid-cols-4 gap-2" aria-label="Шаги заявки">
        {STEPS.map((s, i) => {
          const n = i + 1;
          const done = n < step;
          return (
            <li key={s}>
              <button
                type="button"
                onClick={() => (n < step ? go(n) : n > step ? go(n) : undefined)}
                className={cn('w-full rounded-xl border px-2 py-2.5 text-left transition-colors cursor-pointer sm:px-3', n === step ? 'border-foreground bg-card shadow-sm' : 'bg-transparent hover:bg-card')}
                aria-current={n === step ? 'step' : undefined}
              >
                <span className={cn('mb-1 grid size-6 place-items-center rounded-full text-xs font-bold', done ? 'bg-st-success text-white' : n === step ? 'bg-primary text-white' : 'bg-muted text-muted-foreground')}>
                  {done ? <Check className="size-3.5" strokeWidth={3} /> : n}
                </span>
                <span className={cn('block truncate text-xs font-semibold sm:text-sm', n > step && 'text-muted-foreground')}>{s}</span>
              </button>
            </li>
          );
        })}
      </ol>

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <Card className="min-w-0">
          <CardContent className="space-y-6 animate-fade-up" key={step}>
            {step === 1 && (
              <>
                <div>
                  <h2 className="text-lg font-bold">Что и на сколько нужно</h2>
                  <p className="text-sm text-muted-foreground">Ставка указана минимальная — итоговую назовём в решении</p>
                </div>
                <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Продукт">
                  {products.map((p) => (
                    <button
                      key={p.code}
                      type="button"
                      role="radio"
                      aria-checked={p.code === form.productCode}
                      onClick={() => update({ productCode: p.code, amount: clamp(form.amount, p.minAmount, p.maxAmount), termMonths: clamp(form.termMonths, p.minTermMonths, p.maxTermMonths) })}
                      className={cn('rounded-2xl border p-4 text-left transition-all cursor-pointer', p.code === form.productCode ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'hover:border-foreground/25')}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="font-semibold">{p.title}</span>
                        <span className="text-sm font-bold text-primary">от {p.rateFrom}%</span>
                      </span>
                      <span className="mt-1 block text-xs text-muted-foreground">{formatMoneyShort(p.minAmount)} – {formatMoneyShort(p.maxAmount)}, до {p.maxTermMonths} мес. · {p.requiresPledge ? 'залог — приобретаемое имущество' : 'без залога'}</span>
                    </button>
                  ))}
                </div>
                <Field label="Сумма" htmlFor="amount" error={errors.amount} hint={`От ${formatMoney(product.minAmount)} до ${formatMoney(product.maxAmount)}`}>
                  <MoneyInput id="amount" max={product.maxAmount} value={form.amount} onChange={(v) => update({ amount: v })} invalid={!!errors.amount} />
                  <Slider value={[clamp(form.amount, product.minAmount, product.maxAmount)]} min={product.minAmount} max={product.maxAmount} step={100_000} onValueChange={([v]) => update({ amount: v })} aria-label="Сумма" />
                </Field>
                <Field label={<>Срок <span className="font-semibold tnum">— {pluralMonths(form.termMonths)}</span></>} error={errors.termMonths}>
                  <Slider value={[form.termMonths]} min={product.minTermMonths} max={product.maxTermMonths} step={1} onValueChange={([v]) => update({ termMonths: v })} aria-label="Срок в месяцах" />
                </Field>
                <Field label="Цель финансирования" error={errors.purpose}>
                  <div className="flex flex-wrap gap-2">
                    {purposes.map(([id, label]) => (
                      <button key={id} type="button" onClick={() => update({ purpose: id })} aria-pressed={form.purpose === id} className={cn('rounded-full border px-3.5 py-2 text-sm cursor-pointer transition-colors', form.purpose === id ? 'border-foreground bg-foreground text-background' : 'hover:bg-muted', errors.purpose && 'border-st-negative/50')}>
                        {label}
                      </button>
                    ))}
                  </div>
                </Field>
                <Field label="Расскажите подробнее (необязательно)" htmlFor="ptext" hint="Например: «закупка зерна на зимний сезон у постоянного поставщика»">
                  <Textarea id="ptext" value={form.purposeText} maxLength={500} onChange={(e) => update({ purposeText: e.target.value })} />
                </Field>
              </>
            )}

            {step === 2 && app.company && (
              <>
                <div>
                  <h2 className="text-lg font-bold">Данные компании</h2>
                  <p className="text-sm text-muted-foreground">Мы подставили сведения из государственного реестра по ИНН — проверьте и подтвердите</p>
                </div>
                <div className="divide-y rounded-2xl border">
                  {[
                    ['Наименование', app.company.name],
                    ['ИНН', app.company.inn],
                    [L.regNumber, app.company.ogrn],
                    [L.head, app.company.director],
                    ['Основной ОКВЭД', `${app.company.okved} — ${app.company.okvedName}`],
                    [L.address, app.company.address],
                    ['Дата регистрации', formatDate(app.company.registeredAt)],
                  ].map(([k, v]) => (
                    <div key={k} className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                      <span className="text-sm text-muted-foreground">{k}</span>
                      <span className="flex items-center gap-2 text-sm font-medium sm:text-right">{v}<SourceBadge source="egrul" label={`из ${L.registry}`} /></span>
                    </div>
                  ))}
                </div>
                <label className={cn('flex cursor-pointer items-start gap-3 rounded-2xl border p-4', form.companyConfirmed && 'border-st-success/40 bg-st-success-bg', errors.companyConfirmed && 'border-st-negative/50')}>
                  <Checkbox checked={form.companyConfirmed} onCheckedChange={(v) => update({ companyConfirmed: v === true })} aria-invalid={!!errors.companyConfirmed} className="mt-0.5" />
                  <span className="text-sm">
                    <span className="font-semibold">Данные верны</span>
                    <span className="block text-muted-foreground">Если в реестре устаревшие сведения — их нужно обновить в налоговой. В заявку попадут данные реестра.</span>
                  </span>
                </label>
                {errors.companyConfirmed && <p className="-mt-4 text-xs text-st-negative">{errors.companyConfirmed}</p>}
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Кто подаёт заявку" htmlFor="fio" error={errors.fullName}>
                    <Input id="fio" maxLength={LIMITS.name} value={form.contact?.fullName ?? ''} onChange={(e) => update({ contact: { position: form.contact?.position ?? '', fullName: e.target.value } })} aria-invalid={!!errors.fullName} />
                  </Field>
                  <Field label="Должность" htmlFor="pos" error={errors.position}>
                    <Input id="pos" maxLength={LIMITS.name} value={form.contact?.position ?? ''} onChange={(e) => update({ contact: { fullName: form.contact?.fullName ?? '', position: e.target.value } })} aria-invalid={!!errors.position} />
                  </Field>
                </div>
              </>
            )}

            {step === 3 && form.financials && (
              <>
                <div>
                  <h2 className="text-lg font-bold">Финансовые показатели</h2>
                  <p className="text-sm text-muted-foreground">Часть значений уже рассчитана по вашему счёту в банке — поправьте, если нужно</p>
                </div>
                <Field
                  label={<>Выручка в месяц <InfoTip>Средние поступления от клиентов за последние 6 месяцев по всем счетам компании.</InfoTip></>}
                  htmlFor="rev"
                  error={errors.monthlyRevenue}
                  extra={<SourceBadge source={form.financials.monthlyRevenueSource} />}
                  hint={bankRevenue ? `По оборотам в Альфа-Банке — ${formatMoney(bankRevenue)}. Если часть выручки идёт через другие банки, укажите общую сумму.` : undefined}
                >
                  <MoneyInput
                    id="rev"
                    max={LIMITS.monthlyMoney}
                    value={form.financials.monthlyRevenue}
                    invalid={!!errors.monthlyRevenue}
                    onChange={(v) => update({ financials: { ...form.financials!, monthlyRevenue: v, monthlyRevenueSource: v === bankRevenue ? 'bank' : 'client' } })}
                  />
                </Field>
                <Field
                  label={<>Платежи по текущим кредитам в месяц <InfoTip>Сумма ежемесячных платежей по всем кредитам и лизингу компании. Мы также сверим её с данными бюро кредитных историй.</InfoTip></>}
                  htmlFor="debt"
                  hint="Платежи по кредитам в Альфа-Банке уже подставлены — добавьте платежи в других банках, если есть"
                  error={errors.currentDebtPayment}
                >
                  <MoneyInput id="debt" max={LIMITS.monthlyMoney} invalid={!!errors.currentDebtPayment} value={form.financials.currentDebtPayment} onChange={(v) => update({ financials: { ...form.financials!, currentDebtPayment: v } })} />
                  {form.financials.monthlyRevenue > 0 && form.financials.currentDebtPayment > form.financials.monthlyRevenue && !errors.currentDebtPayment && (
                    <p className="mt-1.5 text-xs text-st-action" role="status">Платежи больше выручки — проверьте цифры. Отправить заявку можно.</p>
                  )}
                </Field>
                <Field label="Количество сотрудников" htmlFor="emp">
                  <IntInput id="emp" nullable max={LIMITS.employees} className="max-w-40" value={form.financials.employees ?? null} onChange={(v) => update({ financials: { ...form.financials!, employees: v ?? undefined } })} />
                </Field>
                <div className="space-y-3">
                  <label className={cn('flex cursor-pointer items-start gap-3 rounded-2xl border p-4', errors.consentBki && 'border-st-negative/50')}>
                    <Checkbox checked={form.consentBki} onCheckedChange={(v) => update({ consentBki: v === true })} className="mt-0.5" aria-invalid={!!errors.consentBki} />
                    <span className="text-sm">
                      <span className="font-semibold">Согласие на запрос кредитной истории</span>
                      <span className="block text-muted-foreground">{L.bkiConsent}</span>
                      <ConsentLink id="bki" />
                      {errors.consentBki && <span className="mt-1 block text-xs text-st-negative">{errors.consentBki}</span>}
                    </span>
                  </label>
                  <label className={cn('flex cursor-pointer items-start gap-3 rounded-2xl border p-4', errors.consentPersonalData && 'border-st-negative/50')}>
                    <Checkbox checked={form.consentPersonalData} onCheckedChange={(v) => update({ consentPersonalData: v === true })} className="mt-0.5" aria-invalid={!!errors.consentPersonalData} />
                    <span className="text-sm">
                      <span className="font-semibold">Согласие на обработку персональных данных</span>
                      <span className="block text-muted-foreground">Данные используются только для рассмотрения этой заявки и договора по ней.</span>
                      <ConsentLink id="personal_data" />
                      {errors.consentPersonalData && <span className="mt-1 block text-xs text-st-negative">{errors.consentPersonalData}</span>}
                    </span>
                  </label>
                </div>
              </>
            )}

            {step === 4 && (
              <>
                <div>
                  <h2 className="text-lg font-bold">Проверьте заявку</h2>
                  <p className="text-sm text-muted-foreground">После отправки начнётся автоматическая проверка — обычно она занимает 1–2 минуты</p>
                </div>
                <ReviewBlock title="Параметры" onEdit={() => go(1)}>
                  <KV label="Продукт" value={product.title} />
                  <KV label="Сумма" value={formatMoney(form.amount)} />
                  <KV label="Срок" value={pluralMonths(form.termMonths)} />
                  <KV label="Цель" value={form.purpose ? PURPOSE_LABELS[form.purpose] : '—'} />
                  {form.purposeText && <p className="pt-1 text-sm text-muted-foreground">«{form.purposeText}»</p>}
                </ReviewBlock>
                <ReviewBlock title="Компания" onEdit={() => go(2)}>
                  <KV label="Наименование" value={app.company?.name} />
                  <KV label="ИНН" value={app.company?.inn} />
                  <KV label="Заявитель" value={`${form.contact?.fullName}, ${form.contact?.position}`} />
                </ReviewBlock>
                <ReviewBlock title="Финансы" onEdit={() => go(3)}>
                  <KV label="Выручка в месяц" value={formatMoney(form.financials?.monthlyRevenue ?? 0)} />
                  <KV label="Платежи по кредитам" value={formatMoney(form.financials?.currentDebtPayment ?? 0)} />
                  <KV label="Согласия" value={form.consentBki && form.consentPersonalData ? 'даны' : 'не даны'} />
                </ReviewBlock>
                <Alert variant="neutral">
                  <ShieldCheck />
                  <div>
                    <AlertTitle>Что произойдёт дальше</AlertTitle>
                    <AlertDescription>Проверим данные в {L.registry}, обороты и кредитную историю, затем подготовим решение. Вы увидите каждый шаг на странице заявки и получите уведомление в кабинете.</AlertDescription>
                  </div>
                </Alert>
              </>
            )}

            <div className="flex flex-col-reverse gap-2 border-t pt-5 sm:flex-row sm:justify-between">
              {step > 1 ? <Button variant="ghost" onClick={() => go(step - 1)}><ArrowLeft /> Назад</Button> : <span />}
              {step < 4 ? (
                <Button onClick={() => go(step + 1)}>Продолжить <ArrowRight /></Button>
              ) : (
                <Button size="lg" onClick={submit} disabled={action.isPending}>
                  {action.isPending ? <Loader2 className="animate-spin" /> : <Send />} Отправить заявку
                </Button>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Живая сводка */}
        <aside className="lg:sticky lg:top-24 lg:self-start">
          <Card>
            <CardHeader><CardTitle>Ваша заявка</CardTitle></CardHeader>
            <CardContent className="space-y-1">
              <KV label="Продукт" value={product.title} />
              <KV label="Сумма" value={formatMoney(form.amount)} />
              <KV label="Срок" value={pluralMonths(form.termMonths)} />
              <KV label="Ставка" value={`от ${product.rateFrom}%`} />
              <div className="mt-3 rounded-xl bg-surface p-3">
                <p className="text-xs text-muted-foreground">Ориентировочный платёж</p>
                <p className="text-2xl font-black tnum break-words">{formatMoney(fin.monthly)}</p>
                <p className="text-xs text-muted-foreground">в месяц · переплата {formatMoney(fin.overpayment)}</p>
              </div>
              <p className="pt-2 text-xs text-muted-foreground">Итоговые условия — в решении по заявке. Решение: {product.decisionTime}.</p>
            </CardContent>
          </Card>
        </aside>
      </div>
    </div>
  );
}

function ReviewBlock({ title, onEdit, children }: { title: string; onEdit: () => void; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border p-4">
      <div className="mb-1 flex items-center justify-between">
        <p className="font-semibold">{title}</p>
        <Button variant="ghost" size="sm" onClick={onEdit}><Pencil /> Изменить</Button>
      </div>
      {children}
    </div>
  );
}

function SaveIndicator({ state }: { state: 'idle' | 'saving' | 'saved' | 'error' }) {
  if (state === 'idle') return <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"><CheckCircle2 className="size-4" /> Черновик сохранён</span>;
  if (state === 'saving') return <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Сохраняем…</span>;
  if (state === 'error') return <span className="inline-flex items-center gap-1.5 text-xs text-st-negative"><CloudOff className="size-4" /> Не удалось сохранить — повторим</span>;
  return <span className="inline-flex items-center gap-1.5 text-xs text-st-success animate-fade-up"><CheckCircle2 className="size-4" /> Сохранено</span>;
}

/** Ключ идемпотентности живёт столько же, сколько черновик: повторная отправка не создаст дубль */
function sessionStorageKey(appId: string) {
  const k = `idem:${appId}`;
  try {
    const v = sessionStorage.getItem(k) ?? crypto.randomUUID();
    sessionStorage.setItem(k, v);
    return v;
  } catch {
    return crypto.randomUUID();
  }
}
