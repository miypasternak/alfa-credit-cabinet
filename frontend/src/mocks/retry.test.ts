import { describe, expect, it } from 'vitest';
import { LONG_OUTAGE_AFTER, retryDelayMs } from './pipeline';

describe('повторы при недоступности источника (как на бэкенде)', () => {
  it('пауза растёт вдвое до потолка 30 с', () => {
    expect([1, 2, 3, 4, 5, 6, 7].map((n) => retryDelayMs(n, 1))).toEqual([3000, 6000, 12000, 24000, 30000, 30000, 30000]);
  });
  it('ускорение демо делит паузу, разброс — поверх', () => {
    expect(retryDelayMs(3, 10)).toBe(1200);
    expect(retryDelayMs(6, 1, 1.2)).toBe(36000);
  });
  it('счётчик убирается после 10-й попытки', () => {
    expect(LONG_OUTAGE_AFTER).toBe(10);
  });
});
