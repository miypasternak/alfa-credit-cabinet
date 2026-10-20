import * as React from 'react';
import { cn } from '@/shared/lib/utils';

export function Input({ className, type, ...props }: React.ComponentProps<'input'>) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        'h-11 w-full min-w-0 rounded-xl border border-input bg-background px-3.5 text-sm transition-[color,box-shadow] outline-none placeholder:text-muted-foreground',
        'focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/20',
        'aria-invalid:border-destructive aria-invalid:ring-destructive/20 disabled:opacity-60 disabled:bg-muted read-only:bg-muted/60',
        className,
      )}
      {...props}
    />
  );
}
