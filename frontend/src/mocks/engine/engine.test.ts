import { describe, expect, it } from 'vitest';
import { buildCompanies } from '../data/personas';
import { findProduct } from '../data/products';
import { decide } from './decision';
import { score, type ScoringInput } from './scoring';
import { C } from '../data/ids';

const now = new Date();
const companies = Object.fromEntries(buildCompanies().map((c) => [c.id, c]));

function run(id: string, productCode: string, amount: number, term: number, opts: { declared?: number; docs?: boolean } = {}) {
  const c = companies[id];
  const ageMonths = Math.floor((now.getTime() - new Date(c.registry.registeredAt).getTime()) / (30.44 * 864e5));
  const payments = c.bki.loans.reduce((s, l) => s + l.monthlyPayment, 0);
  const input: ScoringInput = {
    ageMonths, liquidating: false, maxOverdueDays: c.bki.maxOverdueDays, hasCreditHistory: c.bki.loans.length > 0,
    hasMicroloans: c.bki.loans.some((l) => l.type === 'Микрозайм'), inquiries90d: c.bki.inquiries90d, bkiMonthlyPayments: payments,
    massAddress: c.transparent.massAddress, taxArrears: c.transparent.taxArrears, disqualifiedDirector: false,
    turnover: c.turnover, declaredRevenue: opts.declared ?? 0, documentRevenue: opts.docs ? c.documentRevenue : undefined, amount,
  };
  const s = score(input);
  return { s, d: decide({ scoring: s, product: findProduct(productCode), amount, termMonths: term, ageMonths, bkiMonthlyPayments: payments, now }) };
}

describe('демо-персоны дают ожидаемый исход', () => {
  it('кофейня — одобрение', () => {
    const { s, d } = run(C.coffee, 'working_capital', 1_500_000, 12);
    expect(s.grade).toBe('A');
    expect(d.status).toBe('APPROVED');
    expect(d.offer?.amount).toBe(1_500_000);
  });
  it('логистика — контрпредложение с выбором срока', () => {
    const { d } = run(C.vector, 'working_capital', 8_000_000, 12);
    expect(d.status).toBe('COUNTER_OFFER');
    expect(d.offer!.amount).toBeLessThan(8_000_000);
    expect(d.offer!.maxTermMonths).toBeGreaterThan(d.offer!.minTermMonths);
  });
  it('молодой бизнес после документов — ручная проверка', () => {
    const { d } = run(C.start, 'credit_line', 3_000_000, 12, { docs: true });
    expect(d.status).toBe('MANUAL_REVIEW');
  });
  it('пекарня с просрочкой 90+ — отказ со стоп-фактором и советами', () => {
    const { s, d } = run(C.romashka, 'working_capital', 2_000_000, 12);
    expect(s.stopFactors.length).toBeGreaterThan(0);
    expect(d.status).toBe('REJECTED');
    expect(d.decision.advice.length).toBeGreaterThan(0);
  });
  it('завод, 25 млн — ручная проверка и штраф за расхождение выручки', () => {
    const { s, d } = run(C.factory, 'investment', 25_000_000, 60, { declared: 12_000_000 });
    expect(d.status).toBe('MANUAL_REVIEW');
    expect(s.factors.some((f) => f.code === 'revenue_mismatch')).toBe(true);
  });
  it('скоринг и решение разделены: тот же скор — разные условия для разных продуктов', () => {
    const a = run(C.coffee, 'working_capital', 1_500_000, 12);
    const b = run(C.coffee, 'overdraft', 1_500_000, 12);
    expect(a.s.score).toBe(b.s.score);
    expect(a.d.rate).not.toBe(b.d.rate);
  });
});
