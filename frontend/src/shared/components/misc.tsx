import { Link } from 'react-router';
import type { ReactNode } from 'react';
import { AlertTriangle, Building2, Info, Landmark, FileText, UserRound } from 'lucide-react';
import type { DataSource } from '@/api/types';
import { Button } from '@/shared/ui/button';
import { Tooltip } from '@/shared/ui/tooltip';
import { Skeleton } from '@/shared/ui/skeleton';
import { cn } from '@/shared/lib/utils';

export function PageHeader({ title, description, actions, back }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; back?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between animate-fade-up">
      <div className="min-w-0">
        {back}
        <h1 className="text-2xl sm:text-[28px] font-extrabold leading-tight">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

const SOURCE: Record<DataSource, { label: string; icon: typeof Building2; tip: string }> = {
  egrul: { label: 'из ЕГРЮЛ', icon: Landmark, tip: 'Данные подставлены из государственного реестра — вводить их не нужно' },
  bank: { label: 'по оборотам в банке', icon: Building2, tip: 'Рассчитано по поступлениям на ваш расчётный счёт за 6 месяцев' },
  client: { label: 'указано вами', icon: UserRound, tip: 'Значение введено вручную' },
  document: { label: 'из документа', icon: FileText, tip: 'Распознано из загруженного документа' },
};

export function SourceBadge({ source, className, label }: { source: DataSource; className?: string; label?: string }) {
  const s = { ...SOURCE[source], ...(label ? { label } : {}) };
  return (
    <Tooltip content={s.tip}>
      <span className={cn('inline-flex cursor-help items-center gap-1 rounded-full bg-st-progress-bg px-2 py-0.5 text-[11px] font-semibold text-st-progress', source === 'client' && 'bg-muted text-muted-foreground', className)}>
        <s.icon className="size-3" />
        {s.label}
      </span>
    </Tooltip>
  );
}

export function InfoTip({ children }: { children: ReactNode }) {
  return (
    <Tooltip content={children}>
      <button type="button" className="inline-flex size-4 cursor-help items-center justify-center rounded-full text-muted-foreground hover:text-foreground align-middle" aria-label="Подсказка">
        <Info className="size-3.5" />
      </button>
    </Tooltip>
  );
}

export function EmptyState({ icon, title, description, action, className }: { icon: ReactNode; title: string; description?: string; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col items-center justify-center rounded-2xl border border-dashed bg-surface px-6 py-12 text-center', className)}>
      <div className="mb-3 grid size-12 place-items-center rounded-2xl bg-background text-muted-foreground shadow-sm [&_svg]:size-6">{icon}</div>
      <p className="font-semibold">{title}</p>
      {description && <p className="mt-1 max-w-sm text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/**
 * Ошибка загрузки. `back` — куда вернуться, если записи нет (404: чужая, удалённая или от другого пользователя):
 * тогда вместо бесполезного «Повторить» — переход к списку.
 */
export function ErrorState({ error, onRetry, back }: { error: unknown; onRetry?: () => void; back?: { to: string; label: string } }) {
  const notFound = (error as { status?: number })?.status === 404;
  return (
    <div className="flex flex-col items-center rounded-2xl border bg-st-negative-bg/50 px-6 py-10 text-center">
      <AlertTriangle className="mb-2 size-6 text-st-negative" />
      <p className="font-semibold">{notFound ? 'Ничего не нашли' : 'Не удалось загрузить данные'}</p>
      <p className="mt-1 text-sm text-muted-foreground">
        {(error as Error)?.message}
        {notFound && ' Возможно, она удалена или открыта под другим пользователем.'}
      </p>
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        {back && (notFound || !onRetry) && (
          <Button asChild size="sm">
            <Link to={back.to}>{back.label}</Link>
          </Button>
        )}
        {onRetry && !notFound && (
          <Button variant="outline" size="sm" onClick={onRetry}>
            Повторить
          </Button>
        )}
      </div>
    </div>
  );
}

export function PageSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Загрузка">
      <Skeleton className="h-9 w-64" />
      <Skeleton className="h-28 w-full" />
      <div className="grid gap-4 md:grid-cols-2">
        <Skeleton className="h-48" />
        <Skeleton className="h-48" />
      </div>
    </div>
  );
}

/** Строка «ярлык — значение» */
export function KV({ label, value, className }: { label: ReactNode; value: ReactNode; className?: string }) {
  return (
    <div className={cn('flex items-baseline justify-between gap-4 py-1.5 text-sm', className)}>
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className="min-w-0 text-right font-medium tnum break-words">{value}</span>
    </div>
  );
}
