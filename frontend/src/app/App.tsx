import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createBrowserRouter, Outlet, RouterProvider, ScrollRestoration } from 'react-router';
import { TooltipProvider } from '@/shared/ui/tooltip';
import { Toaster } from '@/shared/ui/sonner';
import { ApiError } from '@/api/client';
import { ApplicationPage } from '@/pages/ApplicationPage';
import { ApplicationsPage } from '@/pages/ApplicationsPage';
import { ApplyWizardPage } from '@/pages/ApplyWizardPage';
import { QueuePage } from '@/pages/bank/QueuePage';
import { ReviewPage } from '@/pages/bank/ReviewPage';
import { DashboardPage } from '@/pages/DashboardPage';
import { FeedPage } from '@/pages/FeedPage';
import { FinancingPage } from '@/pages/FinancingPage';
import { LandingPage } from '@/pages/LandingPage';
import { LoanPage, LoansPage } from '@/pages/LoansPage';
import { LoginPage } from '@/pages/LoginPage';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { NotificationsPage } from '@/pages/NotificationsPage';
import { StudioPage } from '@/pages/StudioPage';
import { AuthProvider } from './auth';
import { TitleManager } from './TitleManager';
import { BANK, CLIENT } from '@/shared/lib/title';
import { PrivacyPage } from '@/pages/PrivacyPage';
import { BankShell } from './layouts/BankShell';
import { ClientShell } from './layouts/ClientShell';
import { PublicLayout } from './layouts/PublicLayout';
import { RequireAuth } from './layouts/RequireAuth';
import { applyStoredTheme } from './theme';

applyStoredTheme();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      refetchOnWindowFocus: true,
      // сеть/5xx — повторяем с backoff; 4xx — ошибка клиента, повтор бесполезен
      retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
    },
  },
});

function Root() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <AuthProvider>
          <ScrollRestoration />
          <TitleManager />
          <Outlet />
          <Toaster />
        </AuthProvider>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

const router = createBrowserRouter([
  {
    element: <Root />,
    children: [
      { element: <PublicLayout />, children: [{ path: '/', element: <LandingPage /> }, { path: '/privacy', element: <PrivacyPage />, handle: { title: 'Обработка персональных данных' } }] },
      { path: '/login', element: <LoginPage />, handle: { title: `Вход · ${CLIENT}` } },
      { path: '/studio', element: <StudioPage />, handle: { title: 'Студия данных' } },
      {
        path: '/app',
        element: <RequireAuth role="client"><ClientShell /></RequireAuth>,
        children: [
          { index: true, element: <DashboardPage />, handle: { title: `Главная · ${CLIENT}` } },
          { path: 'financing', element: <FinancingPage />, handle: { title: `Подбор финансирования · ${CLIENT}` } },
          { path: 'apply/:id', element: <ApplyWizardPage />, handle: { title: `Заявка · ${CLIENT}` } },
          { path: 'applications', element: <ApplicationsPage />, handle: { title: `Заявки · ${CLIENT}` } },
          { path: 'applications/:id', element: <ApplicationPage />, handle: { title: `Заявка · ${CLIENT}` } },
          { path: 'loans', element: <LoansPage />, handle: { title: `Кредиты · ${CLIENT}` } },
          { path: 'loans/:id', element: <LoanPage />, handle: { title: `Кредит · ${CLIENT}` } },
          { path: 'feed', element: <FeedPage />, handle: { title: `Лента · ${CLIENT}` } },
          { path: 'notifications', element: <NotificationsPage />, handle: { title: `Уведомления · ${CLIENT}` } },
        ],
      },
      {
        path: '/bank',
        element: <RequireAuth role="analyst"><BankShell /></RequireAuth>,
        children: [
          { index: true, element: <QueuePage />, handle: { title: `Очередь заявок · ${BANK}` } },
          { path: 'applications/:id', element: <ReviewPage />, handle: { title: `Заявка · ${BANK}` } },
        ],
      },
      { path: '*', element: <NotFoundPage />, handle: { title: 'Страница не найдена' } },
    ],
  },
]);

export function App() {
  return <RouterProvider router={router} />;
}
