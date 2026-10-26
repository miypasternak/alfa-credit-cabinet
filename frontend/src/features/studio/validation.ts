import type { ClientSpec } from './api';

/** Название компании в студии: пусто — придумаем; иначе минимум 2 символа и хотя бы одна буква (как на бэкенде) */
export function studioNameError(name: string | null | undefined): string | null {
  const t = (name ?? '').trim();
  if (!t) return null;
  if (t.length < 2 || !/[A-Za-zА-Яа-яЁё]/.test(t)) return 'Минимум 2 символа и хотя бы одна буква — или оставьте пустым';
  return null;
}

export const studioSpecValid = (spec: ClientSpec) => !studioNameError(spec.company.name);
