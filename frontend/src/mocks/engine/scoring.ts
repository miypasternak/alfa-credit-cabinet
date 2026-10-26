/**
 * Скоринговая карта (балльная модель) — версия scorecard-v1.
 * Чистая функция: на вход — данные из источников и заявки, на выход — баллы и факторы.
 * Скоринг НЕ принимает решение — это делает кредитная политика (decision.ts).
 * Та же логика на бэкенде — backend/app/domain/scoring.py (паритет проверен тестами), описание — docs/scoring.md.
 */
import type { Grade, ScoringFactor, TurnoverPoint } from '@/api/types';

export const MODEL_VERSION = 'scorecard-v1.2';
export const BASE_SCORE = 600;

export interface ScoringInput {
  ageMonths: number;
  liquidating: boolean;
  maxOverdueDays: number;
  hasCreditHistory: boolean;
  hasMicroloans: boolean;
  inquiries90d: number;
  bkiMonthlyPayments: number;
  massAddress: boolean;
  taxArrears: number;
  disqualifiedDirector: boolean;
  turnover: TurnoverPoint[];
  declaredRevenue: number;
  documentRevenue?: number;
  amount: number;
}

export interface ScoringOutput {
  score: number;
  grade: Grade;
  factors: ScoringFactor[];
  stopFactors: string[];
  /** Выручка, на которую опирается оценка (документы > обороты в банке > анкета) */
  revenue: number;
  revenueSource: 'Документы' | 'Обороты' | 'Анкета';
  dti: number;
  trendPct: number;
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const fmtM = (n: number) => `${(n / 1_000_000).toLocaleString('ru-RU', { maximumFractionDigits: 2 })}\u00a0млн\u00a0₽`;

export function avgInflow(turnover: TurnoverPoint[], months = 6) {
  return avg(turnover.slice(-months).map((t) => t.inflow));
}

/** Динамика: средние поступления за последние 3 мес. к предыдущим 3 мес., % */
export function trendPct(turnover: TurnoverPoint[]) {
  const last = turnover.slice(-3).map((t) => t.inflow);
  const prev = turnover.slice(-6, -3).map((t) => t.inflow);
  if (!last.length || !prev.length) return 0;
  return ((avg(last) - avg(prev)) / avg(prev)) * 100;
}

export const gradeOf = (score: number): Grade => (score >= 720 ? 'A' : score >= 640 ? 'B' : score >= 560 ? 'C' : 'D');

export function score(input: ScoringInput): ScoringOutput {
  const factors: ScoringFactor[] = [];
  const stopFactors: string[] = [];
  const add = (f: ScoringFactor) => factors.push(f);

  // 1. Возраст бизнеса
  const age = input.ageMonths;
  const ageLabel = age >= 12 ? `${Math.floor(age / 12)} г. ${age % 12} мес.` : `${age} мес.`;
  add({ code: 'business_age', label: 'Возраст бизнеса', value: ageLabel, source: 'ЕГРЮЛ', points: age < 6 ? -80 : age < 12 ? -30 : age < 36 ? 30 : 60 });
  if (age < 3) stopFactors.push('Бизнес зарегистрирован менее 3 месяцев назад');
  if (input.liquidating) stopFactors.push('Компания в процессе ликвидации');

  // 2. Платёжная дисциплина
  const od = input.maxOverdueDays;
  if (!input.hasCreditHistory) {
    add({ code: 'overdue', label: 'Кредитная история', value: 'нет кредитов', source: 'БКИ', points: 0 });
  } else {
    add({ code: 'overdue', label: 'Максимальная просрочка', value: od ? `${od} дн.` : 'нет', source: 'БКИ', points: od >= 90 ? -200 : od >= 30 ? -120 : od > 0 ? -40 : 50 });
  }
  if (od >= 90) stopFactors.push(`Просроченная задолженность ${od} дней`);
  if (input.hasMicroloans) add({ code: 'microloans', label: 'Микрозаймы', value: 'есть', source: 'БКИ', points: -40 });
  if (input.inquiries90d >= 4) add({ code: 'inquiries', label: 'Запросы в БКИ за 90 дней', value: String(input.inquiries90d), source: 'БКИ', points: -20 });

  // 3. Выручка: документы > обороты в банке > анкета
  const bankRevenue = avgInflow(input.turnover);
  const revenue = input.documentRevenue ?? (bankRevenue || input.declaredRevenue);
  const revenueSource = input.documentRevenue ? 'Документы' : bankRevenue ? 'Обороты' : 'Анкета';

  // 4. Долговая нагрузка
  const dti = revenue > 0 ? input.bkiMonthlyPayments / revenue : 1;
  add({ code: 'dti', label: 'Долговая нагрузка (платежи / выручка)', value: `${Math.round(dti * 100)}%`, source: 'БКИ', points: dti > 0.5 ? -120 : dti > 0.3 ? -50 : dti > 0.2 ? 0 : 40 });

  // 5. Динамика оборотов
  const tr = trendPct(input.turnover);
  add({ code: 'trend', label: 'Динамика оборотов (3 мес. к 3 мес.)', value: `${tr > 0 ? '+' : ''}${tr.toFixed(1)}%`, source: 'Обороты', points: tr < -5 ? -60 : tr > 5 ? 40 : 0 });

  // 6. Риск-признаки
  if (input.massAddress) add({ code: 'mass_address', label: 'Адрес массовой регистрации', value: 'да', source: 'Прозрачный бизнес', points: -40 });
  if (input.taxArrears > 0) add({ code: 'tax_arrears', label: 'Задолженность по налогам', value: `${input.taxArrears.toLocaleString('ru-RU')} ₽`, source: 'Прозрачный бизнес', points: -60 });
  if (input.disqualifiedDirector) stopFactors.push('Руководитель дисквалифицирован');

  // 7. Сумма относительно годовой выручки
  const ratio = revenue > 0 ? input.amount / (revenue * 12) : 9;
  add({ code: 'amount_ratio', label: 'Сумма / годовая выручка', value: ratio.toFixed(2), source: 'Анкета', points: ratio > 0.5 ? -70 : ratio > 0.2 ? 0 : 20 });

  // 8. Расхождение заявленной выручки с оборотами
  if (bankRevenue > 0 && input.declaredRevenue > 0) {
    const delta = (input.declaredRevenue - bankRevenue) / bankRevenue;
    if (Math.abs(delta) > 0.15) {
      add({ code: 'revenue_mismatch', label: 'Заявленная выручка vs обороты', value: `${fmtM(input.declaredRevenue)} vs ${fmtM(bankRevenue)}`, source: 'Анкета', points: -30 });
    }
  }

  const total = BASE_SCORE + factors.reduce((s, f) => s + f.points, 0);
  return { score: total, grade: gradeOf(total), factors, stopFactors, revenue, revenueSource, dti, trendPct: tr };
}
