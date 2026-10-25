import { useMemo, useState } from 'react';
import { ArrowRight, Info, ShieldCheck } from 'lucide-react';
import type { Product, ProductCode } from '@/api/types';
import { MoneyInput } from '@/shared/components/MoneyInput';
import { Button } from '@/shared/ui/button';
import { Label } from '@/shared/ui/label';
import { Slider } from '@/shared/ui/slider';
import { calculateFinancials, clamp, fitToProduct } from '@/shared/lib/finance';
import { formatMoney, formatMoneyShort, pluralMonths } from '@/shared/lib/format';
import { cn } from '@/shared/lib/utils';

export interface CalcValue {
  productCode: ProductCode;
  amount: number;
  termMonths: number;
}

/**
 * Калькулятор платежа. Расчёт — ориентировочный по минимальной ставке;
 * итоговые условия банк даёт в решении по заявке.
 */
export function Calculator({
  products, initial, onApply, applyLabel = 'Оформить заявку', pending = false, dark = false,
}: { products: Product[]; initial?: Partial<CalcValue>; onApply: (v: CalcValue) => void; applyLabel?: string; pending?: boolean; dark?: boolean }) {
  const first = products.find((p) => p.code === initial?.productCode) ?? products[0];
  const start = fitToProduct(first, initial?.amount ?? 3_000_000, initial?.termMonths ?? 12);
  const [code, setCode] = useState<ProductCode>(first.code);
  const [amount, setAmount] = useState(start.amount);
  const [term, setTerm] = useState(clamp(start.term, first.minTermMonths, first.maxTermMonths));
  const product = products.find((p) => p.code === code) ?? first;
  const fin = useMemo(() => calculateFinancials(amount, term, product.rateFrom), [amount, term, product.rateFrom]);
  const amountInvalid = amount < product.minAmount || amount > product.maxAmount;

  const selectProduct = (p: Product) => {
    setCode(p.code);
    setAmount((a) => clamp(a, p.minAmount, p.maxAmount));
    setTerm((t) => clamp(t, p.minTermMonths, p.maxTermMonths));
  };

  return (
    <div className="grid overflow-hidden rounded-3xl border bg-card shadow-xl shadow-black/5 lg:grid-cols-[1.4fr_1fr]">
      <div className="space-y-7 p-6 sm:p-8">
        <div>
          <p className="mb-3 text-sm font-semibold">Программа</p>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Кредитная программа">
            {products.map((p) => (
              <button
                key={p.code}
                type="button"
                role="radio"
                aria-checked={p.code === code}
                onClick={() => selectProduct(p)}
                className={cn('rounded-full border px-4 py-2 text-sm font-medium transition-all cursor-pointer', p.code === code ? 'border-foreground bg-foreground text-background' : 'hover:border-foreground/30 hover:bg-muted')}
              >
                {p.title}
              </button>
            ))}
          </div>
          <p className="mt-3 text-sm text-muted-foreground">{product.tagline}</p>
        </div>

        <div className="space-y-3">
          <div className="flex items-end justify-between gap-3">
            <Label htmlFor="calc-amount">Сумма</Label>
            <span className="text-xs text-muted-foreground">от {formatMoneyShort(product.minAmount)} до {formatMoneyShort(product.maxAmount)}</span>
          </div>
          <MoneyInput id="calc-amount" max={product.maxAmount} value={amount} onChange={setAmount} invalid={amountInvalid} onBlur={() => setAmount((a) => clamp(a, product.minAmount, product.maxAmount))} />
          <Slider
            value={[clamp(amount, product.minAmount, product.maxAmount)]}
            min={product.minAmount}
            max={product.maxAmount}
            step={product.maxAmount > 20_000_000 ? 500_000 : 100_000}
            onValueChange={([v]) => setAmount(v)}
            aria-label="Сумма кредита"
          />
          {amountInvalid && <p className="text-xs text-st-negative">Для этой программы сумма от {formatMoney(product.minAmount)} до {formatMoney(product.maxAmount)}</p>}
        </div>

        <div className="space-y-3">
          <div className="flex items-end justify-between">
            <Label>Срок</Label>
            <span className="text-base font-semibold tnum">{pluralMonths(term)}</span>
          </div>
          <Slider value={[term]} min={product.minTermMonths} max={product.maxTermMonths} step={1} onValueChange={([v]) => setTerm(v)} aria-label="Срок кредита в месяцах" />
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>{product.minTermMonths} мес.</span>
            <span>{product.maxTermMonths} мес.</span>
          </div>
        </div>
      </div>

      <div className={cn('flex flex-col justify-between gap-6 p-6 sm:p-8', dark ? 'bg-alfa-dark text-white' : 'bg-foreground text-background')}>
        <div>
          <p className="text-sm opacity-70">Ежемесячный платёж</p>
          <p className="mt-1 text-4xl font-black tracking-tight tnum font-[family-name:var(--font-heading)]" aria-live="polite">{formatMoney(fin.monthly)}</p>
          <dl className="mt-6 space-y-2.5 text-sm">
            <div className="flex justify-between gap-3"><dt className="opacity-70">Ставка</dt><dd className="font-semibold tnum">от {product.rateFrom}%</dd></div>
            <div className="flex justify-between gap-3"><dt className="opacity-70">Переплата</dt><dd className="font-semibold tnum">{formatMoney(fin.overpayment)}</dd></div>
            <div className="flex justify-between gap-3"><dt className="opacity-70">Всего к возврату</dt><dd className="font-semibold tnum">{formatMoney(fin.total)}</dd></div>
            <div className="flex justify-between gap-3"><dt className="opacity-70">Решение</dt><dd className="font-semibold">{product.decisionTime}</dd></div>
          </dl>
          <p className="mt-4 flex items-center gap-2 text-xs opacity-70">
            <ShieldCheck className="size-4 shrink-0" /> {product.requiresPledge ? 'Обеспечение — приобретаемое имущество' : 'Без залога и поручителей'}
          </p>
        </div>
        <div>
          <Button size="lg" className="w-full" disabled={amountInvalid || pending} onClick={() => onApply({ productCode: code, amount, termMonths: term })}>
            {applyLabel} <ArrowRight />
          </Button>
          <p className="mt-3 flex gap-1.5 text-[11px] leading-relaxed opacity-60">
            <Info className="mt-px size-3.5 shrink-0" /> Расчёт ориентировочный по минимальной ставке. Точные условия — в решении по заявке.
          </p>
        </div>
      </div>
    </div>
  );
}
