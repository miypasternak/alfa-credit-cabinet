import { useState } from 'react';
import { Newspaper } from 'lucide-react';
import { useFeed } from '@/api/hooks';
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
    </div>
  );
}
