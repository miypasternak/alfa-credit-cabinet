import type { CashForecast, TurnoverPoint } from '@/api/types';

/**
 * Прогноз денег на счёте на 3 месяца — та же модель, что на бэкенде (backend/app/domain/cashflow.py);
 * используется мок-бэкендом в браузере. Описание модели — docs/scoring.md, «Прогноз кассового разрыва».
 */
const MIN_SHORTFALL = 0.05;
const RESERVE_SHARE = 0.5;
const ROUND_TO = 50_000;
const k1000 = (n: number) => Math.round(n / 1000) * 1000;
const fmt = (n: number) => `${Math.round(n).toLocaleString('ru-RU').replace(/ /g, ' ')} ₽`;

function nextMonth(iso: string, k: number) {
  const [y, m] = iso.slice(0, 7).split('-').map(Number);
  const t = y * 12 + (m - 1) + k;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}-01`;
}

export function forecastCash(turnover: TurnoverPoint[], balance: number, overdraftMin = 100_000, overdraftMax = 10_000_000, horizon = 3): CashForecast {
  if (turnover.length < 3) {
    return { status: 'unknown', balance, reserve: 0, months: [], shortfallPct: 0, worstMonth: null, worstBalance: null, need: 0, recommendedOverdraft: 0, explanation: ['Для прогноза нужны обороты по счёту хотя бы за 3 месяца.'] };
  }
  const last = turnover.slice(-3);
  const expIn = last.reduce((s, t) => s + t.inflow, 0) / 3;
  const expOut = last.reduce((s, t) => s + t.outflow, 0) / 3;
  const inflows = turnover.map((t) => t.inflow);
  const shortfalls: number[] = [];
  for (let i = 3; i < inflows.length; i++) {
    const prev = (inflows[i - 1] + inflows[i - 2] + inflows[i - 3]) / 3;
    if (prev) shortfalls.push(1 - inflows[i] / prev);
  }
  const shortfall = Math.max(MIN_SHORTFALL, ...shortfalls);
  const lowIn = expIn * (1 - shortfall);
  const reserve = k1000(expOut * RESERVE_SHARE);
  const start = `${turnover[turnover.length - 1].month.slice(0, 7)}-01`;
  let bExp = balance;
  let bLow = balance;
  const months = Array.from({ length: horizon }, (_, i) => {
    bExp += expIn - expOut;
    bLow += lowIn - expOut;
    return { month: nextMonth(start, i + 1), inflow: k1000(lowIn), outflow: k1000(expOut), balanceExpected: k1000(bExp), balanceLow: k1000(bLow) };
  });
  const points: [string, number][] = [[start, balance], ...months.map((m): [string, number] => [m.month, m.balanceLow])];
  const [worstMonth, worst] = points.reduce((a, b) => (b[1] < a[1] ? b : a));
  const need = Math.max(0, Math.ceil((reserve - worst) / 1000) * 1000);
  const status = worst < 0 ? 'gap' : need > 0 ? 'thin' : 'ok';
  const recommendedOverdraft = need ? Math.min(overdraftMax, Math.max(overdraftMin, Math.ceil(need / ROUND_TO) * ROUND_TO)) : 0;
  const explanation = [
    `Средние поступления за 3 месяца — ${fmt(expIn)}, списания — ${fmt(expOut)} в месяц.`,
    `Осторожный сценарий: поступления на ${(shortfall * 100).toFixed(0)}% ниже среднего — как в худший месяц истории.`,
    `Резерв — две недели расходов: ${fmt(reserve)}.`,
    status === 'ok'
      ? `Даже в осторожном сценарии на счёте не меньше ${fmt(worst)} — запаса хватает.`
      : status === 'thin'
        ? `Остаток может опуститься до ${fmt(worst)} — меньше резерва на ${fmt(need)}. Задержка оплаты от клиентов ударит по зарплате и платежам поставщикам.`
        : `В осторожном сценарии денег не хватит: остаток уйдёт в ${fmt(worst)}.`,
  ];
  return { status, balance, reserve, months, shortfallPct: Math.round(shortfall * 1000) / 10, worstMonth, worstBalance: k1000(worst), need, recommendedOverdraft, explanation };
}
