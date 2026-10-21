import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/shared/lib/utils';

const alertVariants = cva('relative w-full rounded-2xl border px-4 py-3.5 text-sm flex gap-3 [&>svg]:size-5 [&>svg]:shrink-0 [&>svg]:mt-0.5', {
  variants: {
    variant: {
      default: 'bg-card',
      progress: 'border-st-progress/20 bg-st-progress-bg [&>svg]:text-st-progress',
      action: 'border-st-action/25 bg-st-action-bg [&>svg]:text-st-action',
      success: 'border-st-success/20 bg-st-success-bg [&>svg]:text-st-success',
      negative: 'border-st-negative/20 bg-st-negative-bg [&>svg]:text-st-negative',
      neutral: 'bg-muted [&>svg]:text-muted-foreground',
    },
  },
  defaultVariants: { variant: 'default' },
});

export function Alert({ className, variant, ...props }: React.ComponentProps<'div'> & VariantProps<typeof alertVariants>) {
  return <div role="alert" className={cn(alertVariants({ variant }), className)} {...props} />;
}
export function AlertTitle({ className, ...props }: React.ComponentProps<'div'>) {
  return <div className={cn('font-semibold leading-snug', className)} {...props} />;
}
export function AlertDescription({ className, ...props }: React.ComponentProps<'div'>) {
  return <div className={cn('text-muted-foreground mt-0.5 leading-relaxed', className)} {...props} />;
}
