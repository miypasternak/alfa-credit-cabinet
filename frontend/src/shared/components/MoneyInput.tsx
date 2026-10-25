import { useState } from 'react';
import { Input } from '@/shared/ui/input';
import { formatNumber, parseMoneyInput } from '@/shared/lib/format';
import { cn } from '@/shared/lib/utils';

/** Абсолютный предел любой суммы в кабинете — как на бэкенде */
export const MONEY_LIMIT = 10_000_000_000;

/** Сколько цифр можно набрать, чтобы не выйти за `max` по разрядам (дальше — понятная ошибка поля) */
const digitsOf = (max: number) => String(Math.trunc(Math.abs(max))).length;

/**
 * Поле суммы с разделителями разрядов: «3 500 000 ₽».
 * Только цифры: буквы, знаки и лишние разряды при наборе и вставке отбрасываются, ведущие нули убираются.
 * `max` ограничивает число разрядов — длинное число физически не набрать, оно не вылезает за экран.
 */
export function MoneyInput({
  value, onChange, onBlur, className, id, invalid, max = MONEY_LIMIT, ...rest
}: { value: number; onChange: (v: number) => void; onBlur?: () => void; className?: string; id?: string; invalid?: boolean; max?: number } & Omit<React.ComponentProps<'input'>, 'value' | 'onChange' | 'max'>) {
  const [text, setText] = useState(value ? formatNumber(value) : '');
  // если значение поменяли снаружи (ползунок), показываем его; иначе — то, что набирает пользователь
  const display = parseMoneyInput(text) === value ? text : value ? formatNumber(value) : '';
  const maxDigits = digitsOf(Math.min(max, MONEY_LIMIT));
  return (
    <div className="relative">
      <Input
        id={id}
        inputMode="numeric"
        autoComplete="off"
        value={display}
        aria-invalid={invalid || undefined}
        onChange={(e) => {
          const digits = e.target.value.replace(/\D/g, '').replace(/^0+/, '').slice(0, maxDigits);
          const n = Number(digits) || 0;
          setText(n ? formatNumber(n) : '');
          onChange(n);
        }}
        onBlur={onBlur}
        className={cn('pr-9 text-base font-semibold tnum', className)}
        {...rest}
      />
      <span className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 text-sm text-muted-foreground">₽</span>
    </div>
  );
}
