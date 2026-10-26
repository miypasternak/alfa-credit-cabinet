import { useCallback, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { ArrowLeft, ArrowRight, Banknote, FileText, MoreHorizontal, PartyPopper, Plus, Sparkles, Trash2, UserRoundSearch, XCircle } from 'lucide-react';
import { useApplication, useApplicationAction, useApplicationEvents, useDeleteApplication } from '@/api/hooks';
import type { Application } from '@/api/types';
import { ChecksList, EventTimeline, PhaseStepper, StatusBadge, StatusBanner } from '@/entities/application/components';
import { STATUS_META } from '@/entities/application/statusMeta';
import { PURPOSE_LABELS } from '@/entities/product/labels';
import { DecisionReasons } from '@/features/application/DecisionReasons';
import { OfferPanel, type OfferPreview } from '@/features/application/OfferPanel';
import { SignPanel } from '@/features/application/SignPanel';
import { UploadDocsPanel } from '@/features/application/UploadDocsPanel';
import { useAssistantPanel } from '@/features/assistant/AssistantProvider';
import { ErrorState, KV, PageSkeleton } from '@/shared/components/misc';
import { Button } from '@/shared/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/shared/ui/dropdown-menu';
import { Skeleton } from '@/shared/ui/skeleton';
import { formatDateTime, formatMoney, pluralMonths } from '@/shared/lib/format';
import { CLIENT, useDocumentTitle } from '@/shared/lib/title';
import { isEntrepreneur } from '@/entities/company/legal';

export function ApplicationPage() {
  const { id = '' } = useParams();
  const { data: app, error, isLoading, refetch } = useApplication(id);
  useDocumentTitle(app && `Заявка №${app.number} · ${CLIENT}`);
  const live = !!app && STATUS_META[app.status].isProcessing;
  const events = useApplicationEvents(id, live);
  const { open } = useAssistantPanel();
  const [cancelOpen, setCancelOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const del = useDeleteApplication();
  const navigate = useNavigate();
  const action = useApplicationAction(id);
  const [preview, setPreview] = useState<OfferPreview | null>(null);
  const onPreview = useCallback((p: OfferPreview) => setPreview(p), []);

  if (isLoading) return <PageSkeleton />;
  if (error || !app) return <ErrorState error={error} onRetry={refetch} back={{ to: '/app/applications', label: 'К списку заявок' }} />;
  const meta = STATUS_META[app.status];

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between animate-fade-up">
        <div className="min-w-0">
          <Button variant="ghost" size="sm" asChild className="-ml-3 mb-1"><Link to="/app/applications"><ArrowLeft /> Все заявки</Link></Button>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl sm:text-[28px] font-extrabold">Заявка №{app.number}</h1>
            <StatusBadge status={app.status} />
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {app.productTitle} · {formatMoney(app.amount)} · {pluralMonths(app.termMonths)} · обновлено {formatDateTime(app.updatedAt)}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => open({ applicationId: app.id, suggestions: ['Что сейчас происходит с заявкой?', 'Почему такое решение?', 'Сколько ещё ждать?'] })}>
            <Sparkles className="text-primary" /> Спросить о заявке
          </Button>
          {(app.allowedActions.includes('cancel') || app.allowedActions.includes('delete')) && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="outline" size="icon" aria-label="Ещё действия"><MoreHorizontal /></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {app.allowedActions.includes('cancel') && (
                  <DropdownMenuItem onSelect={() => setCancelOpen(true)} className="text-st-negative"><XCircle className="text-st-negative!" /> Отменить заявку</DropdownMenuItem>
                )}
                {app.allowedActions.includes('delete') && (
                  <DropdownMenuItem onSelect={() => setDeleteOpen(true)} className="text-st-negative"><Trash2 className="text-st-negative!" /> Удалить из списка</DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      <Card><CardContent className="py-5"><PhaseStepper status={app.status} entrepreneur={isEntrepreneur(app.company?.inn)} /></CardContent></Card>

      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <div className="min-w-0 space-y-5">
          <StatusBanner app={app}>
            {meta.isProcessing && app.status !== 'MANUAL_REVIEW' && <ChecksList checks={app.checks} entrepreneur={isEntrepreneur(app.company?.inn)} />}
            {app.status === 'MANUAL_REVIEW' && <ManualReviewNote />}
            {app.status === 'DRAFT' && (
              <Button className="mt-4" asChild><Link to={`/app/apply/${app.id}`}>Продолжить заполнение <ArrowRight /></Link></Button>
            )}
            {app.status === 'ISSUED' && app.loanId && (
              <div className="mt-4 flex flex-wrap gap-2">
                <Button asChild><Link to={`/app/loans/${app.loanId}`}><Banknote /> График платежей</Link></Button>
                <Button variant="outline" asChild><Link to="/app"><PartyPopper /> На главную</Link></Button>
              </div>
            )}
            {(app.status === 'CANCELLED' || app.status === 'CLOSED' || app.status === 'REJECTED') && (
              <Button className="mt-4" variant="outline" asChild><Link to="/app/financing"><Plus /> Новая заявка</Link></Button>
            )}
          </StatusBanner>

          {app.status === 'NEEDS_INFO' && <UploadDocsPanel app={app} />}
          {(app.status === 'APPROVED' || app.status === 'COUNTER_OFFER') && app.offer && <OfferPanel key={`${app.id}-${app.version}`} app={app} onPreview={onPreview} />}
          {app.status === 'SIGNING' && app.offer && <SignPanel app={app} />}
          {app.status === 'ISSUED' && app.offer && <IssuedSummary app={app} />}
          {app.decision && ['APPROVED', 'COUNTER_OFFER', 'REJECTED'].includes(app.status) && <DecisionReasons decision={app.decision} />}
        </div>

        <aside className="space-y-5">
          <Card>
            <CardHeader><CardTitle>Параметры заявки</CardTitle></CardHeader>
            <CardContent className="pt-3">
              <KV label="Продукт" value={app.productTitle} />
              <OfferTerms app={app} preview={preview} />
              <KV label="Цель" value={app.purpose ? PURPOSE_LABELS[app.purpose] : '—'} />
              <KV label="Компания" value={app.companyName} />
              {app.submittedAt && <KV label="Отправлена" value={formatDateTime(app.submittedAt)} />}
              {app.documents.length > 0 && (
                <div className="mt-3 border-t pt-3">
                  <p className="mb-1.5 text-xs font-semibold text-muted-foreground">Документы</p>
                  {app.documents.map((d) => <p key={d.id} className="flex items-center gap-2 py-0.5 text-sm"><FileText className="size-4 text-muted-foreground" /><span className="truncate">{d.fileName}</span></p>)}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Что уже сделано</CardTitle></CardHeader>
            <CardContent className="pt-4">
              {events.isLoading ? <Skeleton className="h-40" /> : <EventTimeline events={events.data ?? []} />}
            </CardContent>
          </Card>
        </aside>
      </div>

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Удалить заявку №{app.number} из списка?</DialogTitle>
            <DialogDescription>Она пропадёт из вашего кабинета. Банк хранит историю обращений, подать новую заявку можно в любой момент.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteOpen(false)}>Оставить</Button>
            <Button
              variant="destructive"
              disabled={del.isPending}
              onClick={() => del.mutate(app.id, {
                onSuccess: () => { toast.success(`Заявка №${app.number} удалена из списка`); navigate('/app/applications'); },
                onError: (e) => toast.error((e as Error).message),
              })}
            >
              Удалить
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Отменить заявку №{app.number}?</DialogTitle>
            <DialogDescription>Проверка будет остановлена. Подать новую заявку можно в любой момент.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCancelOpen(false)}>Не отменять</Button>
            <Button variant="destructive" onClick={() => action.mutate({ path: 'cancel' }, { onSuccess: () => setCancelOpen(false) })}>Отменить заявку</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ManualReviewNote() {
  return (
    <div className="mt-4 rounded-xl bg-background/70 p-4 text-sm">
      <p className="flex items-center gap-2 font-semibold"><UserRoundSearch className="size-4" /> Что смотрит специалист</p>
      <ul className="mt-2 space-y-1 text-muted-foreground">
        <li>• Финансовые показатели и данные из источников</li>
        <li>• Соответствие суммы и срока задачам бизнеса</li>
        <li>• Загруженные документы, если они есть</li>
      </ul>
      <p className="mt-2 text-xs text-muted-foreground">Решение появится здесь автоматически — обновлять страницу не нужно.</p>
    </div>
  );
}

function IssuedSummary({ app }: { app: Application }) {
  const o = app.offer!;
  return (
    <Card className="overflow-hidden border-st-success/30">
      <CardContent className="grid gap-4 sm:grid-cols-3">
        <div><p className="text-xs text-muted-foreground">Зачислено</p><p className="text-2xl font-black tnum">{formatMoney(o.amount)}</p></div>
        <div><p className="text-xs text-muted-foreground">Ставка и срок</p><p className="font-semibold">{o.rate}% · {pluralMonths(o.termMonths)}</p></div>
        <div><p className="text-xs text-muted-foreground">Ежемесячный платёж</p><p className="font-semibold tnum">{formatMoney(o.monthlyPayment)}</p></div>
      </CardContent>
    </Card>
  );
}

const ACCEPTED = new Set<Application['status']>(['SIGNING', 'DISBURSING', 'ISSUED', 'CLOSED']);

/** Сумма и срок: до принятия контрпредложения — «запрошено» и живое «предложено банком»,
 *  после принятия — итоговые условия и, если отличаются, исходный запрос. */
function OfferTerms({ app, preview }: { app: Application; preview: OfferPreview | null }) {
  const o = app.offer;
  if (app.status === 'COUNTER_OFFER' && o) {
    const p = preview ?? { amount: o.amount, termMonths: o.termMonths };
    return (
      <>
        <KV label="Запрошено" value={<span className="text-muted-foreground"><span className="block whitespace-nowrap">{formatMoney(o.requestedAmount)}</span><span className="block text-xs">на {pluralMonths(o.requestedTermMonths)}</span></span>} />
        <KV label="Предложено банком" value={<span className="font-semibold text-st-action" aria-live="polite"><span className="block whitespace-nowrap">{formatMoney(p.amount)}</span><span className="block text-xs">на {pluralMonths(p.termMonths)}</span></span>} />
      </>
    );
  }
  const changed = !!o && ACCEPTED.has(app.status) && o.requestedAmount != null
    && (o.requestedAmount !== app.amount || o.requestedTermMonths !== app.termMonths);
  return (
    <>
      <KV label="Сумма" value={formatMoney(app.amount)} />
      <KV label="Срок" value={pluralMonths(app.termMonths)} />
      {changed && <p className="pb-1 text-right text-xs text-muted-foreground">Запрашивали: {formatMoney(o.requestedAmount)} на {pluralMonths(o.requestedTermMonths)}</p>}
    </>
  );
}
