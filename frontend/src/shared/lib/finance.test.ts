import { describe, expect, it } from 'vitest';
import { buildSchedule, calculateFinancials, clamp, fitToProduct, maxAmountForPayment, MIN_TERM_MONTHS } from './finance';

const product = { minAmount: 500_000, maxAmount: 50_000_000, maxTermMonths: 36 };

describe('calculateFinancials', () => {
  it('считает аннуитетный платёж', () => {
    const { monthly, total, overpayment } = calculateFinancials(1_000_000, 12, 12);
    expect(monthly).toBe(88_849);
    expect(total).toBe(monthly * 12);
    expect(overpayment).toBe(total - 1_000_000);
  });
  it('нулевая ставка — равные доли', () => {
    expect(calculateFinancials(1_200_000, 12, 0).monthly).toBe(100_000);
  });
  it('некорректные входные — нули', () => {
    expect(calculateFinancials(0, 12, 12)).toEqual({ monthly: 0, total: 0, overpayment: 0 });
    expect(calculateFinancials(1_000_000, 0, 12)).toEqual({ monthly: 0, total: 0, overpayment: 0 });
  });
});

describe('maxAmountForPayment', () => {
  it('обратна аннуитету', () => {
    const amount = maxAmountForPayment(88_849, 12, 12);
    expect(Math.abs(amount - 1_000_000)).toBeLessThan(20);
  });
});

describe('buildSchedule', () => {
  it('гасит долг полностью', () => {
    const rows = buildSchedule(1_000_000, 12, 14, new Date('2026-01-15'));
    expect(rows).toHaveLength(12);
    expect(rows.at(-1)!.balance).toBe(0);
    expect(rows.reduce((s, r) => s + r.principal, 0)).toBe(1_000_000);
  });
});

describe('clamp / fitToProduct', () => {
  it('clamp', () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-5, 0, 10)).toBe(0);
    expect(clamp(50, 0, 10)).toBe(10);
  });
  it('приводит к лимитам программы', () => {
    expect(fitToProduct(product, 100, 1)).toEqual({ amount: 500_000, term: MIN_TERM_MONTHS });
    expect(fitToProduct(product, 99_000_000, 120)).toEqual({ amount: 50_000_000, term: 36 });
  });
});
