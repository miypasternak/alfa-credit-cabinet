import { useState } from 'react';
import { FileSignature, Loader2, Lock, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { useApplicationAction } from '@/api/hooks';
import type { Application } from '@/api/types';
import { useAuth } from '@/app/auth';
import { Button } from '@/shared/ui/button';
import { Card, CardContent } from '@/shared/ui/card';
import { Checkbox } from '@/shared/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { Input } from '@/shared/ui/input';
import { Label } from '@/shared/ui/label';
import { buildSchedule, calculateFinancials } from '@/shared/lib/finance';
import { formatDate, formatMoney, pluralMonths } from '@/shared/lib/format';

/**
 * Подписание договора простой электронной подписью внутри кабинета (симуляция).
 * Подтверждение — паролем от кабинета, без СМС: весь сценарий проходит в продукте.
 */
export function SignPanel({ app }: { app: Application }) {
  const o = app.offer!;
  const { session } = useAuth();
  const action = useApplicationAction(app.id);
  const [agree, setAgree] = useState(false);
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const fin = calculateFinancials(o.amount, o.termMonths, o.rate);
  const [today] = useState(() => new Date());
  const schedule = buildSchedule(o.amount, o.termMonths, o.rate, today).slice(0, 3);

  const sign = () => {
    setError(null);
    action.mutate(
      { path: 'sign', body: { agree, password } },
      {
        onSuccess: () => {
          setOpen(false);
          toast.success('Договор подписан', { description: 'Перечисляем деньги на расчётный счёт.' });
        },
        onError: (e) => setError(e.message),
      },
    );
  };

  return (
    <Card className="animate-fade-up">
      <CardContent className="space-y-5">
        <div className="max-h-[420px] overflow-y-auto rounded-2xl border bg-white p-6 text-[13px] leading-relaxed text-neutral-800 shadow-inner dark:bg-neutral-100">
          <p className="text-center text-xs uppercase tracking-wider text-neutral-500">Проект</p>
          <h3 className="mt-1 text-center text-base font-bold text-neutral-900">Кредитный договор № КД-{today.getFullYear()}-{app.number}</h3>
          <p className="mt-4"><b>Кредитор:</b> АО «Альфа-Банк» (учебный прототип). <b>Заёмщик:</b> {app.company?.name}, ИНН {app.company?.inn}, в лице {app.contact?.fullName}, {app.contact?.position?.toLowerCase()}.</p>
          <p className="mt-3 font-semibold text-neutral-900">1. Ключевые условия</p>
          <table className="mt-2 w-full text-left">
            <tbody className="[&_td]:border-b [&_td]:border-neutral-200 [&_td]:py-1.5">
              <tr><td className="text-neutral-500">Продукт</td><td>{o.productTitle}</td></tr>
              <tr><td className="text-neutral-500">Сумма кредита</td><td className="font-semibold">{formatMoney(o.amount)}</td></tr>
              <tr><td className="text-neutral-500">Срок</td><td>{pluralMonths(o.termMonths)}</td></tr>
              <tr><td className="text-neutral-500">Процентная ставка</td><td>{o.rate}% годовых, фиксированная</td></tr>
              <tr><td className="text-neutral-500">Ежемесячный платёж</td><td>{formatMoney(fin.monthly)} (аннуитет)</td></tr>
              <tr><td className="text-neutral-500">Полная сумма к возврату</td><td>{formatMoney(fin.total)}</td></tr>
              <tr><td className="text-neutral-500">Досрочное погашение</td><td>без комиссий, в любой день</td></tr>
            </tbody>
          </table>
          <p className="mt-3 font-semibold text-neutral-900">2. График платежей (начало)</p>
          <ul className="mt-1 list-inside list-disc text-neutral-600">
            {schedule.map((r) => <li key={r.n}>{formatDate(r.date)} — {formatMoney(r.payment)}</li>)}
            <li>… полный график — в разделе «Кредиты» после выдачи</li>
          </ul>
          <p className="mt-3 font-semibold text-neutral-900">3. Подписание</p>
          <p>Стороны признают простую электронную подпись в личном кабинете равнозначной собственноручной подписи. Денежные средства зачисляются на расчётный счёт Заёмщика после подписания.</p>
        </div>

        <label className="flex cursor-pointer items-start gap-3 rounded-2xl border p-4">
          <Checkbox checked={agree} onCheckedChange={(v) => setAgree(v === true)} className="mt-0.5" />
          <span className="text-sm"><span className="font-semibold">Я ознакомился с условиями договора</span><span className="block text-muted-foreground">и подтверждаю полномочия подписывать его от имени компании</span></span>
        </label>

        <Button size="lg" disabled={!agree} onClick={() => setOpen(true)}><FileSignature /> Подписать простой электронной подписью</Button>
        <p className="flex items-center gap-2 text-xs text-muted-foreground"><ShieldCheck className="size-4" /> Подписание проходит в кабинете. Визит в банк, СМС и курьер не нужны.</p>
        <p className="rounded-xl border border-dashed px-3 py-2 text-xs text-muted-foreground" role="note">
          <span className="font-semibold">Демо-версия:</span> подписание и зачисление смоделированы — договор не имеет юридической силы, реальные деньги не переводятся.
          В рабочей системе здесь будет интеграция с сервисом электронной подписи и АБС банка.
        </p>
      </CardContent>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Подтвердите подписание</DialogTitle>
            <DialogDescription>Введите пароль от кабинета ({session?.user.email}). В демо — <b>demo</b>.</DialogDescription>
          </DialogHeader>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); sign(); }}>
            <Label htmlFor="sign-pass" className="sr-only">Пароль</Label>
            <div className="relative">
              <Lock className="absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input id="sign-pass" type="password" maxLength={128} autoFocus value={password} onChange={(e) => setPassword(e.target.value)} className="pl-10" aria-invalid={!!error || undefined} placeholder="Пароль" />
            </div>
            {error && <p className="text-sm text-st-negative" role="alert">{error}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Отмена</Button>
              <Button type="submit" disabled={!password || action.isPending}>{action.isPending && <Loader2 className="animate-spin" />} Подписать</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
