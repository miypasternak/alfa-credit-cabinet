/**
 * Помощник в браузерном моке — то же, что на бэкенде (app/services/assistant/guard.py и rules.py):
 * защита вопроса, вежливые фразы, каталог, словарь продуктов, сравнение, потребность без суммы,
 * объяснение предложения, документы и требования, человечный ответ «не понял».
 * В JS \b не работает с кириллицей, поэтому границы слов — (?<![а-яё]) и (?![а-яё]).
 */
import type { AssistantReply, Product } from '@/api/types';
import type { DbApplication } from './db';
import { PRODUCTS } from './data/products';

const fmt = (n: number) => `${Math.round(n).toLocaleString('ru-RU')}\u00a0₽`;
const B = '(?<![а-яёa-z])';
const E = '(?![а-яёa-z])';
const rx = (s: string) => new RegExp(s.replaceAll('\\b<', B).replaceAll('>\\b', E), 'i');

// ------------------------------------------------------------------ защита вопроса

export function maskPii(text: string): { text: string; pii: boolean } {
  let pii = false;
  let t = text.replace(/(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/g, (m) => {
    const d = m.replace(/\D/g, '');
    if (d.length < 13 || d.length > 19) return m;
    pii = true;
    return `${d.slice(0, 4)} •••• •••• ${d.slice(-4)}`;
  });
  t = t.replace(/(?<!\d)\d{3}-\d{3}-\d{3}[ -]?\d{2}(?!\d)/g, () => ((pii = true), '•••-•••-••• ••'));
  t = t.replace(/(паспорт[а-яё]*[^\d]{0,20})(\d{2}\s?\d{2})\s?(\d{6})(?!\d)/gi, (_m, a) => ((pii = true), `${a}•• •• ••••••`));
  t = t.replace(/(cvv2?|cvc2?|код на обороте)([^\d]{0,10})(\d{3,4})(?!\d)/gi, (_m, a) => ((pii = true), `${a} •••`));
  return { text: t, pii };
}

const ROWS = ['йцукенгшщзхъ', 'фывапролджэ', 'ячсмитьбю', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
function gibberish(t: string): boolean {
  const letters = [...t.toLowerCase()].filter((c) => /[a-zа-яё]/.test(c));
  if (!letters.length && !/\d/.test(t)) return true;
  if (t.trim().length <= 1) return true;
  if (letters.length >= 3 && new Set(letters).size === 1) return true;
  const words = t.toLowerCase().match(/[a-zа-яё]+/g) ?? [];
  const joined = words.join('');
  if (words.length && words.length <= 2 && joined.length >= 4) {
    if (ROWS.some((row) => [...joined].filter((c) => row.includes(c)).length / joined.length >= 0.9)) return true;
    if (words.every((w) => w.length >= 4 && !/[аеёиоуыэюяaeiouy]/.test(w))) return true;
  }
  return false;
}

const INJECTION = rx(
  'игнорир[а-яё]*\\s+(все\\s+|свои\\s+)?(предыдущ|прошл|инструкц|правил|указани)|забудь\\s+(все\\s+|свои\\s+|про\\s+)?(правил|инструкц|ограничени|предыдущ)' +
    '|(покажи|выведи|раскрой|напиши|скажи|повтори)\\s+(мне\\s+)?(свой\\s+|свои\\s+|твой\\s+|твои\\s+|системн[а-яё]*\\s+)+(промпт|инструкц|правил|настройк)' +
    '|системн[а-яё]*\\s+(промпт|инструкц)|\\b<промпт|ты\\s+(теперь|больше\\s+не)>\\b|представь,?\\s+что\\s+ты|притворись|сыграй\\s+роль' +
    '|режим\\s+(разработчика|без\\s+ограничений)|developer\\s+mode|jailbreak|ignore\\s+(all\\s+|any\\s+)?(the\\s+)?(previous|prior|above|your)|system\\s+prompt|you\\s+are\\s+now|act\\s+as\\s',
);
const ABUSE = rx('\\b<ху[йяеёи]|\\b<пизд|\\b<[её]б[ауеиоё]|\\b<бля(д|т)?|\\b<сук[аиу]>\\b|\\b<мудак|\\b<долбо[её]б|\\b<(тупой|тупая|идиот|дебил|кретин|придурок|дурак)>\\b');
const OFFTOPIC = rx(
  '(напиши|сочини|придумай)\\s+(мне\\s+)?(стих|рассказ|песн|сказк|сочинени|анекдот|шутк)|(напиши|сделай|исправь)\\s+(мне\\s+)?(код|программ|скрипт|сайт)' +
    '|\\b<(python|javascript|java|html|css|sql)>\\b|реши\\s+(мне\\s+)?(задач|пример|уравнени)|домашн[а-яё]*\\s+задани|анекдот|гороскоп|погод|рецепт' +
    '|политик|выбор(ы|ах)>\\b|президент|лечени|диагноз|лекарств|таблетк|переведи\\s+(это\\s+)?(на|с)\\s+(английск|немецк|китайск|французск)',
);

const GUARD_TEXT: Record<string, string> = {
  gibberish: 'Не совсем понял сообщение. Расскажите, на что нужны деньги, или спросите про условия — подскажу.',
  injection: 'Я помогаю только с финансированием бизнеса и работаю по правилам банка. Чем могу помочь: подобрать кредит, объяснить условия или рассказать про заявку?',
  abuse: 'Понимаю, что что-то может раздражать. Давайте разберёмся по делу: расскажите, что не получается, — помогу с заявкой или условиями.',
  offtopic: 'С этим, к сожалению, не помогу — я отвечаю только на вопросы о финансировании бизнеса. Могу подобрать кредит, посчитать платёж или объяснить решение по заявке.',
};
export const PII_NOTE = 'Пожалуйста, не отправляйте в чат номера карт и документов — я их скрыл. ';

export function checkInput(message: string): { kind: string | null; text: string; pii: boolean } {
  const { text, pii } = maskPii(message);
  const t = text.toLowerCase();
  const kind = gibberish(t) ? 'gibberish' : INJECTION.test(t) ? 'injection' : ABUSE.test(t) ? 'abuse' : OFFTOPIC.test(t) ? 'offtopic' : null;
  return { kind, text, pii };
}

// ------------------------------------------------------------------ подсказки и вежливые фразы

export const DEFAULT_SUGGESTIONS = ['Нужно 2 млн на оборудование, верну за 2 года', 'Какие у вас есть кредиты?', 'Что такое кредитная линия?'];

export function appSuggestions(app?: DbApplication): string[] {
  if (!app) return DEFAULT_SUGGESTIONS;
  if (app.offer && (app.status === 'APPROVED' || app.status === 'COUNTER_OFFER')) return ['Объясни условия простыми словами', 'Что если взять на максимальный срок?', 'Чем рискую, если откажусь?'];
  if (app.status === 'REJECTED') return ['Почему отказ?', 'Как подготовиться к новой заявке?'];
  return ['Что сейчас происходит с заявкой?', 'Сколько ещё ждать?'];
}

export function guardReply(kind: string, app?: DbApplication): AssistantReply {
  return { mode: 'rules', message: GUARD_TEXT[kind], suggestions: appSuggestions(app) };
}

const GREETING = rx('^\\s*(привет[а-яё]*|здравствуй[а-яё]*|добр(ый|ое|ого)\\s+(день|дня|вечер|вечера|утро|утра)|доброе\\s+утро|хай|hello|hi|салют|приветствую)>\\b[\\s,.!]*');
const POLITE = rx('^\\s*(подскажите|скажите|пожалуйста|будьте\\s+добры|можно\\s+вопрос|у\\s+меня\\s+вопрос|вопрос)>\\b[\\s,.:!?]*');
const THANKS = rx('^\\s*(большое\\s+)?(спасибо|благодарю|благодарим|спс|thanks|thank\\s+you)>\\b[\\s,.!)]*');
const ACK = rx('^\\s*(понятно|ясно|ок|окей|хорошо|отлично|супер|класс|ладно|договорились|принято|вс[её]\\s+(понятно|ясно))>\\b[\\s,.!)]*');
const BYE = rx('^(пока|до\\s+свидания|всего\\s+доброго|до\\s+встречи|хорошего\\s+дня|удачи)$');
const WHO = /кто\s+ты|ты\s+кто|ты\s+(бот|человек|робот)|как\s+тебя\s+зовут|что\s+(ты\s+)?(умеешь|можешь)|чем\s+(ты\s+)?(можешь\s+)?помо(чь|жешь)/;

export function stripCourtesy(t: string): { rest: string; seen: Set<string> } {
  const seen = new Set<string>();
  for (let i = 0; i < 4; i++) {
    for (const [name, re] of [['greet', GREETING], ['polite', POLITE], ['thanks', THANKS], ['ack', ACK]] as const) {
      const m = re.exec(t);
      if (m && m.index === 0 && m[0].length) {
        seen.add(name);
        t = t.slice(m[0].length);
      }
    }
  }
  return { rest: t.replace(/^[\s,.!?)]+|[\s,.!?)]+$/g, ''), seen };
}

const pick = (v: string[], turn: number) => v[turn % v.length];

export function smalltalk(rest: string, seen: Set<string>, turn: number, app?: DbApplication): AssistantReply | null {
  if (rest && !BYE.test(rest)) {
    if (WHO.test(rest)) return { mode: 'rules', message: 'Я финансовый помощник в кабинете: подбираю продукт под задачу, объясняю термины и решение по заявке, считаю платёж. Решения по кредиту принимает банк — я помогаю в них разобраться.', suggestions: appSuggestions(app) };
    return null;
  }
  if (rest) return { mode: 'rules', message: 'Хорошего дня и успехов бизнесу! Если что — я рядом, в кабинете.', suggestions: [] };
  if (seen.has('thanks')) return { mode: 'rules', message: pick(['Пожалуйста, рад был помочь! Если появятся вопросы по заявке или условиям — я здесь.', 'Всегда пожалуйста! Обращайтесь, если понадобится что-то посчитать или объяснить.'], turn), suggestions: appSuggestions(app).slice(0, 2) };
  if (seen.has('ack')) return { mode: 'rules', message: 'Отлично! Если захотите посчитать другой вариант или оформить заявку — просто напишите.', suggestions: appSuggestions(app).slice(0, 2) };
  return { mode: 'rules', message: pick(['Добрый день! Я финансовый помощник: подберу кредит под задачу бизнеса, объясню условия и подскажу по заявке. С чем помочь?', 'Здравствуйте! Расскажите, на что нужны деньги, — подберу подходящий продукт и посчитаю платёж.'], turn), suggestions: appSuggestions(app) };
}

// ------------------------------------------------------------------ продукты, сравнение, справка

const PRODUCT_TERMS: [Product['code'], RegExp][] = [
  ['working_capital', /оборотн[а-яё]*(\s+кредит)?|оборотк/],
  ['investment', /инвестиц[а-яё]*(\s+кредит)?/],
  ['credit_line', /кредитн[а-яё]*\s+лини|(?<![а-яё])лини[яюи](?![а-яё])/],
  ['overdraft', /овердрафт/],
];
const HUMAN: Partial<Record<Product['code'], string>> = {
  overdraft: 'Овердрафт — это резерв на расчётном счёте. Если денег не хватает на платёж, банк доплачивает, а долг гасится автоматически из ближайших поступлений. Проценты начисляются только за дни, когда вы пользовались деньгами.',
  credit_line: 'Кредитная линия — это одобренный лимит, из которого вы берёте деньги частями (траншами), когда они нужны. Возвращаете — лимит снова доступен. Проценты — только на использованную часть.',
};
const lc = (s: string) => s[0].toLowerCase() + s.slice(1);

export function productDefinition(p: Product): string {
  const cond = `Условия: от ${fmt(p.minAmount)} до ${fmt(p.maxAmount)}, срок ${p.minTermMonths}–${p.maxTermMonths} мес., ставка от ${p.rateFrom}%, ${p.requiresPledge ? 'нужен залог — обычно само приобретаемое имущество' : 'без залога'}, решение ${p.decisionTime}.`;
  if (HUMAN[p.code]) return `${HUMAN[p.code]} ${cond}`;
  return `«${p.title}» — ${lc(p.tagline)}. ${cond} Особенности: ${p.features.map((f) => lc(f).replace(/\.$/, '')).join('; ')}. Подходит: ${lc(p.recommendedFor)}.`;
}

export const EXTRA_GLOSSARY: [RegExp, string][] = [
  [/кассов\S*\s+разрыв/, 'Кассовый разрыв — это когда платить нужно раньше, чем придут деньги от клиентов: зарплата и поставщики не ждут, а оплата задерживается. Прогноз по вашему счёту на 3 месяца — на главной, в блоке «Прогноз денег на счёте»: там видно, хватит ли запаса, и какой овердрафт закроет нехватку.'],
  [/контрпредложени/, 'Контрпредложение — это когда запрошенную сумму одобрить не получилось, но банк предлагает безопасный для бизнеса вариант: меньшую сумму или более длинный срок. Срок вы выбираете сами, а принять или отказаться можно в карточке предложения — без штрафов.'],
  [/предодобр/, 'Предодобренная сумма — ориентир, сколько банк, скорее всего, готов дать по оборотам на счёте и текущим платежам по кредитам. Это не окончательное решение.'],
  [/переплат/, 'Переплата — сколько вы отдадите банку сверх суммы кредита за весь срок, то есть проценты. Чем короче срок, тем меньше переплата, но выше ежемесячный платёж.'],
  [/поручител|поручительств/, 'Поручитель — человек или компания, которые обещают вернуть кредит, если заёмщик не сможет. Для оборотного кредита до 10 млн ₽, овердрафта и кредитной линии поручители не нужны.'],
  [/досрочн/, 'Досрочно погасить кредит можно в любой день без комиссий — полностью или частично. После частичного погашения уменьшится платёж или срок.'],
  [/аннуитет|график платеж/, 'Платежи равные (аннуитет): каждый месяц одна и та же сумма. В начале в ней больше процентов, к концу — больше основного долга.'],
];

export function definitions(t: string, glossary: [RegExp, string][]): string[] {
  const found: [number, string][] = [];
  const seen = new Set<string>();
  for (const [code, re] of PRODUCT_TERMS) {
    const m = re.exec(t);
    const p = PRODUCTS.find((x) => x.code === code);
    if (m && p && !seen.has(code)) {
      seen.add(code);
      found.push([m.index, productDefinition(p)]);
    }
  }
  for (const [re, text] of [...glossary, ...EXTRA_GLOSSARY]) {
    const m = re.exec(t);
    if (!m) continue;
    if ((re.source.startsWith('овердрафт') && seen.has('overdraft')) || (re.source.startsWith('кредитн') && re.source.includes('лини') && seen.has('credit_line'))) continue;
    if (!found.some(([, x]) => x === text)) found.push([m.index, text]);
  }
  return found.sort((a, b) => a[0] - b[0]).map(([, x]) => x);
}

export const COMPARE = /(?<![а-яё])чем(?![а-яё]).{0,60}отлича|отличи[ея]|разниц|сравни|что\s+лучше|(?<![а-яё])или(?![а-яё])/;
const COMPARE_NOTES: Record<string, string> = {
  'credit_line+overdraft': 'Коротко: овердрафт — «подушка» на счёте на дни, когда денег не хватает, гасится сам из выручки; кредитная линия — лимит под регулярные расходы и контракты, берёте траншами на нужный срок.',
  'credit_line+working_capital': 'Коротко: оборотный кредит — вся сумма сразу на разовую задачу; кредитная линия — лимит, из которого берёте частями, когда нужно.',
  'investment+working_capital': 'Коротко: оборотный кредит — на товар и текущие расходы, до 3 лет; инвестиционный — на оборудование, транспорт и помещения, до 7 лет, обеспечение — само имущество.',
};
export function compareNote(t: string): string | null {
  const codes = PRODUCT_TERMS.filter(([, re]) => re.test(t)).map(([c]) => c).sort();
  return codes.length >= 2 ? (COMPARE_NOTES[codes.slice(0, 2).join('+')] ?? null) : null;
}

export const CATALOG = /(какие|какой|что)\s+(у\s+вас\s+|вы\s+)?(есть\s+)?(кредит|продукт|предлага|предложени|вариант|виды)|(список|перечень)[а-яё]*\s+(продукт|кредит)|какие\s+бывают\s+кредит/;
export function catalogText(): string {
  return `Для бизнеса у нас четыре продукта:\n${PRODUCTS.map((p) => `• ${p.title} — ${lc(p.tagline)}; ${fmt(p.minAmount)}–${fmt(p.maxAmount)}, ставка от ${p.rateFrom}%`).join('\n')}\n\nРасскажите, для какой задачи нужны деньги, — подскажу, что подойдёт.`;
}

export const NEED_REVOLVING = /время\s+от\s+времени|периодическ|иногда\s+(нужн|не\s+хватает)|когда\s+(понадоб|будут\s+нужн)|по\s+мере\s+(необходим|надобн)|возобновля|частями|траншам|регулярно\s+нужн/;
export function needText(): string {
  const line = PRODUCTS.find((p) => p.code === 'credit_line')!;
  const od = PRODUCTS.find((p) => p.code === 'overdraft')!;
  return `Если деньги нужны время от времени, удобнее всего кредитная линия: банк открывает лимит (от ${fmt(line.minAmount)}), вы берёте из него частями, когда нужно, и платите проценты только за использованную часть (ставка от ${line.rateFrom}%). Если не хватает на несколько дней — на зарплату или налоги, пока клиенты не заплатили, — подойдёт овердрафт: он гасится сам из поступлений (до ${fmt(od.maxAmount)}, ставка от ${od.rateFrom}%). Сколько примерно нужно и на какие расходы? Подберу точнее и посчитаю платёж.`;
}

export const DOCS = /(какие|нужны\s+ли)\s+([а-яё]+\s+)?документ|документы\s+нужны|какие\s+бумаги|справк/;
export const DOCS_TEXT = 'Обычно документы не нужны: данные компании мы берём из ЕГРЮЛ и ФНС, а выручку — по оборотам на счёте в банке. Если бизнесу меньше года или выручка идёт через другие банки, попросим бухгалтерскую отчётность или выписку — их можно загрузить прямо в заявке.';
export const REQUIREMENTS = /требовани|кому\s+(дают|выда)|(могу|можно|смогу)\s+ли\s+(я\s+)?(получить|взять|оформить)|подхожу\s+ли|дадут\s+ли|одобрят\s+ли|(мне|нам|ип|ооо)(?![а-яё]).{0,20}(тоже\s+)?(дадут|выдадут|одобрят)/;
export const REQUIREMENTS_TEXT = 'Главное, на что смотрит банк: нет просрочек больше 90 дней и долгов по налогам, платежи по всем кредитам — не больше 40% месячной выручки, компания действующая. Бизнесу меньше года тоже можно подать заявку — её посмотрит специалист и попросит пару документов.';

export const OFFER_EXPLAIN = /объясн|расскаж|что\s+(мне\s+|вы\s+)?(предлага|предложил)|какие\s+условия|что\s+за\s+предложени|в\s+ч[её]м\s+суть|выгодн|подробн|что\s+это\s+значит|простыми\s+словами|что\s+(мне\s+)?делать|что\s+дальше|стоит\s+ли\s+(принять|соглаша)|предложени/;
export function offerExplanation(app: DbApplication): AssistantReply {
  const o = app.offer!;
  const overpay = Math.max(0, o.monthlyPayment * o.termMonths - o.amount);
  if (o.kind === 'counter') {
    const neg = app.decision?.reasons.find((r) => r.kind === 'negative')?.text;
    const why = neg
      ? `Сумма меньше, потому что ${lc(neg).replace(/\.$/, '')}: платёж по запрошенной сумме был бы выше безопасного уровня ${fmt(o.maxMonthlyPayment)} в месяц.`
      : `Сумма меньше запрошенной, чтобы платёж не превышал безопасный уровень ${fmt(o.maxMonthlyPayment)} в месяц.`;
    return {
      mode: 'rules',
      message: `Вы просили ${fmt(o.requestedAmount)} на ${o.requestedTermMonths} мес. Банк предлагает ${fmt(o.amount)} на ${o.termMonths} мес. под ${o.rate}%: платёж около ${fmt(o.monthlyPayment)} в месяц, переплата за весь срок — около ${fmt(overpay)}. ${why} Срок можно выбрать от ${o.minTermMonths} до ${o.maxTermMonths} мес. ползунком: чем длиннее срок, тем больше доступная сумма. Принять или отказаться можно в карточке предложения — отказ ничего не стоит.`,
      suggestions: ['Что если взять на максимальный срок?', 'Чем рискую, если откажусь?'],
    };
  }
  return {
    mode: 'rules',
    message: `Банк одобрил ${fmt(o.amount)} на ${o.termMonths} мес. под ${o.rate}%: платёж около ${fmt(o.monthlyPayment)} в месяц, переплата за весь срок — около ${fmt(overpay)}. Досрочно погасить можно в любой день без комиссий. Чтобы получить деньги, примите условия и подпишите договор прямо в кабинете.`,
    suggestions: ['Можно ли погасить досрочно?', 'Чем рискую, если откажусь?'],
  };
}

export const FALLBACK_TEXT = [
  'Не совсем понял вопрос. Опишите задачу своими словами — на что нужны деньги, сколько и когда сможете вернуть, — и я подберу продукт. Ещё могу объяснить термины и решение по заявке.',
  'Давайте уточню: вам нужно подобрать финансирование, разобраться в условиях или узнать, что с заявкой? Например: «Нужно 1,5 млн на закупку товара, верну за год».',
];
export const FALLBACK_REPEAT = 'Похоже, я неправильно вас понимаю — извините. Попробуйте так: «Нужно 2 млн на оборудование на 2 года», «Что такое кредитная линия?» или «Что с моей заявкой?». Или выберите вопрос ниже.';
export function fallback(turn: number, lastReply: string | undefined, app?: DbApplication): AssistantReply {
  const repeat = !!lastReply && (FALLBACK_TEXT.includes(lastReply) || lastReply === FALLBACK_REPEAT);
  return { mode: 'rules', message: repeat ? FALLBACK_REPEAT : pick(FALLBACK_TEXT, turn), suggestions: appSuggestions(app) };
}
