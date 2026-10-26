import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, CalendarClock, Check, Info, Loader2, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { useApplicationAction, useProducts } from '@/api/hooks';
import type { Application } from '@/api/types';
import { useAssistantPanel } from '@/features/assistant/AssistantProvider';
import { Button } from '@/shared/ui/button';
import { Card, CardContent } from '@/shared/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { Slider } from '@/shared/ui/slider';
import { calculateFinancials, floorTo, maxAmountForPayment } from '@/shared/lib/finance';
import { formatDate, formatMoney, pluralMonths } from '@/shared/lib/format';
import { GUARANTEE_NOTE, mayNeedGuarantee } from '@/entities/company/legal';

export interface OfferPreview { amount: number; termMonths: number }

/** Одобренные условия или интерактивное контрпредложение (клиент сам выбирает срок).
 *  onPreview сообщает выбранные сейчас сумму и срок — их показывают «Параметры заявки». */
export function OfferPanel({ app, onPreview }: { app: Application; onPreview?: (p: OfferPreview) => void }) {
  const offer = app.offer!;
  const { data: products } = useProducts();
  const product = products?.find((p) => p.code === offer.productCode);
  const action = useApplicationAction(app.id);
  const { open } = useAssistantPanel();
  const [term, setTerm] = useState(offer.termMonths);
  const [declineOpen, setDeclineOpen] = useState(false);
  const isCounter = offer.kind === 'counter';
  const flexible = isCounter && offer.maxTermMonths > offer.minTermMonths;

  // та же формула, что у бэкенда: сумма = min(запрошено, лимит при сроке) с округлением до 100 тыс.
  const amount = useMemo(() => {
    if (!flexible) return offer.amount;
    const byPayment = floorTo(maxAmountForPayment(offer.maxMonthlyPayment, term, offer.rate));
    return Math.min(offer.requestedAmount, offer.maxAmount, product?.maxAmount ?? Infinity, byPayment);
  }, [flexible, offer, term, product]);
  const fin = calculateFinancials(amount, term, offer.rate);
  useEffect(() => { onPreview?.({ amount, termMonths: term }); }, [amount, term, onPreview]);

  const accept = () =>
    action.mutate(
      { path: 'offer/accept', body: { termMonths: term } },
      { onSuccess: () => toast.success('Условия приняты', { description: 'Договор сформирован — осталось подписать.' }), onError: (e) => toast.error(e.message) },
    );

  return (
    <Card className="overflow-hidden animate-fade-up">
      <CardContent className="space-y-5">
        {isCounter ? (
          <div className="grid gap-3 sm:grid-cols-[1fr_auto_1fr] sm:items-center">
            <div className="rounded-2xl border border-dashed p-4">
              <p className="text-xs text-muted-foreground">Вы просили</p>
              <p className="text-xl font-bold tnum text-muted-foreground line-through decoration-1">{formatMoney(offer.requestedAmount)}</p>
              <p className="text-sm text-muted-foreground">на {pluralMonths(offer.requestedTermMonths)}</p>
            </div>
            <ArrowRight className="mx-auto hidden size-5 text-muted-foreground sm:block" />
            <div className="rounded-2xl border-2 border-st-action/40 bg-st-action-bg p-4">
              <p className="text-xs text-st-action font-semibold">Мы предлагаем</p>
              <p className="text-2xl font-black tnum" aria-live="polite">{formatMoney(amount)}</p>
              <p className="text-sm">на {pluralMonths(term)} под {offer.rate}%</p>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ['Сумма', formatMoney(offer.amount)],
              ['Срок', pluralMonths(offer.termMonths)],
              ['Ставка', `${offer.rate}% годовых`],
              ['Платёж', formatMoney(fin.monthly)],
            ].map(([k, v]) => (
              <div key={k} className="rounded-2xl bg-surface p-4">
                <p className="text-xs text-muted-foreground">{k}</p>
                <p className="mt-0.5 text-lg font-bold tnum">{v}</p>
              </div>
            ))}
          </div>
        )}

        {flexible && (
          <div className="rounded-2xl border p-4">
            <div className="flex items-center justify-between gap-3">
              <p className="flex items-center gap-2 text-sm font-semibold"><CalendarClock className="size-4" /> Выберите срок</p>
              <p className="text-sm font-semibold tnum">{pluralMonths(term)}</p>
            </div>
            <Slider className="mt-3" value={[term]} min={offer.minTermMonths} max={offer.maxTermMonths} step={1} onValueChange={([v]) => setTerm(v)} aria-label="Срок предложения" />
            <div className="flex justify-between text-xs text-muted-foreground"><span>{offer.minTermMonths} мес.</span><span>{offer.maxTermMonths} мес.</span></div>
            <p className="mt-3 text-sm text-muted-foreground">
              Платёж не выше безопасного уровня <b className="text-foreground tnum">{formatMoney(offer.maxMonthlyPayment)}</b> в месяц. Чем длиннее срок — тем больше доступная сумма.
            </p>
          </div>
        )}

        {mayNeedGuarantee(app.company?.inn, offer.productCode, amount) && (
          <p className="flex gap-2 rounded-2xl border border-st-progress/30 bg-st-progress-bg p-3 text-sm text-st-progress" role="note">
            <Info className="mt-0.5 size-4 shrink-0" />{GUARANTEE_NOTE}
          </p>
        )}

        <div className="grid gap-2 rounded-2xl bg-surface p-4 text-sm sm:grid-cols-3">
          <p><span className="text-muted-foreground">Платёж:</span> <b className="tnum">{formatMoney(fin.monthly)}</b>/мес.</p>
          <p><span className="text-muted-foreground">Переплата:</span> <b className="tnum">{formatMoney(fin.overpayment)}</b></p>
          <p><span className="text-muted-foreground">Действует до:</span> <b>{formatDate(offer.expiresAt)}</b></p>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <Button size="lg" onClick={accept} disabled={action.isPending}>
            {action.isPending ? <Loader2 className="animate-spin" /> : <Check />} Принять {isCounter ? 'предложение' : 'условия'}
          </Button>
          <Button size="lg" variant="outline" onClick={() => open({ applicationId: app.id, message: isCounter ? 'Почему сумма меньше запрошенной?' : undefined, suggestions: ['Почему сумма меньше запрошенной?', 'Что если взять на максимальный срок?'] })}>
            <Sparkles className="text-primary" /> Спросить помощника
          </Button>
          <Button size="lg" variant="ghost" className="sm:ml-auto" onClick={() => setDeclineOpen(true)}>Отказаться</Button>
        </div>
      </CardContent>

      <Dialog open={declineOpen} onOpenChange={setDeclineOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Отказаться от предложения?</DialogTitle>
            <DialogDescription>Заявка будет закрыта. Новую можно подать в любой момент — данные компании подставятся автоматически.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeclineOpen(false)}>Вернуться</Button>
            <Button variant="destructive" onClick={() => action.mutate({ path: 'offer/decline' }, { onSuccess: () => setDeclineOpen(false) })}>Отказаться</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
