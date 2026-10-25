/** Границы ввода — те же, что на бэкенде (app/schemas, synthetic/spec.py) */
export const LIMITS = {
  /** выручка и платежи по кредитам в месяц: кабинет для малого и среднего бизнеса (выручка до 2 млрд ₽ в год) */
  monthlyMoney: 200_000_000,
  employees: 100_000,
  name: 200,
  email: 254,
  password: 128,
  chat: 1000,
  comment: 1000,
} as const;

export const REVENUE_TOO_BIG = 'Больше 200 млн ₽ в месяц — кабинет для малого и среднего бизнеса';
export const DEBT_TOO_BIG = 'Больше 200 млн ₽ в месяц — проверьте сумму';
