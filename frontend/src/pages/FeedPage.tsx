import { useState } from 'react';
import { ChevronDown, Eye, EyeOff, Newspaper } from 'lucide-react';
import { useFeed, useHiddenFeed, useUnhideFeedItem } from '@/api/hooks';
import { Button } from '@/shared/ui/button';
import type { FeedCategory } from '@/api/types';
import { useCompany } from '@/app/auth';
import { FeedCard } from '@/features/feed/FeedCard';
import { EmptyState, ErrorState, PageHeader } from '@/shared/components/misc';
import { Skeleton } from '@/shared/ui/skeleton';
import { cn } from '@/shared/lib/utils';

const CATS: (FeedCategory | 'Все')[] = ['Все', 'Заявка', 'Для вас', 'Отрасль', 'Господдержка', 'Ставки', 'Налоги', 'Финграмотность'];

export function FeedPage() {
  const company = useCompany();
  const { data, isLoading, error, refetch } = useFeed(company.id);
  const [cat, setCat] = useState<(typeof CATS)[number]>('Все');
  const list = (data ?? []).filter((f) => cat === 'Все' || f.category === cat);
  const present = new Set((data ?? []).map((f) => f.category));
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Лента для вас" description={`Подобрано для ${company.name}: ОКВЭД ${company.okved}, ${company.region}, ваши заявки и кредиты`} />
      <div className="mb-5 flex flex-wrap gap-2" role="group" aria-label="Фильтр по категориям">
        {CATS.filter((c) => c === 'Все' || present.has(c)).map((c) => (
          <button key={c} type="button" aria-pressed={cat === c} onClick={() => setCat(c)} className={cn('rounded-full border px-3.5 py-1.5 text-sm cursor-pointer transition-colors', cat === c ? 'border-foreground bg-foreground text-background' : 'bg-card hover:bg-muted')}>
            {c}
          </button>
        ))}
      </div>
      {isLoading ? <div className="space-y-3">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-32" />)}</div>
        : error ? <ErrorState error={error} onRetry={refetch} />
        : list.length === 0 ? <EmptyState icon={<Newspaper />} title="В этой категории пока пусто" />
        : <div className="space-y-3">{list.map((f) => <FeedCard key={f.id} item={f} />)}</div>}
      <HiddenCards companyId={company.id} />
    </div>
  );
}

/** Скрытые карточки: свёрнутый список внизу ленты, каждую можно вернуть */
function HiddenCards({ companyId }: { companyId: string }) {
  const [open, setOpen] = useState(false);
  const { data } = useHiddenFeed(companyId);
  const unhide = useUnhideFeedItem();
  if (!data?.length) return null;
  return (
    <section className="mt-8 border-t pt-4" aria-label="Скрытые карточки">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground cursor-pointer">
        <EyeOff className="size-4" /> Скрытые ({data.length})
        <ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <ul className="mt-3 space-y-2">
          {data.map((f) => (
            <li key={f.id} className="flex items-center gap-3 rounded-xl border bg-card px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-[11px] text-muted-foreground">{f.category}</p>
                <p className="truncate text-sm font-medium">{f.title}</p>
              </div>
              <Button size="sm" variant="outline" disabled={unhide.isPending} onClick={() => unhide.mutate(f.id)}>
                <Eye /> Вернуть
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
