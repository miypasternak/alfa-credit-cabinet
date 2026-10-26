import { useState } from 'react';
import { Link } from 'react-router';
import { FileText, Loader2, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useApplicationsPage, useDeleteApplication, useDeleteFinishedApplications } from '@/api/hooks';
import type { Application, ApplicationScope } from '@/api/types';
import { useCompany } from '@/app/auth';
import { ApplicationCard } from '@/entities/application/components';
import { EmptyState, ErrorState, PageHeader } from '@/shared/components/misc';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { Skeleton } from '@/shared/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '@/shared/ui/tabs';

/**
 * Список заявок. Сервер отдаёт по 12 заявок на раздел и счётчики, поэтому экран не разрастается,
 * сколько бы заявок ни было: остальное догружается кнопкой «Показать ещё».
 * Отменённые и закрытые заявки можно удалить из списка — по одной или все сразу.
 */
export function ApplicationsPage() {
  const company = useCompany();
  const [tab, setTab] = useState<ApplicationScope>('active');
  const q = useApplicationsPage(company.id, tab);
  const del = useDeleteApplication();
  const delAll = useDeleteFinishedApplications();
  const [confirm, setConfirm] = useState<{ kind: 'one'; app: Application } | { kind: 'all'; count: number } | null>(null);

  const pages = q.data?.pages ?? [];
  const list = pages.flatMap((p) => p.items);
  const counts = pages[0]?.counts;
  const total = pages[0]?.total ?? 0;
  const left = total - list.length;

  const doDelete = () => {
    if (!confirm) return;
    if (confirm.kind === 'one') {
      del.mutate(confirm.app.id, {
        onSuccess: () => { toast.success(`Заявка №${confirm.app.number} удалена из списка`); setConfirm(null); },
        onError: (e) => toast.error((e as Error).message),
      });
    } else {
      delAll.mutate(company.id, {
        onSuccess: (r) => { toast.success(`Удалено заявок: ${r.archived}`); setConfirm(null); },
        onError: (e) => toast.error((e as Error).message),
      });
    }
  };

  return (
    <div>
      <PageHeader title="Заявки" description={company.name} actions={<Button asChild><Link to="/app/financing"><Plus /> Новая заявка</Link></Button>} />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Tabs value={tab} onValueChange={(v) => setTab(v as ApplicationScope)} className="min-w-0 max-w-full">
          <TabsList>
            <TabsTrigger value="active">В работе{counts ? ` · ${counts.active}` : ''}</TabsTrigger>
            <TabsTrigger value="finished">Завершённые{counts ? ` · ${counts.finished}` : ''}</TabsTrigger>
            <TabsTrigger value="all">Все</TabsTrigger>
          </TabsList>
        </Tabs>
        {tab !== 'active' && counts && counts.deletable > 0 && (
          <Button variant="ghost" size="sm" onClick={() => setConfirm({ kind: 'all', count: counts.deletable })}>
            <Trash2 /> Удалить отменённые ({counts.deletable})
          </Button>
        )}
      </div>

      {q.isLoading ? <div className="grid gap-3 md:grid-cols-2"><Skeleton className="h-40" /><Skeleton className="h-40" /></div>
        : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} />
        : list.length === 0 ? <EmptyState icon={<FileText />} title={tab === 'active' ? 'Нет заявок в работе' : 'Здесь пока пусто'} description="Подберите финансирование — заявка займёт пару минут." action={<Button asChild><Link to="/app/financing"><Plus /> Подобрать</Link></Button>} />
        : (
          <>
            <div className="grid gap-3 md:grid-cols-2">
              {list.map((a) => (
                <ApplicationCard key={a.id} app={a} onDelete={a.allowedActions.includes('delete') ? () => setConfirm({ kind: 'one', app: a }) : undefined} />
              ))}
            </div>
            {q.hasNextPage && (
              <div className="mt-5 flex flex-col items-center gap-1">
                <Button variant="outline" onClick={() => q.fetchNextPage()} disabled={q.isFetchingNextPage}>
                  {q.isFetchingNextPage && <Loader2 className="animate-spin" />} Показать ещё
                </Button>
                <p className="text-xs text-muted-foreground">Показано {list.length} из {total}, осталось {left}</p>
              </div>
            )}
          </>
        )}

      <Dialog open={!!confirm} onOpenChange={(o) => !o && setConfirm(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {confirm?.kind === 'one' ? `Удалить заявку №${confirm.app.number} из списка?` : `Удалить отменённые заявки (${confirm?.kind === 'all' ? confirm.count : 0})?`}
            </DialogTitle>
            <DialogDescription>
              Они пропадут из вашего кабинета. Банк хранит историю обращений, как того требуют правила, — подать новую заявку можно в любой момент.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirm(null)}>Оставить</Button>
            <Button variant="destructive" onClick={doDelete} disabled={del.isPending || delAll.isPending}>
              {(del.isPending || delAll.isPending) && <Loader2 className="animate-spin" />} Удалить
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
