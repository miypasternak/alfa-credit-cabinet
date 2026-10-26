import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { ArrowLeft, Check, Copy, Landmark, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { useLoan, useLoans } from '@/api/hooks';
import { useCompany } from '@/app/auth';
import { BalanceChart } from '@/shared/components/charts';
import { EmptyState, ErrorState, KV, PageHeader, PageSkeleton } from '@/shared/components/misc';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/card';
import { Progress } from '@/shared/ui/progress';
import { Tooltip } from '@/shared/ui/tooltip';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/shared/ui/table';
import { formatDate, formatDateTime, formatMoney, pluralMonths } from '@/shared/lib/format';
import { CLIENT, useDocumentTitle } from '@/shared/lib/title';

export function LoansPage() {
  const company = useCompany();
  const { data, isLoading, error, refetch } = useLoans(company.id);
  return (
    <div>
      <PageHeader title="Кредиты" description="Действующие и погашенные кредиты компании" />
      {isLoading ? <PageSkeleton /> : error ? <ErrorState error={error} onRetry={refetch} />
        : !data?.length ? <EmptyState icon={<Landmark />} title="Кредитов пока нет" description="После подписания договора кредит появится здесь вместе с графиком платежей." action={<Button asChild><Link to="/app/financing">Подобрать финансирование</Link></Button>} />
        : (
          <div className="grid gap-4 md:grid-cols-2">
            {data.map((l) => {
              const paidPct = Math.round(((l.amount - l.outstanding) / l.amount) * 100);
              return (
                <Link key={l.id} to={`/app/loans/${l.id}`} className="rounded-2xl border bg-card p-5 transition-shadow hover:shadow-md">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold">{l.productTitle}</p>
                      <p className="text-xs text-muted-foreground">Договор {l.contractNumber} · выдан {formatDate(l.issuedAt)}</p>
                    </div>
                    <Badge variant={l.outstanding > 0 ? 'progress' : 'success'}>{l.outstanding > 0 ? 'Действует' : 'Погашен'}</Badge>
                  </div>
                  <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
                    <div><p className="text-xs text-muted-foreground">Остаток долга</p><p className="text-lg font-bold tnum">{formatMoney(l.outstanding)}</p></div>
                    <div><p className="text-xs text-muted-foreground">Следующий платёж</p><p className="font-semibold tnum">{formatMoney(l.nextPaymentAmount)}</p><p className="text-xs text-muted-foreground">{formatDate(l.nextPaymentDate)}</p></div>
                  </div>
                  <Progress value={paidPct} className="mt-4" indicatorClassName="bg-st-success" aria-label="Погашено" />
                  <p className="mt-1 text-xs text-muted-foreground">Погашено {paidPct}% из {formatMoney(l.amount)}</p>
                </Link>
              );
            })}
          </div>
        )}
    </div>
  );
}

export function LoanPage() {
  const { id = '' } = useParams();
  const { data: l, isLoading, error, refetch } = useLoan(id);
  useDocumentTitle(l && `Кредит ${l.contractNumber} · ${CLIENT}`);
  const [now] = useState(() => Date.now());
  if (isLoading) return <PageSkeleton />;
  if (error || !l) return <ErrorState error={error} onRetry={refetch} back={{ to: '/app/loans', label: 'К списку кредитов' }} />;
  return (
    <div className="space-y-5">
      <PageHeader
        back={<Button variant="ghost" size="sm" asChild className="-ml-3 mb-1"><Link to="/app/loans"><ArrowLeft /> Кредиты</Link></Button>}
        title={l.productTitle}
        description={`Договор ${l.contractNumber} от ${formatDate(l.signedAt)}`}
        actions={<Button variant="outline" asChild><Link to={`/app/applications/${l.applicationId}`}>История заявки</Link></Button>}
      />
      <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
        <div className="min-w-0 space-y-5">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              ['Сумма кредита', formatMoney(l.amount)],
              ['Остаток долга', formatMoney(l.outstanding)],
              ['Ставка', `${l.rate}%`],
              ['Платёж', formatMoney(l.monthlyPayment)],
            ].map(([k, v]) => (
              <Card key={k} className="min-w-0"><CardContent className="p-3 min-[360px]:p-4"><p className="text-xs text-muted-foreground">{k}</p><p className="mt-0.5 text-base font-bold tnum min-[360px]:text-lg">{v}</p></CardContent></Card>
            ))}
          </div>
          <Card>
            <CardHeader><CardTitle>Остаток долга по графику</CardTitle></CardHeader>
            <CardContent><BalanceChart data={[{ date: l.issuedAt, balance: l.amount }, ...l.schedule]} /></CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>График платежей</CardTitle></CardHeader>
            <CardContent className="px-0 sm:px-0">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="pl-6">№</TableHead><TableHead>Дата</TableHead><TableHead className="text-right">Платёж</TableHead>
                    <TableHead className="text-right">Основной долг</TableHead><TableHead className="text-right">Проценты</TableHead><TableHead className="pr-6 text-right">Остаток</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {l.schedule.map((r) => {
                    const paid = new Date(r.date).getTime() < now;
                    return (
                      <TableRow key={r.n} className={paid ? 'text-muted-foreground' : ''}>
                        <TableCell className="pl-6 tnum">{r.n}</TableCell>
                        <TableCell>{formatDate(r.date)} {paid && <Badge variant="success" className="ml-1">оплачен</Badge>}</TableCell>
                        <TableCell className="text-right tnum font-medium">{formatMoney(r.payment)}</TableCell>
                        <TableCell className="text-right tnum">{formatMoney(r.principal)}</TableCell>
                        <TableCell className="text-right tnum">{formatMoney(r.interest)}</TableCell>
                        <TableCell className="pr-6 text-right tnum">{formatMoney(r.balance)}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
        <aside>
          <Card>
            <CardHeader><CardTitle>Договор</CardTitle></CardHeader>
            <CardContent className="pt-3">
              <KV label="Номер" value={l.contractNumber} />
              <KV label="Срок" value={pluralMonths(l.termMonths)} />
              <KV label="Выдан" value={formatDateTime(l.issuedAt)} />
              <KV label="Следующий платёж" value={formatDate(l.nextPaymentDate)} />
              <div className="mt-3 rounded-xl bg-surface p-3 text-xs">
                <p className="flex items-center gap-1.5 font-semibold"><ShieldCheck className="size-4 text-st-success" /> Подписан простой электронной подписью</p>
                <p className="mt-1 break-all text-muted-foreground">ID подписи: <span className="font-mono">{l.signatureId}</span></p>
                <DocumentHash hash={l.documentHash} />
              </div>
              <p className="mt-3 text-xs text-muted-foreground">Досрочное погашение — без комиссий в любой день.</p>
            </CardContent>
          </Card>
        </aside>
      </div>
    </div>
  );
}

/** Хэш — 71 символ без пробелов: показываем сокращённо, полный — в подсказке и по кнопке «Скопировать» */
function DocumentHash({ hash }: { hash: string }) {
  const [copied, setCopied] = useState(false);
  const [algo, value] = hash.includes(':') ? hash.split(':', 2) : ['', hash];
  const short = value.length > 14 ? `${algo ? `${algo}:` : ''}${value.slice(0, 6)}…${value.slice(-6)}` : hash;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(hash);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error('Не удалось скопировать — выделите хэш в подсказке вручную.');
    }
  };
  return (
    <p className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-muted-foreground">
      <span>Хэш документа:</span>
      <Tooltip content={<span className="break-all font-mono">{hash}</span>}>
        <span className="min-w-0 cursor-help truncate font-mono" tabIndex={0} aria-label={`Хэш документа ${hash}`} data-testid="doc-hash">{short}</span>
      </Tooltip>
      <button type="button" onClick={copy} className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md px-1 py-0.5 font-medium text-foreground hover:bg-muted" aria-label="Скопировать хэш документа">
        {copied ? <Check className="size-3.5 text-st-success" /> : <Copy className="size-3.5" />} {copied ? 'Скопировано' : 'Скопировать'}
      </button>
    </p>
  );
}
