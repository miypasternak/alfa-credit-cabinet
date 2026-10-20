import type { CreditProduct } from '../data/mockData';

/** Минимальный срок кредитования во всех программах, мес. */
export const MIN_TERM_MONTHS = 3;

export const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), max);

export interface Financials {
  monthly: number;
  total: number;
  overpayment: number;
}

/** Аннуитетный расчёт: ежемесячный платёж, общая сумма выплат и переплата. */
export function calculateFinancials(
  amount: number,
  termMonths: number,
  rateYearly: number,
): Financials {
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

/** Приводит сумму и срок к допустимым границам выбранной программы. */
export function fitToProduct(
  product: CreditProduct,
  amount: number,
  termMonths: number,
): { amount: number; term: number } {
  return {
    amount: clamp(Math.round(amount), product.minAmount, product.maxAmount),
    term: clamp(Math.round(termMonths), MIN_TERM_MONTHS, product.maxTermMonths),
  };
}
