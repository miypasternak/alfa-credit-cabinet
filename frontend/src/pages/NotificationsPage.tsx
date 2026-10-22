import { Link } from 'react-router';
import { Bell, CheckCheck } from 'lucide-react';
import { useNotifications, useReadNotifications } from '@/api/hooks';
import { EmptyState, PageHeader } from '@/shared/components/misc';
import { Button } from '@/shared/ui/button';
import { Skeleton } from '@/shared/ui/skeleton';
import { cn } from '@/shared/lib/utils';
import { formatDateTime } from '@/shared/lib/format';

const dot = { progress: 'bg-st-progress', action: 'bg-st-action', success: 'bg-st-success', negative: 'bg-st-negative', neutral: 'bg-st-neutral' };

export function NotificationsPage() {
  const { data, isLoading } = useNotifications();
  const read = useReadNotifications();
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Уведомления" description="Все события по заявкам — здесь, внутри кабинета" actions={<Button variant="outline" onClick={() => read.mutate()}><CheckCheck /> Прочитать все</Button>} />
      {isLoading ? <Skeleton className="h-64" /> : !data?.length ? <EmptyState icon={<Bell />} title="Уведомлений пока нет" description="Когда по заявке появится решение или понадобится действие — сообщим здесь." /> : (
        <div className="divide-y overflow-hidden rounded-2xl border bg-card">
          {data.map((n) => (
            <Link key={n.id} to={n.applicationId ? `/app/applications/${n.applicationId}` : '#'} className={cn('flex gap-3 p-4 hover:bg-muted/50', !n.read && 'bg-st-progress-bg/40')}>
              <span className={cn('mt-1.5 size-2.5 shrink-0 rounded-full', dot[n.tone])} />
              <span className="min-w-0">
                <span className="block font-medium">{n.title}</span>
                {n.body && <span className="block text-sm text-muted-foreground">{n.body}</span>}
                <span className="mt-1 block text-xs text-muted-foreground">{formatDateTime(n.at)}</span>
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
