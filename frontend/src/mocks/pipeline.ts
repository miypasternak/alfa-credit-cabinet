/**
 * Кредитный конвейер (имитация фонового воркера).
 *
 * На бэкенде это app/worker.py: очередь jobs в Postgres, каждый шаг идемпотентен.
 * Здесь шаги «доигрываются» лениво при каждом запросе по меткам времени,
 * поэтому процесс продолжается даже после перезагрузки страницы.
 */
import type { CheckItem, RequiredDocument, ScoringResult } from '@/api/types';
import { buildSchedule } from '@/shared/lib/finance';
import { companyById, pushEvent, uid, type Db, type DbApplication } from './db';
import type { PersonaCompany } from './data/personas';
import { findProduct } from './data/products';
import { decide } from './engine/decision';
import { MODEL_VERSION, score, type ScoringInput, avgInflow } from './engine/scoring';

const BASE_STEP_MS = 1500;
const stepMs = (db: Db) => BASE_STEP_MS / db.settings.speed;

// повторы при недоступности источника — как на бэкенде: 3 → 6 → 12 → 24 → 30 с, ±20%, после 10-й — без счётчика
export const LONG_OUTAGE_AFTER = 10;
export const retryDelayMs = (n: number, speed: number, jitter = 1) => (Math.min(3000 * 2 ** (n - 1), 30000) * jitter) / Math.max(1, speed);
const fmtDelay = (ms: number) => (ms >= 10000 ? `${Math.round(ms / 1000)} с` : `${(ms / 1000).toFixed(1).replace('.', ',')} с`);

export const ageMonthsOf = (c: PersonaCompany, now = new Date()) =>
  Math.max(0, Math.floor((now.getTime() - new Date(c.registry.registeredAt).getTime()) / (30.44 * 864e5)));

const fmt = (n: number) => `${Math.round(n).toLocaleString('ru-RU')} ₽`;

export const INITIAL_CHECKS: CheckItem[] = [
  { code: 'egrul', label: 'Данные компании в ЕГРЮЛ / ЕГРИП', state: 'pending' },
  { code: 'transparent', label: 'Риск-признаки («Прозрачный бизнес» ФНС)', state: 'pending' },
  { code: 'turnover', label: 'Обороты по расчётному счёту', state: 'pending' },
  { code: 'bki', label: 'Кредитная история (БКИ)', state: 'pending' },
  { code: 'completeness', label: 'Полнота данных', state: 'pending' },
  { code: 'scoring', label: 'Оценка и подбор условий', state: 'pending' },
];

function setCheck(app: DbApplication, code: CheckItem['code'], state: CheckItem['state'], note?: string) {
  const c = app.checks.find((x) => x.code === code);
  if (c) {
    c.state = state;
    c.note = note;
  }
}

export function startPipeline(db: Db, app: DbApplication, now: number) {
  app.checks = INITIAL_CHECKS.map((c) => ({ ...c }));
  app.pipeline = { stage: 'start', nextAt: now + stepMs(db), bkiAttempts: 0, docsProvided: app.pipeline.docsProvided, sourcesFetched: app.pipeline.sourcesFetched };
  app.processingNote = 'Ставим заявку в очередь на проверку';
}

export function documentRevenue(app: DbApplication, c: PersonaCompany) {
  return app.documents.some((d) => d.code === 'financial_statements' || d.code === 'bank_statement') ? c.documentRevenue : undefined;
}

export function scoringInputFor(c: PersonaCompany, o: { declaredRevenue: number; documentRevenue?: number; amount: number }): ScoringInput {
  return {
    ageMonths: ageMonthsOf(c),
    liquidating: c.registry.status === 'liquidating',
    maxOverdueDays: c.bki.maxOverdueDays,
    hasCreditHistory: c.bki.loans.length > 0,
    hasMicroloans: c.bki.loans.some((l) => l.type === 'Микрозайм'),
    inquiries90d: c.bki.inquiries90d,
    bkiMonthlyPayments: c.bki.loans.reduce((s, l) => s + l.monthlyPayment, 0),
    massAddress: c.transparent.massAddress,
    taxArrears: c.transparent.taxArrears,
    disqualifiedDirector: c.transparent.disqualifiedDirector,
    turnover: c.turnover,
    ...o,
  };
}

export function buildScoringInput(app: DbApplication, c: PersonaCompany): ScoringInput {
  return scoringInputFor(c, {
    declaredRevenue: app.financials?.monthlyRevenueSource === 'client' ? app.financials.monthlyRevenue : 0,
    documentRevenue: documentRevenue(app, c),
    amount: app.amount,
  });
}

export function runScoring(app: DbApplication, c: PersonaCompany, now: Date) {
  const input = buildScoringInput(app, c);
  const s = score(input);
  const d = decide({
    scoring: s, product: findProduct(app.productCode), amount: app.amount, termMonths: app.termMonths,
    ageMonths: input.ageMonths, bkiMonthlyPayments: input.bkiMonthlyPayments, now,
  });
  const scoring: ScoringResult = {
    score: s.score, grade: s.grade, modelVersion: MODEL_VERSION, factors: s.factors, stopFactors: s.stopFactors,
    maxMonthlyPayment: Math.round(d.maxMonthlyPayment), limit: d.limit, rate: d.rate,
  };
  return { s, d, scoring };
}

function requiredDocsFor(app: DbApplication, c: PersonaCompany): RequiredDocument[] {
  if (app.pipeline.docsProvided) return [];
  if (ageMonthsOf(c) < 12) {
    return [
      { code: 'financial_statements', title: 'Бухгалтерская отчётность за последний период', why: 'Бизнесу меньше года и истории оборотов мало — по отчётности оценим выручку и расходы.', uploaded: false },
      { code: 'bank_statement', title: 'Выписка по счетам в других банках за 6 месяцев', why: 'Покажет полные обороты, если часть выручки поступает не в Альфа-Банк.', uploaded: false },
    ];
  }
  return [];
}

/** Один шаг конвейера. Возвращает false, если делать нечего. */
function step(db: Db, app: DbApplication, at: number): boolean {
  const c = companyById(db, app.companyId)!;
  const iso = new Date(at).toISOString();
  const next = (stage: DbApplication['pipeline']['stage'], k = 1) => {
    app.pipeline.stage = stage;
    app.pipeline.nextAt = at + stepMs(db) * k;
  };

  switch (app.pipeline.stage) {
    case 'start':
      app.status = 'CHECKING';
      if (app.pipeline.sourcesFetched) {
        // повторная проверка после дозагрузки документов: источники уже получены — не дёргаем их снова
        for (const code of ['egrul', 'transparent', 'turnover', 'bki'] as const) setCheck(app, code, 'done', 'данные уже получены');
        setCheck(app, 'completeness', 'running');
        app.processingNote = 'Изучаем загруженные документы';
        pushEvent(db, app, { at: iso, actor: 'system', title: 'Проверка продолжена', description: 'Получили документы. Данные из ЕГРЮЛ и БКИ уже есть — повторно не запрашиваем.', toStatus: 'CHECKING', tone: 'progress', notify: false });
        next('completeness', 1.5);
      } else {
        setCheck(app, 'egrul', 'running');
        app.processingNote = 'Запрашиваем данные компании в ЕГРЮЛ';
        pushEvent(db, app, { at: iso, actor: 'system', title: 'Начали проверку', fromStatus: 'SUBMITTED', toStatus: 'CHECKING', tone: 'progress', notify: false });
        next('egrul');
      }
      return true;

    case 'egrul':
      setCheck(app, 'egrul', 'done', c.registry.status === 'active' ? 'компания действующая, данные совпадают' : 'компания в процессе ликвидации');
      setCheck(app, 'transparent', 'running');
      app.processingNote = 'Проверяем риск-признаки в сервисе «Прозрачный бизнес»';
      pushEvent(db, app, { at: iso, actor: 'system', title: 'Данные компании подтверждены', description: `ЕГРЮЛ: ${c.registry.name}, ОГРН ${c.registry.ogrn}`, tone: 'success', notify: false });
      next('transparent');
      return true;

    case 'transparent': {
      const risks = [c.transparent.massAddress && 'массовый адрес', c.transparent.taxArrears > 0 && 'налоговая задолженность'].filter(Boolean);
      setCheck(app, 'transparent', 'done', risks.length ? `найдено: ${risks.join(', ')}` : 'риск-признаков нет');
      setCheck(app, 'turnover', 'running');
      app.processingNote = 'Анализируем обороты по расчётному счёту';
      next('turnover');
      return true;
    }

    case 'turnover':
      setCheck(app, 'turnover', 'done', `в среднем ${fmt(avgInflow(c.turnover))} в месяц`);
      setCheck(app, 'bki', 'running');
      app.processingNote = 'Запрашиваем кредитную историю в бюро';
      next('bki');
      return true;

    case 'bki':
      if (db.settings.bkiDown) {
        app.pipeline.bkiAttempts += 1;
        const n = app.pipeline.bkiAttempts;
        const delay = retryDelayMs(n, db.settings.speed, 0.8 + Math.random() * 0.4);
        if (n > LONG_OUTAGE_AFTER) {
          setCheck(app, 'bki', 'retrying', 'пытаемся восстановить соединение с бюро — проверка продолжится автоматически');
          app.processingNote = 'Бюро кредитных историй не отвечает дольше обычного. Заявка не потеряется — мы продолжаем попытки и сразу продолжим проверку, когда бюро ответит.';
        } else {
          setCheck(app, 'bki', 'retrying', `бюро не отвечает — повторим автоматически (попытка ${n})`);
          app.processingNote = 'Бюро кредитных историй временно не отвечает. Заявка не потеряется — повторяем запрос автоматически.';
        }
        if (n <= 3) {
          pushEvent(db, app, { at: iso, actor: 'system', title: `БКИ не отвечает — повторная попытка ${n}`, description: `Нет ответа. Следующая попытка через ${fmtDelay(delay)}.`, tone: 'action', notify: n === 1 });
        } else if (n === LONG_OUTAGE_AFTER + 1) {
          pushEvent(db, app, { at: iso, actor: 'system', title: 'Бюро не отвечает дольше обычного — продолжаем попытки', description: 'Проверка продолжится автоматически, как только источник ответит. Ничего делать не нужно.', tone: 'action', notify: true });
        }
        app.pipeline.nextAt = Math.max(at, Date.now()) + delay;
        return true;
      }
      if (app.pipeline.bkiAttempts > 0) {
        pushEvent(db, app, { at: iso, actor: 'system', title: 'БКИ снова доступно — кредитная история получена', tone: 'success', notify: false });
      } else {
        pushEvent(db, app, { at: iso, actor: 'system', title: 'Кредитная история получена', tone: 'success', notify: false });
      }
      setCheck(app, 'bki', 'done', c.bki.loans.length ? `${c.bki.loans.length} действующ. кредит(а)` : 'кредитов нет');
      setCheck(app, 'completeness', 'running');
      app.pipeline.sourcesFetched = true;
      app.processingNote = 'Проверяем, хватает ли данных для решения';
      next('completeness');
      return true;

    case 'completeness': {
      const docs = requiredDocsFor(app, c);
      if (docs.length) {
        app.status = 'NEEDS_INFO';
        app.requiredDocuments = docs;
        app.processingNote = null;
        setCheck(app, 'completeness', 'failed', 'нужны документы');
        app.decision = {
          outcome: 'NEEDS_INFO', decidedBy: 'auto', decidedAt: iso, reasons: [], advice: [],
          explanation: 'Компании меньше года, поэтому одних оборотов по счёту недостаточно для решения. Пожалуйста, загрузите документы — это займёт пару минут.',
        };
        pushEvent(db, app, { at: iso, actor: 'system', title: 'Нужны документы', description: docs.map((d) => d.title).join('; '), fromStatus: 'CHECKING', toStatus: 'NEEDS_INFO', tone: 'action', notify: true });
        app.pipeline.stage = 'idle';
        return true;
      }
      setCheck(app, 'completeness', 'done', 'данных достаточно');
      setCheck(app, 'scoring', 'running');
      app.status = 'SCORING';
      app.processingNote = 'Оцениваем параметры и подбираем условия';
      pushEvent(db, app, { at: iso, actor: 'system', title: 'Проверки пройдены, готовим решение', fromStatus: 'CHECKING', toStatus: 'SCORING', tone: 'progress', notify: false });
      next('decide', 1.5);
      return true;
    }

    case 'decide': {
      const { d, scoring } = runScoring(app, c, new Date(at));
      app.scoring = scoring;
      app.decision = d.decision;
      app.offer = d.offer;
      app.status = d.status;
      app.processingNote = null;
      app.pipeline.stage = 'idle';
      setCheck(app, 'scoring', 'done');
      const titles = {
        APPROVED: 'Финансирование одобрено',
        COUNTER_OFFER: 'Готово предложение на других условиях',
        MANUAL_REVIEW: 'Заявка передана кредитному специалисту',
        REJECTED: 'Принято решение по заявке',
      } as const;
      const tones = { APPROVED: 'success', COUNTER_OFFER: 'action', MANUAL_REVIEW: 'progress', REJECTED: 'negative' } as const;
      pushEvent(db, app, { at: iso, actor: 'system', title: titles[d.status], description: d.decision.explanation, fromStatus: 'SCORING', toStatus: d.status, tone: tones[d.status], notify: true });
      return true;
    }

    case 'disburse': {
      const issuedAt = new Date(at);
      const offer = app.offer!;
      const schedule = buildSchedule(offer.amount, offer.termMonths, offer.rate, issuedAt);
      const loan = {
        id: uid('l-'), applicationId: app.id, companyId: app.companyId,
        contractNumber: `КД-${issuedAt.getFullYear()}-${String(db.counter * 7).padStart(6, '0')}`,
        productCode: offer.productCode, productTitle: offer.productTitle, amount: offer.amount, termMonths: offer.termMonths,
        rate: offer.rate, monthlyPayment: schedule[0].payment, signedAt: app.signature?.signedAt ?? app.updatedAt, issuedAt: issuedAt.toISOString(),
        signatureId: app.signature?.id ?? uid('PEP-').toUpperCase(),
        documentHash: app.signature?.hash ?? 'sha256:—',
        outstanding: offer.amount, nextPaymentDate: schedule[0].date, nextPaymentAmount: schedule[0].payment, schedule,
      };
      db.loans.push(loan);
      app.loanId = loan.id;
      app.status = 'ISSUED';
      app.processingNote = null;
      app.pipeline.stage = 'idle';
      const acc = companyById(db, app.companyId)!;
      acc.accountBalance += offer.amount;
      pushEvent(db, app, { at: iso, actor: 'system', title: 'Деньги зачислены на расчётный счёт', description: `${fmt(offer.amount)} · договор ${loan.contractNumber}`, fromStatus: 'DISBURSING', toStatus: 'ISSUED', tone: 'success', notify: true });
      return true;
    }

    default:
      return false;
  }
}

/** Догоняет все заявки до текущего момента. Возвращает true, если что-то изменилось. */
export function tick(db: Db, now = Date.now()): boolean {
  let changed = false;
  for (const app of db.applications) {
    let guard = 0;
    while (app.pipeline.stage !== 'idle' && app.pipeline.nextAt <= now && guard++ < 40) {
      const at = app.pipeline.nextAt;
      if (!step(db, app, at)) break;
      app.updatedAt = new Date(Math.min(at, now)).toISOString();
      app.version += 1;
      changed = true;
      if (app.pipeline.stage === 'bki' && db.settings.bkiDown) break; // не крутим ретраи пачкой
    }
  }
  return changed;
}

export function scheduleDisbursement(db: Db, app: DbApplication, now: number) {
  app.pipeline.stage = 'disburse';
  app.pipeline.nextAt = now + stepMs(db) * 2.5;
}
