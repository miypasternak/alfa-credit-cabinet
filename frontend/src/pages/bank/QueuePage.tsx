import { Link, useNavigate, useSearchParams } from 'react-router';
import { AlertTriangle, ClipboardList, Clock, Inbox } from 'lucide-react';
import { useQueue } from '@/api/hooks';
import { gradeVariant } from '@/entities/application/grade';
import { StatusBadge } from '@/entities/application/components';
import { EmptyState, ErrorState, PageHeader } from '@/shared/components/misc';
import { Badge } from '@/shared/ui/badge';
import { Card, CardContent } from '@/shared/ui/card';
import { Skeleton } from '@/shared/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/shared/ui/table';
import { Tabs, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { formatMoney } from '@/shared/lib/format';


const FINAL = new Set(['APPROVED', 'COUNTER_OFFER', 'REJECTED', 'ISSUED', 'CLOSED', 'CANCELLED']);

function waiting(min: number, status: string) {
  if (FINAL.has(status)) return <span className="text-muted-foreground">—</span>;
  const text = min < 60 ? `${min} мин` : min < 1440 ? `${Math.floor(min / 60)} ч ${min % 60} мин` : `${Math.floor(min / 1440)} дн`;
  const variant = min > 240 ? 'negative' : min > 60 ? 'action' : 'neutral';
  return <Badge variant={variant}><Clock /> {text}</Badge>;
}

export function QueuePage() {
  const [params, setParams] = useSearchParams();
  const filter = params.get('filter') ?? 'manual';
  const { data, isLoading, error, refetch } = useQueue(filter);
  const manual = useQueue('manual');
  const navigate = useNavigate();
  const queue = manual.data ?? [];
  const overdue = queue.filter((q) => q.waitingMinutes > 60).length;

  return (
    <div>
      <PageHeader title="Очередь заявок" description="Заявки, по которым нужно решение специалиста, и весь поток конвейера" />
      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        {[
          { icon: Inbox, label: 'Ждут решения', value: queue.length },
          { icon: AlertTriangle, label: 'Ожидают дольше часа', value: overdue },
          { icon: ClipboardList, label: 'Сумма в очереди', value: formatMoney(queue.reduce((s, q) => s + q.amount, 0)) },
        ].map((s) => (
          <Card key={s.label}>
            <CardContent className="flex items-center gap-3 p-4 sm:p-4">
              <span className="grid size-10 place-items-center rounded-xl bg-muted"><s.icon className="size-5" /></span>
              <div><p className="text-xs text-muted-foreground">{s.label}</p><p className="text-xl font-bold tnum">{s.value}</p></div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Tabs value={filter} onValueChange={(v) => setParams({ filter: v })} className="mb-4">
        <TabsList>
          <TabsTrigger value="manual">Ручная проверка</TabsTrigger>
          <TabsTrigger value="active">Все в работе</TabsTrigger>
          <TabsTrigger value="decided">Решённые</TabsTrigger>
          <TabsTrigger value="all">Все</TabsTrigger>
        </TabsList>
      </Tabs>

      {isLoading ? <Skeleton className="h-72" /> : error ? <ErrorState error={error} onRetry={refetch} /> : !data?.length ? (
        <EmptyState icon={<Inbox />} title="Очередь пуста" description="Новые заявки появятся автоматически — страница обновляется сама." />
      ) : (
        <>
        {/* Телефон: карточки — в таблице на узком экране не видно статуса, грейда и ожидания */}
        <ul className="space-y-3 md:hidden" aria-label="Заявки в очереди">
          {data.map((q) => (
            <li key={q.id}>
              <Link to={`/bank/applications/${q.id}`} className="block rounded-2xl border bg-card p-4 shadow-sm transition-colors hover:bg-muted/40" data-testid="queue-card">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs text-muted-foreground">№{q.number} · {q.productTitle}, {q.termMonths} мес.</p>
                    <p className="mt-0.5 font-semibold [overflow-wrap:anywhere]">{q.companyName}</p>
                  </div>
                  <p className="shrink-0 font-semibold tnum">{formatMoney(q.amount)}</p>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  <StatusBadge status={q.status} />
                  {q.grade && <Badge variant={gradeVariant[q.grade]}>{q.grade} · {q.score}</Badge>}
                  {q.flags.map((f) => <Badge key={f} variant="outline">{f}</Badge>)}
                </div>
                <p className="mt-2 text-xs text-muted-foreground">Ожидание: {waiting(q.waitingMinutes, q.status)}</p>
              </Link>
            </li>
          ))}
        </ul>
        <Card className="hidden overflow-hidden md:block">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-5">Заявка</TableHead>
                <TableHead>Компания</TableHead>
                <TableHead>Продукт</TableHead>
                <TableHead className="text-right">Сумма</TableHead>
                <TableHead>Грейд</TableHead>
                <TableHead>Флаги</TableHead>
                <TableHead>Статус</TableHead>
                <TableHead className="pr-5">Ожидание</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((q) => (
                <TableRow key={q.id} className="cursor-pointer" onClick={() => navigate(`/bank/applications/${q.id}`)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && navigate(`/bank/applications/${q.id}`)}>
                  <TableCell className="pl-5 font-semibold">№{q.number}</TableCell>
                  <TableCell><p className="font-medium">{q.companyName}</p><p className="text-xs text-muted-foreground">ИНН {q.inn}</p></TableCell>
                  <TableCell>{q.productTitle}<p className="text-xs text-muted-foreground">{q.termMonths} мес.</p></TableCell>
                  <TableCell className="text-right font-semibold tnum">{formatMoney(q.amount)}</TableCell>
                  <TableCell>{q.grade ? <Badge variant={gradeVariant[q.grade]}>{q.grade} · {q.score}</Badge> : <span className="text-muted-foreground">—</span>}</TableCell>
                  <TableCell className="whitespace-normal"><div className="flex max-w-64 flex-wrap gap-1">{q.flags.map((f) => <Badge key={f} variant="outline">{f}</Badge>)}</div></TableCell>
                  <TableCell><StatusBadge status={q.status} /></TableCell>
                  <TableCell className="pr-5">{waiting(q.waitingMinutes, q.status)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
        </>
      )}
    </div>
  );
}
