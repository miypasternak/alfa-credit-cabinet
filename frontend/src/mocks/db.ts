/**
 * Хранилище мок-бэкенда. Живёт в localStorage, поэтому:
 *  - данные переживают перезагрузку страницы;
 *  - все вкладки видят одни и те же данные (клиент в одной, аналитик в другой).
 * Читаем заново на каждый запрос и пишем после изменений.
 */
import type {
  AssistantHistoryMessage,
  Application,
  ApplicationEvent,
  DemoSettings,
  Loan,
  ScoringResult,
} from '@/api/types';
import { buildSchedule } from '@/shared/lib/finance';
import { buildCompanies, monthsAgo, USERS, type PersonaCompany } from './data/personas';
import { findProduct } from './data/products';
import { C, U } from './data/ids';

const KEY = 'alfa-mock-db-v4';

export type PipelineStage =
  | 'start'
  | 'egrul'
  | 'transparent'
  | 'turnover'
  | 'bki'
  | 'completeness'
  | 'decide'
  | 'disburse'
  | 'idle';

export interface DbApplication extends Omit<Application, 'allowedActions'> {
  createdBy: string | null;
  /** журнал согласий при отправке — как consent_record на сервере */
  consentRecord?: { version: string; acceptedAt: string; ip: string | null } | null;
  pipeline: { stage: PipelineStage; nextAt: number; bkiAttempts: number; docsProvided: boolean; sourcesFetched: boolean };
  scoring: ScoringResult | null;
  idempotencyKey?: string;
  signature?: { id: string; hash: string; signedAt: string };
  /** Клиент удалил заявку из списка (мягкое удаление) */
  archivedAt?: string;
}

export interface DbEvent extends ApplicationEvent {
  companyId: string;
  notify: boolean;
}

export interface Db {
  version: number;
  companies: PersonaCompany[];
  applications: DbApplication[];
  events: DbEvent[];
  loans: Loan[];
  feedHidden: Record<string, string[]>;
  notificationsReadAt: Record<string, string>;
  /** переписка с помощником: ключ «userId:companyId» → сообщения (старые сначала, не больше 50) */
  assistantChats?: Record<string, AssistantHistoryMessage[]>;
  settings: DemoSettings;
  counter: number;
}

export const uid = (p = '') => `${p}${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;

export function loadDb(): Db {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as Db;
  } catch {
    /* повреждённые данные — пересоздаём */
  }
  const db = seed();
  saveDb(db);
  return db;
}

export function saveDb(db: Db) {
  try {
    localStorage.setItem(KEY, JSON.stringify(db));
  } catch {
    /* приватный режим — работаем в памяти */
  }
}

export function resetDb(): Db {
  const db = seed();
  saveDb(db);
  return db;
}

export const companyById = (db: Db, id: string) => db.companies.find((c) => c.id === id);
export const userById = (id: string) => USERS.find((u) => u.id === id);

export function pushEvent(db: Db, app: DbApplication, e: Omit<DbEvent, 'id' | 'applicationId' | 'companyId' | 'at'> & { at?: string }) {
  const ev: DbEvent = { id: uid('e-'), applicationId: app.id, companyId: app.companyId, at: e.at ?? new Date().toISOString(), ...e };
  db.events.push(ev);
  return ev;
}

export function emptyApplication(db: Db, p: { companyId: string; productCode: string; amount: number; termMonths: number; createdBy: string | null; at?: Date }): DbApplication {
  const product = findProduct(p.productCode);
  const company = companyById(db, p.companyId)!;
  const at = (p.at ?? new Date()).toISOString();
  db.counter += 1;
  return {
    id: uid('a-'),
    number: String(db.counter),
    companyId: p.companyId,
    companyName: company.name,
    productCode: product.code,
    productTitle: product.title,
    status: 'DRAFT',
    version: 1,
    amount: p.amount,
    termMonths: p.termMonths,
    purpose: null,
    purposeText: '',
    company: null,
    companyConfirmed: false,
    financials: null,
    contact: null,
    consentBki: false,
    consentPersonalData: false,
    draftStep: 1,
    createdAt: at,
    updatedAt: at,
    submittedAt: null,
    checks: [],
    decision: null,
    offer: null,
    requiredDocuments: [],
    documents: [],
    loanId: null,
    processingNote: null,
    createdBy: p.createdBy,
    pipeline: { stage: 'idle', nextAt: 0, bkiAttempts: 0, docsProvided: false, sourcesFetched: false },
    scoring: null,
  };
}

/** Заполнить заявку «как будто клиент прошёл мастер» — для сид-данных */
export function fillFromRegistry(app: DbApplication, c: PersonaCompany, declaredRevenue?: number) {
  app.company = {
    inn: c.registry.inn, ogrn: c.registry.ogrn, name: c.registry.name, director: c.registry.director,
    okved: c.registry.okved, okvedName: c.registry.okvedName, address: c.registry.address,
    registeredAt: c.registry.registeredAt, source: 'egrul',
  };
  app.companyConfirmed = true;
  const avg = Math.round(c.turnover.slice(-6).reduce((s, t) => s + t.inflow, 0) / Math.min(6, c.turnover.length) / 1000) * 1000;
  app.financials = {
    monthlyRevenue: declaredRevenue ?? avg,
    monthlyRevenueSource: declaredRevenue ? 'client' : 'bank',
    currentDebtPayment: c.bki.loans.reduce((s, l) => s + l.monthlyPayment, 0),
    employees: c.transparent.employees,
  };
  app.contact = { fullName: c.registry.director, position: c.legalForm === 'ИП' ? 'Индивидуальный предприниматель' : 'Генеральный директор' };
  app.consentBki = true;
  app.consentPersonalData = true;
  app.draftStep = 4;
}

function seed(): Db {
  const db: Db = {
    version: 3,
    companies: buildCompanies(),
    applications: [],
    events: [],
    loans: [],
    feedHidden: {},
    notificationsReadAt: {},
    assistantChats: {},
    settings: { bkiDown: false, speed: 1 },
    counter: 1040,
  };

  // 1. У кофейни уже есть выданный кредит 5 месяцев назад — есть что показать в «Кредитах»
  const coffee = companyById(db, C.coffee)!;
  const issuedAt = monthsAgo(5);
  const past = emptyApplication(db, { companyId: coffee.id, productCode: 'working_capital', amount: 800_000, termMonths: 12, createdBy: U.coffee, at: issuedAt });
  fillFromRegistry(past, coffee);
  past.purpose = 'stock';
  past.purposeText = 'Закупка зерна и сиропов на зимний сезон';
  past.status = 'ISSUED';
  past.submittedAt = issuedAt.toISOString();
  past.decision = {
    outcome: 'APPROVED', decidedBy: 'auto', decidedAt: issuedAt.toISOString(),
    explanation: 'Одобрили 800 000 ₽ на 12 мес. по ставке 18,5% годовых.', reasons: [], advice: [],
  };
  const product = findProduct('working_capital');
  const schedule = buildSchedule(800_000, 12, 18.5, issuedAt);
  const paid = schedule.filter((r) => new Date(r.date) < new Date());
  const next = schedule.find((r) => new Date(r.date) >= new Date())!;
  const loan: Loan = {
    id: 'l-coffee-1', applicationId: past.id, companyId: coffee.id, contractNumber: 'КД-2026-000817',
    productCode: product.code, productTitle: product.title, amount: 800_000, termMonths: 12, rate: 18.5,
    monthlyPayment: schedule[0].payment, signedAt: issuedAt.toISOString(), issuedAt: issuedAt.toISOString(),
    signatureId: 'PEP-7F3A-91C2', documentHash: 'sha256:47f2c1fbdb6cb20eff8ef40c12aee5264be44dfe01af9f5325b759b411b2f436', outstanding: paid.at(-1)?.balance ?? 800_000,
    nextPaymentDate: next.date, nextPaymentAmount: next.payment, schedule,
  };
  past.loanId = loan.id;
  db.loans.push(loan);
  db.applications.push(past);
  const t = (min: number) => new Date(issuedAt.getTime() + min * 60_000).toISOString();
  pushEvent(db, past, { at: t(0), actor: 'client', actorName: 'Анна Смирнова', title: 'Заявка отправлена', toStatus: 'SUBMITTED', tone: 'progress', notify: false });
  pushEvent(db, past, { at: t(2), actor: 'system', title: 'Финансирование одобрено', toStatus: 'APPROVED', tone: 'success', notify: false });
  pushEvent(db, past, { at: t(6), actor: 'client', actorName: 'Анна Смирнова', title: 'Договор подписан простой электронной подписью', toStatus: 'DISBURSING', tone: 'progress', notify: false });
  pushEvent(db, past, { at: t(8), actor: 'system', title: 'Деньги зачислены на расчётный счёт', toStatus: 'ISSUED', tone: 'success', notify: false });

  // 2. Заявки других компаний, уже ожидающие аналитика (конвейер прогонит их при первом запросе)
  const queued: [string, string, number, number, number, string][] = [
    [C.grad, 'credit_line', 12_000_000, 24, 95, 'Исполнение госконтракта на строительство школы'],
    [C.kuznetsov, 'working_capital', 3_000_000, 18, 38, 'Закупка запчастей и диагностического оборудования'],
  ];
  for (const [cid, code, amount, term, minAgo, text] of queued) {
    const c = companyById(db, cid)!;
    const at = new Date(Date.now() - minAgo * 60_000);
    const a = emptyApplication(db, { companyId: cid, productCode: code, amount, termMonths: term, createdBy: null, at });
    fillFromRegistry(a, c);
    a.purpose = code === 'credit_line' ? 'contracts' : 'stock';
    a.purposeText = text;
    a.status = 'SUBMITTED';
    a.submittedAt = at.toISOString();
    a.pipeline = { stage: 'start', nextAt: at.getTime() + 1500, bkiAttempts: 0, docsProvided: false, sourcesFetched: false };
    db.applications.push(a);
    pushEvent(db, a, { at: a.submittedAt, actor: 'client', actorName: c.registry.director, title: 'Заявка отправлена', toStatus: 'SUBMITTED', tone: 'progress', notify: false });
  }

  return db;
}
