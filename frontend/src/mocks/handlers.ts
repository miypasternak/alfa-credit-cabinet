/**
 * Мок-сервер API v1 на MSW. Реализует контракт из src/api/types.ts.
 * Проверки как у настоящего бэкенда: авторизация, роли, владение данными (защита от IDOR),
 * допустимые переходы статусов (409), валидация (422), идемпотентность отправки.
 */
import { delay, http, HttpResponse, passthrough } from 'msw';
import type {
  AnalystDecisionRequest,
  AnalystView,
  Application,
  ApplicationPatch,
  ClientAction,
  CompanyOverview,
  CompanyRegistryData,
  CompanyShort,
  CreateApplicationRequest,
  DemoSettings,
  Discrepancy,
  Notification,
  QueueItem,
  RecommendRequest,
  RequiredDocument,
  Session,
  UploadedDocument,
} from '@/api/types';
import { calculateFinancials, clamp } from '@/shared/lib/finance';
import { isValidInn } from '@/shared/lib/inn';
import { isActive } from '@/entities/application/statusMeta';
import { assistantReply, recommend } from './assistant';
import { buildFeed } from './feed';
import { companyById, emptyApplication, loadDb, pushEvent, resetDb, saveDb, uid, type Db, type DbApplication } from './db';
import { USERS, seeded, type PersonaCompany, type PersonaUser } from './data/personas';
import { findProduct, PRODUCTS } from './data/products';
import { clientReasons, counterAmountAt, limitAt, makeOffer, rateFor } from './engine/decision';
import { avgInflow, score, trendPct } from './engine/scoring';
import { maskPii } from './assistantPlus';
import { forecastCash } from '@/shared/lib/cashflow';
import { PD_VERSION } from '@/entities/privacy/consents';
import { DEBT_TOO_BIG, LIMITS, REVENUE_TOO_BIG } from '@/shared/lib/limits';
import { ageMonthsOf, INITIAL_CHECKS, LONG_OUTAGE_AFTER, scoringInputFor, runScoring, scheduleDisbursement, startPipeline, tick } from './pipeline';

// ------------------------------------------------------------------ helpers

class HttpError extends Error {
  status: number;
  code: string;
  details?: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const fmt = (n: number) => `${Math.round(n).toLocaleString('ru-RU')} ₽`;

/**
 * В режиме mock токен имеет вид `demo.<userId>`.
 * В гибридном режиме токен — настоящий JWT от FastAPI: мок берёт из него `sub`.
 * Подпись здесь не проверяется — это делает бэкенд при входе и в /auth/me.
 */
function userIdFromToken(header: string): string | null {
  if (!header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length);
  if (token.startsWith('demo.')) {
    // demo.<userId>.<время выдачи>: токены, выданные до выхода пользователя, отозваны (как token_version на бэкенде)
    const [, id, issued] = token.split('.');
    let revoked = 0;
    try {
      revoked = Number(localStorage.getItem(`mock-logout:${id}`) ?? 0);
    } catch {
      /* noop */
    }
    return Number(issued ?? 0) < revoked ? null : id;
  }
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return (JSON.parse(atob(payload)) as { sub?: string }).sub ?? null;
  } catch {
    return null;
  }
}

function auth(req: Request, role?: 'client' | 'analyst'): PersonaUser {
  const id = userIdFromToken(req.headers.get('Authorization') ?? '');
  const user = USERS.find((u) => u.id === id);
  if (!user) throw new HttpError(401, 'unauthorized', 'Сессия истекла. Войдите снова.');
  if (role && user.role !== role) throw new HttpError(403, 'forbidden', 'Недостаточно прав для этого действия.');
  return user;
}

function assertCompany(user: PersonaUser, companyId: string | null) {
  if (!companyId || !user.memberships.some((m) => m.companyId === companyId)) {
    // 404, а не 403 — не раскрываем существование чужих данных
    throw new HttpError(404, 'not_found', 'Компания не найдена.');
  }
}

function getOwnApp(db: Db, user: PersonaUser, id: string) {
  const app = db.applications.find((a) => a.id === id);
  if (!app || app.archivedAt || !user.memberships.some((m) => m.companyId === app.companyId)) throw new HttpError(404, 'not_found', 'Заявка не найдена.');
  return app;
}

function assertStatus(app: DbApplication, allowed: Application['status'][], action: string) {
  if (!allowed.includes(app.status)) {
    throw new HttpError(409, 'invalid_transition', `Действие «${action}» недоступно в статусе ${app.status}. Обновите страницу — заявка могла измениться.`, { status: app.status });
  }
}

function shortCompany(c: PersonaCompany, position: string): CompanyShort {
  return {
    id: c.id, name: c.name, inn: c.registry.inn, legalForm: c.legalForm, okved: c.registry.okved,
    okvedName: c.registry.okvedName, segment: c.segment, region: c.region, position,
  };
}

function session(db: Db, user: PersonaUser): Session {
  return {
    token: `demo.${user.id}.${Date.now()}`,
    user: { id: user.id, email: user.email, fullName: user.fullName, role: user.role, title: user.title },
    companies: user.memberships.map((m) => shortCompany(companyById(db, m.companyId)!, m.position)),
  };
}

function allowedActions(a: DbApplication): ClientAction[] {
  switch (a.status) {
    case 'DRAFT': return ['edit', 'submit', 'cancel'];
    case 'NEEDS_INFO': return a.requiredDocuments.every((d) => d.uploaded) ? ['upload_docs', 'provide_info', 'cancel'] : ['upload_docs', 'cancel'];
    case 'APPROVED':
    case 'COUNTER_OFFER': return ['accept_offer', 'decline_offer'];
    case 'SIGNING': return ['sign', 'cancel'];
    case 'CANCELLED':
    case 'CLOSED': return ['delete'];
    default: return [];
  }
}

function toDto(a: DbApplication): Application {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { pipeline, scoring, createdBy, idempotencyKey, signature, archivedAt, consentRecord, ...rest } = a;
  const etaNote = a.status === 'CHECKING' && pipeline.stage === 'bki' && pipeline.bkiAttempts > LONG_OUTAGE_AFTER ? 'зависит от бюро' : null;
  return { ...rest, etaNote, allowedActions: allowedActions(a) };
}

function generatedRegistry(inn: string): CompanyRegistryData {
  const rnd = seeded(Number(inn.slice(-6)));
  const names = ['Альтаир', 'Северный ветер', 'Техносфера', 'Гранит', 'Меридиан', 'Лотос'];
  const okveds: [string, string][] = [['46.90', 'Торговля оптовая неспециализированная'], ['62.01', 'Разработка компьютерного программного обеспечения'], ['43.21', 'Производство электромонтажных работ']];
  const [okved, okvedName] = okveds[Math.floor(rnd() * okveds.length)];
  const isIp = inn.length === 12;
  const name = isIp ? `ИП Новиков А. В.` : `ООО «${names[Math.floor(rnd() * names.length)]}»`;
  const d = new Date();
  d.setMonth(d.getMonth() - (18 + Math.floor(rnd() * 80)));
  return {
    inn, ogrn: (isIp ? '3' : '1') + String(Math.floor(rnd() * 1e14)).padStart(isIp ? 14 : 12, '0'), name, fullName: name,
    legalForm: isIp ? 'ИП' : 'ООО', director: 'Новиков Алексей Владимирович', okved, okvedName,
    address: 'г. Москва, ул. Тверская, д. 7', registeredAt: d.toISOString(), status: 'active',
  };
}

function overview(c: PersonaCompany, position: string): CompanyOverview {
  const age = ageMonthsOf(c);
  const payments = c.bki.loans.reduce((s, l) => s + l.monthlyPayment, 0);
  let preApproved: CompanyOverview['preApproved'] = null;
  let reason: string | undefined;
  if (c.bki.maxOverdueDays >= 30) reason = 'Предложение появится после погашения просроченной задолженности';
  else if (age < 12) reason = 'Бизнесу меньше года — оценим индивидуально по заявке и документам';
  else {
    const product = findProduct('working_capital');
    const s = score(scoringInputFor(c, { declaredRevenue: 0, amount: 1_000_000 }));
    const maxPay = Math.max(0, 0.4 * s.revenue - payments);
    const amount = Math.min(product.autoDecisionLimit, limitAt(product, maxPay, 12, rateFor(product, s.grade)));
    if (amount >= product.minAmount && s.stopFactors.length === 0) {
      preApproved = { amount, productCode: 'working_capital', termMonths: 12, basis: 'Рассчитано по оборотам на расчётном счёте за 6 месяцев и текущим платежам по кредитам' };
    } else reason = 'Текущие платежи по кредитам не оставляют запаса для нового регулярного платежа';
  }
  return {
    company: shortCompany(c, position),
    registry: c.registry,
    accountBalance: c.accountBalance,
    turnover: c.turnover,
    avgMonthlyInflow: Math.round(avgInflow(c.turnover)),
    turnoverTrendPct: +trendPct(c.turnover).toFixed(1),
    preApproved,
    preApprovedUnavailableReason: reason,
    cashForecast: c.turnover.length ? forecastCash(c.turnover, c.accountBalance) : null,
  };
}

function extractFrom(code: RequiredDocument['code'], c: PersonaCompany): Record<string, string> {
  const rev = c.documentRevenue ?? avgInflow(c.turnover);
  switch (code) {
    case 'financial_statements':
      return { 'Период': 'с даты регистрации по последний квартал', 'Выручка': fmt(rev * 5), 'Чистая прибыль': fmt(rev * 5 * 0.09), 'Кредиторская задолженность': fmt(rev * 0.4) };
    case 'bank_statement':
      return { 'Банк': 'ПАО «Пример Банк»', 'Период': '6 месяцев', 'Средние поступления в месяц': fmt(rev - avgInflow(c.turnover) > 0 ? rev - avgInflow(c.turnover) : rev * 0.3) };
    case 'equipment_invoice':
      return { 'Поставщик': 'ООО «СтанкоИмпорт»', 'Предмет': 'Токарный обрабатывающий центр с ЧПУ', 'Стоимость': fmt(25_000_000) };
    default:
      return {};
  }
}

const DOC_TITLES: Record<RequiredDocument['code'], { title: string; why: string }> = {
  financial_statements: { title: 'Бухгалтерская отчётность за последний период', why: 'Нужна, чтобы подтвердить выручку и прибыль.' },
  bank_statement: { title: 'Выписка по счетам в других банках за 6 месяцев', why: 'Покажет обороты, которые идут не через Альфа-Банк.' },
  lease_contract: { title: 'Договор аренды помещения', why: 'Подтвердит место ведения бизнеса.' },
  equipment_invoice: { title: 'Счёт или спецификация на оборудование', why: 'Нужен, чтобы оценить предмет залога.' },
};

function sourcesOf(c: PersonaCompany, app: DbApplication) {
  const fetchedAt = app.submittedAt ?? app.updatedAt;
  const bkiReady = app.checks.find((x) => x.code === 'bki')?.state === 'done' || ['APPROVED', 'COUNTER_OFFER', 'REJECTED', 'MANUAL_REVIEW', 'SIGNING', 'DISBURSING', 'ISSUED', 'SCORING', 'NEEDS_INFO'].includes(app.status);
  return {
    egrul: c.registry,
    bki: bkiReady ? { ...c.bki, fetchedAt } : null,
    transparent: { ...c.transparent, fetchedAt },
    turnover: c.turnover,
  };
}

function discrepanciesOf(c: PersonaCompany, app: DbApplication): Discrepancy[] {
  const out: Discrepancy[] = [];
  const bank = avgInflow(c.turnover);
  if (app.financials && bank > 0) {
    const d = (app.financials.monthlyRevenue - bank) / bank;
    if (Math.abs(d) > 0.1) {
      out.push({ field: 'monthlyRevenue', label: 'Выручка в месяц', declared: fmt(app.financials.monthlyRevenue), actual: `${fmt(bank)} (обороты в банке)`, deltaPct: Math.round(d * 100), severity: Math.abs(d) > 0.2 ? 'high' : 'low' });
    }
    const bkiPay = c.bki.loans.reduce((s, l) => s + l.monthlyPayment, 0);
    if (Math.abs(app.financials.currentDebtPayment - bkiPay) > Math.max(50_000, bkiPay * 0.15)) {
      out.push({ field: 'currentDebtPayment', label: 'Платежи по кредитам', declared: fmt(app.financials.currentDebtPayment), actual: `${fmt(bkiPay)} (БКИ)`, deltaPct: bkiPay ? Math.round(((app.financials.currentDebtPayment - bkiPay) / bkiPay) * 100) : 100, severity: 'high' });
    }
  }
  return out;
}

function aiSummary(app: DbApplication, c: PersonaCompany, disc: Discrepancy[]): string[] {
  const s = app.scoring;
  const out: string[] = [];
  if (s) out.push(`Скоринг ${s.score} (грейд ${s.grade}). Безопасный платёж до ${fmt(s.maxMonthlyPayment)}/мес., расчётный лимит на ${app.termMonths} мес. — ${fmt(s.limit)}.`);
  out.push(`${c.registry.okvedName.toLowerCase()}, ${Math.floor(ageMonthsOf(c) / 12)} г. на рынке, ${c.transparent.employees} сотрудников.`.replace(/^./, (x) => x.toUpperCase()));
  for (const d of disc) {
    const ask = d.field === 'monthlyRevenue' ? 'Уточнить, через какие счета идёт остальная выручка.' : 'Клиент указал не все обязательства — опираться на данные БКИ.';
    out.push(`⚠ ${d.label}: заявлено ${d.declared}, по данным — ${d.actual} (${d.deltaPct > 0 ? '+' : ''}${d.deltaPct}%). ${ask}`);
  }
  if (c.bki.maxOverdueDays > 0) out.push(`⚠ Просрочка в БКИ до ${c.bki.maxOverdueDays} дн.`);
  if (c.bki.inquiries90d >= 3) out.push(`Запросов в БКИ за 90 дней: ${c.bki.inquiries90d} — клиент ищет финансирование в нескольких банках.`);
  const docs = app.documents.length;
  if (docs) out.push(`Загружено документов: ${docs}. Распознанная выручка учтена в оценке.`);
  if (s) {
    const limitOk = s.limit >= app.amount;
    out.push(limitOk ? `Рекомендация модели: можно одобрить в запрошенных параметрах.` : `Рекомендация модели: одобрить не более ${fmt(s.limit)} или увеличить срок.`);
  }
  return out;
}

function analystView(db: Db, app: DbApplication): AnalystView {
  const c = companyById(db, app.companyId)!;
  const disc = discrepanciesOf(c, app);
  return {
    application: toDto(app),
    scoring: app.scoring,
    sources: sourcesOf(c, app),
    discrepancies: disc,
    aiSummary: aiSummary(app, c, disc),
    events: db.events.filter((e) => e.applicationId === app.id).sort((a, b) => +new Date(a.at) - +new Date(b.at)),
    sourceAttempts: app.status === 'CHECKING' ? app.pipeline.bkiAttempts : 0,
    cashForecast: c.turnover.length ? forecastCash(c.turnover, c.accountBalance) : null,
    consents: {
      given: app.consentBki && app.consentPersonalData,
      recorded: !!app.consentRecord,
      ...(app.consentRecord ?? {}),
    },
  };
}

function notificationsFor(db: Db, user: PersonaUser): Notification[] {
  const readAt = db.notificationsReadAt[user.id] ?? '1970-01-01';
  const companyIds = new Set(user.memberships.map((m) => m.companyId));
  const events = db.events.filter((e) =>
    user.role === 'analyst' ? e.toStatus === 'MANUAL_REVIEW' || (e.actor === 'client' && e.title.startsWith('Документы')) : e.notify && companyIds.has(e.companyId),
  );
  return events
    .sort((a, b) => +new Date(b.at) - +new Date(a.at))
    .slice(0, 30)
    .map((e) => {
      const app = db.applications.find((a) => a.id === e.applicationId);
      return {
        id: e.id, at: e.at, tone: e.tone, applicationId: e.applicationId, read: e.at <= readAt,
        title: user.role === 'analyst' ? `${app?.companyName}: ${e.title.toLowerCase()}` : `Заявка №${app?.number}: ${e.title.toLowerCase()}`,
        body: e.description ?? '',
      };
    });
}

// ------------------------------------------------------------------ router

type Ctx = { req: Request; params: Record<string, string>; url: URL; db: Db; body: () => Promise<unknown> };
type Handler = (ctx: Ctx) => unknown | Promise<unknown>;
const routes: { method: string; pattern: RegExp; keys: string[]; fn: Handler; mutates: boolean }[] = [];

function route(method: string, path: string, fn: Handler) {
  const keys: string[] = [];
  const pattern = new RegExp('^' + path.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, pattern, keys, fn, mutates: method !== 'GET' });
}

// --- auth
route('POST', '/auth/login', async ({ body, db }) => {
  const { email, password } = (await body()) as { email: string; password: string };
  const user = USERS.find((u) => u.email.toLowerCase() === String(email ?? '').trim().toLowerCase());
  if (!user || user.password !== password) throw new HttpError(401, 'invalid_credentials', 'Неверный email или пароль. Для демо: пароль demo.');
  return session(db, user);
});
route('GET', '/auth/me', ({ req, db }) => session(db, auth(req)));
route('POST', '/auth/logout', ({ req }) => {
  const user = auth(req);
  try {
    localStorage.setItem(`mock-logout:${user.id}`, String(Date.now() + 1)); // все токены пользователя отозваны
  } catch {
    /* noop */
  }
  return undefined;
});

// --- products
route('GET', '/products', () => PRODUCTS);
route('POST', '/products/recommend', async ({ body, db, req }) => {
  const r = (await body()) as RecommendRequest;
  let pre: number | undefined;
  if (r.companyId && req.headers.get('Authorization')) {
    const user = auth(req);
    assertCompany(user, r.companyId);
    pre = overview(companyById(db, r.companyId)!, '').preApproved?.amount;
  }
  return recommend(r, pre);
});

// --- companies
route('GET', '/companies/lookup', ({ req, url, db }) => {
  auth(req);
  const inn = url.searchParams.get('inn') ?? '';
  if (!isValidInn(inn)) throw new HttpError(422, 'invalid_inn', 'Некорректный ИНН.');
  return db.companies.find((c) => c.registry.inn === inn)?.registry ?? generatedRegistry(inn);
});
route('GET', '/companies/:id/overview', ({ req, params, db }) => {
  const user = auth(req, 'client');
  assertCompany(user, params.id);
  const m = user.memberships.find((x) => x.companyId === params.id)!;
  return overview(companyById(db, params.id)!, m.position);
});

// --- applications
const DELETABLE: Application['status'][] = ['CANCELLED', 'CLOSED'];
const AUTOHIDE_MS = 30 * 864e5;
function visibleApps(db: Db, companyId: string) {
  return db.applications
    .filter((a) => a.companyId === companyId && !a.archivedAt && !(DELETABLE.includes(a.status) && Date.now() - +new Date(a.updatedAt) > AUTOHIDE_MS))
    .sort((a, b) => +new Date(b.updatedAt) - +new Date(a.updatedAt));
}
const inScope = (scope: string | null) => (a: DbApplication) =>
  scope === 'active' ? isActive(a.status) : scope === 'finished' ? !isActive(a.status) : true;

route('GET', '/applications', ({ req, url, db }) => {
  const user = auth(req, 'client');
  const companyId = url.searchParams.get('companyId');
  assertCompany(user, companyId);
  return visibleApps(db, companyId!).filter(inScope(url.searchParams.get('scope'))).map(toDto);
});
route('GET', '/applications/page', ({ req, url, db }) => {
  const user = auth(req, 'client');
  const companyId = url.searchParams.get('companyId');
  assertCompany(user, companyId);
  const all = visibleApps(db, companyId!);
  const scope = url.searchParams.get('scope') ?? 'active';
  const list = all.filter(inScope(scope));
  const limit = Number(url.searchParams.get('limit') ?? 12);
  const offset = Number(url.searchParams.get('offset') ?? 0);
  const items = list.slice(offset, offset + limit).map(toDto);
  const next = offset + items.length;
  return {
    items, total: list.length, nextOffset: next < list.length ? next : null,
    counts: { active: all.filter((a) => isActive(a.status)).length, finished: all.filter((a) => !isActive(a.status)).length, deletable: all.filter((a) => DELETABLE.includes(a.status)).length },
  };
});
route('POST', '/applications/delete-finished', ({ req, url, db }) => {
  const user = auth(req, 'client');
  const companyId = url.searchParams.get('companyId');
  assertCompany(user, companyId);
  const rows = db.applications.filter((a) => a.companyId === companyId && !a.archivedAt && DELETABLE.includes(a.status));
  rows.forEach((a) => { a.archivedAt = new Date().toISOString(); });
  return { archived: rows.length };
});
route('DELETE', '/applications/:id', ({ req, params, db }) => {
  const user = auth(req, 'client');
  const app = getOwnApp(db, user, params.id);
  if (!DELETABLE.includes(app.status)) throw new HttpError(409, 'invalid_transition', 'Удалить из списка можно только отменённую заявку или закрытую после отказа.');
  app.archivedAt = new Date().toISOString();
  return undefined;
});

route('POST', '/applications', async ({ req, body, db }) => {
  const user = auth(req, 'client');
  const r = (await body()) as CreateApplicationRequest;
  assertCompany(user, r.companyId);
  const c = companyById(db, r.companyId)!;
  const product = findProduct(r.productCode);
  const app = emptyApplication(db, {
    companyId: c.id, productCode: product.code,
    amount: clamp(r.amount, product.minAmount, product.maxAmount),
    termMonths: clamp(r.termMonths, product.minTermMonths, product.maxTermMonths), createdBy: user.id,
  });
  app.purpose = r.purpose ?? null;
  app.purposeText = r.purposeText ?? '';
  // Предзаполнение из источников — клиент только подтверждает
  app.company = {
    inn: c.registry.inn, ogrn: c.registry.ogrn, name: c.registry.name, director: c.registry.director, okved: c.registry.okved,
    okvedName: c.registry.okvedName, address: c.registry.address, registeredAt: c.registry.registeredAt, source: 'egrul',
  };
  app.financials = {
    monthlyRevenue: Math.round(avgInflow(c.turnover) / 1000) * 1000, monthlyRevenueSource: 'bank',
    currentDebtPayment: c.bki.loans.filter((l) => l.creditor.includes('Альфа')).reduce((s, l) => s + l.monthlyPayment, 0),
    employees: c.transparent.employees,
  };
  const m = user.memberships.find((x) => x.companyId === c.id)!;
  app.contact = { fullName: user.fullName, position: m.position };
  db.applications.push(app);
  pushEvent(db, app, { actor: 'client', actorName: user.fullName, title: 'Создан черновик заявки', toStatus: 'DRAFT', tone: 'neutral', notify: false });
  return toDto(app);
});

route('GET', '/applications/:id', ({ req, params, db }) => toDto(getOwnApp(db, auth(req, 'client'), params.id)));

route('GET', '/applications/:id/events', ({ req, params, db }) => {
  const app = getOwnApp(db, auth(req, 'client'), params.id);
  return db.events.filter((e) => e.applicationId === app.id).sort((a, b) => +new Date(a.at) - +new Date(b.at));
});

route('PATCH', '/applications/:id', async ({ req, params, body, db }) => {
  const app = getOwnApp(db, auth(req, 'client'), params.id);
  assertStatus(app, ['DRAFT'], 'изменение черновика');
  const patch = (await body()) as ApplicationPatch;
  if (patch.productCode && patch.productCode !== app.productCode) {
    const p = findProduct(patch.productCode);
    app.productCode = p.code;
    app.productTitle = p.title;
  }
  const { productCode: _p, ...rest } = patch;
  void _p;
  Object.assign(app, rest);
  app.updatedAt = new Date().toISOString();
  app.version += 1;
  return toDto(app);
});

function validateForSubmit(app: DbApplication) {
  const p = findProduct(app.productCode);
  const errors: Record<string, string> = {};
  if (app.amount < p.minAmount || app.amount > p.maxAmount) errors.amount = `Сумма для продукта — от ${fmt(p.minAmount)} до ${fmt(p.maxAmount)}`;
  if (app.termMonths < p.minTermMonths || app.termMonths > p.maxTermMonths) errors.termMonths = `Срок — от ${p.minTermMonths} до ${p.maxTermMonths} мес.`;
  if (!app.purpose) errors.purpose = 'Укажите цель финансирования';
  if (!app.companyConfirmed) errors.companyConfirmed = 'Подтвердите данные компании';
  if (!app.financials || app.financials.monthlyRevenue <= 0) errors.monthlyRevenue = 'Укажите выручку';
  else if (app.financials.monthlyRevenue > LIMITS.monthlyMoney) errors.monthlyRevenue = REVENUE_TOO_BIG;
  if (app.financials && app.financials.currentDebtPayment > LIMITS.monthlyMoney) errors.currentDebtPayment = DEBT_TOO_BIG;
  if (!app.consentBki) errors.consentBki = 'Нужно согласие на запрос кредитной истории';
  if (!app.consentPersonalData) errors.consentPersonalData = 'Нужно согласие на обработку данных';
  return errors;
}

route('POST', '/applications/:id/submit', ({ req, params, db }) => {
  const user = auth(req, 'client');
  const app = getOwnApp(db, user, params.id);
  const key = req.headers.get('Idempotency-Key');
  if (!key) throw new HttpError(400, 'idempotency_key_required', 'Нужен заголовок Idempotency-Key.');
  // Повторная отправка с тем же ключом (двойной клик, ретрай сети) — возвращаем тот же результат
  if (app.idempotencyKey === key) return toDto(app);
  assertStatus(app, ['DRAFT'], 'отправка');
  const errors = validateForSubmit(app);
  if (Object.keys(errors).length) throw new HttpError(422, 'validation_error', 'Проверьте заявку — не все поля заполнены.', errors);
  const now = Date.now();
  app.idempotencyKey = key;
  app.status = 'SUBMITTED';
  app.submittedAt = new Date(now).toISOString();
  // демо-режим без сервера: адрес браузеру неизвестен — его фиксирует только настоящий API
  app.consentRecord = { version: PD_VERSION, acceptedAt: app.submittedAt, ip: null };
  app.updatedAt = app.submittedAt;
  app.version += 1;
  startPipeline(db, app, now);
  pushEvent(db, app, { actor: 'client', actorName: user.fullName, title: 'Заявка отправлена', description: `${app.productTitle}, ${fmt(app.amount)} на ${app.termMonths} мес.`, fromStatus: 'DRAFT', toStatus: 'SUBMITTED', tone: 'progress', notify: false });
  return toDto(app);
});

route('POST', '/applications/:id/documents', async ({ req, params, db }) => {
  const user = auth(req, 'client');
  const app = getOwnApp(db, user, params.id);
  assertStatus(app, ['NEEDS_INFO'], 'загрузка документов');
  const fd = await req.formData();
  const code = String(fd.get('code')) as RequiredDocument['code'];
  const file = fd.get('file') as File | null;
  if (!file) throw new HttpError(422, 'file_required', 'Выберите файл.');
  if (!/\.(pdf|jpe?g|png|xlsx?)$/i.test(file.name)) throw new HttpError(422, 'file_type_not_allowed', `Файл «${file.name}» не подходит: загрузите PDF, JPG, PNG или XLSX.`, { file: 'Неверный формат' });
  if (file.size > 15 * 1024 * 1024) throw new HttpError(422, 'file_too_large', `Файл «${file.name}» больше 15 МБ — сожмите его или разделите на части.`, { file: 'Больше 15 МБ', maxMb: 15 });
  const req_ = app.requiredDocuments.find((d) => d.code === code);
  if (!req_) throw new HttpError(422, 'unexpected_document', 'Этот документ не запрашивался.');
  const c = companyById(db, app.companyId)!;
  const doc: UploadedDocument = { id: uid('d-'), code, fileName: file.name, size: file.size, uploadedAt: new Date().toISOString(), extracted: extractFrom(code, c) };
  app.documents = app.documents.filter((d) => d.code !== code).concat(doc);
  req_.uploaded = true;
  app.updatedAt = doc.uploadedAt;
  app.version += 1;
  pushEvent(db, app, { actor: 'client', actorName: user.fullName, title: `Документ загружен: ${req_.title}`, description: `${file.name} — распознаны ключевые показатели`, tone: 'neutral', notify: false });
  return toDto(app);
});

route('POST', '/applications/:id/provide-info', ({ req, params, db }) => {
  const user = auth(req, 'client');
  const app = getOwnApp(db, user, params.id);
  assertStatus(app, ['NEEDS_INFO'], 'отправка документов');
  if (!app.requiredDocuments.every((d) => d.uploaded)) throw new HttpError(422, 'documents_missing', 'Загрузите все запрошенные документы.');
  const now = Date.now();
  app.pipeline.docsProvided = true;
  app.status = 'SUBMITTED';
  app.decision = null;
  app.version += 1;
  app.updatedAt = new Date(now).toISOString();
  startPipeline(db, app, now);
  pushEvent(db, app, { actor: 'client', actorName: user.fullName, title: 'Документы отправлены на проверку', fromStatus: 'NEEDS_INFO', toStatus: 'SUBMITTED', tone: 'progress', notify: false });
  return toDto(app);
});

route('POST', '/applications/:id/offer/accept', async ({ req, params, body, db }) => {
  const user = auth(req, 'client');
  const app = getOwnApp(db, user, params.id);
  assertStatus(app, ['APPROVED', 'COUNTER_OFFER'], 'принятие условий');
  const { termMonths } = ((await body()) ?? {}) as { termMonths?: number };
  const o = app.offer!;
  if (o.kind === 'counter' && termMonths) {
    const t = clamp(Math.round(termMonths), o.minTermMonths, o.maxTermMonths);
    o.termMonths = t;
    o.amount = counterAmountAt(o, findProduct(o.productCode), t);
    o.monthlyPayment = calculateFinancials(o.amount, t, o.rate).monthly;
  }
  // принятые условия становятся условиями заявки; исходный запрос остаётся в offer.requested*
  app.amount = o.amount;
  app.termMonths = o.termMonths;
  const from = app.status;
  app.status = 'SIGNING';
  app.version += 1;
  app.updatedAt = new Date().toISOString();
  pushEvent(db, app, { actor: 'client', actorName: user.fullName, title: 'Условия приняты, договор сформирован', description: `${fmt(o.amount)} на ${o.termMonths} мес. под ${o.rate}%`, fromStatus: from, toStatus: 'SIGNING', tone: 'progress', notify: false });
  return toDto(app);
});

route('POST', '/applications/:id/offer/decline', ({ req, params, db }) => {
  const user = auth(req, 'client');
  const app = getOwnApp(db, user, params.id);
  assertStatus(app, ['APPROVED', 'COUNTER_OFFER'], 'отказ от предложения');
  const from = app.status;
  app.status = 'CLOSED';
  app.version += 1;
  app.updatedAt = new Date().toISOString();
  pushEvent(db, app, { actor: 'client', actorName: user.fullName, title: 'Вы отказались от предложения', fromStatus: from, toStatus: 'CLOSED', tone: 'neutral', notify: false });
  return toDto(app);
});

route('POST', '/applications/:id/sign', async ({ req, params, body, db }) => {
  const user = auth(req, 'client');
  const app = getOwnApp(db, user, params.id);
  assertStatus(app, ['SIGNING'], 'подписание');
  const { password, agree } = ((await body()) ?? {}) as { password?: string; agree?: boolean };
  if (!agree) throw new HttpError(422, 'agreement_required', 'Подтвердите, что ознакомились с условиями договора.');
  if (password !== user.password) throw new HttpError(422, 'invalid_password', 'Неверный пароль. Для демо — demo.');
  const now = Date.now();
  const hex = Array.from({ length: 16 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
  app.signature = { id: `PEP-${hex.slice(0, 4).toUpperCase()}-${hex.slice(4, 8).toUpperCase()}`, hash: `sha256:${hex}…`, signedAt: new Date(now).toISOString() };
  app.status = 'DISBURSING';
  app.version += 1;
  app.updatedAt = app.signature.signedAt;
  scheduleDisbursement(db, app, now);
  pushEvent(db, app, { actor: 'client', actorName: user.fullName, title: 'Договор подписан простой электронной подписью', description: `Идентификатор подписи ${app.signature.id}`, fromStatus: 'SIGNING', toStatus: 'DISBURSING', tone: 'progress', notify: false });
  return toDto(app);
});

route('POST', '/applications/:id/cancel', ({ req, params, db }) => {
  const user = auth(req, 'client');
  const app = getOwnApp(db, user, params.id);
  assertStatus(app, ['DRAFT', 'NEEDS_INFO', 'SIGNING'], 'отмена');
  const from = app.status;
  app.status = 'CANCELLED';
  app.pipeline.stage = 'idle';
  app.version += 1;
  app.updatedAt = new Date().toISOString();
  pushEvent(db, app, { actor: 'client', actorName: user.fullName, title: 'Заявка отменена', fromStatus: from, toStatus: 'CANCELLED', tone: 'neutral', notify: false });
  return toDto(app);
});

// --- loans
route('GET', '/loans', ({ req, url, db }) => {
  const user = auth(req, 'client');
  const companyId = url.searchParams.get('companyId');
  assertCompany(user, companyId);
  return db.loans.filter((l) => l.companyId === companyId).sort((a, b) => +new Date(b.issuedAt) - +new Date(a.issuedAt));
});
route('GET', '/loans/:id', ({ req, params, db }) => {
  const user = auth(req, 'client');
  const loan = db.loans.find((l) => l.id === params.id);
  if (!loan) throw new HttpError(404, 'not_found', 'Кредит не найден.');
  assertCompany(user, loan.companyId);
  return loan;
});

// --- feed & notifications
route('GET', '/feed', ({ req, url, db }) => {
  const user = auth(req, 'client');
  const companyId = url.searchParams.get('companyId');
  assertCompany(user, companyId);
  return buildFeed(db, user.id, companyId!);
});
route('GET', '/feed/hidden', ({ req, url, db }) => {
  const user = auth(req, 'client');
  const companyId = url.searchParams.get('companyId');
  assertCompany(user, companyId);
  return buildFeed(db, user.id, companyId!, true);
});
route('POST', '/feed/:id/hide', ({ req, params, db }) => {
  const user = auth(req, 'client');
  if (params.id.startsWith('ev-') || params.id.startsWith('tip-pay-')) throw new HttpError(422, 'not_hideable', 'Эту карточку скрыть нельзя: она про вашу заявку или ближайший платёж.');
  db.feedHidden[user.id] = [...new Set([...(db.feedHidden[user.id] ?? []), params.id])];
  return undefined;
});
route('DELETE', '/feed/:id/hide', ({ req, params, db }) => {
  const user = auth(req, 'client');
  db.feedHidden[user.id] = (db.feedHidden[user.id] ?? []).filter((x) => x !== params.id);
  return undefined;
});
route('GET', '/notifications', ({ req, db }) => notificationsFor(db, auth(req)));
route('POST', '/notifications/read-all', ({ req, db }) => {
  const user = auth(req);
  db.notificationsReadAt[user.id] = new Date().toISOString();
  return undefined;
});

// --- assistant
// В браузерном моке модели нет: помощник всегда на правилах
route('GET', '/assistant/status', ({ req }) => {
  auth(req);
  return { enabled: false, model: null, where: null, timeoutS: null, cooldownS: 0, lastCall: null };
});
route('POST', '/assistant/status/check', ({ req }) => {
  auth(req);
  return { ok: false, latencyMs: 0, reason: 'disabled', message: 'ИИ не подключён — помощник работает на правилах.' };
});

route('POST', '/assistant/chat', async ({ req, body, db }) => {
  const user = auth(req, 'client');
  const r = (await body()) as { companyId: string; message: string; context?: { page?: string; applicationId?: string } };
  assertCompany(user, r.companyId);
  if (r.context?.applicationId) getOwnApp(db, user, r.context.applicationId);
  await delay(450);
  const question = String(r.message ?? '').slice(0, 1000);
  const pastMsgs = (db.assistantChats?.[`${user.id}:${r.companyId}`] ?? []).slice(-8).map((m) => ({ role: m.role, text: m.text }));
  const reply = assistantReply(db, question, r.companyId, r.context, pastMsgs);
  // как на бэкенде: переписка хранится у «банка», одна на пару «пользователь + компания», не больше 50 сообщений
  const key = `${user.id}:${r.companyId}`;
  const masked = maskPii(question).text;
  const now = Date.now();
  const chats = (db.assistantChats ??= {});
  chats[key] = [
    ...(chats[key] ?? []),
    { id: uid('m-'), role: 'user' as const, text: masked, mode: null, fallbackReason: null, recommendation: null, createdAt: new Date(now - 1).toISOString() },
    { id: uid('m-'), role: 'assistant' as const, text: reply.message, mode: reply.mode, fallbackReason: null, recommendation: reply.recommendation ?? null, createdAt: new Date(now).toISOString(), suggestions: reply.suggestions },
  ].slice(-50);
  return { ...reply, question: masked };
});

route('GET', '/assistant/history', ({ req, url, db }) => {
  const user = auth(req, 'client');
  const companyId = url.searchParams.get('companyId') ?? '';
  assertCompany(user, companyId);
  const msgs = db.assistantChats?.[`${user.id}:${companyId}`] ?? [];
  const lastAi = [...msgs].reverse().find((m) => m.role === 'assistant') as (typeof msgs)[number] & { suggestions?: string[] } | undefined;
  return { messages: msgs.map(({ ...m }) => { delete (m as { suggestions?: string[] }).suggestions; return m; }), suggestions: lastAi?.suggestions ?? [] };
});

route('DELETE', '/assistant/history', ({ req, url, db }) => {
  const user = auth(req, 'client');
  const companyId = url.searchParams.get('companyId') ?? '';
  assertCompany(user, companyId);
  if (db.assistantChats) delete db.assistantChats[`${user.id}:${companyId}`];
  return undefined;
});

// --- bank (analyst)
function queueItem(db: Db, a: DbApplication): QueueItem {
  const since = [...db.events].reverse().find((e) => e.applicationId === a.id && e.toStatus === a.status)?.at ?? a.updatedAt;
  const flags: string[] = [];
  const c = companyById(db, a.companyId)!;
  if (discrepanciesOf(c, a).length) flags.push('Расхождение данных');
  if (c.bki.maxOverdueDays > 0) flags.push(`Просрочка ${c.bki.maxOverdueDays} дн.`);
  if (ageMonthsOf(c) < 12) flags.push('Бизнес < 1 года');
  if (a.amount > findProduct(a.productCode).autoDecisionLimit) flags.push('Выше лимита автомата');
  if (a.documents.length) flags.push(`Документы: ${a.documents.length}`);
  return {
    id: a.id, number: a.number, companyName: a.companyName, inn: c.registry.inn, productTitle: a.productTitle, amount: a.amount,
    termMonths: a.termMonths, status: a.status, submittedAt: a.submittedAt, updatedAt: a.updatedAt,
    waitingMinutes: Math.max(0, Math.round((Date.now() - new Date(since).getTime()) / 60_000)),
    grade: a.scoring?.grade, score: a.scoring?.score, flags,
  };
}

route('GET', '/bank/queue', ({ req, url, db }) => {
  auth(req, 'analyst');
  const f = url.searchParams.get('filter') ?? 'manual';
  const list = db.applications.filter((a) => {
    if (a.status === 'DRAFT') return false;
    if (f === 'manual') return a.status === 'MANUAL_REVIEW';
    if (f === 'active') return ['SUBMITTED', 'CHECKING', 'SCORING', 'NEEDS_INFO', 'MANUAL_REVIEW', 'SIGNING', 'DISBURSING'].includes(a.status);
    if (f === 'decided') return ['APPROVED', 'COUNTER_OFFER', 'REJECTED', 'ISSUED', 'CLOSED', 'CANCELLED'].includes(a.status);
    return true;
  });
  return list.map((a) => queueItem(db, a)).sort((a, b) => b.waitingMinutes - a.waitingMinutes);
});

route('GET', '/bank/applications/:id', ({ req, params, db }) => {
  auth(req, 'analyst');
  const app = db.applications.find((a) => a.id === params.id);
  if (!app || app.status === 'DRAFT') throw new HttpError(404, 'not_found', 'Заявка не найдена.');
  return analystView(db, app);
});

route('POST', '/bank/applications/:id/decision', async ({ req, params, body, db }) => {
  const analyst = auth(req, 'analyst');
  const app = db.applications.find((a) => a.id === params.id);
  if (!app) throw new HttpError(404, 'not_found', 'Заявка не найдена.');
  const r = (await body()) as AnalystDecisionRequest;
  if (r.version !== app.version) throw new HttpError(409, 'version_conflict', 'Заявка изменилась, пока вы её смотрели. Мы обновили данные — проверьте и примите решение ещё раз.');
  assertStatus(app, ['MANUAL_REVIEW'], 'решение аналитика');
  if (!r.comment?.trim()) throw new HttpError(422, 'validation_error', 'Добавьте комментарий к решению.', { comment: 'Обязательное поле' });
  const c = companyById(db, app.companyId)!;
  const product = findProduct(app.productCode);
  const now = new Date();
  const { s } = runScoring(app, c, now);
  const rate = rateFor(product, s.grade);
  const base = { decidedBy: 'analyst' as const, decidedAt: now.toISOString(), reasons: clientReasons(s), advice: [] as string[], analystComment: r.comment.trim() };
  let amount = app.amount;
  let term = app.termMonths;
  if (r.action === 'approve') {
    // одобрение — ровно на запрошенных условиях; другие сумма или срок — это контрпредложение
    const changed: Record<string, string> = {};
    if (r.amount != null && r.amount !== app.amount) changed.amount = 'При одобрении не меняется';
    if (r.termMonths != null && r.termMonths !== app.termMonths) changed.termMonths = 'При одобрении не меняется';
    if (Object.keys(changed).length) throw new HttpError(422, 'approve_terms_fixed', 'При одобрении сумма и срок не меняются — для других условий используйте контрпредложение.', changed);
  } else if (r.action === 'counter') {
    // как на бэкенде: в границах продукта и не больше, чем просит клиент; молча не подрезаем
    amount = r.amount ?? app.amount;
    term = r.termMonths ?? app.termMonths;
    const maxAmount = Math.min(product.maxAmount, app.amount);
    const problems: Record<string, string> = {};
    if (amount < product.minAmount) problems.amount = `Минимум для продукта — ${fmt(product.minAmount)}`;
    else if (amount > maxAmount) problems.amount = maxAmount === app.amount ? `Не больше запрошенной суммы — ${fmt(app.amount)}` : `Максимум для продукта — ${fmt(product.maxAmount)}`;
    if (term < product.minTermMonths || term > product.maxTermMonths) problems.termMonths = `Срок — от ${product.minTermMonths} до ${product.maxTermMonths} мес.`;
    const first = Object.values(problems)[0];
    if (first) throw new HttpError(422, 'counter_out_of_range', first, problems);
  } else {
    amount = clamp(r.amount ?? app.amount, product.minAmount, product.maxAmount);
    term = clamp(r.termMonths ?? app.termMonths, product.minTermMonths, product.maxTermMonths);
  }
  if (r.action === 'counter' && amount === app.amount && term === app.termMonths) {
    throw new HttpError(422, 'counter_same_as_request', 'Условия совпадают с запросом клиента — выберите «Одобрить» или измените сумму или срок.', { amount: 'Совпадает с запросом', termMonths: 'Совпадает с запросом' });
  }
  const maxPay = calculateFinancials(amount, term, rate).monthly;

  const from = app.status;
  switch (r.action) {
    case 'approve':
      app.status = 'APPROVED';
      app.offer = makeOffer({ product, kind: 'approved', requestedAmount: app.amount, requestedTerm: app.termMonths, amount, term, minTerm: term, maxTerm: term, maxPay, maxAmount: amount, rate, now });
      app.decision = { ...base, outcome: 'APPROVED', explanation: `Кредитный специалист одобрил ${fmt(amount)} на ${term} мес. по ставке ${rate}% годовых.` };
      break;
    case 'counter':
      app.status = 'COUNTER_OFFER';
      app.offer = makeOffer({ product, kind: 'counter', requestedAmount: app.amount, requestedTerm: app.termMonths, amount, term, minTerm: term, maxTerm: term, maxPay, maxAmount: amount, rate, now });
      app.decision = { ...base, outcome: 'COUNTER_OFFER', explanation: `Специалист предлагает ${fmt(amount)} на ${term} мес. по ставке ${rate}% годовых.`, advice: ['Если условия не подходят — можно отказаться и подать новую заявку позже.'] };
      break;
    case 'request_info': {
      const codes = r.documents?.length ? r.documents : (['financial_statements'] as RequiredDocument['code'][]);
      app.status = 'NEEDS_INFO';
      app.pipeline.docsProvided = false;
      app.requiredDocuments = codes.map((code) => ({ code, ...DOC_TITLES[code], uploaded: false }));
      app.decision = { ...base, outcome: 'NEEDS_INFO', explanation: 'Специалисту нужны дополнительные документы, чтобы принять решение.' };
      app.checks = INITIAL_CHECKS.map((x) => ({ ...x, state: x.code === 'scoring' ? 'pending' : x.code === 'completeness' ? 'failed' : 'done' }));
      break;
    }
    case 'reject':
      app.status = 'REJECTED';
      app.offer = null;
      app.decision = { ...base, outcome: 'REJECTED', explanation: 'Кредитный специалист не смог одобрить заявку в текущих параметрах.', advice: ['Можно подать новую заявку на меньшую сумму или после изменения показателей.'] };
      break;
    default:
      throw new HttpError(422, 'validation_error', 'Неизвестное действие.');
  }
  app.version += 1;
  app.updatedAt = now.toISOString();
  const titles = { approve: 'Финансирование одобрено специалистом', counter: 'Специалист предложил другие условия', request_info: 'Специалист запросил документы', reject: 'Специалист принял решение по заявке' };
  const tones = { approve: 'success', counter: 'action', request_info: 'action', reject: 'negative' } as const;
  pushEvent(db, app, { actor: 'analyst', actorName: analyst.fullName, title: titles[r.action], description: `Комментарий: ${r.comment.trim()}`, fromStatus: from, toStatus: app.status, tone: tones[r.action], notify: true });
  return analystView(db, app);
});

// --- demo
route('GET', '/demo/settings', ({ db }) => db.settings);
route('PUT', '/demo/settings', async ({ body, db }) => {
  const s = (await body()) as Partial<DemoSettings>;
  db.settings = { ...db.settings, ...s };
  return db.settings;
});
route('POST', '/demo/reset', () => {
  resetDb();
  return undefined;
});

// ------------------------------------------------------------------ MSW entry

/** Префиксы, которые обслуживает настоящий бэкенд (VITE_API_MODE=hybrid, VITE_REAL_API=/auth,/products) */
const REAL_PREFIXES: string[] =
  import.meta.env.VITE_API_MODE === 'hybrid'
    ? (import.meta.env.VITE_REAL_API ?? '/auth').split(',').map((p: string) => p.trim()).filter(Boolean)
    : [];

export const handlers = [
  http.all('/api/v1/*', async ({ request }) => {
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/api\/v1/, '');
    // Гибридный режим: эти модули уже реализованы в FastAPI — запрос уходит на настоящий сервер
    if (REAL_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`))) return passthrough();
    const r = routes.find((x) => x.method === request.method && x.pattern.test(path));
    await delay(120 + Math.random() * 180);
    if (!r) return HttpResponse.json({ code: 'not_found', message: `Нет такого метода: ${request.method} ${path}` }, { status: 404 });
    const m = path.match(r.pattern)!;
    const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
    const db = path === '/demo/reset' ? resetDb() : loadDb();
    const changedByPipeline = tick(db);
    try {
      const result = await r.fn({
        req: request, params, url, db,
        body: async () => {
          try { return await request.clone().json(); } catch { return undefined; }
        },
      });
      if (r.mutates || changedByPipeline) {
        if (path !== '/demo/reset') saveDb(db);
      }
      if (result === undefined) return new HttpResponse(null, { status: 204 });
      return HttpResponse.json(result as object);
    } catch (e) {
      if (changedByPipeline) saveDb(db);
      if (e instanceof HttpError) return HttpResponse.json({ code: e.code, message: e.message, details: e.details }, { status: e.status });
      console.error(e);
      return HttpResponse.json({ code: 'internal', message: 'Внутренняя ошибка. Мы уже разбираемся.' }, { status: 500 });
    }
  }),
];
