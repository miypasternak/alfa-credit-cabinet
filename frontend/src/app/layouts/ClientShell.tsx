import { NavLink, Outlet } from 'react-router';
import { FileText, Home, Landmark, Newspaper, Sparkles, Wallet } from 'lucide-react';
import { useApplications } from '@/api/hooks';
import { STATUS_META } from '@/entities/application/statusMeta';
import { AssistantProvider, useAssistantPanel } from '@/features/assistant/AssistantProvider';
import { CompanySwitcher } from '@/features/company/CompanySwitcher';
import { DemoPanel } from '@/features/demo/DemoPanel';
import { NotificationsBell } from '@/features/notifications/NotificationsBell';
import { Logo } from '@/shared/components/Logo';
import { Button } from '@/shared/ui/button';
import { cn } from '@/shared/lib/utils';
import { useAuth } from '../auth';
import { UserMenu } from './UserMenu';

const NAV = [
  { to: '/app', label: 'Главная', icon: Home, end: true },
  { to: '/app/financing', label: 'Финансирование', short: 'Подбор', icon: Wallet },
  { to: '/app/applications', label: 'Заявки', icon: FileText, badge: true },
  { to: '/app/loans', label: 'Кредиты', icon: Landmark },
  { to: '/app/feed', label: 'Лента', icon: Newspaper },
];

function useActionCount() {
  const { company } = useAuth();
  const { data } = useApplications(company?.id, 'active');
  return data?.filter((a) => STATUS_META[a.status].needsClientAction && a.status !== 'DRAFT').length ?? 0;
}

function AssistantButton({ className }: { className?: string }) {
  const { open } = useAssistantPanel();
  return (
    <Button variant="outline" className={cn('max-sm:size-10 max-sm:px-0', className)} onClick={() => open()} aria-label="Финансовый помощник">
      <Sparkles className="text-primary" /> <span className="hidden sm:inline">Помощник</span>
    </Button>
  );
}

function Shell() {
  const count = useActionCount();
  return (
    <div className="min-h-screen bg-surface">
      {/* Сайдбар (desktop) */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r bg-background p-4 lg:flex">
        <Logo to="/app" className="px-1" />
        <div className="mt-6"><CompanySwitcher /></div>
        <nav className="mt-6 flex flex-col gap-1" aria-label="Основная навигация">
          {NAV.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.end}
              className={({ isActive }) =>
                cn('flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors', isActive ? 'bg-foreground text-background' : 'text-muted-foreground hover:bg-muted hover:text-foreground')
              }
            >
              <n.icon className="size-[18px]" />
              {n.label}
              {n.badge && count > 0 && <span className="ml-auto grid min-w-5 h-5 place-items-center rounded-full bg-primary px-1.5 text-[11px] font-bold text-white">{count}</span>}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto rounded-2xl bg-muted p-4">
          <p className="text-sm font-semibold">Не знаете, что выбрать?</p>
          <p className="mt-1 text-xs text-muted-foreground">Опишите задачу своими словами — помощник подберёт продукт.</p>
          <AssistantButton className="mt-3 w-full" />
        </div>
      </aside>

      {/* Верхняя панель */}
      <header className="sticky top-0 z-20 border-b bg-background/85 backdrop-blur-md lg:pl-64">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-2 px-3 min-[360px]:px-4 sm:gap-3 sm:px-6">
          <Logo to="/app" className="lg:hidden" subtitle="Кредитный кабинет" />
          <div className="hidden min-w-0 md:block lg:hidden"><CompanySwitcher /></div>
          <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-1.5">
            <DemoPanel />
            <AssistantButton />
            <NotificationsBell basePath="/app" />
            <UserMenu />
          </div>
        </div>
      </header>

      <main className="lg:pl-64 pb-24 lg:pb-10">
        <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
          <div className="mb-5 md:hidden"><CompanySwitcher /></div>
          <Outlet />
        </div>
      </main>

      {/* Нижняя навигация (mobile) */}
      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t bg-background/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)] lg:hidden" aria-label="Навигация">
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => cn('relative flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-medium', isActive ? 'text-primary' : 'text-muted-foreground')}>
            <n.icon className="size-5" />
            {n.short ?? n.label}
            {n.badge && count > 0 && <span className="absolute top-1.5 left-1/2 ml-2 grid min-w-4 h-4 place-items-center rounded-full bg-primary px-1 text-[10px] font-bold text-white">{count}</span>}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

export function ClientShell() {
  return (
    <AssistantProvider>
      <Shell />
    </AssistantProvider>
  );
}
