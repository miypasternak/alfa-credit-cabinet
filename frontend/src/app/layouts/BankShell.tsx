import { NavLink, Outlet } from 'react-router';
import { DemoPanel } from '@/features/demo/DemoPanel';
import { NotificationsBell } from '@/features/notifications/NotificationsBell';
import { Logo } from '@/shared/components/Logo';
import { cn } from '@/shared/lib/utils';
import { UserMenu } from './UserMenu';

export function BankShell() {
  return (
    <div className="min-h-screen bg-surface">
      <header className="sticky top-0 z-20 bg-alfa-dark text-white">
        <div className="mx-auto flex h-16 max-w-[1400px] items-center gap-6 px-4 sm:px-6">
          <Logo to="/bank" dark subtitle="Кредитный конвейер · банк" />
          <nav className="hidden items-center gap-1 sm:flex" aria-label="Разделы">
            <NavLink to="/bank" end className={({ isActive }) => cn('rounded-full px-4 py-2 text-sm font-medium', isActive ? 'bg-white text-alfa-dark' : 'text-neutral-300 hover:bg-white/10')}>
              Очередь заявок
            </NavLink>
          </nav>
          <div className="ml-auto flex items-center gap-1.5 [&_button[aria-label^=Уведомления]]:text-white [&_button[aria-label^=Уведомления]:hover]:bg-white/10">
            <DemoPanel dark />
            <NotificationsBell basePath="/bank" />
            <UserMenu dark />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6">
        <Outlet />
      </main>
    </div>
  );
}
