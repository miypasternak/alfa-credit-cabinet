import type { ApplicationStatus } from '@/api/types';

/** 5 этапов, которые видит клиент (вместо 14 внутренних статусов) */
export type Phase = 'application' | 'checking' | 'decision' | 'signing' | 'money';
export type Tone = 'progress' | 'action' | 'success' | 'negative' | 'neutral';

export const PHASES: { id: Phase; label: string; short?: string; hint: string }[] = [
  { id: 'application', label: 'Заявка', hint: 'Параметры и данные компании' },
  { id: 'checking', label: 'Проверка', hint: 'ЕГРЮЛ, БКИ, обороты' },
  { id: 'decision', label: 'Решение', hint: 'Условия финансирования' },
  { id: 'signing', label: 'Подписание', short: 'Подпись', hint: 'Договор в кабинете' },
  { id: 'money', label: 'Деньги', hint: 'Зачисление на счёт' },
];

export interface StatusMeta {
  phase: Phase;
  tone: Tone;
  /** Короткий ярлык для бейджа */
  label: string;
  /** Заголовок баннера */
  title: string;
  /** Что происходит и что делать — человеческим языком */
  hint: string;
  eta?: string;
  /** Требуется ли действие клиента */
  needsClientAction: boolean;
  actionLabel?: string;
  /** Опрашивать сервер, пока заявка в этом статусе */
  isProcessing: boolean;
  /** Финальный статус — этапы дальше не идут */
  isFinal: boolean;
}

export const STATUS_META: Record<ApplicationStatus, StatusMeta> = {
  DRAFT: {
    phase: 'application', tone: 'neutral', label: 'Черновик', title: 'Заявка не отправлена',
    hint: 'Мы сохраняем каждое изменение — можно продолжить в любой момент.',
    needsClientAction: true, actionLabel: 'Продолжить заполнение', isProcessing: false, isFinal: false,
  },
  SUBMITTED: {
    phase: 'checking', tone: 'progress', label: 'Отправлена', title: 'Заявка отправлена',
    hint: 'Начинаем проверку. От вас ничего не нужно.', eta: 'несколько секунд',
    needsClientAction: false, isProcessing: true, isFinal: false,
  },
  CHECKING: {
    phase: 'checking', tone: 'progress', label: 'Проверка', title: 'Проверяем данные',
    hint: 'Сверяем сведения о компании в ЕГРЮЛ, обороты по счёту и кредитную историю. От вас ничего не нужно — страницу можно закрыть.',
    eta: '1–2 минуты', needsClientAction: false, isProcessing: true, isFinal: false,
  },
  NEEDS_INFO: {
    phase: 'checking', tone: 'action', label: 'Нужны документы', title: 'Нужно немного больше информации',
    hint: 'Загрузите документы ниже — после этого проверка продолжится автоматически.',
    needsClientAction: true, actionLabel: 'Загрузить документы', isProcessing: false, isFinal: false,
  },
  SCORING: {
    phase: 'decision', tone: 'progress', label: 'Готовим решение', title: 'Готовим решение',
    hint: 'Все проверки пройдены. Оцениваем параметры заявки и подбираем условия.', eta: 'меньше минуты',
    needsClientAction: false, isProcessing: true, isFinal: false,
  },
  MANUAL_REVIEW: {
    phase: 'decision', tone: 'progress', label: 'У специалиста', title: 'Заявку изучает кредитный специалист',
    hint: 'Для таких параметров решение принимает специалист банка. Если понадобятся документы — попросим здесь, в кабинете.',
    eta: 'до 1 рабочего дня', needsClientAction: false, isProcessing: true, isFinal: false,
  },
  APPROVED: {
    phase: 'decision', tone: 'success', label: 'Одобрено', title: 'Финансирование одобрено',
    hint: 'Проверьте условия и переходите к подписанию договора.',
    needsClientAction: true, actionLabel: 'Посмотреть условия', isProcessing: false, isFinal: false,
  },
  COUNTER_OFFER: {
    phase: 'decision', tone: 'action', label: 'Есть предложение', title: 'Можем предложить другие условия',
    hint: 'Запрошенные параметры одобрить не получилось, но есть вариант, который безопасен для вашего бизнеса.',
    needsClientAction: true, actionLabel: 'Посмотреть предложение', isProcessing: false, isFinal: false,
  },
  REJECTED: {
    phase: 'decision', tone: 'negative', label: 'Не одобрено', title: 'Сейчас не можем одобрить заявку',
    hint: 'Ниже — что повлияло на решение и что можно сделать.',
    needsClientAction: false, isProcessing: false, isFinal: true,
  },
  SIGNING: {
    phase: 'signing', tone: 'action', label: 'Ждёт подписи', title: 'Подпишите договор',
    hint: 'Договор готов. Подписание — прямо в кабинете, без визита в банк.',
    needsClientAction: true, actionLabel: 'Подписать договор', isProcessing: false, isFinal: false,
  },
  DISBURSING: {
    phase: 'money', tone: 'progress', label: 'Зачисление', title: 'Перечисляем деньги',
    hint: 'Договор подписан. Деньги поступят на расчётный счёт в течение нескольких минут.', eta: 'несколько минут',
    needsClientAction: false, isProcessing: true, isFinal: false,
  },
  ISSUED: {
    phase: 'money', tone: 'success', label: 'Выдан', title: 'Деньги на счёте',
    hint: 'Кредит выдан. График платежей и договор — в разделе «Кредиты».',
    needsClientAction: false, isProcessing: false, isFinal: true,
  },
  CANCELLED: {
    phase: 'application', tone: 'neutral', label: 'Отменена', title: 'Заявка отменена',
    hint: 'Вы отменили заявку. Можно подать новую в любой момент.',
    needsClientAction: false, isProcessing: false, isFinal: true,
  },
  CLOSED: {
    phase: 'decision', tone: 'neutral', label: 'Закрыта', title: 'Вы отказались от предложения',
    hint: 'Заявка закрыта. Если ситуация изменится — подайте новую, данные подставятся автоматически.',
    needsClientAction: false, isProcessing: false, isFinal: true,
  },
};

export const phaseIndex = (p: Phase) => PHASES.findIndex((x) => x.id === p);

/** Состояние каждого этапа для степпера */
export function phaseStates(status: ApplicationStatus): ('done' | 'current' | 'upcoming' | 'stopped')[] {
  const meta = STATUS_META[status];
  const cur = phaseIndex(meta.phase);
  return PHASES.map((_, i) => {
    if (status === 'ISSUED') return 'done';
    if (i < cur) return 'done';
    if (i === cur) return meta.isFinal ? 'stopped' : 'current';
    return 'upcoming';
  });
}

export const ACTIVE_STATUSES: ApplicationStatus[] = [
  'DRAFT', 'SUBMITTED', 'CHECKING', 'NEEDS_INFO', 'SCORING', 'MANUAL_REVIEW', 'APPROVED', 'COUNTER_OFFER', 'SIGNING', 'DISBURSING',
];
export const isActive = (s: ApplicationStatus) => ACTIVE_STATUSES.includes(s);
