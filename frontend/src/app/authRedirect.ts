/** Куда вести после входа — отдельно от провайдера входа (так работает быстрое обновление в разработке) */

export const LAST_USER_KEY = 'alfa-last-user';

/** Кто был в этой вкладке до выхода: страницу «откуда выкинуло» (?next=) возвращаем только ему */
export function lastUserId(): string | null {
  try {
    return sessionStorage.getItem(LAST_USER_KEY);
  } catch {
    return null;
  }
}

/** Адрес после входа: страницу конкретной заявки или кредита (?next=) открываем, только если вошёл тот же
 *  пользователь — у другого её нет («Заявка не найдена»); ему — тот же раздел списком */
export function safeNext(next: string | null, userId: string): string {
  if (!next || !next.startsWith('/app')) return '/app';
  const detail = next.match(/^\/app\/(applications|apply|loans)\/[^/?#]+/);
  if (detail && lastUserId() !== userId) return detail[1] === 'loans' ? '/app/loans' : '/app/applications';
  return next;
}
