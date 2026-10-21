import { Building2, Check, ChevronsUpDown } from 'lucide-react';
import { useNavigate } from 'react-router';
import { useAuth } from '@/app/auth';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@/shared/ui/dropdown-menu';

/** Один человек может представлять несколько компаний */
export function CompanySwitcher() {
  const { session, company, setCompanyId } = useAuth();
  const navigate = useNavigate();
  if (!session || !company) return null;
  const many = session.companies.length > 1;
  const trigger = (
    <button
      type="button"
      disabled={!many}
      className="flex min-w-0 max-w-full items-center gap-2.5 rounded-xl border bg-card px-3 py-2 text-left transition-colors enabled:hover:bg-muted enabled:cursor-pointer disabled:cursor-default"
    >
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted"><Building2 className="size-4" /></span>
      <span className="min-w-0">
        <span className="block truncate text-sm font-semibold leading-tight">{company.name}</span>
        <span className="block truncate text-[11px] text-muted-foreground">ИНН {company.inn} · {company.position}</span>
      </span>
      {many && <ChevronsUpDown className="ml-auto size-4 shrink-0 text-muted-foreground" />}
    </button>
  );
  if (!many) return trigger;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        <DropdownMenuLabel>Ваши компании</DropdownMenuLabel>
        {session.companies.map((c) => (
          <DropdownMenuItem key={c.id} onSelect={() => { setCompanyId(c.id); navigate('/app'); }}>
            <Building2 />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{c.name}</span>
              <span className="block text-xs text-muted-foreground">{c.okvedName}</span>
            </span>
            {c.id === company.id && <Check className="text-primary!" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
