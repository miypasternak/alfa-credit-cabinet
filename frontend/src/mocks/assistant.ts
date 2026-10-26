/**
 * Помощник в базовом режиме (на правилах). На бэкенде тот же эндпоинт
 * сначала пробует LLM с открытыми весами (Ollama), а при ошибке/таймауте
 * отвечает этим же алгоритмом. Помощник НЕ принимает кредитных решений.
 */
import type { AssistantReply, Purpose, Recommendation, RecommendRequest } from '@/api/types';
import { STATUS_META } from '@/entities/application/statusMeta';
import { calculateFinancials, clamp } from '@/shared/lib/finance';
import { type Db, type DbApplication } from './db';
import { findProduct, PRODUCTS, PURPOSE_LABELS } from './data/products';
import { counterAmountAt } from './engine/decision';
import {
  appSuggestions, CATALOG, catalogText, checkInput, COMPARE, compareNote, definitions, DOCS, DOCS_TEXT, fallback, guardReply,
  NEED_REVOLVING, needText, OFFER_EXPLAIN, offerExplanation, PII_NOTE, REQUIREMENTS, REQUIREMENTS_TEXT, smalltalk, stripCourtesy,
} from './assistantPlus';

const fmt = (n: number) => `${Math.round(n).toLocaleString('ru-RU')} ₽`;

const PURPOSE_WORDS: [Purpose, RegExp][] = [
  ['equipment', /оборудован|станок|станк|техник|транспорт|грузовик|машин|кофемашин|печь|печи|автомобил|лизинг/i],
  ['payroll_taxes', /зарплат|налог|ндс|ндфл|енп|взнос/i],
  ['cash_gap', /разрыв|не хватает|задерж|отсрочк|пока клиент|до поступлен/i],
  ['contracts', /контракт|тендер|госзаказ|маркетплейс|поставк|заказчик/i],
  ['stock', /закуп|товар|сырь|сезон|зерн|партия|запас|склад/i],
  ['expansion', /открыть|точк|расшир|филиал|ремонт помещ|новое направлен|развит/i],
];

const DEFINITION = /что такое|что значит|что означает|как работает|(?<![а-яё])чем(?![а-яё]).{0,60}отлича|отличи[ея]/;
// слова целиком: «долго» не должно срабатывать на «долговая нагрузка» (\b в JS не работает с кириллицей)
const STATUS_QUESTION = /(^|[^а-яё])статус|где (моя )?заявк|что с заявк|(^|[^а-яё])происходит($|[^а-яё])|сколько (ещё |еще )?ждать|(^|[^а-яё])долго($|[^а-яё])|когда (будет )?(решени|ответ|деньги)|почему такое решени/;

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

export function assistantReply(
  db: Db,
  rawMessage: string,
  companyId: string,
  ctx?: { page?: string; applicationId?: string },
  past: { role: 'user' | 'assistant'; text: string }[] = [],
): AssistantReply {
  const chk = checkInput(rawMessage);
  const r = replyRules(db, chk.text, companyId, ctx, past, chk.kind);
  return chk.pii ? { ...r, message: PII_NOTE + r.message } : r;
}

function replyRules(
  db: Db,
  message: string,
  companyId: string,
  ctx: { page?: string; applicationId?: string } | undefined,
  past: { role: 'user' | 'assistant'; text: string }[],
  guardKind: string | null,
): AssistantReply {
  const app: DbApplication | undefined = ctx?.applicationId ? db.applications.find((a) => a.id === ctx.applicationId) : undefined;
  if (guardKind) return guardReply(guardKind, app);
  const userTurns = past.filter((m) => m.role === 'user');
  const turn = userTurns.length;
  const lastReply = [...past].reverse().find((m) => m.role === 'assistant')?.text;
  const { rest: t, seen } = stripCourtesy(message.toLowerCase());

  // 0. Вежливые фразы, «кто ты»
  const small = smalltalk(t, seen, turn, app);
  if (small) return small;

  // 1. Определения и сравнение — сначала словарь, даже на странице заявки (как на бэкенде)
  const defs = definitions(t, GLOSSARY);
  if (defs.length && (DEFINITION.test(t) || COMPARE.test(t))) {
    const note = compareNote(t);
    return { mode: 'rules', message: defs.join('\n\n') + (note ? `\n\n${note}` : ''), suggestions: ['Какой вариант подойдёт мне?', 'Какие у вас есть кредиты?'] };
  }

  // 2. Предложение банка: «Объясни, что мне предлагают»
  if (app?.offer && (app.status === 'APPROVED' || app.status === 'COUNTER_OFFER') && OFFER_EXPLAIN.test(t)) return offerExplanation(app);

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
  if (STATUS_QUESTION.test(t)) {
    const last = db.applications.filter((a) => a.companyId === companyId).sort((a, b) => +new Date(b.updatedAt) - +new Date(a.updatedAt))[0];
    if (!last) return { mode: 'rules', message: 'У вас пока нет заявок. Расскажите, на что нужны деньги — подберу продукт.', suggestions: ['Нужно 2 млн на закупку товара', 'Не хватает денег на зарплату'] };
    const meta = STATUS_META[last.status];
    return { mode: 'rules', message: `Заявка №${last.number} (${last.productTitle}, ${fmt(last.amount)}): ${meta.title.toLowerCase()}. ${meta.hint}`, suggestions: [] };
  }

  // 4. Каталог, документы, требования
  if (CATALOG.test(t)) return { mode: 'rules', message: catalogText(), suggestions: ['Чем овердрафт отличается от кредитной линии?', 'Нужно 2 млн на оборудование, верну за 2 года'] };
  if (DOCS.test(t)) return { mode: 'rules', message: DOCS_TEXT, suggestions: appSuggestions(app).slice(0, 2) };
  if (REQUIREMENTS.test(t)) return { mode: 'rules', message: REQUIREMENTS_TEXT, suggestions: ['Что такое долговая нагрузка?', 'Какие у вас есть кредиты?'] };

  // 5. Словарь для коротких вопросов («А залог нужен?»)
  let parsed = parseRequest(message);
  const question = message.includes('?') || /^\s*(а\s+)?(нужен|нужна|нужно|какая|какой|какие|как|можно|сколько|чем|что|зачем)(?![а-яё])/.test(t);
  if (defs.length && question && !parsed.amount) return { mode: 'rules', message: defs.join('\n\n'), suggestions: ['Подбери продукт под мою задачу', 'Какие у вас есть кредиты?'] };

  // 6. Потребность без суммы: «деньги нужны время от времени»
  if (NEED_REVOLVING.test(t) && !parsed.amount) return { mode: 'rules', message: needText(), suggestions: ['Чем овердрафт отличается от кредитной линии?', 'Нужна кредитная линия на 3 млн'] };

  // 7. Подбор продукта; уточнение «А если на 2 года?» дополняет прошлую задачу из переписки
  if ((parsed.termMonths || parsed.amount) && !parsed.purpose) {
    for (const prev of [...userTurns].reverse()) {
      const pp = parseRequest(prev.text);
      if (pp.purpose || pp.amount) {
        parsed = { amount: parsed.amount ?? pp.amount, termMonths: parsed.termMonths ?? pp.termMonths, purpose: pp.purpose };
        break;
      }
    }
  }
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

  // 8. Не понял: без шаблонного повтора, с подсказками по странице
  return fallback(turn, lastReply, app);
}
