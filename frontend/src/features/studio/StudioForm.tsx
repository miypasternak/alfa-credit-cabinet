import type { ReactNode } from 'react';
import { Building2, CreditCard, Landmark, Plus, ReceiptText, Trash2, UserRound } from 'lucide-react';
import { MoneyInput } from '@/shared/components/MoneyInput';
import { IntInput } from '@/shared/components/IntInput';
import { LIMITS } from '@/shared/lib/limits';
import { cn } from '@/shared/lib/utils';
import { studioNameError } from './validation';
import { Button } from '@/shared/ui/button';
import { Card, CardContent } from '@/shared/ui/card';
import { Input } from '@/shared/ui/input';
import { Label } from '@/shared/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Slider } from '@/shared/ui/slider';
import { Switch } from '@/shared/ui/switch';
import type { ClientSpec, LoanSpec, StudioCatalog, Volatility } from './api';

type Props = { spec: ClientSpec; onChange: (s: ClientSpec) => void; catalog: StudioCatalog; editing: boolean };

function Section({ icon, title, hint, children }: { icon: ReactNode; title: string; hint?: string; children: ReactNode }) {
  return (
    <Card>
      <CardContent className="space-y-4 py-5">
        <div>
          <h3 className="flex items-center gap-2 font-semibold [&_svg]:size-4 [&_svg]:text-primary">{icon} {title}</h3>
          {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
        </div>
        {children}
      </CardContent>
    </Card>
  );
}

function Field({ id, label, hint, error, children, className }: { id: string; label: string; hint?: string; error?: string | null; children: ReactNode; className?: string }) {
  return (
    <div className={cn('min-w-0', className)}>
      <Label htmlFor={id} className="mb-1.5 block text-xs font-medium text-muted-foreground">{label}</Label>
      {children}
      {error ? <p className="mt-1 text-[11px] text-st-negative" role="alert">{error}</p> : hint && <p className="mt-1 text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

function NumberInput({ id, value, onChange, min = 0, max, suffix }: { id: string; value: number; onChange: (v: number) => void; min?: number; max: number; suffix?: string }) {
  return <IntInput id={id} value={value} min={min} max={max} suffix={suffix} onChange={(v) => onChange(v ?? min)} />;
}

function Toggle({ id, label, hint, checked, onChange }: { id: string; label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-start justify-between gap-3 rounded-xl border px-3.5 py-3">
      <span className="text-sm">
        <span className="font-medium">{label}</span>
        {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
      </span>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </label>
  );
}

const VOLATILITY: { v: Volatility; label: string }[] = [
  { v: 'low', label: 'Стабильная' },
  { v: 'medium', label: 'Колеблется' },
  { v: 'high', label: 'Сильно скачет' },
];

export function StudioForm({ spec, onChange, catalog, editing }: Props) {
  const c = spec.company;
  const a = spec.account;
  const set = (patch: Partial<ClientSpec>) => onChange({ ...spec, ...patch });
  const setCompany = (patch: Partial<ClientSpec['company']>) => set({ company: { ...c, ...patch } });
  const setAccount = (patch: Partial<ClientSpec['account']>) => set({ account: { ...a, ...patch } });
  const setLoan = (i: number, patch: Partial<LoanSpec>) =>
    set({ bki: { ...spec.bki, loans: spec.bki.loans.map((l, j) => (j === i ? { ...l, ...patch } : l)) } });
  const user = spec.user ?? {};
  const setUser = (patch: Partial<NonNullable<ClientSpec['user']>>) => set({ user: { ...user, ...patch } });
  const years = Math.floor(c.ageMonths / 12);
  const months = c.ageMonths % 12;
  const nameError = studioNameError(c.name);

  return (
    <div className="space-y-4">
      <Section icon={<Building2 />} title="Компания" hint="Реквизиты (ИНН, ОГРН) генерируются автоматически с правильной контрольной суммой">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="st-form" label="Форма">
            <Select value={c.legalForm} onValueChange={(v) => setCompany({ legalForm: v as ClientSpec['company']['legalForm'], name: null, fullName: null, director: null, inn: null, ogrn: null })} disabled={editing}>
              <SelectTrigger id="st-form"><SelectValue /></SelectTrigger>
              <SelectContent>{catalog.legalForms.map((f) => <SelectItem key={f} value={f}>{f === 'ИП' ? 'ИП — индивидуальный предприниматель' : f}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field id="st-name" label="Название" hint="Пусто — придумаем" error={nameError}>
            <Input id="st-name" maxLength={LIMITS.name} aria-invalid={!!nameError || undefined} value={c.name ?? ''} placeholder={c.legalForm === 'ИП' ? 'ИП Иванов И. И.' : `${c.legalForm} «Ромашка»`} onChange={(e) => setCompany({ name: e.target.value || null, fullName: null })} />
          </Field>
          <Field id="st-okved" label="Отрасль (ОКВЭД)" className="sm:col-span-2">
            <Select value={c.okved} onValueChange={(v) => setCompany({ okved: v, okvedName: null })}>
              <SelectTrigger id="st-okved"><SelectValue /></SelectTrigger>
              <SelectContent className="max-h-72">
                {catalog.okved.map((o) => <SelectItem key={o.code} value={o.code}>{o.code} · {o.name}</SelectItem>)}
                {!catalog.okved.some((o) => o.code === c.okved) && <SelectItem value={c.okved}>{c.okved} · {c.okvedName}</SelectItem>}
              </SelectContent>
            </Select>
          </Field>
          <Field id="st-region" label="Регион">
            <Select value={c.region} onValueChange={(v) => setCompany({ region: v, address: null })}>
              <SelectTrigger id="st-region"><SelectValue /></SelectTrigger>
              <SelectContent className="max-h-72">
                {catalog.regions.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}
                {!catalog.regions.includes(c.region) && <SelectItem value={c.region}>{c.region}</SelectItem>}
              </SelectContent>
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field id="st-age-y" label="Бизнесу, лет">
              <NumberInput id="st-age-y" value={years} max={50} onChange={(y) => setCompany({ ageMonths: y * 12 + months })} />
            </Field>
            <Field id="st-age-m" label="и месяцев">
              <NumberInput id="st-age-m" value={months} max={11} onChange={(m) => setCompany({ ageMonths: years * 12 + m })} />
            </Field>
          </div>
          <Field id="st-emp" label="Сотрудников" hint="Пусто — по выручке и отрасли">
            <IntInput id="st-emp" nullable max={LIMITS.employees} value={c.employees ?? null} onChange={(v) => setCompany({ employees: v })} />
          </Field>
        </div>
      </Section>

      <Section icon={<Landmark />} title="Расчётный счёт в банке" hint="По оборотам банк видит выручку без документов; помесячные цифры строятся сами">
        <Toggle id="st-acc" label="Есть счёт в банке" hint="Без счёта выручку клиент укажет в анкете, предодобренной суммы не будет" checked={a.hasAccount} onChange={(v) => setAccount({ hasAccount: v })} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="st-rev" label={a.hasAccount ? 'Средние поступления в месяц' : 'Выручка в месяц (со слов клиента)'}>
            <MoneyInput id="st-rev" max={LIMITS.monthlyMoney} value={a.monthlyRevenue} onChange={(v) => setAccount({ monthlyRevenue: v })} />
          </Field>
          {a.hasAccount && (
            <Field id="st-bal" label="Остаток на счёте" hint="Пусто — около трети месячной выручки">
              <MoneyInput id="st-bal" value={a.balance ?? 0} onChange={(v) => setAccount({ balance: v || null })} />
            </Field>
          )}
        </div>
        {a.hasAccount && (
          <>
            <div>
              <div className="mb-2 flex items-center justify-between text-xs">
                <span className="font-medium text-muted-foreground">Динамика: последние 3 мес. к предыдущим 3</span>
                <span className={`font-semibold tnum ${a.trendPct > 5 ? 'text-st-success' : a.trendPct < -5 ? 'text-st-negative' : ''}`}>{a.trendPct > 0 ? '+' : ''}{a.trendPct}%</span>
              </div>
              <Slider aria-label="Динамика оборотов" min={-40} max={40} step={1} value={[a.trendPct]} onValueChange={([v]) => setAccount({ trendPct: v })} />
            </div>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Колебания выручки">
              {VOLATILITY.map((x) => (
                <button key={x.v} type="button" aria-pressed={a.volatility === x.v} onClick={() => setAccount({ volatility: x.v })} className={`rounded-full border px-3 py-1.5 text-xs cursor-pointer ${a.volatility === x.v ? 'border-foreground bg-foreground text-background' : 'hover:bg-muted'}`}>
                  {x.label}
                </button>
              ))}
            </div>
          </>
        )}
      </Section>

      <Section icon={<CreditCard />} title="Кредитная история (БКИ)" hint="Текущие кредиты, их платежи и просрочки — главные факторы риска">
        {spec.bki.loans.length === 0 && <p className="rounded-xl bg-muted px-3 py-2.5 text-sm text-muted-foreground">Кредитов нет — кредитная история пустая.</p>}
        {spec.bki.loans.map((l, i) => (
          <div key={i} className="space-y-3 rounded-xl border p-3.5">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold">Кредит {i + 1}</p>
              <Button type="button" variant="ghost" size="sm" onClick={() => set({ bki: { ...spec.bki, loans: spec.bki.loans.filter((_, j) => j !== i) } })} aria-label={`Удалить кредит ${i + 1}`}>
                <Trash2 /> Удалить
              </Button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field id={`st-cr-${i}`} label="Кредитор">
                <Select value={l.creditor} onValueChange={(v) => setLoan(i, { creditor: v })}>
                  <SelectTrigger id={`st-cr-${i}`}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {catalog.creditors.map((x) => <SelectItem key={x} value={x}>{x}</SelectItem>)}
                    {!catalog.creditors.includes(l.creditor) && <SelectItem value={l.creditor}>{l.creditor}</SelectItem>}
                  </SelectContent>
                </Select>
              </Field>
              <Field id={`st-tp-${i}`} label="Вид">
                <Select value={l.type} onValueChange={(v) => setLoan(i, { type: v })}>
                  <SelectTrigger id={`st-tp-${i}`}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {catalog.loanTypes.map((x) => <SelectItem key={x} value={x}>{x}</SelectItem>)}
                    {!catalog.loanTypes.includes(l.type) && <SelectItem value={l.type}>{l.type}</SelectItem>}
                  </SelectContent>
                </Select>
              </Field>
              <Field id={`st-out-${i}`} label="Остаток долга">
                <MoneyInput id={`st-out-${i}`} value={l.outstanding} onChange={(v) => setLoan(i, { outstanding: v, amount: Math.max(l.amount, v) })} />
              </Field>
              <Field id={`st-pay-${i}`} label="Платёж в месяц">
                <MoneyInput id={`st-pay-${i}`} max={LIMITS.monthlyMoney} value={l.monthlyPayment} onChange={(v) => setLoan(i, { monthlyPayment: v })} />
              </Field>
              <Field id={`st-od-${i}`} label="Максимальная просрочка" hint="0 — платил вовремя; от 90 дней — отказ">
                <NumberInput id={`st-od-${i}`} value={l.maxOverdueDays} max={3650} suffix="дн." onChange={(v) => setLoan(i, { maxOverdueDays: v })} />
              </Field>
              <Field id={`st-op-${i}`} label="Открыт">
                <NumberInput id={`st-op-${i}`} value={l.openedMonthsAgo} max={600} suffix="мес. назад" onChange={(v) => setLoan(i, { openedMonthsAgo: v })} />
              </Field>
            </div>
          </div>
        ))}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={spec.bki.loans.length >= 10}
            onClick={() => set({ bki: { ...spec.bki, loans: [...spec.bki.loans, { creditor: catalog.creditors[0], type: catalog.loanTypes[0], amount: 1_000_000, outstanding: 600_000, monthlyPayment: 60_000, maxOverdueDays: 0, openedMonthsAgo: 12 }] } })}
          >
            <Plus /> Добавить кредит
          </Button>
          <Field id="st-inq" label="Запросов в БКИ за 90 дней" className="w-48">
            <NumberInput id="st-inq" value={spec.bki.inquiries90d} max={100} onChange={(v) => set({ bki: { ...spec.bki, inquiries90d: v } })} />
          </Field>
        </div>
      </Section>

      <Section icon={<ReceiptText />} title="ФНС и реестр" hint="Риск-признаки из сервиса «Прозрачный бизнес» и ЕГРЮЛ">
        <Field id="st-tax" label="Задолженность по налогам">
          <MoneyInput id="st-tax" value={spec.fns.taxArrears} onChange={(v) => set({ fns: { ...spec.fns, taxArrears: v } })} />
        </Field>
        <div className="grid gap-2 sm:grid-cols-3">
          <Toggle id="st-mass" label="Массовый адрес" checked={spec.fns.massAddress} onChange={(v) => set({ fns: { ...spec.fns, massAddress: v } })} />
          <Toggle id="st-disq" label="Руководитель дисквалифицирован" checked={spec.fns.disqualifiedDirector} onChange={(v) => set({ fns: { ...spec.fns, disqualifiedDirector: v } })} />
          <Toggle id="st-liq" label="В стадии ликвидации" checked={c.liquidating} onChange={(v) => setCompany({ liquidating: v })} />
        </div>
      </Section>

      <Section icon={<UserRound />} title="Пользователь кабинета" hint="Под ним жюри войдёт и пройдёт путь клиента">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="st-fio" label="ФИО" hint="Пусто — придумаем">
            <Input id="st-fio" maxLength={LIMITS.name} value={user.fullName ?? ''} onChange={(e) => setUser({ fullName: e.target.value || null })} />
          </Field>
          <Field id="st-pos" label="Должность" hint="Пусто — по форме собственности">
            <Input id="st-pos" maxLength={LIMITS.name} value={user.position ?? ''} onChange={(e) => setUser({ position: e.target.value || null })} />
          </Field>
          <Field id="st-email" label="Email для входа" hint="Пусто — studio-…@demo.ru">
            <Input id="st-email" type="email" maxLength={LIMITS.email} autoComplete="off" value={user.email ?? ''} onChange={(e) => setUser({ email: e.target.value || null })} />
          </Field>
          <Field id="st-pass" label={editing ? 'Новый пароль' : 'Пароль'} hint={editing ? 'Пусто — не менять' : 'Пусто — demo'}>
            <Input id="st-pass" type="text" maxLength={64} autoComplete="off" value={user.password ?? ''} onChange={(e) => setUser({ password: e.target.value || null })} />
          </Field>
        </div>
      </Section>

      <Section icon={<ReceiptText />} title="Подпись сценария">
        <Field id="st-title" label="Как назвать клиента в списке" hint="Например: «Кафе с налоговым долгом»">
          <Input id="st-title" value={spec.title ?? ''} onChange={(e) => set({ title: e.target.value || null })} maxLength={200} />
        </Field>
      </Section>
    </div>
  );
}
