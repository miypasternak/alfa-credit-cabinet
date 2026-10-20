import type { BkiLoan, CompanyRegistryData, LegalForm, Segment, TurnoverPoint } from '@/api/types';

/** Детерминированный генератор псевдослучайных чисел — данные одинаковы при каждом сбросе */
export function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

export const monthsAgo = (n: number, from = new Date()) => {
  const d = new Date(from);
  d.setMonth(d.getMonth() - n);
  return d;
};

function monthStart(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

/** Обороты по расчётному счёту за последние `months` месяцев */
export function genTurnover(opts: { base: number; growthPerMonth: number; months: number; seed: number; noise?: number }): TurnoverPoint[] {
  const rnd = seeded(opts.seed);
  const now = new Date();
  const out: TurnoverPoint[] = [];
  for (let i = opts.months - 1; i >= 0; i--) {
    const m = monthStart(monthsAgo(i, now));
    const k = opts.months - 1 - i;
    const trend = opts.base * Math.pow(1 + opts.growthPerMonth, k);
    const noise = 1 + ((rnd() - 0.5) * 2 * (opts.noise ?? 0.06));
    const inflow = Math.round((trend * noise) / 1000) * 1000;
    out.push({ month: m.toISOString(), inflow, outflow: Math.round((inflow * (0.82 + rnd() * 0.1)) / 1000) * 1000 });
  }
  return out;
}

export interface PersonaCompany {
  id: string;
  name: string;
  legalForm: LegalForm;
  segment: Segment;
  region: string;
  registry: CompanyRegistryData;
  accountBalance: number;
  turnover: TurnoverPoint[];
  bki: { score: number; inquiries90d: number; maxOverdueDays: number; loans: BkiLoan[] };
  transparent: { massAddress: boolean; taxArrears: number; employees: number; disqualifiedDirector: boolean };
  /** Выручка, распознаваемая из загруженных документов (для молодого бизнеса) */
  documentRevenue?: number;
}

export interface PersonaUser {
  id: string;
  email: string;
  password: string;
  fullName: string;
  role: 'client' | 'analyst';
  title?: string;
  memberships: { companyId: string; position: string }[];
  /** Для экрана входа и демо-панели */
  persona?: {
    label: string;
    company: string;
    scenario: string;
    expected: string;
    tone: 'success' | 'action' | 'negative' | 'progress';
    suggested?: { productCode: string; amount: number; termMonths: number; purpose: string; revenueOverride?: number };
  };
}

function registry(p: Omit<CompanyRegistryData, 'status' | 'registeredAt'> & { monthsOld: number; status?: CompanyRegistryData['status'] }): CompanyRegistryData {
  const { monthsOld, status, ...rest } = p;
  return { ...rest, registeredAt: monthsAgo(monthsOld).toISOString(), status: status ?? 'active' };
}

export function buildCompanies(): PersonaCompany[] {
  return [
    {
      id: 'c-coffee',
      name: 'ИП Смирнова А. С.',
      legalForm: 'ИП',
      segment: 'micro',
      region: 'Москва',
      accountBalance: 386_400,
      turnover: genTurnover({ base: 980_000, growthPerMonth: 0.014, months: 12, seed: 11 }),
      bki: {
        score: 812,
        inquiries90d: 0,
        maxOverdueDays: 0,
        loans: [
          { creditor: 'АО «Альфа-Банк»', type: 'Оборотный кредит', amount: 800_000, outstanding: 431_000, monthlyPayment: 74_200, maxOverdueDays: 0, openedAt: monthsAgo(5).toISOString() },
        ],
      },
      transparent: { massAddress: false, taxArrears: 0, employees: 7, disqualifiedDirector: false },
      registry: registry({
        inn: '771345678963', ogrn: '321774600123456', name: 'ИП Смирнова А. С.', fullName: 'Индивидуальный предприниматель Смирнова Анна Сергеевна',
        legalForm: 'ИП', director: 'Смирнова Анна Сергеевна', okved: '56.10', okvedName: 'Деятельность ресторанов и кафе',
        address: 'г. Москва, ул. Покровка, д. 17', monthsOld: 64,
      }),
    },
    {
      id: 'c-vector',
      name: 'ООО «Вектор Логистик»',
      legalForm: 'ООО',
      segment: 'small',
      region: 'Москва',
      accountBalance: 2_140_000,
      turnover: genTurnover({ base: 4_500_000, growthPerMonth: 0, months: 12, seed: 23, noise: 0.08 }),
      bki: {
        score: 701,
        inquiries90d: 3,
        maxOverdueDays: 0,
        loans: [
          { creditor: 'ООО «Лизинг-Партнёр»', type: 'Лизинг грузовиков', amount: 24_000_000, outstanding: 15_600_000, monthlyPayment: 910_000, maxOverdueDays: 0, openedAt: monthsAgo(22).toISOString() },
          { creditor: 'ПАО «Банк Север»', type: 'Кредит на пополнение оборотных средств', amount: 9_000_000, outstanding: 5_100_000, monthlyPayment: 640_000, maxOverdueDays: 0, openedAt: monthsAgo(14).toISOString() },
        ],
      },
      transparent: { massAddress: false, taxArrears: 0, employees: 38, disqualifiedDirector: false },
      registry: registry({
        inn: '7705123452', ogrn: '1197746123450', name: 'ООО «Вектор Логистик»', fullName: 'Общество с ограниченной ответственностью «Вектор Логистик»',
        legalForm: 'ООО', director: 'Ковалёв Дмитрий Андреевич', okved: '49.41', okvedName: 'Деятельность автомобильного грузового транспорта',
        address: 'г. Москва, Варшавское ш., д. 125, стр. 1', monthsOld: 86,
      }),
    },
    {
      id: 'c-start',
      name: 'ООО «Старт Маркет»',
      legalForm: 'ООО',
      segment: 'micro',
      region: 'Московская область',
      accountBalance: 214_000,
      turnover: genTurnover({ base: 560_000, growthPerMonth: 0.17, months: 5, seed: 37 }),
      bki: { score: 0, inquiries90d: 1, maxOverdueDays: 0, loans: [] },
      transparent: { massAddress: false, taxArrears: 0, employees: 4, disqualifiedDirector: false },
      documentRevenue: 1_300_000,
      registry: registry({
        inn: '5007112231', ogrn: '1265000012345', name: 'ООО «Старт Маркет»', fullName: 'Общество с ограниченной ответственностью «Старт Маркет»',
        legalForm: 'ООО', director: 'Белова Мария Игоревна', okved: '47.91', okvedName: 'Торговля розничная через интернет',
        address: 'Московская обл., г. Дмитров, ул. Загорская, д. 5', monthsOld: 5,
      }),
    },
    {
      id: 'c-romashka',
      name: 'ООО «Ромашка»',
      legalForm: 'ООО',
      segment: 'micro',
      region: 'Московская область',
      accountBalance: 48_300,
      turnover: genTurnover({ base: 2_150_000, growthPerMonth: -0.028, months: 12, seed: 41 }),
      bki: {
        score: 402,
        inquiries90d: 6,
        maxOverdueDays: 95,
        loans: [
          { creditor: 'ПАО «Банк Север»', type: 'Кредит на оборудование', amount: 5_000_000, outstanding: 3_900_000, monthlyPayment: 298_000, maxOverdueDays: 95, openedAt: monthsAgo(19).toISOString() },
        ],
      },
      transparent: { massAddress: true, taxArrears: 184_000, employees: 12, disqualifiedDirector: false },
      registry: registry({
        inn: '5048129876', ogrn: '1175048001234', name: 'ООО «Ромашка»', fullName: 'Общество с ограниченной ответственностью «Ромашка»',
        legalForm: 'ООО', director: 'Петров Олег Викторович', okved: '10.71', okvedName: 'Производство хлеба и хлебобулочных изделий',
        address: 'Московская обл., г. Чехов, ул. Полиграфистов, д. 1', monthsOld: 101,
      }),
    },
    {
      id: 'c-factory',
      name: 'ООО «СтанкоПром»',
      legalForm: 'ООО',
      segment: 'small',
      region: 'Свердловская область',
      accountBalance: 11_870_000,
      turnover: genTurnover({ base: 8_900_000, growthPerMonth: 0.004, months: 12, seed: 53, noise: 0.07 }),
      bki: {
        score: 768,
        inquiries90d: 1,
        maxOverdueDays: 0,
        loans: [
          { creditor: 'АО «Банк Урал»', type: 'Инвестиционный кредит', amount: 40_000_000, outstanding: 21_300_000, monthlyPayment: 1_360_000, maxOverdueDays: 0, openedAt: monthsAgo(31).toISOString() },
        ],
      },
      transparent: { massAddress: false, taxArrears: 0, employees: 96, disqualifiedDirector: false },
      registry: registry({
        inn: '6623014563', ogrn: '1166623001234', name: 'ООО «СтанкоПром»', fullName: 'Общество с ограниченной ответственностью «СтанкоПром»',
        legalForm: 'ООО', director: 'Иванов Иван Петрович', okved: '25.62', okvedName: 'Обработка металлических изделий механическая',
        address: 'Свердловская обл., г. Нижний Тагил, ул. Индустриальная, д. 30', monthsOld: 122,
      }),
    },
    {
      id: 'c-factory-service',
      name: 'ООО «СтанкоПром Сервис»',
      legalForm: 'ООО',
      segment: 'micro',
      region: 'Свердловская область',
      accountBalance: 1_204_000,
      turnover: genTurnover({ base: 2_400_000, growthPerMonth: 0.012, months: 12, seed: 59 }),
      bki: { score: 745, inquiries90d: 0, maxOverdueDays: 0, loans: [] },
      transparent: { massAddress: false, taxArrears: 0, employees: 14, disqualifiedDirector: false },
      registry: registry({
        inn: '6623987650', ogrn: '1206600012345', name: 'ООО «СтанкоПром Сервис»', fullName: 'Общество с ограниченной ответственностью «СтанкоПром Сервис»',
        legalForm: 'ООО', director: 'Иванов Иван Петрович', okved: '33.12', okvedName: 'Ремонт машин и оборудования',
        address: 'Свердловская обл., г. Нижний Тагил, ул. Индустриальная, д. 30, оф. 4', monthsOld: 70,
      }),
    },
    // Компании без пользователей — их заявки уже лежат в очереди аналитика
    {
      id: 'c-grad',
      name: 'ООО «ГрадСтрой»',
      legalForm: 'ООО',
      segment: 'small',
      region: 'Санкт-Петербург',
      accountBalance: 6_420_000,
      turnover: genTurnover({ base: 7_200_000, growthPerMonth: 0.01, months: 12, seed: 61, noise: 0.15 }),
      bki: {
        score: 724, inquiries90d: 2, maxOverdueDays: 12,
        loans: [{ creditor: 'ПАО «Невский банк»', type: 'Кредитная линия', amount: 15_000_000, outstanding: 9_800_000, monthlyPayment: 820_000, maxOverdueDays: 12, openedAt: monthsAgo(26).toISOString() }],
      },
      transparent: { massAddress: false, taxArrears: 0, employees: 54, disqualifiedDirector: false },
      registry: registry({
        inn: '7812345675', ogrn: '1157847012345', name: 'ООО «ГрадСтрой»', fullName: 'Общество с ограниченной ответственностью «ГрадСтрой»',
        legalForm: 'ООО', director: 'Морозов Сергей Николаевич', okved: '41.20', okvedName: 'Строительство жилых и нежилых зданий',
        address: 'г. Санкт-Петербург, Лиговский пр., д. 50', monthsOld: 130,
      }),
    },
    {
      id: 'c-kuznetsov',
      name: 'ИП Кузнецов Р. А.',
      legalForm: 'ИП',
      segment: 'micro',
      region: 'Московская область',
      accountBalance: 92_000,
      turnover: genTurnover({ base: 1_350_000, growthPerMonth: -0.01, months: 12, seed: 67, noise: 0.12 }),
      bki: {
        score: 611, inquiries90d: 4, maxOverdueDays: 24,
        loans: [{ creditor: 'АО «Быстрые деньги МФК»', type: 'Микрозайм', amount: 900_000, outstanding: 610_000, monthlyPayment: 168_000, maxOverdueDays: 24, openedAt: monthsAgo(9).toISOString() }],
      },
      transparent: { massAddress: false, taxArrears: 0, employees: 5, disqualifiedDirector: false },
      registry: registry({
        inn: '502412345682', ogrn: '318502400012345', name: 'ИП Кузнецов Р. А.', fullName: 'Индивидуальный предприниматель Кузнецов Роман Алексеевич',
        legalForm: 'ИП', director: 'Кузнецов Роман Алексеевич', okved: '45.20', okvedName: 'Техническое обслуживание и ремонт автотранспортных средств',
        address: 'Московская обл., г. Красногорск, ул. Ленина, д. 3', monthsOld: 44,
      }),
    },
  ];
}

export const USERS: PersonaUser[] = [
  {
    id: 'u-coffee', email: 'coffee@demo.ru', password: 'demo', fullName: 'Анна Смирнова', role: 'client',
    memberships: [{ companyId: 'c-coffee', position: 'Индивидуальный предприниматель' }],
    persona: {
      label: 'Кофейня', company: 'ИП Смирнова, кофейня «Зерно», 5 лет', tone: 'success',
      scenario: 'Оборотный кредит 1,5 млн ₽ на 12 мес. на закупку зерна к сезону',
      expected: 'Автоматическое одобрение → подписание → деньги на счёте',
      suggested: { productCode: 'working_capital', amount: 1_500_000, termMonths: 12, purpose: 'stock' },
    },
  },
  {
    id: 'u-vector', email: 'vector@demo.ru', password: 'demo', fullName: 'Дмитрий Ковалёв', role: 'client',
    memberships: [{ companyId: 'c-vector', position: 'Генеральный директор' }],
    persona: {
      label: 'Логистика', company: 'ООО «Вектор Логистик», высокая долговая нагрузка', tone: 'action',
      scenario: 'Оборотный кредит 8 млн ₽ на 12 мес.',
      expected: 'Контрпредложение: меньше сумма или дольше срок — выбираете сами',
      suggested: { productCode: 'working_capital', amount: 8_000_000, termMonths: 12, purpose: 'stock' },
    },
  },
  {
    id: 'u-start', email: 'start@demo.ru', password: 'demo', fullName: 'Мария Белова', role: 'client',
    memberships: [{ companyId: 'c-start', position: 'Финансовый директор' }],
    persona: {
      label: 'Молодой бизнес', company: 'ООО «Старт Маркет», 5 месяцев', tone: 'progress',
      scenario: 'Кредитная линия 3 млн ₽ на 12 мес. под контракты маркетплейсов',
      expected: 'Запрос документов → загрузка → ручная проверка аналитиком',
      suggested: { productCode: 'credit_line', amount: 3_000_000, termMonths: 12, purpose: 'contracts' },
    },
  },
  {
    id: 'u-romashka', email: 'romashka@demo.ru', password: 'demo', fullName: 'Олег Петров', role: 'client',
    memberships: [{ companyId: 'c-romashka', position: 'Генеральный директор' }],
    persona: {
      label: 'Пекарня', company: 'ООО «Ромашка», просрочка 90+ дней', tone: 'negative',
      scenario: 'Оборотный кредит 2 млн ₽ на 12 мес.',
      expected: 'Отказ с понятным объяснением и советами',
      suggested: { productCode: 'working_capital', amount: 2_000_000, termMonths: 12, purpose: 'stock' },
    },
  },
  {
    id: 'u-factory', email: 'factory@demo.ru', password: 'demo', fullName: 'Иван Иванов', role: 'client',
    memberships: [
      { companyId: 'c-factory', position: 'Собственник' },
      { companyId: 'c-factory-service', position: 'Собственник' },
    ],
    persona: {
      label: 'Производство', company: 'ООО «СтанкоПром» + ещё одна компания', tone: 'progress',
      scenario: 'Инвестиционный кредит 25 млн ₽ на 60 мес. на станок с ЧПУ. Выручку укажите 12 млн (с учётом других банков)',
      expected: 'Ручная проверка: аналитик видит расхождение выручки и принимает решение',
      suggested: { productCode: 'investment', amount: 25_000_000, termMonths: 60, purpose: 'equipment', revenueOverride: 12_000_000 },
    },
  },
  {
    id: 'u-analyst', email: 'analyst@demo.ru', password: 'demo', fullName: 'Елена Соколова', role: 'analyst', title: 'Кредитный аналитик, МСБ',
    memberships: [],
    persona: {
      label: 'Аналитик банка', company: 'Кабинет кредитного специалиста', tone: 'progress',
      scenario: 'Очередь ручной проверки: данные источников, скоринг, расхождения',
      expected: 'Решение аналитика сразу видно клиенту',
    },
  },
];
