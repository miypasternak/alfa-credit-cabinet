/** Проверка ИНН по контрольным разрядам (10 знаков — юрлицо, 12 — ИП/физлицо). */
export function isValidInn(value: string): boolean {
  if (!/^\d{10}$|^\d{12}$/.test(value)) return false;
  const d = value.split('').map(Number);
  const check = (weights: number[]) => (weights.reduce((s, w, i) => s + w * d[i], 0) % 11) % 10;
  if (d.length === 10) return check([2, 4, 10, 3, 5, 9, 4, 6, 8]) === d[9];
  return check([7, 2, 4, 10, 3, 5, 9, 4, 6, 8]) === d[10] && check([3, 7, 2, 4, 10, 3, 5, 9, 4, 6, 8]) === d[11];
}

export function innError(value: string): string | null {
  if (!value) return 'Укажите ИНН';
  if (!/^\d+$/.test(value)) return 'ИНН состоит только из цифр';
  if (value.length !== 10 && value.length !== 12) return 'ИНН компании — 10 цифр, ИП — 12 цифр';
  if (!isValidInn(value)) return 'Похоже, в ИНН опечатка: не сходится контрольная цифра';
  return null;
}
