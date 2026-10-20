import { LogOut, Moon, Sun, UserRound } from 'lucide-react';
import { useNavigate } from 'react-router';
import { useAuth } from '../auth';
import { useTheme } from '../theme';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/shared/ui/dropdown-menu';

export function UserMenu({ dark = false }: { dark?: boolean }) {
  const { session, company, logout } = useAuth();
  const { theme, toggle } = useTheme();
  const navigate = useNavigate();
  if (!session) return null;
  const initials = session.user.fullName.split(' ').map((p) => p[0]).slice(0, 2).join('');
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={`grid size-10 place-items-center rounded-full text-sm font-bold cursor-pointer outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40 ${dark ? 'bg-white/10 text-white hover:bg-white/20' : 'bg-muted hover:bg-accent'}`}
          aria-label="Меню пользователя"
        >
          {initials}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="text-foreground">
          <span className="flex items-center gap-2 font-semibold"><UserRound className="size-4" />{session.user.fullName}</span>
          <span className="mt-0.5 block font-normal text-muted-foreground">{session.user.title ?? company?.position}</span>
          <span className="block font-normal text-muted-foreground">{session.user.email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={(e) => { e.preventDefault(); toggle(); }}>
          {theme === 'dark' ? <Sun /> : <Moon />} {theme === 'dark' ? 'Светлая тема' : 'Тёмная тема'}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => { logout(); navigate('/'); }}>
          <LogOut /> Выйти
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
