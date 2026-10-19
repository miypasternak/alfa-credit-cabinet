export interface CompanyInfo {
  name: string;
  inn: string;
  ogrn: string;
  accountNumber: string;
  balance: number;
  monthlyTurnover: number;
  creditPotential: number;
  riskScore: number;
  directorName: string;
}

export type ProductType = 'working_capital' | 'overdraft' | 'credit_line' | 'investment';

export interface CreditProduct {
  id: ProductType;
  title: string;
  tagline: string;
  badge?: string;
  maxAmount: number;
  minAmount: number;
  rateFrom: number;
  maxTermMonths: number;
  features: string[];
  recommendedFor: string;
  noPledge: boolean;
}

export interface ChatMessage {
  id: string;
  sender: 'ai' | 'user';
  text: string;
  timestamp: string;
  actionPayload?: {
    suggestedProduct: ProductType;
    suggestedAmount: number;
    suggestedTerm: number;
  };
}

export interface LoanApplication {
  id: string;
  productTitle: string;
  amount: number;
  termMonths: number;
  rate: number;
  status: 'scoring' | 'approved' | 'active' | 'declined';
  date: string;
  monthlyPayment: number;
}

export const creditProducts: CreditProduct[] = [
  {
    id: 'working_capital',
    title: 'Оборотный кредит',
    tagline: 'Финансирование сезонных закупок, расширения склада и оптовых партий',
    badge: 'Хит продаж',
    minAmount: 500000,
    maxAmount: 50000000,
    rateFrom: 12.8,
    maxTermMonths: 36,
    features: [
      'Единовременное зачисление всей суммы на счёт',
      'Возможность отсрочки погашения основного долга до 90 дней',
      'До 10 млн ₽ без залога и поручителей',
    ],
    recommendedFor: 'Закупка сырья, товаров к высокому сезону и расширение ассортимента',
    noPledge: true,
  },
  {
    id: 'overdraft',
    title: 'Овердрафт «Экспресс»',
    tagline: 'Автоматическое закрытие кассовых разрывов при нехватке денег на счёте',
    badge: 'Решение за 2 мин',
    minAmount: 100000,
    maxAmount: 15000000,
    rateFrom: 13.5,
    maxTermMonths: 12,
    features: [
      'Автоматическое погашение при поступлении выручки',
      'Плата только за фактические дни пользования средствами',
      'Без оформления залога и визита в банк',
    ],
    recommendedFor: 'Покрытие кассовых разрывов, выплата зарплаты и налогов в срок',
    noPledge: true,
  },
  {
    id: 'credit_line',
    title: 'Кредитная линия',
    tagline: 'Возобновляемый финансовый резерв с выдачей траншей по требованию',
    badge: 'Максимальная гибкость',
    minAmount: 1000000,
    maxAmount: 50000000,
    rateFrom: 13.0,
    maxTermMonths: 36,
    features: [
      'Лимит возобновляется автоматически по мере возврата',
      'Проценты начисляются только на остаток задолженности',
      'Получение траншей онлайн в один клик через банк-клиент',
    ],
    recommendedFor: 'Регулярные контракты, постоянные оборотные расходы и кассовая подушка',
    noPledge: true,
  },
  {
    id: 'investment',
    title: 'Инвестиционный кредит',
    tagline: 'Приобретение станков, спецтехники, коммерческой недвижимости и модернизация',
    badge: 'Длинные деньги',
    minAmount: 2500000,
    maxAmount: 50000000,
    rateFrom: 12.8,
    maxTermMonths: 84,
    features: [
      'Срок финансирования до 7 лет',
      'Приобретаемое оборудование выступает обеспечением',
      'Субсидированные ставки по программам господдержки МСП',
    ],
    recommendedFor: 'Покупка транспорта, оборудования, складов и модернизация мощностей',
    noPledge: false,
  },
];