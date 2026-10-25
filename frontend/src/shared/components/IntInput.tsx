import { useState } from 'react';
import { Input } from '@/shared/ui/input';
import { cn } from '@/shared/lib/utils';

/**
 * Поле целого числа: сотрудники, годы, месяцы, срок.
 * Только цифры (без «+», «-», «e» и ведущих нулей), не больше `max`; меньше `min` — поправляется при уходе с поля.
 * `nullable` — пустое поле допустимо и значит «не указано» (onChange(null)).
 */
export function IntInput({
  value, onChange, min = 0, max, nullable = false, suffix, className, onBlur, ...rest
}: {
  value: number | null | undefined;
  onChange: (v: number | null) => void;
  min?: number;
  max: number;
  nullable?: boolean;
  suffix?: string;
} & Omit<React.ComponentProps<'input'>, 'value' | 'onChange' | 'min' | 'max' | 'type'>) {
  const shown = value == null || !Number.isFinite(value) ? '' : String(value);
  const [text, setText] = useState(shown);
  // значение поменяли снаружи — показываем его; пока человек стирает поле, держим пустую строку
  const matches = text === '' ? value == null || (!nullable && value === min) : Number(text) === value;
  const display = matches ? text : shown;
  return (
    <div className="relative">
      <Input
        inputMode="numeric"
        autoComplete="off"
        value={display}
        maxLength={String(max).length}
        onChange={(e) => {
          const digits = e.target.value.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
          if (digits === '') {
            setText('');
            onChange(nullable ? null : min);
            return;
          }
          const n = Math.min(max, Number(digits));
          setText(String(n));
          onChange(n);
        }}
        onBlur={(e) => {
          if (text !== '' && Number(text) < min) {
            setText(String(min));
            onChange(min);
          }
          onBlur?.(e);
        }}
        className={cn('tnum', suffix && 'pr-12', className)}
        {...rest}
      />
      {suffix && <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-muted-foreground">{suffix}</span>}
    </div>
  );
}
