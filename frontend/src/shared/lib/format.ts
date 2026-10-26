import { format, formatDistanceToNowStrict, isToday, isYesterday } from 'date-fns';
import { ru } from 'date-fns/locale';

const money = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });

/** 3 500 000 ₽ */
export const formatMoney = (n: number) => `${money.format(Math.round(n))} ₽`;

/** 3,5 млн ₽ / 850 тыс. ₽ */
export function formatMoneyShort(n: number) {
  if (n >= 1_000_000) {
    const v = n / 1_000_000;
    return `${v.toLocaleString('ru-RU', { maximumFractionDigits: v < 10 ? 1 : 0 })} млн ₽`;
  }
  if (n >= 1_000) return `${Math.round(n / 1_000).toLocaleString('ru-RU')} тыс. ₽`;
  return formatMoney(n);
}

export const formatNumber = (n: number) => money.format(n);

/** Парсинг «3 500 000» → 3500000 */
export const parseMoneyInput = (s: string) => Number(s.replace(/[^\d]/g, '')) || 0;

export function pluralMonths(n: number) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return `${n} месяц`;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return `${n} месяца`;
  return `${n} месяцев`;
}
export const formatTerm = (n: number) => `${n} мес.`;

export const formatDate = (iso: string) => format(new Date(iso), 'd MMMM yyyy', { locale: ru });
export const formatDateShort = (iso: string) => format(new Date(iso), 'd MMM', { locale: ru });
export const formatTime = (iso: string) => format(new Date(iso), 'HH:mm:ss');

/** «сегодня в 14:02», «вчера в 09:10», «12 окт. в 18:00» */
export function formatDateTime(iso: string) {
  const d = new Date(iso);
  if (isToday(d)) return `сегодня в ${format(d, 'HH:mm')}`;
  if (isYesterday(d)) return `вчера в ${format(d, 'HH:mm')}`;
  return format(d, 'd MMM в HH:mm', { locale: ru });
}

export const formatAgo = (iso: string) => formatDistanceToNowStrict(new Date(iso), { locale: ru, addSuffix: true });

export const formatPercent = (n: number, digits = 1) => `${n.toLocaleString('ru-RU', { maximumFractionDigits: digits })}%`;
