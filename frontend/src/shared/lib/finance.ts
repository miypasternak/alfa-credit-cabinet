/** Финансовые расчёты. Используются и в интерфейсе, и в мок-бэкенде (одна формула везде). */

/** Минимальный срок кредитования во всех программах, мес. */
export const MIN_TERM_MONTHS = 3;

export const clamp = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), max);

export interface Financials {
  monthly: number;
  total: number;
  overpayment: number;
}

/** Аннуитетный расчёт: ежемесячный платёж, общая сумма выплат и переплата. */
export function calculateFinancials(amount: number, termMonths: number, rateYearly: number): Financials {
  if (amount <= 0 || termMonths <= 0) {
    return { monthly: 0, total: 0, overpayment: 0 };
  }
  const monthlyRate = rateYearly / 12 / 100;
  const monthly =
    monthlyRate === 0
      ? Math.round(amount / termMonths)
      : Math.round((amount * monthlyRate) / (1 - Math.pow(1 + monthlyRate, -termMonths)));
  const total = monthly * termMonths;
  return { monthly, total, overpayment: Math.max(0, total - amount) };
}

/** Максимальная сумма кредита, при которой аннуитетный платёж не превышает `payment`. */
export function maxAmountForPayment(payment: number, termMonths: number, rateYearly: number): number {
  if (payment <= 0 || termMonths <= 0) return 0;
  const r = rateYearly / 12 / 100;
  if (r === 0) return payment * termMonths;
  return payment * (1 - Math.pow(1 + r, -termMonths)) / r;
}

export interface Limits {
  minAmount: number;
  maxAmount: number;
  maxTermMonths: number;
}

/** Приводит сумму и срок к допустимым границам выбранной программы. */
export function fitToProduct(product: Limits, amount: number, termMonths: number): { amount: number; term: number } {
  return {
    amount: clamp(Math.round(amount), product.minAmount, product.maxAmount),
    term: clamp(Math.round(termMonths), MIN_TERM_MONTHS, product.maxTermMonths),
  };
}

export interface ScheduleRow {
  n: number;
  date: string; // ISO
  payment: number;
  principal: number;
  interest: number;
  balance: number;
}

/** График аннуитетных платежей. Первый платёж — через месяц от даты выдачи. */
export function buildSchedule(amount: number, termMonths: number, rateYearly: number, issuedAt: Date): ScheduleRow[] {
  const { monthly } = calculateFinancials(amount, termMonths, rateYearly);
  const r = rateYearly / 12 / 100;
  const rows: ScheduleRow[] = [];
  let balance = amount;
  for (let n = 1; n <= termMonths; n++) {
    const interest = Math.round(balance * r);
    let principal = monthly - interest;
    if (n === termMonths) principal = balance;
    balance = Math.max(0, balance - principal);
    const d = new Date(issuedAt);
    d.setMonth(d.getMonth() + n);
    rows.push({ n, date: d.toISOString(), payment: principal + interest, principal, interest, balance });
  }
  return rows;
}

/** Округление суммы вниз до шага (по умолчанию 100 000 ₽). */
export const floorTo = (value: number, step = 100_000) => Math.floor(value / step) * step;
