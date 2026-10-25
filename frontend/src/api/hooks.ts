import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './client';
import type {
  AnalystDecisionRequest,
  AnalystView,
  Application,
  ApplicationPage,
  ApplicationScope,
  ApplicationEvent,
  ApplicationPatch,
  AssistantCheck,
  AssistantHistory,
  AssistantReply,
  AssistantStatus,
  AssistantRequest,
  CompanyOverview,
  CreateApplicationRequest,
  DemoSettings,
  FeedItem,
  Loan,
  Notification,
  Product,
  QueueItem,
  Recommendation,
  RecommendRequest,
} from './types';
import { STATUS_META } from '@/entities/application/statusMeta';

export const qk = {
  products: ['products'] as const,
  overview: (companyId: string) => ['overview', companyId] as const,
  applications: (companyId: string) => ['applications', companyId] as const,
  application: (id: string) => ['application', id] as const,
  events: (id: string) => ['events', id] as const,
  loans: (companyId: string) => ['loans', companyId] as const,
  loan: (id: string) => ['loan', id] as const,
  feed: (companyId: string) => ['feed', companyId] as const,
  notifications: ['notifications'] as const,
  queue: (filter: string) => ['queue', filter] as const,
  analystView: (id: string) => ['analyst', id] as const,
  demo: ['demo'] as const,
};

// ------------------------------------------------------------- справочники

export const useProducts = () =>
  useQuery({ queryKey: qk.products, queryFn: () => api.get<Product[]>('/products'), staleTime: 5 * 60_000 });

export const useRecommend = () =>
  useMutation({ mutationFn: (body: RecommendRequest) => api.post<Recommendation>('/products/recommend', body) });

export const useOverview = (companyId?: string) =>
  useQuery({
    queryKey: qk.overview(companyId ?? ''),
    queryFn: () => api.get<CompanyOverview>(`/companies/${companyId}/overview`),
    enabled: !!companyId,
  });

// ------------------------------------------------------------- заявки

export const useApplications = (companyId?: string, scope: ApplicationScope = 'all') =>
  useQuery({
    queryKey: [...qk.applications(companyId ?? ''), scope],
    queryFn: () => api.get<Application[]>(`/applications?companyId=${companyId}&scope=${scope}`),
    enabled: !!companyId,
    // список тоже «живой», если есть заявки в обработке
    refetchInterval: (q) => (q.state.data?.some((a) => STATUS_META[a.status].isProcessing) ? 3000 : false),
  });

export const APPLICATIONS_PAGE_SIZE = 12;

/** Список заявок по страницам: экран не разрастается, «Показать ещё» догружает следующую порцию */
export const useApplicationsPage = (companyId: string, scope: ApplicationScope) =>
  useInfiniteQuery({
    queryKey: [...qk.applications(companyId), 'page', scope],
    queryFn: ({ pageParam }) =>
      api.get<ApplicationPage>(`/applications/page?companyId=${companyId}&scope=${scope}&limit=${APPLICATIONS_PAGE_SIZE}&offset=${pageParam}`),
    initialPageParam: 0,
    getNextPageParam: (last) => last.nextOffset ?? undefined,
    refetchInterval: (q) => (q.state.data?.pages.some((p) => p.items.some((a) => STATUS_META[a.status].isProcessing)) ? 3000 : false),
  });

/** Удалить отменённую или закрытую заявку из списка (у банка она остаётся) */
export const useDeleteApplication = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(`/applications/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['applications'] });
      qc.invalidateQueries({ queryKey: qk.notifications });
    },
  });
};

export const useDeleteFinishedApplications = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (companyId: string) => api.post<{ archived: number }>(`/applications/delete-finished?companyId=${companyId}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['applications'] });
      qc.invalidateQueries({ queryKey: qk.notifications });
    },
  });
};

/** Заявка с автоматическим опросом, пока она в обработке */
export const useApplication = (id?: string) =>
  useQuery({
    queryKey: qk.application(id ?? ''),
    queryFn: () => api.get<Application>(`/applications/${id}`),
    enabled: !!id,
    refetchInterval: (q) => {
      const s = q.state.data?.status;
      if (!s) return false;
      return STATUS_META[s].isProcessing ? (s === 'MANUAL_REVIEW' ? 3000 : 1200) : false;
    },
  });

export const useApplicationEvents = (id?: string, live = false) =>
  useQuery({
    queryKey: qk.events(id ?? ''),
    queryFn: () => api.get<ApplicationEvent[]>(`/applications/${id}/events`),
    enabled: !!id,
    refetchInterval: live ? 1500 : false,
  });

function useInvalidateApplication() {
  const qc = useQueryClient();
  return (app: Application) => {
    qc.setQueryData(qk.application(app.id), app);
    qc.invalidateQueries({ queryKey: qk.events(app.id) });
    qc.invalidateQueries({ queryKey: ['applications'] });
    qc.invalidateQueries({ queryKey: ['feed'] });
    qc.invalidateQueries({ queryKey: qk.notifications });
  };
}

export const useCreateApplication = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateApplicationRequest) => api.post<Application>('/applications', body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['applications'] }),
  });
};

export const usePatchApplication = (id: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: ApplicationPatch) => api.patch<Application>(`/applications/${id}`, patch),
    onSuccess: (app) => qc.setQueryData(qk.application(id), app),
  });
};

type ActionVars = { path: string; body?: unknown; idempotencyKey?: string };

/** Любое действие клиента над заявкой: submit, accept, sign, cancel… */
export const useApplicationAction = (id: string) => {
  const done = useInvalidateApplication();
  return useMutation({
    mutationFn: ({ path, body, idempotencyKey }: ActionVars) =>
      api.post<Application>(`/applications/${id}/${path}`, body, { idempotencyKey }),
    onSuccess: done,
  });
};

export const useUploadDocument = (id: string) => {
  const done = useInvalidateApplication();
  return useMutation({
    mutationFn: ({ code, file }: { code: string; file: File }) => {
      const fd = new FormData();
      fd.append('code', code);
      fd.append('file', file);
      return api.post<Application>(`/applications/${id}/documents`, fd);
    },
    onSuccess: done,
  });
};

// ------------------------------------------------------------- кредиты, лента

export const useLoans = (companyId?: string) =>
  useQuery({ queryKey: qk.loans(companyId ?? ''), queryFn: () => api.get<Loan[]>(`/loans?companyId=${companyId}`), enabled: !!companyId });

export const useLoan = (id?: string) =>
  useQuery({ queryKey: qk.loan(id ?? ''), queryFn: () => api.get<Loan>(`/loans/${id}`), enabled: !!id });

export const useFeed = (companyId?: string) =>
  useQuery({ queryKey: qk.feed(companyId ?? ''), queryFn: () => api.get<FeedItem[]>(`/feed?companyId=${companyId}`), enabled: !!companyId });

export const useHideFeedItem = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<void>(`/feed/${id}/hide`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['feed'] }),
  });
};

/** Скрытые пользователем карточки — чтобы их можно было вернуть */
export const useHiddenFeed = (companyId?: string, enabled = true) =>
  useQuery({ queryKey: ['feed', 'hidden', companyId ?? ''], queryFn: () => api.get<FeedItem[]>(`/feed/hidden?companyId=${companyId}`), enabled: !!companyId && enabled });

export const useUnhideFeedItem = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(`/feed/${id}/hide`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['feed'] }),
  });
};

export const useNotifications = (enabled = true) =>
  useQuery({ queryKey: qk.notifications, queryFn: () => api.get<Notification[]>('/notifications'), refetchInterval: 4000, enabled });

export const useReadNotifications = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<void>('/notifications/read-all'),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.notifications }),
  });
};

export const useAssistant = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: AssistantRequest) => api.post<AssistantReply>('/assistant/chat', body),
    onSettled: () => qc.invalidateQueries({ queryKey: ['assistant', 'status'] }),
  });
};

/** Сохранённая переписка с помощником (у банка, а не в браузере) */
export const useAssistantHistory = (userId?: string, companyId?: string) =>
  useQuery({
    queryKey: ['assistant', 'history', userId ?? '', companyId ?? ''],
    queryFn: () => api.get<AssistantHistory>(`/assistant/history?companyId=${companyId}`),
    enabled: !!userId && !!companyId,
    staleTime: Infinity, // дальше переписку ведёт сам чат; перезапрашиваем только после перезагрузки страницы
  });

export const useClearAssistantHistory = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (companyId: string) => api.delete<void>(`/assistant/history?companyId=${companyId}`),
    onSuccess: () => qc.removeQueries({ queryKey: ['assistant', 'history'] }),
  });
};

/** Подключена ли модель и как прошёл последний вызов — для демо-панели */
export const useAssistantStatus = (enabled = true) =>
  useQuery({ queryKey: ['assistant', 'status'], queryFn: () => api.get<AssistantStatus>('/assistant/status'), enabled, refetchInterval: enabled ? 5000 : false });

export const useAssistantCheck = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<AssistantCheck>('/assistant/status/check'),
    onSettled: () => qc.invalidateQueries({ queryKey: ['assistant', 'status'] }),
  });
};

// ------------------------------------------------------------- банк

export const useQueue = (filter: string) =>
  useQuery({ queryKey: qk.queue(filter), queryFn: () => api.get<QueueItem[]>(`/bank/queue?filter=${filter}`), refetchInterval: 4000 });

export const useAnalystView = (id?: string) =>
  useQuery({
    queryKey: qk.analystView(id ?? ''),
    queryFn: () => api.get<AnalystView>(`/bank/applications/${id}`),
    enabled: !!id,
    refetchInterval: 5000,
  });

export const useAnalystDecision = (id: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: AnalystDecisionRequest) => api.post<AnalystView>(`/bank/applications/${id}/decision`, body),
    onSuccess: (v) => {
      qc.setQueryData(qk.analystView(id), v);
      qc.invalidateQueries({ queryKey: ['queue'] });
    },
  });
};

// ------------------------------------------------------------- демо

export const useDemoSettings = () => useQuery({ queryKey: qk.demo, queryFn: () => api.get<DemoSettings>('/demo/settings') });

export const useUpdateDemoSettings = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (s: Partial<DemoSettings>) => api.put<DemoSettings>('/demo/settings', s),
    onSuccess: (s) => qc.setQueryData(qk.demo, s),
  });
};

export const useResetDemo = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<void>('/demo/reset'),
    // все данные перезапрашиваются; переписка с помощником тоже — сброс её очищает
    onSuccess: () => qc.invalidateQueries(),
  });
};
