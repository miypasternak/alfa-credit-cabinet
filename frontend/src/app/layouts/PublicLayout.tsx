import { Link, Outlet, useLocation } from 'react-router';
import { LogIn, LayoutDashboard } from 'lucide-react';
import { Logo } from '@/shared/components/Logo';
import { ScrollTopButton } from '@/shared/components/ScrollTopButton';
import { scrollToTop } from '@/shared/lib/scroll';
import { Button } from '@/shared/ui/button';
import { useAuth } from '../auth';

export function PublicLayout() {
  const { session } = useAuth();
  const home = session?.user.role === 'analyst' ? '/bank' : '/app';
  const { pathname } = useLocation();
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="bg-black text-white">
        <div className="mx-auto flex h-20 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <span onClickCapture={() => pathname === '/' && scrollToTop()} className="contents">
            <Logo dark subtitle="Малый и микробизнес" />
          </span>
          <nav className="hidden items-center gap-1 text-sm font-medium md:flex" aria-label="Разделы">
            {[['/#calculator', 'Расчёт'], ['/#products', 'Кредитные программы'], ['/#how', 'Как это работает'], ['/#faq', 'Вопросы']].map(([href, label]) => (
              <a key={href} href={href} className="rounded-full px-4 py-2 text-neutral-300 transition-colors hover:bg-alfa-surface hover:text-white">
                {label}
              </a>
            ))}
          </nav>
          {session ? (
            <Button asChild className="bg-white text-alfa-dark hover:bg-neutral-100">
              <Link to={home}><LayoutDashboard className="text-primary" /> В кабинет</Link>
            </Button>
          ) : (
            <Button asChild className="bg-white text-alfa-dark hover:bg-neutral-100 shadow-none">
              <Link to="/login"><LogIn className="text-primary" /> Войти<span className="max-[400px]:hidden"> в кабинет</span></Link>
            </Button>
          )}
        </div>
      </header>
      <main className="flex-1">
        <Outlet />
      </main>
      <footer className="border-t bg-surface">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-8 text-xs text-muted-foreground sm:flex-row sm:justify-between sm:px-6 lg:px-8">
          <p>Прототип для хакатона «Альфа-Будущее». Не является сайтом банка — все данные синтетические.</p>
          <p className="flex flex-wrap gap-x-4 gap-y-1">
            <Link to="/privacy" className="font-medium text-foreground underline-offset-4 hover:underline">Обработка персональных данных</Link>
            <span>Интеграции с ЕГРЮЛ, БКИ и ФНС смоделированы локальными моками.</span>
          </p>
        </div>
      </footer>
      <ScrollTopButton />
    </div>
  );
}
