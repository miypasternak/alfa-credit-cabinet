/**
 * Помощник в базовом режиме (на правилах). На бэкенде тот же эндпоинт
 * сначала пробует LLM с открытыми весами (Ollama), а при ошибке/таймауте
 * отвечает этим же алгоритмом. Помощник НЕ принимает кредитных решений.
 */
import type { AssistantReply, Purpose, Recommendation, RecommendRequest } from '@/api/types';
import { STATUS_META } from '@/entities/application/statusMeta';
import { calculateFinancials, clamp } from '@/shared/lib/finance';
import { companyById, type Db, type DbApplication } from './db';
import { findProduct, PRODUCTS, PURPOSE_LABELS } from './data/products';
import { counterAmountAt } from './engine/decision';

const fmt = (n: number) => `${Math.round(n).toLocaleString('ru-RU')} ₽`;

const PURPOSE_WORDS: [Purpose, RegExp][] = [
  ['equipment', /оборудован|станок|станк|техник|транспорт|грузовик|машин|кофемашин|печь|печи|автомобил|лизинг/i],
  ['payroll_taxes', /зарплат|налог|ндс|ндфл|енп|взнос/i],
  ['cash_gap', /разрыв|не хватает|задерж|отсрочк|пока клиент|до поступлен/i],
  ['contracts', /контракт|тендер|госзаказ|маркетплейс|поставк|заказчик/i],
  ['stock', /закуп|товар|сырь|сезон|зерн|партия|запас|склад/i],
  ['expansion', /открыть|точк|расшир|филиал|ремонт помещ|новое направлен|развит/i],
];

export function parseRequest(text: string): { amount?: number; termMonths?: number; purpose?: Purpose } {
  const t = text.toLowerCase().replace(/ /g, ' ');
  let termMonths: number | undefined;
  const mTerm = t.match(/(\d+)\s*(мес|месяц)/);
  const yTerm = t.match(/(\d+)\s*(год|года|лет)/);
  if (mTerm) termMonths = +mTerm[1];
  else if (yTerm) termMonths = +yTerm[1] * 12;
  else if (/полгода/.test(t)) termMonths = 6;
  else if (/(на|за|в течение)\s+год/.test(t)) termMonths = 12;
  else if (/два года/.test(t)) termMonths = 24;
  else if (/три года/.test(t)) termMonths = 36;

  let amount: number | undefined;
  const cleaned = t.replace(/(\d+)\s*(мес\w*|год\w*|лет)/g, ' ');
  const mAmount = cleaned.match(/(\d+(?:[.,]\d+)?)\s*(млн|миллион\w*|м\b|тыс\w*|т\.р|к\b|k\b)?/);
  if (mAmount) {
    const v = parseFloat(mAmount[1].replace(',', '.'));
    const unit = mAmount[2] ?? '';
    if (/^(млн|миллион|м)/.test(unit)) amount = v * 1_000_000;
    else if (/^(тыс|т\.р|к|k)/.test(unit)) amount = v * 1_000;
    else if (v >= 10_000) amount = v;
  }
  const purpose = PURPOSE_WORDS.find(([, re]) => re.test(t))?.[0];
  return { amount, termMonths, purpose };
}

export function recommend(req: RecommendRequest, preApproved?: number): Recommendation {
  const amountHint = req.amount ?? preApproved ?? 1_500_000;
  let code: Recommendation['productCode'];
  switch (req.purpose) {
    case 'equipment': code = amountHint >= 2_500_000 ? 'investment' : 'working_capital'; break;
    case 'cash_gap':
    case 'payroll_taxes': code = 'overdraft'; break;
    case 'contracts': code = 'credit_line'; break;
    case 'expansion': code = amountHint >= 2_500_000 ? 'investment' : 'working_capital'; break;
    default: code = 'working_capital';
  }
  const p = findProduct(code);
  const amount = clamp(Math.round(amountHint / 10_000) * 10_000, p.minAmount, p.maxAmount);
  const defaultTerm = code === 'investment' ? 60 : 12;
  const termMonths = clamp(req.termMonths ?? defaultTerm, p.minTermMonths, p.maxTermMonths);
  const why: string[] = [];
  if (req.purpose) why.push(`Подходит для цели «${PURPOSE_LABELS[req.purpose]}»`);
  if (code === 'overdraft') why.push('Гасится автоматически из поступлений — платите только за дни пользования');
  if (code === 'credit_line') why.push('Можно брать деньги частями под каждый контракт и возвращать по мере оплаты');
  if (code === 'investment') why.push('Длинный срок до 7 лет делает платёж комфортным, обеспечение — само оборудование');
  if (code === 'working_capital') why.push('Вся сумма сразу на счёт, до 10 млн ₽ без залога');
  if (req.urgency === 'today' && code === 'investment') why.push('Решение по инвестиционному кредиту — от 1 рабочего дня; если деньги нужны сегодня, рассмотрите оборотный кредит');
  if (req.amount && req.amount !== amount) why.push(`Сумма приведена к границам продукта: ${fmt(p.minAmount)} – ${fmt(p.maxAmount)}`);
  if (preApproved && amount <= preApproved) why.push(`Укладывается в предварительно доступный лимит ${fmt(preApproved)}`);
  const alternatives = PRODUCTS.filter((x) => x.code !== code && (req.purpose ? x.purposes.includes(req.purpose) : true)).map((x) => x.code).slice(0, 2);
  return {
    productCode: code, productTitle: p.title, amount, termMonths, rate: p.rateFrom,
    monthlyPayment: calculateFinancials(amount, termMonths, p.rateFrom).monthly, why, alternatives,
  };
}

const GLOSSARY: [RegExp, string][] = [
  [/овердрафт/i, 'Овердрафт — это резерв на расчётном счёте. Если денег не хватает на платёж, банк доплачивает, а долг гасится автоматически из ближайших поступлений. Проценты начисляются только за дни, когда вы пользовались деньгами.'],
  [/кредитн\w* лини/i, 'Кредитная линия — это одобренный лимит, из которого вы берёте деньги частями (траншами), когда они нужны. Возвращаете — лимит снова доступен. Проценты — только на использованную часть.'],
  [/долгов\w* нагрузк/i, 'Долговая нагрузка — доля выручки, которая уходит на платежи по всем кредитам. Мы считаем безопасным, когда все платежи не превышают 40% месячной выручки — тогда бизнес выдержит задержку оплаты от клиентов.'],
  [/бки|кредитн\w* истори/i, 'Бюро кредитных историй хранит данные о ваших кредитах и платежах. Мы запрашиваем её только с вашего согласия, которое вы даёте в заявке.'],
  [/пэп|подпис/i, 'Договор подписывается простой электронной подписью прямо в кабинете: вы подтверждаете согласие паролем от кабинета. Визит в банк не нужен.'],
  [/залог|обеспечен/i, 'Оборотный кредит до 10 млн ₽, овердрафт и кредитная линия — без залога. Для инвестиционного кредита обеспечением выступает само приобретаемое оборудование или недвижимость.'],
  [/ставк/i, 'Ставка зависит от продукта и оценки бизнеса: в каталоге указана минимальная, итоговая — в решении по заявке. Она фиксируется в договоре на весь срок.'],
];

export function assistantReply(db: Db, message: string, companyId: string, ctx?: { page?: string; applicationId?: string }): AssistantReply {
  const c = companyById(db, companyId);
  const app: DbApplication | undefined = ctx?.applicationId ? db.applications.find((a) => a.id === ctx.applicationId) : undefined;
  const t = message.toLowerCase();

  // 1. Вопросы о конкретной заявке
  if (app && /почему|причин|меньше|отказ/.test(t) && app.decision) {
    const neg = app.decision.reasons.filter((r) => r.kind === 'negative').map((r) => `• ${r.text}`).join('\n');
    return {
      mode: 'rules',
      message: `${app.decision.explanation}${neg ? `\n\nЧто повлияло:\n${neg}` : ''}${app.decision.advice.length ? `\n\nЧто можно сделать:\n${app.decision.advice.map((a) => `• ${a}`).join('\n')}` : ''}`,
      suggestions: app.offer?.kind === 'counter' ? ['Что если взять на максимальный срок?', 'Чем рискую, если откажусь?'] : ['Как подготовиться к новой заявке?'],
    };
  }
  if (app?.offer && /срок|месяц|дольше|максимальн/.test(t)) {
    const p = findProduct(app.offer.productCode);
    const term = parseRequest(message).termMonths ?? app.offer.maxTermMonths;
    const tt = clamp(term, app.offer.minTermMonths, app.offer.maxTermMonths);
    const amt = app.offer.kind === 'counter' ? counterAmountAt(app.offer, p, tt) : app.offer.amount;
    const pay = calculateFinancials(amt, tt, app.offer.rate).monthly;
    return {
      mode: 'rules',
      message: `При сроке ${tt} мес. доступно ${fmt(amt)}, платёж — около ${fmt(pay)} в месяц.${tt !== term ? ` Срок можно выбрать в диапазоне ${app.offer.minTermMonths}–${app.offer.maxTermMonths} мес.` : ''} Срок выбирается ползунком в предложении.`,
      suggestions: ['Почему сумма меньше запрошенной?'],
    };
  }
  if (/статус|где (моя )?заявк|что с заявк/.test(t)) {
    const last = db.applications.filter((a) => a.companyId === companyId).sort((a, b) => +new Date(b.updatedAt) - +new Date(a.updatedAt))[0];
    if (!last) return { mode: 'rules', message: 'У вас пока нет заявок. Расскажите, на что нужны деньги — подберу продукт.', suggestions: ['Нужно 2 млн на закупку товара', 'Не хватает денег на зарплату'] };
    const meta = STATUS_META[last.status];
    return { mode: 'rules', message: `Заявка №${last.number} (${last.productTitle}, ${fmt(last.amount)}): ${meta.title.toLowerCase()}. ${meta.hint}`, suggestions: [] };
  }

  // 2. Словарь
  if (/что такое|чем отлича|как работает|что значит|зачем/.test(t)) {
    const g = GLOSSARY.find(([re]) => re.test(t));
    if (g) return { mode: 'rules', message: g[1], suggestions: ['Подбери продукт под мою задачу', 'Что такое кредитная линия?'] };
  }

  // 3. Подбор продукта
  const parsed = parseRequest(message);
  if (parsed.purpose || parsed.amount) {
    const rec = recommend({ purpose: parsed.purpose ?? 'other', amount: parsed.amount, termMonths: parsed.termMonths, companyId });
    const understood = [
      parsed.purpose && `цель — ${PURPOSE_LABELS[parsed.purpose].toLowerCase()}`,
      parsed.amount && `сумма — ${fmt(parsed.amount)}`,
      parsed.termMonths && `срок — ${parsed.termMonths} мес.`,
    ].filter(Boolean).join(', ');
    return {
      mode: 'rules',
      message: `Понял задачу: ${understood}. Рекомендую «${rec.productTitle}» — ${rec.why[0]?.toLowerCase() ?? 'подходит под задачу'}. Это ориентир: точные условия будут в решении по заявке.`,
      recommendation: rec,
      suggestions: [!parsed.termMonths ? 'А если на 2 года?' : 'Чем отличается от кредитной линии?', 'Что такое овердрафт?'],
    };
  }

  return {
    mode: 'rules',
    message: `Я помогу подобрать финансирование${c ? ` для ${c.name}` : ''} и объясню термины. Опишите задачу своими словами: на что нужны деньги, сколько и когда сможете вернуть.`,
    suggestions: ['Нужно 2 млн на оборудование, верну за 2 года', 'Клиенты платят с задержкой, не хватает на зарплату', 'Что такое кредитная линия?'],
  };
}
