import { Link } from 'react-router';
import {
  AlertCircle, ArrowRight, Check, CheckCircle2, CircleDashed, Clock, Loader2, RefreshCw, UserRound, Bot, Landmark, Trash2, X, XCircle,
} from 'lucide-react';
import type { Application, ApplicationEvent, ApplicationStatus, CheckItem } from '@/api/types';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { cn } from '@/shared/lib/utils';
import { formatDateTime, formatMoney, formatTerm } from '@/shared/lib/format';
import { PHASES, phaseStates, STATUS_META, type Tone } from './statusMeta';
import { legalLabels } from '@/entities/company/legal';

const toneIcon: Record<Tone, typeof Check> = {
  progress: Loader2,
  action: AlertCircle,
  success: CheckCircle2,
  negative: XCircle,
  neutral: CircleDashed,
};

export function StatusBadge({ status, className }: { status: ApplicationStatus; className?: string }) {
  const m = STATUS_META[status];
  const Icon = toneIcon[m.tone];
  return (
    <Badge variant={m.tone} className={className}>
      <Icon className={cn(m.isProcessing && m.tone === 'progress' && 'animate-spin [animation-duration:2.5s]')} />
      {m.label}
    </Badge>
  );
}

/** 5 понятных этапов вместо внутренних статусов */
export function PhaseStepper({ status, compact = false, entrepreneur = false }: { status: ApplicationStatus; compact?: boolean; entrepreneur?: boolean }) {
  const states = phaseStates(status);
  const tone = STATUS_META[status].tone;
  return (
    <ol className="flex w-full items-start" aria-label="Этапы заявки">
      {PHASES.map((p, i) => {
        const s = states[i];
        const isLast = i === PHASES.length - 1;
        return (
          <li key={p.id} className="relative flex flex-1 flex-col items-center text-center" aria-current={s === 'current' ? 'step' : undefined}>
            {!isLast && (
              <span
                className={cn('absolute left-1/2 h-0.5 w-full transition-colors duration-700', compact ? 'top-3' : 'top-4', states[i + 1] !== 'upcoming' ? 'bg-st-success' : 'bg-border')}
                aria-hidden
              />
            )}
            <span
              className={cn(
                'relative z-10 grid place-items-center rounded-full border-2 bg-background transition-all duration-500',
                compact ? 'size-6' : 'size-8',
                s === 'done' && 'border-st-success bg-st-success text-white',
                s === 'current' && tone === 'action' && 'border-st-action bg-st-action-bg text-st-action',
                s === 'current' && tone === 'success' && 'border-st-success bg-st-success-bg text-st-success',
                s === 'current' && (tone === 'progress' || tone === 'neutral') && 'border-st-progress bg-st-progress-bg text-st-progress animate-pulse-ring',
                s === 'stopped' && (tone === 'negative' ? 'border-st-negative bg-st-negative-bg text-st-negative' : 'border-st-neutral bg-st-neutral-bg text-st-neutral'),
                s === 'upcoming' && 'border-border text-muted-foreground',
              )}
            >
              {s === 'done' ? <Check className={compact ? 'size-3.5' : 'size-4'} strokeWidth={3} />
                : s === 'stopped' ? <X className={compact ? 'size-3.5' : 'size-4'} strokeWidth={3} />
                : <span className={cn('font-bold', compact ? 'text-[10px]' : 'text-xs')}>{i + 1}</span>}
            </span>
            {!compact && (
              <>
                <span className={cn('mt-2 max-w-full text-center text-[10px] leading-tight font-semibold min-[400px]:text-xs sm:text-sm', s === 'upcoming' && 'text-muted-foreground')}>
                  {p.short ? <><span className="min-[400px]:hidden">{p.short}</span><span className="max-[399px]:hidden">{p.label}</span></> : p.label}
                </span>
                <span className="hidden sm:block text-[11px] text-muted-foreground">{p.id === 'checking' ? `${legalLabels(entrepreneur).registry}, БКИ, обороты` : p.hint}</span>
              </>
            )}
          </li>
        );
      })}
    </ol>
  );
}

const bannerStyles: Record<Tone, string> = {
  progress: 'border-st-progress/20 bg-st-progress-bg',
  action: 'border-st-action/30 bg-st-action-bg',
  success: 'border-st-success/25 bg-st-success-bg',
  negative: 'border-st-negative/20 bg-st-negative-bg',
  neutral: 'bg-muted',
};
const bannerIcon: Record<Tone, string> = {
  progress: 'text-st-progress', action: 'text-st-action', success: 'text-st-success', negative: 'text-st-negative', neutral: 'text-st-neutral',
};

/** Баннер «что происходит и что дальше». aria-live — экранные дикторы озвучат смену статуса */
export function StatusBanner({ app, children }: { app: Application; children?: React.ReactNode }) {
  const m = STATUS_META[app.status];
  const Icon = toneIcon[m.tone];
  return (
    <div className={cn('rounded-2xl border p-5 sm:p-6 animate-fade-up', bannerStyles[m.tone])} aria-live="polite" key={app.status}>
      <div className="flex gap-4">
        <span className={cn('mt-0.5 grid size-10 shrink-0 place-items-center rounded-full bg-background shadow-sm', bannerIcon[m.tone])}>
          <Icon className={cn('size-5', m.isProcessing && m.tone === 'progress' && 'animate-spin [animation-duration:2.5s]')} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg sm:text-xl font-extrabold leading-snug">{m.title}</h2>
          <p className="mt-1 text-sm text-muted-foreground leading-relaxed">{app.processingNote && m.isProcessing ? app.processingNote : m.hint}</p>
          {(app.etaNote ?? m.eta) && m.isProcessing && (
            <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-background/70 px-2.5 py-1 text-xs font-medium">
              <Clock className="size-3.5" /> Ожидаемое время: {app.etaNote ?? m.eta}
            </p>
          )}
          {children}
        </div>
      </div>
    </div>
  );
}

const checkIcon = {
  pending: <CircleDashed className="size-4 text-muted-foreground" />,
  running: <Loader2 className="size-4 animate-spin text-st-progress" />,
  done: <CheckCircle2 className="size-4 text-st-success" />,
  retrying: <RefreshCw className="size-4 animate-spin text-st-action [animation-duration:2s]" />,
  failed: <AlertCircle className="size-4 text-st-action" />,
};

export function ChecksList({ checks, entrepreneur = false }: { checks: CheckItem[]; entrepreneur?: boolean }) {
  const L = legalLabels(entrepreneur);
  const label = (c: CheckItem) => (c.code === 'egrul' ? L.checkRegistry : c.code === 'bki' ? L.checkBki : c.label);
  if (!checks.length) return null;
  return (
    <ul className="mt-4 space-y-1.5 rounded-xl bg-background/70 p-3">
      {checks.map((c) => (
        <li key={c.code} className={cn('flex items-start gap-2.5 text-sm transition-opacity', c.state === 'pending' && 'opacity-55')}>
          <span className="mt-0.5">{checkIcon[c.state]}</span>
          <span className="min-w-0">
            <span className={cn(c.state === 'running' && 'font-medium')}>{label(c)}</span>
            {c.note && <span className={cn('block text-xs text-muted-foreground', c.state === 'retrying' && 'text-st-action font-medium')}>{c.note}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

const actorIcon = { client: UserRound, system: Bot, analyst: Landmark };
const dot: Record<Tone, string> = {
  progress: 'bg-st-progress', action: 'bg-st-action', success: 'bg-st-success', negative: 'bg-st-negative', neutral: 'bg-st-neutral',
};

export function EventTimeline({ events, limit }: { events: ApplicationEvent[]; limit?: number }) {
  const list = [...events].reverse().slice(0, limit);
  return (
    <ol className="relative space-y-4 before:absolute before:top-2 before:bottom-2 before:left-[5px] before:w-px before:bg-border">
      {list.map((e, i) => {
        const A = actorIcon[e.actor];
        return (
          <li key={e.id} className={cn('relative pl-6', i === 0 && 'animate-fade-up')}>
            <span className={cn('absolute top-1.5 left-0 size-[11px] rounded-full ring-4 ring-card', dot[e.tone])} />
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="text-sm font-medium">{e.title}</span>
            </div>
            {e.description && <p className="mt-0.5 text-xs text-muted-foreground leading-relaxed">{e.description}</p>}
            <p className="mt-0.5 flex items-center gap-1 text-[11px] text-muted-foreground">
              <A className="size-3" />
              {e.actor === 'system' ? 'Система' : e.actorName ?? (e.actor === 'analyst' ? 'Специалист банка' : 'Вы')} · {formatDateTime(e.at)}
            </p>
          </li>
        );
      })}
    </ol>
  );
}

export function ApplicationCard({ app, onDelete }: { app: Application; onDelete?: () => void }) {
  const m = STATUS_META[app.status];
  return (
    <div className="relative">
      <Link
        to={`/app/applications/${app.id}`}
        className={cn(
          'group block rounded-2xl border bg-card p-4 sm:p-5 transition-all hover:border-foreground/15 hover:shadow-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30',
          onDelete && 'pb-14 sm:pb-14',
        )}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">Заявка №{app.number} · {formatDateTime(app.updatedAt)}</p>
            <p className="mt-0.5 font-semibold truncate">{app.productTitle}</p>
            <p className="text-sm tnum">
              {formatMoney(app.offer?.amount ?? app.amount)} · {formatTerm(app.offer?.termMonths ?? app.termMonths)}
            </p>
          </div>
          <StatusBadge status={app.status} />
        </div>
        <div className="mt-4">
          <PhaseStepper status={app.status} compact />
        </div>
        {m.needsClientAction && (
          <div className="mt-4 flex items-center justify-between gap-2 rounded-xl bg-st-action-bg px-3 py-2 text-sm">
            <span className="font-medium text-st-action">{m.actionLabel}</span>
            <ArrowRight className="size-4 text-st-action transition-transform group-hover:translate-x-0.5" />
          </div>
        )}
      </Link>
      {onDelete && (
        <button
          type="button"
          onClick={onDelete}
          className="absolute bottom-3 left-4 inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-muted-foreground hover:bg-muted hover:text-st-negative cursor-pointer sm:left-5"
          aria-label={`Удалить заявку №${app.number} из списка`}
        >
          <Trash2 className="size-3.5" /> Удалить из списка
        </button>
      )}
    </div>
  );
}

export function ActionButton({ app }: { app: Application }) {
  const m = STATUS_META[app.status];
  if (!m.needsClientAction) return null;
  const to = app.status === 'DRAFT' ? `/app/apply/${app.id}` : `/app/applications/${app.id}`;
  return (
    <Button asChild size="sm">
      <Link to={to}>
        {m.actionLabel} <ArrowRight />
      </Link>
    </Button>
  );
}
