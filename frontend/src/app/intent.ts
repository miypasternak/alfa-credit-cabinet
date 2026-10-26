import type { ProductCode, Purpose } from '@/api/types';

/** Намерение оформить заявку, сохранённое до входа в кабинет */
export interface Intent {
  productCode: ProductCode;
  amount: number;
  termMonths: number;
  purpose?: Purpose;
}

const KEY = 'alfa-intent';

export const intentStorage = {
  set(i: Intent) {
    try {
      sessionStorage.setItem(KEY, JSON.stringify(i));
    } catch {
      /* noop */
    }
  },
  take(): Intent | null {
    try {
      const raw = sessionStorage.getItem(KEY);
      sessionStorage.removeItem(KEY);
      return raw ? (JSON.parse(raw) as Intent) : null;
    } catch {
      return null;
    }
  },
};
