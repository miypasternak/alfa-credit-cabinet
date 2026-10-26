import { describe, expect, it } from 'vitest';
import { forecastCash } from './cashflow';

const series = (inflows: number[], share = 0.85) =>
  inflows.map((v, i) => ({ month: `2026-${String(i + 1).padStart(2, '0')}-01T00:00:00`, inflow: v, outflow: Math.round(v * share) }));

// Те же примеры, что в backend/tests/test_cashflow.py: мок в браузере считает так же, как сервер
describe('прогноз денег на счёте', () => {
  it('запаса хватает', () => {
    const f = forecastCash(series(Array(6).fill(1_000_000)), 2_000_000);
    expect(f.status).toBe('ok');
    expect(f.reserve).toBe(425_000);
    expect(f.months[0].month).toBe('2026-07-01');
    expect(f.months.map((m) => m.balanceLow)).toEqual([2_100_000, 2_200_000, 2_300_000]);
  });
  it('тонкий запас — овердрафт с округлением до 50 тыс.', () => {
    const f = forecastCash(series(Array(6).fill(1_000_000)), 300_000);
    expect([f.status, f.worstBalance, f.need, f.recommendedOverdraft]).toEqual(['thin', 300_000, 125_000, 150_000]);
  });
  it('разрыв по худшему месяцу истории', () => {
    const f = forecastCash(series([1e6, 1e6, 1e6, 6e5, 1e6, 1e6], 0.95), 100_000);
    expect(f.shortfallPct).toBe(40);
    expect(f.status).toBe('gap');
    expect(f.recommendedOverdraft).toBeGreaterThanOrEqual(f.need);
  });
  it('минимум продукта и короткая история', () => {
    expect(forecastCash(series(Array(4).fill(100_000)), 0).recommendedOverdraft).toBe(100_000);
    expect(forecastCash(series([1e6, 1e6]), 0).status).toBe('unknown');
  });
});
