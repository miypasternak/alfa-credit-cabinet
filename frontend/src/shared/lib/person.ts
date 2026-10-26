/**
 * Имя для обращения. Имя пользователя хранится как «Имя Фамилия»; если пришло полное ФИО
 * «Фамилия Имя Отчество» (например, клиент из студии), имя — второе слово.
 */
export function firstName(fullName: string | null | undefined): string {
  const parts = (fullName ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 3) return parts[1];
  return parts[0] ?? '';
}
