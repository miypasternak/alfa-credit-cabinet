/**
 * Контракт API кредитного кабинета (v1).
 *
 * Этот файл — единый источник правды для фронтенда и бэкенда:
 *  - фронт работает с этими типами;
 *  - мок-бэкенд (src/mocks) реализует ровно этот контракт;
 *  - FastAPI должен вернуть те же поля (camelCase через alias_generator в Pydantic).
 * Когда бэкенд будет готов, этот файл можно заменить на типы,
 * сгенерированные из /openapi.json (npm run gen:api).
 */

export type Role = 'client' | 'analyst';

export interface User {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  /** Должность у аналитика; у клиента должность — в CompanyMembership */
  title?: string;
}

export type LegalForm = 'ООО' | 'ИП' | 'АО';
export type Segment = 'micro' | 'small' | 'medium';

export interface CompanyShort {
  id: string;
  name: string;
  inn: string;
  legalForm: LegalForm;
  okved: string;
  okvedName: string;
  segment: Segment;
  region: string;
  /** Роль пользователя в компании: собственник, директор, бухгалтер… */
  position: string;
}

export interface Session {
  token: string;
  /** Когда истекает токен (ISO). Мок может не возвращать */
  expiresAt?: string;
  user: User;
  companies: CompanyShort[];
}

// ---------------------------------------------------------------- Продукты

export type ProductCode = 'working_capital' | 'overdraft' | 'credit_line' | 'investment';

export type Purpose =
  | 'stock'
  | 'cash_gap'
  | 'payroll_taxes'
  | 'equipment'
  | 'contracts'
  | 'expansion'
  | 'other';

export interface Product {
  code: ProductCode;
  title: string;
  tagline: string;
  badge?: string;
  minAmount: number;
  maxAmount: number;
  minTermMonths: number;
  maxTermMonths: number;
  rateFrom: number;
  requiresPledge: boolean;
  /** До какой суммы решение принимается автоматически */
  autoDecisionLimit: number;
  decisionTime: string;
  features: string[];
  recommendedFor: string;
  purposes: Purpose[];
}

export interface RecommendRequest {
  purpose: Purpose;
  amount?: number;
  termMonths?: number;
  urgency?: 'today' | 'week' | 'month';
  companyId?: string;
}

export interface Recommendation {
  productCode: ProductCode;
  productTitle: string;
  amount: number;
  termMonths: number;
  rate: number;
  monthlyPayment: number;
  why: string[];
  alternatives: ProductCode[];
}

// ---------------------------------------------------------------- Компания

export interface CompanyRegistryData {
  inn: string;
  ogrn: string;
  name: string;
  fullName: string;
  legalForm: LegalForm;
  director: string;
  okved: string;
  okvedName: string;
  address: string;
  registeredAt: string;
  status: 'active' | 'liquidating';
}

export interface TurnoverPoint {
  month: string; // ISO первого дня месяца
  inflow: number;
  outflow: number;
}

export interface CompanyOverview {
  company: CompanyShort;
  registry: CompanyRegistryData;
  accountBalance: number;
  turnover: TurnoverPoint[];
  avgMonthlyInflow: number;
  turnoverTrendPct: number;
  preApproved: { amount: number; productCode: ProductCode; termMonths: number; basis: string } | null;
  preApprovedUnavailableReason?: string;
  /** прогноз денег на счёте на 3 месяца; null — нет счёта в банке */
  cashForecast?: CashForecast | null;
}

/** Прогноз денег на счёте (docs/scoring.md, «Прогноз кассового разрыва») */
export interface CashForecast {
  /** ok — запаса хватает; thin — остаток ниже резерва; gap — уходит в минус; unknown — мало истории */
  status: 'ok' | 'thin' | 'gap' | 'unknown';
  balance: number;
  /** резерв — две недели расходов */
  reserve: number;
  months: { month: string; inflow: number; outflow: number; balanceExpected: number; balanceLow: number }[];
  shortfallPct: number;
  worstMonth: string | null;
  worstBalance: number | null;
  need: number;
  recommendedOverdraft: number;
  explanation: string[];
}

// ---------------------------------------------------------------- Заявки

export type ApplicationStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'CHECKING'
  | 'NEEDS_INFO'
  | 'SCORING'
  | 'MANUAL_REVIEW'
  | 'APPROVED'
  | 'COUNTER_OFFER'
  | 'REJECTED'
  | 'SIGNING'
  | 'DISBURSING'
  | 'ISSUED'
  | 'CANCELLED'
  | 'CLOSED';

export type DataSource = 'egrul' | 'bank' | 'client' | 'document';

export interface ApplicationCompanyData {
  inn: string;
  ogrn: string;
  name: string;
  director: string;
  okved: string;
  okvedName: string;
  address: string;
  registeredAt: string;
  source: DataSource;
}

export interface ApplicationFinancials {
  monthlyRevenue: number;
  monthlyRevenueSource: DataSource;
  currentDebtPayment: number;
  employees?: number;
}

export interface ContactPerson {
  fullName: string;
  position: string;
}

export interface CheckItem {
  code: 'egrul' | 'transparent' | 'turnover' | 'bki' | 'completeness' | 'scoring';
  label: string;
  state: 'pending' | 'running' | 'done' | 'retrying' | 'failed';
  note?: string;
}

export interface Reason {
  kind: 'positive' | 'negative' | 'neutral';
  text: string;
}

export interface Decision {
  outcome: 'APPROVED' | 'COUNTER_OFFER' | 'MANUAL_REVIEW' | 'REJECTED' | 'NEEDS_INFO';
  decidedBy: 'auto' | 'analyst';
  decidedAt: string;
  /** Короткое объяснение простым языком (шаблон или LLM) */
  explanation: string;
  reasons: Reason[];
  advice: string[];
  alternativeProduct?: ProductCode;
  analystComment?: string;
}

export interface Offer {
  productCode: ProductCode;
  productTitle: string;
  kind: 'approved' | 'counter';
  requestedAmount: number;
  requestedTermMonths: number;
  /** Предложенная сумма при termMonths */
  amount: number;
  termMonths: number;
  /** Диапазон сроков, из которого клиент может выбрать (для контрпредложения) */
  minTermMonths: number;
  maxTermMonths: number;
  /** Безопасный для бизнеса максимальный платёж — по нему считается сумма при другом сроке */
  maxMonthlyPayment: number;
  maxAmount: number;
  rate: number;
  monthlyPayment: number;
  expiresAt: string;
}

export interface RequiredDocument {
  code: 'financial_statements' | 'bank_statement' | 'lease_contract' | 'equipment_invoice';
  title: string;
  why: string;
  uploaded: boolean;
}

export interface UploadedDocument {
  id: string;
  code: RequiredDocument['code'];
  fileName: string;
  size: number;
  uploadedAt: string;
  /** Поля, распознанные из документа (OCR / парсер) */
  extracted?: Record<string, string>;
}

export interface Application {
  id: string;
  number: string;
  companyId: string;
  companyName: string;
  productCode: ProductCode;
  productTitle: string;
  status: ApplicationStatus;
  version: number;
  amount: number;
  termMonths: number;
  purpose: Purpose | null;
  purposeText: string;
  company: ApplicationCompanyData | null;
  companyConfirmed: boolean;
  financials: ApplicationFinancials | null;
  contact: ContactPerson | null;
  consentBki: boolean;
  consentPersonalData: boolean;
  /** Шаг мастера, на котором клиент остановился */
  draftStep: number;
  createdAt: string;
  updatedAt: string;
  submittedAt: string | null;
  checks: CheckItem[];
  decision: Decision | null;
  offer: Offer | null;
  requiredDocuments: RequiredDocument[];
  documents: UploadedDocument[];
  loanId: string | null;
  /** Что сейчас происходит (для баннера статуса) */
  processingNote: string | null;
  /** своё «ожидаемое время», когда источник долго не отвечает */
  etaNote?: string | null;
  allowedActions: ClientAction[];
}

export type ClientAction = 'edit' | 'submit' | 'cancel' | 'upload_docs' | 'provide_info' | 'accept_offer' | 'decline_offer' | 'sign' | 'delete';

export type ApplicationScope = 'active' | 'finished' | 'all';

/** Страница списка заявок со счётчиками разделов */
export interface ApplicationPage {
  items: Application[];
  total: number;
  nextOffset: number | null;
  counts: { active: number; finished: number; deletable: number };
}

export type ApplicationPatch = Partial<
  Pick<
    Application,
    | 'productCode'
    | 'amount'
    | 'termMonths'
    | 'purpose'
    | 'purposeText'
    | 'companyConfirmed'
    | 'financials'
    | 'contact'
    | 'consentBki'
    | 'consentPersonalData'
    | 'draftStep'
  >
>;

export interface CreateApplicationRequest {
  companyId: string;
  productCode: ProductCode;
  amount: number;
  termMonths: number;
  purpose?: Purpose | null;
  purposeText?: string;
}

export interface ApplicationEvent {
  id: string;
  applicationId: string;
  at: string;
  actor: 'client' | 'system' | 'analyst';
  actorName?: string;
  title: string;
  description?: string;
  fromStatus?: ApplicationStatus;
  toStatus?: ApplicationStatus;
  tone: 'progress' | 'action' | 'success' | 'negative' | 'neutral';
}

// ---------------------------------------------------------------- Кредиты

export interface ScheduleRow {
  n: number;
  date: string;
  payment: number;
  principal: number;
  interest: number;
  balance: number;
}

export interface Loan {
  id: string;
  applicationId: string;
  companyId: string;
  contractNumber: string;
  productCode: ProductCode;
  productTitle: string;
  amount: number;
  termMonths: number;
  rate: number;
  monthlyPayment: number;
  signedAt: string;
  issuedAt: string;
  signatureId: string;
  documentHash: string;
  outstanding: number;
  nextPaymentDate: string;
  nextPaymentAmount: number;
  schedule: ScheduleRow[];
}

// ---------------------------------------------------------------- Лента и уведомления

export type FeedKind = 'event' | 'tip' | 'news';
export type FeedCategory = 'Заявка' | 'Для вас' | 'Ставки' | 'Господдержка' | 'Налоги' | 'Отрасль' | 'Финграмотность';

export interface FeedItem {
  id: string;
  kind: FeedKind;
  category: FeedCategory;
  title: string;
  body: string;
  publishedAt: string;
  /** Почему клиент это видит — прозрачность персонализации */
  reason: string;
  score: number;
  link?: { label: string; to: string };
  /** Можно ли скрыть: события по заявкам и напоминание о платеже скрыть нельзя */
  hideable?: boolean;
}

export interface Notification {
  id: string;
  at: string;
  title: string;
  body: string;
  tone: ApplicationEvent['tone'];
  applicationId?: string;
  read: boolean;
}

// ---------------------------------------------------------------- Помощник

export interface AssistantRequest {
  companyId: string;
  message: string;
  context?: { page?: string; applicationId?: string };
  /** Последние реплики диалога — для уточнений вроде «А если на 2 года?» */
  history?: { role: 'user' | 'assistant'; content: string }[];
}

export interface AssistantReply {
  message: string;
  recommendation?: Recommendation;
  suggestions: string[];
  /** llm — ответ модели с открытыми весами, rules — базовый режим на правилах */
  mode: 'llm' | 'rules';
  /** почему базовый режим, хотя модель подключена */
  fallbackReason?: AssistantFallbackReason | null;
  /** когда ответ сохранён в переписке */
  createdAt?: string | null;
  /** вопрос так, как он сохранён: номера карт и документов скрыты */
  question?: string | null;
}

export interface AssistantHistoryMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  mode: 'llm' | 'rules' | null;
  fallbackReason: AssistantFallbackReason | null;
  recommendation: Recommendation | null;
  createdAt: string;
}

/** Переписка хранится на сервере: одна на пару «пользователь + компания», 50 сообщений за 30 дней */
export interface AssistantHistory {
  messages: AssistantHistoryMessage[];
  suggestions: string[];
}

export type AssistantFallbackReason = 'timeout' | 'unavailable' | 'guard' | 'empty' | 'cooldown';

export interface AssistantStatus {
  enabled: boolean;
  model: string | null;
  /** docker — Ollama в нашем compose, host — на самом компьютере, custom — свой сервер */
  where: 'docker' | 'host' | 'custom' | null;
  timeoutS: number | null;
  cooldownS: number;
  lastCall: { at: string; ok: boolean; latencyMs: number; reason: string | null } | null;
}

export interface AssistantCheck {
  ok: boolean;
  latencyMs: number;
  reason: string | null;
  message: string;
}

// ---------------------------------------------------------------- Кабинет банка

export type Grade = 'A' | 'B' | 'C' | 'D';

export interface ScoringFactor {
  code: string;
  label: string;
  value: string;
  points: number;
  source: 'ЕГРЮЛ' | 'БКИ' | 'Прозрачный бизнес' | 'Обороты' | 'Анкета' | 'Документы';
}

export interface ScoringResult {
  score: number;
  grade: Grade;
  modelVersion: string;
  factors: ScoringFactor[];
  stopFactors: string[];
  maxMonthlyPayment: number;
  limit: number;
  /** Ставка по грейду для этого продукта */
  rate: number;
}

export interface BkiLoan {
  creditor: string;
  type: string;
  amount: number;
  outstanding: number;
  monthlyPayment: number;
  maxOverdueDays: number;
  openedAt: string;
}

export interface SourcesSnapshot {
  egrul: CompanyRegistryData;
  bki: { score: number; inquiries90d: number; maxOverdueDays: number; loans: BkiLoan[]; fetchedAt: string } | null;
  transparent: { massAddress: boolean; taxArrears: number; employees: number; disqualifiedDirector: boolean; fetchedAt: string };
  turnover: TurnoverPoint[];
}

export interface Discrepancy {
  field: string;
  label: string;
  declared: string;
  actual: string;
  deltaPct: number;
  severity: 'low' | 'high';
}

export interface QueueItem {
  id: string;
  number: string;
  companyName: string;
  inn: string;
  productTitle: string;
  amount: number;
  termMonths: number;
  status: ApplicationStatus;
  submittedAt: string | null;
  updatedAt: string;
  waitingMinutes: number;
  grade?: Grade;
  score?: number;
  flags: string[];
}

export interface AnalystView {
  application: Application;
  scoring: ScoringResult | null;
  /** null — данные источников ещё не получены или не сохранялись (заявки из истории клиента) */
  sources: SourcesSnapshot | null;
  discrepancies: Discrepancy[];
  aiSummary: string[];
  events: ApplicationEvent[];
  /** сколько раз подряд не ответил источник на текущем шаге проверки */
  sourceAttempts?: number;
  /** прогноз денег на счёте клиента */
  cashForecast?: CashForecast | null;
  /** фиксация согласий при отправке (152-ФЗ): редакция текста, время, адрес */
  consents?: ConsentRecord | null;
}

export interface ConsentRecord {
  given: boolean;
  /** false — заявка отправлена до того, как банк начал вести журнал согласий */
  recorded: boolean;
  version?: string | null;
  acceptedAt?: string | null;
  ip?: string | null;
}

export type AnalystAction = 'approve' | 'counter' | 'request_info' | 'reject';

export interface AnalystDecisionRequest {
  action: AnalystAction;
  version: number;
  comment: string;
  amount?: number;
  termMonths?: number;
  documents?: RequiredDocument['code'][];
}

// ---------------------------------------------------------------- Демо

export interface DemoSettings {
  bkiDown: boolean;
  speed: 1 | 3 | 10;
}

export interface ApiErrorBody {
  code: string;
  message: string;
  details?: unknown;
}
