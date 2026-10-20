/**
 * Кредитная политика: превращает оценку риска в решение и условия.
 * Одинаковый скор может давать разные условия для разных продуктов —
 * лимиты, порог автоматического решения и ставка зависят от продукта.
 */
import type { Decision, Grade, Offer, Product, Reason } from '@/api/types';
import { calculateFinancials, floorTo, maxAmountForPayment } from '@/shared/lib/finance';
import type { ScoringOutput } from './scoring';

export const POLICY = {
  /** Доля выручки, которую бизнес может безопасно направлять на все кредитные платежи */
  maxDebtShare: 0.4,
  /** Максимальный срок контрпредложения для продуктов без залога */
  counterMaxTerm: 24,
  ratePremium: { A: 0, B: 1.5, C: 3, D: 5 } as Record<Grade, number>,
  minAgeForAuto: 12,
  offerValidDays: 14,
};

export interface DecisionInput {
  scoring: ScoringOutput;
  product: Product;
  amount: number;
  termMonths: number;
  ageMonths: number;
  bkiMonthlyPayments: number;
  now: Date;
}

export interface DecisionOutput {
  status: 'APPROVED' | 'COUNTER_OFFER' | 'MANUAL_REVIEW' | 'REJECTED';
  decision: Decision;
  offer: Offer | null;
  maxMonthlyPayment: number;
  limit: number;
  rate: number;
}

const m = (n: number) => `${Math.round(n).toLocaleString('ru-RU')} ₽`;

export const rateFor = (product: Product, grade: Grade) => +(product.rateFrom + POLICY.ratePremium[grade]).toFixed(1);

export function limitAt(product: Product, maxPay: number, term: number, rate: number) {
  return Math.min(product.maxAmount, floorTo(maxAmountForPayment(maxPay, term, rate)));
}

export function makeOffer(p: {
  product: Product; kind: 'approved' | 'counter'; requestedAmount: number; requestedTerm: number;
  amount: number; term: number; minTerm: number; maxTerm: number; maxPay: number; maxAmount: number; rate: number; now: Date;
}): Offer {
  const expires = new Date(p.now);
  expires.setDate(expires.getDate() + POLICY.offerValidDays);
  return {
    productCode: p.product.code,
    productTitle: p.product.title,
    kind: p.kind,
    requestedAmount: p.requestedAmount,
    requestedTermMonths: p.requestedTerm,
    amount: p.amount,
    termMonths: p.term,
    minTermMonths: p.minTerm,
    maxTermMonths: p.maxTerm,
    maxMonthlyPayment: Math.round(p.maxPay),
    maxAmount: p.maxAmount,
    rate: p.rate,
    monthlyPayment: calculateFinancials(p.amount, p.term, p.rate).monthly,
    expiresAt: expires.toISOString(),
  };
}

/** Сумма контрпредложения при выбранном клиентом сроке */
export function counterAmountAt(offer: Offer, product: Product, term: number) {
  return Math.min(offer.requestedAmount, offer.maxAmount, limitAt(product, offer.maxMonthlyPayment, term, offer.rate));
}

/** Причины решения простым языком — для клиента */
export function clientReasons(s: ScoringOutput): Reason[] {
  const r: Reason[] = [];
  for (const f of s.factors) {
    switch (f.code) {
      case 'business_age':
        if (f.points > 0) r.push({ kind: 'positive', text: `Бизнес работает ${f.value} — это стабильная история` });
        else r.push({ kind: 'negative', text: `Бизнесу ${f.value} — по молодым компаниям мы смотрим больше данных` });
        break;
      case 'overdue':
        if (f.points > 0) r.push({ kind: 'positive', text: 'Кредиты оплачиваются без просрочек' });
        else if (f.points < 0) r.push({ kind: 'negative', text: `В кредитной истории есть просрочка ${f.value}` });
        else r.push({ kind: 'neutral', text: 'Кредитной истории пока нет — опираемся на обороты и документы' });
        break;
      case 'dti':
        if (f.points > 0) r.push({ kind: 'positive', text: `Невысокая долговая нагрузка: платежи по кредитам — ${f.value} выручки` });
        else if (f.points < 0) r.push({ kind: 'negative', text: `Платежи по текущим кредитам уже составляют ${f.value} выручки` });
        break;
      case 'trend':
        if (f.points > 0) r.push({ kind: 'positive', text: `Обороты по счёту растут (${f.value} за квартал)` });
        else if (f.points < 0) r.push({ kind: 'negative', text: `Обороты по счёту снизились (${f.value} за квартал)` });
        else r.push({ kind: 'neutral', text: 'Обороты по счёту стабильны' });
        break;
      case 'tax_arrears':
        r.push({ kind: 'negative', text: 'Есть задолженность по налогам' });
        break;
      case 'mass_address':
        r.push({ kind: 'negative', text: 'Компания зарегистрирована по адресу массовой регистрации' });
        break;
      case 'amount_ratio':
        if (f.points < 0) r.push({ kind: 'negative', text: 'Запрошенная сумма велика относительно годовой выручки' });
        break;
      case 'microloans':
        r.push({ kind: 'negative', text: 'Есть действующие микрозаймы' });
        break;
    }
  }
  // сначала негативные — они объясняют решение
  return r.sort((a, b) => (a.kind === 'negative' ? -1 : 0) - (b.kind === 'negative' ? -1 : 0));
}

export function decide(input: DecisionInput): DecisionOutput {
  const { scoring: s, product, amount, termMonths: term, now } = input;
  const rate = rateFor(product, s.grade);
  const maxPay = Math.max(0, POLICY.maxDebtShare * s.revenue - input.bkiMonthlyPayments);
  const limit = limitAt(product, maxPay, term, rate);
  const reasons = clientReasons(s);
  const base = { decidedBy: 'auto' as const, decidedAt: now.toISOString(), reasons };

  // 1. Стоп-факторы
  if (s.stopFactors.length || s.grade === 'D') {
    const overdue = s.stopFactors.find((x) => x.startsWith('Просроч'));
    const advice = overdue
      ? [
          'Погасите просроченную задолженность — данные в бюро кредитных историй обновляются в течение 5 рабочих дней.',
          'Через 3 месяца после погашения подайте заявку снова: данные подставятся автоматически.',
          'Если есть задолженность по налогам — погасите её, это тоже учитывается.',
        ]
      : ['Подайте заявку повторно, когда показатели изменятся.', 'Напишите помощнику — подскажем, как подготовиться.'];
    return {
      status: 'REJECTED', offer: null, maxMonthlyPayment: maxPay, limit: 0, rate,
      decision: {
        ...base, outcome: 'REJECTED',
        explanation: overdue
          ? 'Сейчас мы не можем одобрить финансирование: в кредитной истории есть просрочка более 90 дней. Это решение не окончательное — после погашения можно подать заявку снова.'
          : 'По совокупности показателей сейчас мы не можем одобрить финансирование.',
        advice,
      },
    };
  }

  // 2. Ручная проверка
  const manualReasons: string[] = [];
  if (s.grade === 'C') manualReasons.push('нужна дополнительная оценка показателей');
  if (amount > product.autoDecisionLimit) manualReasons.push(`сумма выше ${m(product.autoDecisionLimit)} — такие заявки смотрит специалист`);
  if (input.ageMonths < POLICY.minAgeForAuto) manualReasons.push('бизнесу меньше года — специалист оценит его индивидуально');
  if (manualReasons.length) {
    return {
      status: 'MANUAL_REVIEW', offer: null, maxMonthlyPayment: maxPay, limit, rate,
      decision: {
        ...base, outcome: 'MANUAL_REVIEW',
        explanation: `Заявку рассмотрит кредитный специалист: ${manualReasons.join('; ')}.`,
        advice: ['Ничего делать не нужно — если понадобятся документы, мы попросим их здесь, в кабинете.'],
      },
    };
  }

  // 3. Одобрение в запрошенных параметрах
  if (amount <= limit) {
    return {
      status: 'APPROVED', maxMonthlyPayment: maxPay, limit, rate,
      offer: makeOffer({ product, kind: 'approved', requestedAmount: amount, requestedTerm: term, amount, term, minTerm: term, maxTerm: term, maxPay, maxAmount: amount, rate, now }),
      decision: {
        ...base, outcome: 'APPROVED',
        explanation: `Одобрили ${m(amount)} на ${term} мес. по ставке ${rate}% годовых. Платёж ${m(calculateFinancials(amount, term, rate).monthly)} в месяц комфортен для ваших оборотов.`,
        advice: [],
      },
    };
  }

  // 4. Контрпредложение: меньше сумма и/или дольше срок
  const maxTerm = Math.max(term, Math.min(product.maxTermMonths, product.requiresPledge ? product.maxTermMonths : POLICY.counterMaxTerm));
  const limitMax = limitAt(product, maxPay, maxTerm, rate);
  if (limitMax >= product.minAmount) {
    let bestTerm = maxTerm;
    for (let t = term; t <= maxTerm; t++) {
      if (limitAt(product, maxPay, t, rate) >= amount) { bestTerm = t; break; }
    }
    const offerAmount = Math.min(amount, limitAt(product, maxPay, bestTerm, rate));
    const dti = s.factors.find((f) => f.code === 'dti')?.value;
    return {
      status: 'COUNTER_OFFER', maxMonthlyPayment: maxPay, limit, rate,
      offer: makeOffer({ product, kind: 'counter', requestedAmount: amount, requestedTerm: term, amount: offerAmount, term: bestTerm, minTerm: term, maxTerm, maxPay, maxAmount: Math.min(amount, limitMax), rate, now }),
      decision: {
        ...base, outcome: 'COUNTER_OFFER',
        explanation: `Платежи по текущим кредитам уже составляют ${dti} выручки. Чтобы новый кредит не создавал кассовых разрывов, ежемесячный платёж должен быть не выше ${m(maxPay)}. Поэтому мы предлагаем ${offerAmount < amount ? 'меньшую сумму' : 'тот же объём'}${bestTerm > term ? ' на более длинный срок' : ''} — срок можно выбрать самостоятельно.`,
        advice: ['Чем длиннее срок, тем больше доступная сумма при том же платеже.', 'После погашения части текущих кредитов лимит вырастет.'],
      },
    };
  }

  return {
    status: 'REJECTED', offer: null, maxMonthlyPayment: maxPay, limit: 0, rate,
    decision: {
      ...base, outcome: 'REJECTED', alternativeProduct: product.code === 'overdraft' ? undefined : 'overdraft',
      explanation: 'Текущая долговая нагрузка не позволяет добавить ещё один регулярный платёж без риска кассовых разрывов.',
      advice: ['Овердрафт гасится из поступлений и не создаёт фиксированного платежа — он может подойти.', 'Вернитесь к заявке после погашения части текущих кредитов.'],
    },
  };
}
