import { useEffect } from 'react';

export const DEFAULT_TITLE = 'Альфа-Банк — Личный кабинет малого бизнеса';
export const CLIENT = 'Кредитный кабинет';
export const BANK = 'Банк';

/** Заголовок страницы с данными (номер заявки, договор): ставится, когда данные загрузились.
 *  Базовый заголовок раздела задаёт маршрут (handle.title) — см. TitleManager. */
export function useDocumentTitle(title: string | null | undefined) {
  useEffect(() => {
    if (title) document.title = title;
  }, [title]);
}
