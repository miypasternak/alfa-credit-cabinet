import { Link } from 'react-router';
import { cn } from '@/shared/lib/utils';

export function Logo({ to = '/', dark = false, subtitle = 'Кредитный кабинет МСБ', className }: { to?: string; dark?: boolean; subtitle?: string; className?: string }) {
  return (
    <Link to={to} className={cn('flex items-center gap-2.5 shrink-0 rounded-xl outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40', className)}>
      <span className="grid size-9 place-items-center rounded-xl bg-primary text-white font-black text-xl tracking-tighter shadow-md shadow-primary/30" aria-hidden>
        А
      </span>
      {/* на самых узких экранах (до 360 px) остаётся только знак — иначе шапка не помещается */}
      <span className="leading-tight max-[359px]:sr-only">
        <span className={cn('block text-[15px] font-bold tracking-tight font-[family-name:var(--font-heading)]', dark ? 'text-white' : 'text-foreground')}>Альфа-Банк</span>
        <span className={cn('block text-[11px] font-medium uppercase tracking-wide max-[420px]:hidden', dark ? 'text-neutral-400' : 'text-muted-foreground')}>{subtitle}</span>
      </span>
    </Link>
  );
}
