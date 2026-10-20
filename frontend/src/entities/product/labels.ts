import type { Purpose } from '@/api/types';

export const PURPOSE_LABELS: Record<Purpose, string> = {
  stock: 'Закупка товара или сырья',
  cash_gap: 'Кассовый разрыв',
  payroll_taxes: 'Зарплата и налоги',
  equipment: 'Оборудование или транспорт',
  contracts: 'Исполнение контрактов',
  expansion: 'Развитие и расширение',
  other: 'Другое',
};
