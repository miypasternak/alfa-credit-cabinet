/** Студия синтетических данных: типы и запросы (работает только с FastAPI — в мок-режиме студии нет). */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import type { ProductCode } from '@/api/types';

type PreApproved = { amount: number; productCode: ProductCode; termMonths: number; basis: string };

export type LegalForm = 'ООО' | 'ИП' | 'АО';
export type Volatility = 'low' | 'medium' | 'high';

export interface LoanSpec {
  creditor: string;
  type: string;
  amount: number;
  outstanding: number;
  monthlyPayment: number;
  maxOverdueDays: number;
  openedMonthsAgo: number;
}

export interface ClientSpec {
  id?: string | null;
  seed: number;
  title?: string | null;
  company: {
    legalForm: LegalForm;
    name?: string | null;
    fullName?: string | null;
    okved: string;
    okvedName?: string | null;
    region: string;
    segment?: 'micro' | 'small' | 'medium' | null;
    ageMonths: number;
    employees?: number | null;
    director?: string | null;
    address?: string | null;
    liquidating: boolean;
    inn?: string | null;
    ogrn?: string | null;
  };
  account: { hasAccount: boolean; monthlyRevenue: number; trendPct: number; volatility: Volatility; balance?: number | null; exact?: unknown };
  bki: { loans: LoanSpec[]; inquiries90d: number; score?: number | null };
  fns: { taxArrears: number; massAddress: boolean; disqualifiedDirector: boolean };
  documentRevenue?: number | null;
  user?: { id?: string | null; email?: string | null; fullName?: string | null; position?: string | null; password?: string | null } | null;
}

export interface ApplicationDraft { productCode: ProductCode; amount: number; termMonths: number }

export interface StudioCatalog {
  okved: { code: string; name: string }[];
  regions: string[];
  legalForms: LegalForm[];
  loanTypes: string[];
  creditors: string[];
  presets: { code: string; title: string; description: string; expected: string }[];
  products: { code: ProductCode; title: string; minAmount: number; maxAmount: number; minTermMonths: number; maxTermMonths: number; rateFrom: number }[];
  defaultApplication: ApplicationDraft;
  maxClients: number;
}

export interface StudioPreview {
  company: {
    inn: string; ogrn: string; name: string; fullName: string; legalForm: string; okved: string; okvedName: string;
    segment: 'micro' | 'small' | 'medium'; region: string; director: string; address: string; employees: number; registeredAt: string;
  };
  hasAccount: boolean;
  balance: number | null;
  turnover: { month: string; inflow: number; outflow: number }[];
  avgInflow: number;
  trendPct: number;
  bkiScore: number;
  loansMonthlyPayments: number;
  score: number;
  grade: 'A' | 'B' | 'C' | 'D';
  modelVersion: string;
  factors: { code: string; label: string; value: string; points: number; source: string }[];
  stopFactors: string[];
  revenue: number;
  revenueSource: string;
  dtiPct: number;
  safePayment: number;
  preApproved: PreApproved | null;
  preApprovedUnavailableReason: string | null;
  outcome: {
    status: 'APPROVED' | 'COUNTER_OFFER' | 'REJECTED' | 'MANUAL_REVIEW';
    needsDocuments: boolean;
    title: string;
    explanation: string;
    reasons: { kind: 'positive' | 'negative' | 'neutral'; text: string }[];
    advice: string[];
    offer: { kind: 'approved' | 'counter'; amount: number; termMonths: number; minTermMonths: number; maxTermMonths: number; rate: number; monthlyPayment: number } | null;
    application: ApplicationDraft;
    notes: string[];
  };
  userEmail: string | null;
  warnings: string[];
}

export interface StudioClient {
  id: string; companyId: string; inn: string; name: string; okvedName: string; region: string;
  email: string | null; title: string | null; createdAt: string; applications: number;
}

export interface StudioCreated { id: string; companyId: string; inn: string; name: string; email: string; password: string; title: string | null; warnings: string[] }

const BASE = '/demo/studio';

export const useStudioCatalog = () =>
  useQuery({ queryKey: ['studio', 'catalog'], queryFn: () => api.get<StudioCatalog>(`${BASE}/catalog`), staleTime: Infinity });

export const fetchPreset = (code: string) => api.get<ClientSpec>(`${BASE}/presets/${code}?seed=${Math.floor(Math.random() * 2 ** 31)}`);

export const useStudioPersonas = () =>
  useQuery({ queryKey: ['studio', 'personas'], queryFn: () => api.get<{ title: string; name: string; email: string | null; spec: ClientSpec }[]>(`${BASE}/personas`), staleTime: Infinity });

/** Предпросмотр пересчитывается при каждом изменении (с задержкой), предыдущий результат держим на экране */
export const useStudioPreview = (spec: ClientSpec | null, application: ApplicationDraft | null) =>
  useQuery({
    queryKey: ['studio', 'preview', spec, application],
    queryFn: () => api.post<StudioPreview>(`${BASE}/preview`, { spec, application }),
    enabled: !!spec && !!application,
    placeholderData: keepPreviousData,
    retry: false,
    staleTime: 60_000,
  });

export const useStudioClients = () =>
  useQuery({ queryKey: ['studio', 'clients'], queryFn: () => api.get<StudioClient[]>(`${BASE}/clients`) });

export const fetchStudioClient = (id: string) => api.get<StudioClient & { spec: ClientSpec }>(`${BASE}/clients/${id}`);

function useStudioMutation<A, R>(fn: (a: A) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ queryKey: ['studio', 'clients'] }) });
}

export const useCreateStudioClient = () => useStudioMutation((spec: ClientSpec) => api.post<StudioCreated>(`${BASE}/clients`, spec));
export const useUpdateStudioClient = () =>
  useStudioMutation(({ id, spec }: { id: string; spec: ClientSpec }) => api.put<StudioCreated>(`${BASE}/clients/${id}`, spec));
export const useDeleteStudioClient = () => useStudioMutation((id: string) => api.delete<void>(`${BASE}/clients/${id}`));
export const useImportStudio = () => useStudioMutation((content: string) => api.post<StudioCreated[]>(`${BASE}/import`, { content }));

/** Скачать файл сценария (YAML) — запрос с токеном, затем сохранить как файл */
export async function downloadScenario(id: string, inn: string) {
  const res = await fetch(`/api/v1${BASE}/clients/${id}/export`);
  if (!res.ok) throw new Error('Не удалось скачать файл');
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = `client-${inn}.yaml`;
  a.click();
  URL.revokeObjectURL(url);
}
