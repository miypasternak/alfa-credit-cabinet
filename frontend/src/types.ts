export interface CompanyInfo {
  name: string;
  inn: string;
  ogrn: string;
  accountNumber: string;
  balance: number;
  monthlyTurnover: number;
  creditPotential: number;
  riskScore: number;
}

export type ProductType = 'overdraft' | 'working_capital' | 'credit_line' | 'investment';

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

export interface ApplicationFormData {
  productId: ProductType;
  amount: number;
  termMonths: number;
  purpose: string;
  sourceOfRevenue: string;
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