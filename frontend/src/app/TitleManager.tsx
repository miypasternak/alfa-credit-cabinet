import { useLayoutEffect } from 'react';
import { useLocation, useMatches } from 'react-router';
import { DEFAULT_TITLE } from '@/shared/lib/title';

/**
 * Заголовок вкладки по маршруту: у каждой страницы свой (handle.title), при переходе он меняется.
 * useLayoutEffect срабатывает раньше эффектов страниц — страница с данными (заявка №…) уточняет заголовок после.
 */
export function TitleManager() {
  const matches = useMatches();
  const { pathname } = useLocation();
  useLayoutEffect(() => {
    const title = [...matches].reverse().map((m) => (m.handle as { title?: string } | undefined)?.title).find(Boolean);
    document.title = title ?? DEFAULT_TITLE;
  }, [matches, pathname]);
  return null;
}
