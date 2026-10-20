import { describe, expect, it } from 'vitest';
import { creditProducts } from '../data/mockData';
import { calculateFinancials, clamp, fitToProduct } from './finance';

describe('calculateFinancials', () => {
  it('считает аннуитетный платёж', () => {
    const { monthly, total, overpayment } = calculateFinancials(1_000_000, 12, 12);
    expect(monthly).toBe(88_849);
    expect(total).toBe(monthly * 12);
    expect(overpayment).toBe(total - 1_000_000);
  });

  it('работает с нулевой ставкой', () => {
    expect(calculateFinancials(1_200_000, 12, 0)).toEqual({
      monthly: 100_000,
      total: 1_200_000,
      overpayment: 0,
    });
  });

  it('не возвращает NaN при нулевых суммах и сроках', () => {
    expect(calculateFinancials(0, 12, 13)).toEqual({ monthly: 0, total: 0, overpayment: 0 });
    expect(calculateFinancials(1_000_000, 0, 13)).toEqual({ monthly: 0, total: 0, overpayment: 0 });
  });
});

describe('clamp', () => {
  it('ограничивает значение границами', () => {
    expect(clamp(5, 1, 10)).toBe(5);
    expect(clamp(-1, 1, 10)).toBe(1);
    expect(clamp(99, 1, 10)).toBe(10);
  });
});

describe('fitToProduct', () => {
  const overdraft = creditProducts.find((p) => p.id === 'overdraft')!;

  it('урезает срок кредитной линии до максимума овердрафта', () => {
    expect(fitToProduct(overdraft, 3_500_000, 36).term).toBe(overdraft.maxTermMonths);
  });

  it('поднимает слишком маленькую и урезает слишком большую сумму', () => {
    expect(fitToProduct(overdraft, 100, 12).amount).toBe(overdraft.minAmount);
    expect(fitToProduct(overdraft, 999_000_000, 12).amount).toBe(overdraft.maxAmount);
  });
});
