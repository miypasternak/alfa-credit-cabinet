import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { AlertTriangle, ArrowLeft, Bot, Building2, CheckCircle2, FileText, Landmark, Loader2, OctagonX, ScanSearch, TrendingUp, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { useAnalystDecision, useAnalystView, useProducts } from '@/api/hooks';
import type { AnalystAction, AnalystView, RequiredDocument } from '@/api/types';
import { EventTimeline, StatusBadge } from '@/entities/application/components';
import { PURPOSE_LABELS } from '@/entities/product/labels';
import { TurnoverChart } from '@/shared/components/charts';
import { MoneyInput } from '@/shared/components/MoneyInput';
import { IntInput } from '@/shared/components/IntInput';
import { LIMITS } from '@/shared/lib/limits';
import { ErrorState, KV, PageSkeleton } from '@/shared/components/misc';
import { Alert, AlertDescription, AlertTitle } from '@/shared/ui/alert';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/card';
import { Checkbox } from '@/shared/ui/checkbox';
import { Label } from '@/shared/ui/label';
import { RadioGroup, RadioGroupItem } from '@/shared/ui/radio-group';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/shared/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { Textarea } from '@/shared/ui/textarea';
import { calculateFinancials } from '@/shared/lib/finance';
import { formatDate, formatDateTime, formatMoney } from '@/shared/lib/format';
import { cn } from '@/shared/lib/utils';
import { gradeVariant } from '@/entities/application/grade';
import { BANK, useDocumentTitle } from '@/shared/lib/title';
import { GUARANTEE_NOTE, isEntrepreneur, legalLabels, mayNeedGuarantee } from '@/entities/company/legal';
import { CashForecastCard } from '@/features/company/CashForecastCard';

export function ReviewPage() {
  const { id = '' } = useParams();
  const { data, isLoading, error, refetch } = useAnalystView(id);
  useDocumentTitle(data && `Заявка №${data.application.number} · ${BANK}`);
  if (isLoading) return <PageSkeleton />;
  if (error || !data) return <ErrorState error={error} onRetry={refetch} back={{ to: '/bank', label: 'К очереди заявок' }} />;
  return <Review v={data} />;
}

function Review({ v }: { v: AnalystView }) {
  const a = v.application;
  const s = v.scoring;
  const src = v.sources;
  const L = legalLabels(isEntrepreneur(v.application.company?.inn ?? src?.egrul?.inn));
  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <Button variant="ghost" size="sm" asChild className="-ml-3 mb-1"><Link to="/bank"><ArrowLeft /> Очередь</Link></Button>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-extrabold">№{a.number} · {a.companyName}</h1>
            <StatusBadge status={a.status} />
            {s && <Badge variant={gradeVariant[s.grade]}>Грейд {s.grade}</Badge>}
            {!!v.sourceAttempts && <Badge variant="action" title="Источник не отвечает — конвейер повторяет запрос автоматически">Попыток запроса к источнику: {v.sourceAttempts}</Badge>}
          </div>
          <p className="mt-1 text-sm text-muted-foreground">{a.productTitle} · {formatMoney(a.amount)} на {a.termMonths} мес. · отправлена {a.submittedAt ? formatDateTime(a.submittedAt) : '—'}</p>
        </div>
      </div>

      {v.discrepancies.length > 0 && (
        <Alert variant="action">
          <AlertTriangle />
          <div>
            <AlertTitle>Расхождения между анкетой и источниками</AlertTitle>
            <AlertDescription>
              {v.discrepancies.map((d) => (
                <span key={d.field} className="block">
                  <b className="text-foreground">{d.label}:</b> заявлено {d.declared}, по данным {d.actual} <Badge variant={d.severity === 'high' ? 'negative' : 'action'} className="ml-1">{d.deltaPct > 0 ? '+' : ''}{d.deltaPct}%</Badge>
                </span>
              ))}
            </AlertDescription>
          </div>
        </Alert>
      )}

      <div className="grid gap-5 xl:grid-cols-[300px_1fr_360px]">
        {/* Левая колонка: анкета и сводка */}
        <div className="space-y-5">
          <Card>
            <CardHeader><CardTitle>Анкета клиента</CardTitle></CardHeader>
            <CardContent className="pt-3">
              {a.offer && ['SIGNING', 'DISBURSING', 'ISSUED', 'CLOSED'].includes(a.status)
                && (a.offer.requestedAmount !== a.amount || a.offer.requestedTermMonths !== a.termMonths) && (
                <KV label="Запрошено изначально" value={`${formatMoney(a.offer.requestedAmount)} · ${a.offer.requestedTermMonths} мес.`} />
              )}
              <KV label="Цель" value={a.purpose ? PURPOSE_LABELS[a.purpose] : '—'} />
              {a.purposeText && <p className="pb-2 text-sm text-muted-foreground">«{a.purposeText}»</p>}
              <KV label="Выручка/мес" value={formatMoney(a.financials?.monthlyRevenue ?? 0)} />
              <KV label="Источник выручки" value={a.financials?.monthlyRevenueSource === 'bank' ? 'обороты в банке' : 'указано клиентом'} />
              <KV label="Платежи по кредитам" value={formatMoney(a.financials?.currentDebtPayment ?? 0)} />
              <KV label="Сотрудников" value={a.financials?.employees ?? '—'} />
              <KV label="Заявитель" value={a.contact ? `${a.contact.fullName}` : '—'} />
              <KV label="Должность" value={a.contact?.position ?? '—'} />
              <KV label="Согласия на ПД и БКИ" value={(v.consents?.given ?? (a.consentBki && a.consentPersonalData)) ? 'даны' : 'нет'} />
              {v.consents?.given && (
                <p className="pb-2 text-xs text-muted-foreground" data-testid="consent-record">
                  {v.consents.recorded
                    ? <>Редакция {v.consents.version} · {v.consents.acceptedAt ? formatDateTime(v.consents.acceptedAt) : '—'} · {v.consents.ip ? `IP ${v.consents.ip}` : 'IP не зафиксирован (демо без сервера)'}</>
                    : 'Без журнала: демо-данные или заявка до обновления'}
                </p>
              )}
            </CardContent>
          </Card>
          <Card className="border-primary/20">
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Bot className="size-4 text-primary" /> Сводка для специалиста</CardTitle>
            </CardHeader>
            <CardContent className="pt-3">
              <ul className="space-y-2 text-sm">
                {v.aiSummary.map((x) => <li key={x} className={cn('leading-snug', x.startsWith('⚠') && 'text-st-action')}>{x}</li>)}
              </ul>
              {v.aiSummary.length === 0 && <p className="text-sm text-muted-foreground">Сводки нет: по заявке нет данных источников и скоринга.</p>}
              <p className="mt-3 text-[11px] text-muted-foreground">Сформирована автоматически по данным источников. Решение принимает специалист.</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>История</CardTitle></CardHeader>
            <CardContent className="pt-4"><EventTimeline events={v.events} /></CardContent>
          </Card>
        </div>

        {/* Центр: источники */}
        <div className="min-w-0">
          <Tabs defaultValue="egrul">
            <TabsList>
              <TabsTrigger value="egrul"><Landmark /> {L.registry}</TabsTrigger>
              <TabsTrigger value="bki"><ScanSearch /> БКИ</TabsTrigger>
              <TabsTrigger value="transparent"><Building2 /> ФНС</TabsTrigger>
              <TabsTrigger value="turnover"><TrendingUp /> Обороты</TabsTrigger>
              <TabsTrigger value="docs"><FileText /> Документы{a.documents.length ? ` (${a.documents.length})` : ''}</TabsTrigger>
            </TabsList>
            {!src ? (
              <>
                {(['egrul', 'bki', 'transparent', 'turnover'] as const).map((t) => (
                  <TabsContent key={t} value={t}><NoSources status={a.status} /></TabsContent>
                ))}
              </>
            ) : (
              <>
            <TabsContent value="egrul">
              <Card><CardContent>
                <KV label="Полное наименование" value={src.egrul.fullName} />
                <KV label={`ИНН / ${L.regNumber}`} value={`${src.egrul.inn} / ${src.egrul.ogrn}`} />
                <KV label={L.head} value={src.egrul.director} />
                <KV label="ОКВЭД" value={`${src.egrul.okved} ${src.egrul.okvedName}`} />
                <KV label="Адрес" value={src.egrul.address} />
                <KV label="Дата регистрации" value={formatDate(src.egrul.registeredAt)} />
                <KV label="Статус" value={src.egrul.status === 'active' ? <Badge variant="success">{L.registry === 'ЕГРИП' ? 'действующий' : 'действующая'}</Badge> : <Badge variant="negative">ликвидация</Badge>} />
                <p className="mt-3 text-[11px] text-muted-foreground">Источник: мок {L.registry} (смоделированная интеграция)</p>
              </CardContent></Card>
            </TabsContent>
            <TabsContent value="bki">
              <Card><CardContent>
                {!src.bki ? <p className="text-sm text-muted-foreground">Кредитная история ещё не получена.</p> : (
                  <>
                    <div className="grid grid-cols-3 gap-3">
                      <div className="rounded-xl bg-surface p-3"><p className="text-xs text-muted-foreground">Скор БКИ</p><p className="text-lg font-bold tnum">{src.bki.score || '—'}</p></div>
                      <div className="rounded-xl bg-surface p-3"><p className="text-xs text-muted-foreground">Макс. просрочка</p><p className={cn('text-lg font-bold', src.bki.maxOverdueDays > 0 && 'text-st-negative')}>{src.bki.maxOverdueDays} дн.</p></div>
                      <div className="rounded-xl bg-surface p-3"><p className="text-xs text-muted-foreground">Запросов за 90 дн.</p><p className="text-lg font-bold tnum">{src.bki.inquiries90d}</p></div>
                    </div>
                    {src.bki.loans.length === 0 ? <p className="mt-4 text-sm text-muted-foreground">Действующих обязательств нет.</p> : (
                      <Table className="mt-4">
                        <TableHeader><TableRow className="hover:bg-transparent"><TableHead>Кредитор</TableHead><TableHead>Тип</TableHead><TableHead className="text-right">Остаток</TableHead><TableHead className="text-right">Платёж/мес</TableHead><TableHead>Просрочка</TableHead></TableRow></TableHeader>
                        <TableBody>
                          {src.bki.loans.map((l) => (
                            <TableRow key={l.creditor + l.type}>
                              <TableCell className="whitespace-normal">{l.creditor}</TableCell>
                              <TableCell className="whitespace-normal">{l.type}</TableCell>
                              <TableCell className="text-right tnum">{formatMoney(l.outstanding)}</TableCell>
                              <TableCell className="text-right tnum">{formatMoney(l.monthlyPayment)}</TableCell>
                              <TableCell>{l.maxOverdueDays ? <Badge variant="negative">{l.maxOverdueDays} дн.</Badge> : <Badge variant="success">нет</Badge>}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    )}
                  </>
                )}
              </CardContent></Card>
            </TabsContent>
            <TabsContent value="transparent">
              <Card><CardContent>
                <KV label="Адрес массовой регистрации" value={src.transparent.massAddress ? <Badge variant="negative">да</Badge> : <Badge variant="success">нет</Badge>} />
                <KV label="Задолженность по налогам" value={src.transparent.taxArrears ? <span className="text-st-negative">{formatMoney(src.transparent.taxArrears)}</span> : 'нет'} />
                <KV label="Среднесписочная численность" value={src.transparent.employees} />
                <KV label="Дисквалификация руководителя" value={src.transparent.disqualifiedDirector ? 'да' : 'нет'} />
                <p className="mt-3 text-[11px] text-muted-foreground">Источник: мок сервиса ФНС «Прозрачный бизнес»</p>
              </CardContent></Card>
            </TabsContent>
            <TabsContent value="turnover">
              <Card><CardContent>
                <p className="mb-2 text-sm text-muted-foreground">Поступления на расчётный счёт в банке по месяцам</p>
                <TurnoverChart data={src.turnover} height={260} />
                {v.cashForecast && (
                  <div className="mt-5 border-t pt-4" data-testid="analyst-cash-forecast">
                    <CashForecastCard forecast={v.cashForecast} compact />
                  </div>
                )}
              </CardContent></Card>
            </TabsContent>
              </>
            )}
            <TabsContent value="docs">
              <Card><CardContent className="space-y-3">
                {a.documents.length === 0 ? <p className="text-sm text-muted-foreground">Документы не загружались.</p> : a.documents.map((d) => (
                  <div key={d.id} className="rounded-xl border p-3">
                    <p className="flex items-center gap-2 font-medium"><FileText className="size-4" />{d.fileName}</p>
                    {d.extracted && (
                      <dl className="mt-2 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
                        {Object.entries(d.extracted).map(([k, val]) => <div key={k} className="flex justify-between gap-2"><dt className="text-muted-foreground">{k}</dt><dd className="font-medium tnum">{val}</dd></div>)}
                      </dl>
                    )}
                  </div>
                ))}
              </CardContent></Card>
            </TabsContent>
          </Tabs>
        </div>

        {/* Правая колонка: скоринг и решение */}
        <div className="space-y-5 xl:sticky xl:top-20 xl:self-start">
          {s && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center justify-between">Скоринг <span className="text-xs font-normal text-muted-foreground">{s.modelVersion}</span></CardTitle>
              </CardHeader>
              <CardContent className="pt-3">
                <div className="flex items-end gap-3">
                  <p className="text-4xl font-black tnum">{s.score}</p>
                  <Badge variant={gradeVariant[s.grade]} className="mb-1.5">грейд {s.grade}</Badge>
                </div>
                <ul className="mt-4 space-y-1.5">
                  <li className="flex justify-between text-xs text-muted-foreground"><span>База</span><span className="tnum">600</span></li>
                  {s.factors.map((f) => (
                    <li key={f.code} className="flex items-start justify-between gap-3 text-sm">
                      <span className="min-w-0"><span className="block leading-snug">{f.label}</span><span className="text-xs text-muted-foreground">{f.value} · {f.source}</span></span>
                      <span className={cn('shrink-0 font-semibold tnum', f.points > 0 ? 'text-st-success' : f.points < 0 ? 'text-st-negative' : 'text-muted-foreground')}>{f.points > 0 ? '+' : ''}{f.points}</span>
                    </li>
                  ))}
                </ul>
                {s.stopFactors.length > 0 && (
                  <div className="mt-3 rounded-xl bg-st-negative-bg p-3 text-sm text-st-negative">
                    <p className="flex items-center gap-1.5 font-semibold"><OctagonX className="size-4" /> Стоп-факторы</p>
                    {s.stopFactors.map((x) => <p key={x}>{x}</p>)}
                  </div>
                )}
                <div className="mt-4 grid grid-cols-2 gap-2 border-t pt-3 text-sm">
                  <div><p className="text-xs text-muted-foreground">Безопасный платёж</p><p className="font-semibold tnum">{formatMoney(s.maxMonthlyPayment)}</p></div>
                  <div><p className="text-xs text-muted-foreground">Лимит на {a.termMonths} мес.</p><p className="font-semibold tnum">{formatMoney(s.limit)}</p></div>
                </div>
              </CardContent>
            </Card>
          )}
          {a.status === 'MANUAL_REVIEW' ? <DecisionForm v={v} /> : <DecidedCard v={v} />}
        </div>
      </div>
    </div>
  );
}

const COLLECTING = new Set(['SUBMITTED', 'CHECKING', 'SCORING']);

function NoSources({ status }: { status: AnalystView['application']['status'] }) {
  const collecting = COLLECTING.has(status);
  return (
    <Card><CardContent className="flex items-start gap-3 text-sm">
      {collecting ? <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-muted-foreground" /> : <FileText className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
      <div>
        <p className="font-medium">{collecting ? 'Данные источников ещё собираются' : 'Данные источников по этой заявке не сохранены'}</p>
        <p className="mt-1 text-muted-foreground">
          {collecting
            ? 'Конвейер запрашивает ЕГРЮЛ, ФНС, обороты и БКИ — страница обновится сама.'
            : 'Заявка оформлена до подключения автоматических проверок (история клиента), поэтому снимка ЕГРЮЛ, БКИ, ФНС и оборотов нет. Журнал, документы и условия доступны.'}
        </p>
      </div>
    </CardContent></Card>
  );
}

const DOCS: { code: RequiredDocument['code']; label: string }[] = [
  { code: 'financial_statements', label: 'Бухгалтерская отчётность' },
  { code: 'bank_statement', label: 'Выписка из других банков' },
  { code: 'equipment_invoice', label: 'Счёт на оборудование' },
  { code: 'lease_contract', label: 'Договор аренды' },
];
const QUICK: Record<AnalystAction, string[]> = {
  approve: ['Показатели подтверждены источниками', 'Обеспечение достаточное'],
  counter: ['Сумма снижена с учётом фактических оборотов', 'Срок увеличен для комфортного платежа'],
  request_info: ['Нужно подтвердить выручку вне банка', 'Нужен счёт на оборудование'],
  reject: ['Высокая долговая нагрузка', 'Не подтверждена выручка'],
};

function DecisionForm({ v }: { v: AnalystView }) {
  const a = v.application;
  const navigate = useNavigate();
  const decide = useAnalystDecision(a.id);
  const [act, setAct] = useState<AnalystAction>('approve');
  const [amount, setAmount] = useState(a.amount);
  const [term, setTerm] = useState(a.termMonths);
  const { data: products } = useProducts();
  const product = products?.find((p) => p.code === a.productCode);
  const [docs, setDocs] = useState<RequiredDocument['code'][]>(['financial_statements']);
  const [comment, setComment] = useState('');
  const [err, setErr] = useState<string | null>(null);

  const chooseAction = (x: AnalystAction) => {
    setAct(x);
    if (x === 'counter' && v.scoring) setAmount(Math.min(a.amount, v.scoring.limit || a.amount));
    if (x === 'counter' && !v.scoring) setAmount(a.amount);
    if (x === 'approve') { setAmount(a.amount); setTerm(a.termMonths); }
  };

  const rate = v.scoring?.rate ?? 14;
  const pay = calculateFinancials(amount, term, rate).monthly;
  const approvePay = calculateFinancials(a.amount, a.termMonths, rate).monthly;
  const safePay = v.scoring?.maxMonthlyPayment;
  // контрпредложение на тех же условиях — это одобрение
  const sameAsRequest = act === 'counter' && amount === a.amount && term === a.termMonths;
  // контрпредложение — в границах продукта и не больше, чем просит клиент
  const minAmount = product?.minAmount ?? 1;
  const maxAmount = Math.min(product?.maxAmount ?? a.amount, a.amount);
  const minTerm = product?.minTermMonths ?? 1;
  const maxTerm = product?.maxTermMonths ?? 120;
  const amountErr = act !== 'counter' ? null
    : amount < minAmount ? `Минимум для продукта — ${formatMoney(minAmount)}`
    : amount > maxAmount ? (maxAmount === a.amount ? `Не больше запрошенной суммы — ${formatMoney(a.amount)}` : `Максимум для продукта — ${formatMoney(maxAmount)}`)
    : null;
  const termErr = act !== 'counter' ? null : term < minTerm || term > maxTerm ? `Срок — от ${minTerm} до ${maxTerm} мес.` : null;

  const submit = () => {
    setErr(null);
    decide.mutate(
      {
        action: act, version: a.version, comment,
        // сумма и срок передаются только в контрпредложении; одобрение — на условиях заявки
        ...(act === 'counter' ? { amount, termMonths: term } : {}),
        ...(act === 'request_info' ? { documents: docs } : {}),
      },
      {
        onSuccess: () => {
          toast.success('Решение отправлено клиенту', { description: 'Клиент увидит его в кабинете сразу.' });
          navigate('/bank');
        },
        onError: (e) => {
          if (e instanceof ApiError && e.status === 409) toast.warning(e.message);
          setErr(e.message);
        },
      },
    );
  };

  const options: { id: AnalystAction; label: string; icon: typeof CheckCircle2; cls: string }[] = [
    { id: 'approve', label: 'Одобрить', icon: CheckCircle2, cls: 'text-st-success' },
    { id: 'counter', label: 'Контр\u00adпредложение', icon: TrendingUp, cls: 'text-st-action' },
    { id: 'request_info', label: 'Запросить документы', icon: FileText, cls: 'text-st-progress' },
    { id: 'reject', label: 'Отказать', icon: XCircle, cls: 'text-st-negative' },
  ];

  return (
    <Card className="border-foreground/15 shadow-lg">
      <CardHeader><CardTitle>Решение специалиста</CardTitle></CardHeader>
      <CardContent className="space-y-4 pt-3">
        <RadioGroup value={act} onValueChange={(x) => chooseAction(x as AnalystAction)} className="grid-cols-2">
          {options.map((o) => (
            <Label key={o.id} className={cn('min-w-0 cursor-pointer flex-col items-start gap-2 rounded-xl border p-3 font-normal', act === o.id && 'border-foreground bg-muted/50')}>
              <span className="flex w-full items-center justify-between"><o.icon className={cn('size-4', o.cls)} /><RadioGroupItem value={o.id} /></span>
              <span className="w-full text-sm leading-snug font-semibold break-words hyphens-auto" lang="ru">{o.label}</span>
            </Label>
          ))}
        </RadioGroup>

        {act === 'approve' && (
          <div className="rounded-xl bg-surface p-3 text-sm" data-testid="approve-terms">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-muted-foreground">Сумма и срок</span>
              <span className="font-semibold tnum">{formatMoney(a.amount)} · {a.termMonths} мес.</span>
            </div>
            {mayNeedGuarantee(a.company?.inn, a.productCode, a.amount) && <p className="mt-1.5 text-xs text-st-progress">{GUARANTEE_NOTE}</p>}
            <p className="mt-1 text-xs text-muted-foreground">Как запросил клиент — при одобрении не меняются. Ставка {rate}% (по грейду), платёж ≈ {formatMoney(approvePay)}/мес.</p>
            {safePay != null && approvePay > safePay && (
              <p className="mt-1.5 text-xs text-st-action">Платёж выше безопасного уровня ({formatMoney(safePay)}). Чтобы изменить условия, выберите «Контрпредложение».</p>
            )}
          </div>
        )}

        {act === 'counter' && (
          <div className="grid grid-cols-[minmax(0,1fr)_96px] gap-2">
            <div className="min-w-0 space-y-1.5"><Label htmlFor="d-amount">Сумма</Label><MoneyInput id="d-amount" max={maxAmount} invalid={!!amountErr} value={amount} onChange={setAmount} /></div>
            <div className="space-y-1.5"><Label htmlFor="d-term">Срок, мес.</Label><IntInput id="d-term" min={minTerm} max={maxTerm} aria-invalid={!!termErr || undefined} value={term} onChange={(t) => setTerm(t ?? minTerm)} /></div>
            <p className="col-span-2 text-xs text-muted-foreground">Сумма от {formatMoney(minAmount)} до {formatMoney(maxAmount)} (не больше запрошенной), срок {minTerm}–{maxTerm} мес.</p>
            {(amountErr || termErr) && <p className="col-span-2 text-xs text-st-negative" role="alert">{amountErr ?? termErr}</p>}
            {mayNeedGuarantee(a.company?.inn, a.productCode, amount) && <p className="col-span-2 text-xs text-st-progress">{GUARANTEE_NOTE}</p>}
            <p className="col-span-2 text-xs text-muted-foreground">Запрошено: {formatMoney(a.amount)} на {a.termMonths} мес. Ставка {rate}% (по грейду). Платёж ≈ {formatMoney(pay)}/мес.{safePay != null && pay > safePay ? <span className="text-st-action"> · выше безопасного уровня</span> : null}</p>
            {sameAsRequest && <p className="col-span-2 text-xs text-st-action" role="status">Условия совпадают с запросом клиента — выберите «Одобрить» или измените сумму или срок.</p>}
          </div>
        )}

        {act === 'request_info' && (
          <div className="space-y-2">
            {DOCS.map((d) => (
              <label key={d.code} className="flex cursor-pointer items-center gap-2.5 text-sm">
                <Checkbox checked={docs.includes(d.code)} onCheckedChange={(c) => setDocs((x) => (c ? [...x, d.code] : x.filter((y) => y !== d.code)))} />
                {d.label}
              </label>
            ))}
          </div>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="d-comment">Комментарий <span className="font-normal text-muted-foreground">(увидит клиент)</span></Label>
          <Textarea id="d-comment" maxLength={LIMITS.comment} value={comment} onChange={(e) => setComment(e.target.value)} aria-invalid={!!err && !comment.trim() || undefined} placeholder="Коротко объясните решение" />
          {comment.length > LIMITS.comment - 200 && <p className="text-right text-xs text-muted-foreground tnum">{comment.length} / {LIMITS.comment}</p>}
          <div className="flex flex-wrap gap-1.5">
            {QUICK[act].map((q) => <button key={q} type="button" onClick={() => setComment(q)} className="rounded-full border px-2.5 py-1 text-xs hover:bg-muted cursor-pointer">{q}</button>)}
          </div>
        </div>
        {err && <p className="text-sm text-st-negative" role="alert">{err}</p>}
        <Button className="w-full" size="lg" variant={act === 'reject' ? 'destructive' : 'dark'} disabled={decide.isPending || !comment.trim() || (act === 'request_info' && !docs.length) || sameAsRequest || !!amountErr || !!termErr} onClick={submit}>
          {decide.isPending && <Loader2 className="animate-spin" />} Принять решение
        </Button>
      </CardContent>
    </Card>
  );
}

function DecidedCard({ v }: { v: AnalystView }) {
  const d = v.application.decision;
  return (
    <Card>
      <CardHeader><CardTitle>Текущее состояние</CardTitle></CardHeader>
      <CardContent className="space-y-2 pt-3 text-sm">
        <StatusBadge status={v.application.status} />
        {d && <p className="leading-relaxed">{d.explanation}</p>}
        {d?.analystComment && <p className="text-muted-foreground">Комментарий: {d.analystComment}</p>}
        {v.application.offer && <KV label="Условия" value={`${formatMoney(v.application.offer.amount)} · ${v.application.offer.termMonths} мес. · ${v.application.offer.rate}%`} />}
        <p className="text-xs text-muted-foreground">Решение принимается только по заявкам в статусе «У специалиста».</p>
      </CardContent>
    </Card>
  );
}
