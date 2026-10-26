import { Link } from 'react-router';
import { ArrowRight, EyeOff, Info, Lightbulb, Newspaper, Bell } from 'lucide-react';
import type { FeedItem } from '@/api/types';
import { toast } from 'sonner';
import { useHideFeedItem, useUnhideFeedItem } from '@/api/hooks';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Tooltip } from '@/shared/ui/tooltip';
import { cn } from '@/shared/lib/utils';
import { formatAgo } from '@/shared/lib/format';

const KIND = {
  event: { icon: Bell, cls: 'bg-st-action-bg text-st-action' },
  tip: { icon: Lightbulb, cls: 'bg-primary/10 text-primary' },
  news: { icon: Newspaper, cls: 'bg-muted text-muted-foreground' },
};

export function FeedCard({ item, compact = false }: { item: FeedItem; compact?: boolean }) {
  const hide = useHideFeedItem();
  const unhide = useUnhideFeedItem();
  const k = KIND[item.kind];
  const canHide = item.kind !== 'event' && item.hideable !== false;
  // mutateAsync, а не колбэк mutate(): карточка может исчезнуть из ленты (обновление) раньше ответа сервера,
  // и колбэк размонтированного компонента не вызвался бы — уведомление с «Отменить» потерялось бы.
  const onHide = () =>
    hide.mutateAsync(item.id).then(
      () =>
        toast('Карточка скрыта', {
          description: 'Вернуть её можно внизу ленты, в разделе «Скрытые».',
          action: { label: 'Отменить', onClick: () => unhide.mutate(item.id) },
        }),
      (e: Error) => toast.error(e.message),
    );
  return (
    <article className={cn('group rounded-2xl border bg-card p-4 animate-fade-up', item.kind === 'event' && 'border-st-action/30')}>
      <div className="flex items-start gap-3">
        <span className={cn('grid size-9 shrink-0 place-items-center rounded-xl', k.cls)}><k.icon className="size-4" /></span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
            <Badge variant="outline" className="px-2 py-0 text-[10px]">{item.category}</Badge>
            <span>{formatAgo(item.publishedAt)}</span>
          </div>
          <h3 className={cn('mt-1.5 font-semibold leading-snug', compact ? 'text-sm' : 'text-[15px]')}>{item.title}</h3>
          {!compact && <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{item.body}</p>}
          <p className="mt-2 flex items-start gap-1 text-[11px] text-muted-foreground">
            <Info className="mt-px size-3 shrink-0" />
            <span><span className="font-medium">Почему вы это видите:</span> {item.reason}</span>
          </p>
          {item.link && (
            <Button variant="link" size="sm" asChild className="mt-1 h-auto text-xs">
              <Link to={item.link.to}>{item.link.label} <ArrowRight className="size-3!" /></Link>
            </Button>
          )}
        </div>
        {canHide && (
          <Tooltip content="Не показывать">
            <button type="button" onClick={onHide} className="rounded-full p-1.5 text-muted-foreground opacity-0 transition-opacity hover:bg-muted group-hover:opacity-100 focus-visible:opacity-100 cursor-pointer" aria-label="Скрыть">
              <EyeOff className="size-3.5" />
            </button>
          </Tooltip>
        )}
      </div>
    </article>
  );
}
