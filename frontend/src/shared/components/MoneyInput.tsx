import { useState } from 'react';
import { Input } from '@/shared/ui/input';
import { formatNumber, parseMoneyInput } from '@/shared/lib/format';
import { cn } from '@/shared/lib/utils';

/** Поле суммы с разделителями разрядов: «3 500 000 ₽» */
export function MoneyInput({
  value, onChange, onBlur, className, id, invalid, ...rest
}: { value: number; onChange: (v: number) => void; onBlur?: () => void; className?: string; id?: string; invalid?: boolean } & Omit<React.ComponentProps<'input'>, 'value' | 'onChange'>) {
  const [text, setText] = useState(value ? formatNumber(value) : '');
  // если значение поменяли снаружи (ползунок), показываем его; иначе — то, что набирает пользователь
  const display = parseMoneyInput(text) === value ? text : value ? formatNumber(value) : '';
  return (
    <div className="relative">
      <Input
        id={id}
        inputMode="numeric"
        autoComplete="off"
        value={display}
        aria-invalid={invalid || undefined}
        onChange={(e) => {
          const n = parseMoneyInput(e.target.value);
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
