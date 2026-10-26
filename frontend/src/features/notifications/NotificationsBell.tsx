import { useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router';
import { Bell } from 'lucide-react';
import { toast } from 'sonner';
import { useNotifications, useReadNotifications } from '@/api/hooks';
import { Button } from '@/shared/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/shared/ui/dropdown-menu';
import { cn } from '@/shared/lib/utils';
import { formatDateTime } from '@/shared/lib/format';

const toneDot = { progress: 'bg-st-progress', action: 'bg-st-action', success: 'bg-st-success', negative: 'bg-st-negative', neutral: 'bg-st-neutral' };

/**
 * Уведомления внутри продукта — вместо СМС и почты (ограничение кейса).
 * Новые события показываются всплывающим тостом в любом месте кабинета.
 */
export function NotificationsBell({ basePath }: { basePath: '/app' | '/bank' }) {
  const { data = [] } = useNotifications();
  const read = useReadNotifications();
  const navigate = useNavigate();
  const seen = useRef<Set<string> | null>(null);
  const unread = data.filter((n) => !n.read).length;

  useEffect(() => {
    if (!data.length && seen.current === null) return;
    if (seen.current === null) {
      seen.current = new Set(data.map((n) => n.id));
      return;
    }
    for (const n of data) {
      if (seen.current.has(n.id)) continue;
      seen.current.add(n.id);
      const path = n.applicationId ? (basePath === '/bank' ? `/bank/applications/${n.applicationId}` : `/app/applications/${n.applicationId}`) : null;
      const fn = n.tone === 'success' ? toast.success : n.tone === 'negative' ? toast.error : n.tone === 'action' ? toast.warning : toast.info;
      fn(n.title, { description: n.body.slice(0, 140), action: path ? { label: 'Открыть', onClick: () => navigate(path) } : undefined, duration: 7000 });
    }
  }, [data, basePath, navigate]);

  return (
    <DropdownMenu onOpenChange={(o) => !o && unread && read.mutate()}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={`Уведомления${unread ? `: ${unread} новых` : ''}`}>
          <Bell />
          {unread > 0 && <span className="absolute top-1.5 right-1.5 grid min-w-4 h-4 place-items-center rounded-full bg-primary px-1 text-[10px] font-bold text-white">{unread}</span>}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[min(92vw,380px)] p-0">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <span className="font-semibold text-sm">Уведомления</span>
          {basePath === '/app' && <Link to="/app/notifications" className="text-xs text-primary hover:underline">Все</Link>}
        </div>
        <div className="max-h-96 overflow-y-auto">
          {data.length === 0 && <p className="px-4 py-8 text-center text-sm text-muted-foreground">Пока ничего нового</p>}
          {data.slice(0, 8).map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => n.applicationId && navigate(basePath === '/bank' ? `/bank/applications/${n.applicationId}` : `/app/applications/${n.applicationId}`)}
              className={cn('flex w-full gap-3 border-b px-4 py-3 text-left last:border-0 hover:bg-muted cursor-pointer', !n.read && 'bg-st-progress-bg/40')}
            >
              <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', toneDot[n.tone])} />
              <span className="min-w-0">
                <span className="block text-sm font-medium leading-snug">{n.title}</span>
                {n.body && <span className="mt-0.5 line-clamp-2 block text-xs text-muted-foreground">{n.body}</span>}
                <span className="mt-1 block text-[11px] text-muted-foreground">{formatDateTime(n.at)}</span>
              </span>
            </button>
          ))}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
