import { useState } from 'react';
import { Link } from 'react-router';
import { FileText, Plus } from 'lucide-react';
import { useApplications } from '@/api/hooks';
import { useCompany } from '@/app/auth';
import { ApplicationCard } from '@/entities/application/components';
import { isActive } from '@/entities/application/statusMeta';
import { EmptyState, ErrorState, PageHeader } from '@/shared/components/misc';
import { Button } from '@/shared/ui/button';
import { Skeleton } from '@/shared/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '@/shared/ui/tabs';

export function ApplicationsPage() {
  const company = useCompany();
  const { data, isLoading, error, refetch } = useApplications(company.id);
  const [tab, setTab] = useState('active');
  const list = (data ?? []).filter((a) => (tab === 'active' ? isActive(a.status) : tab === 'done' ? !isActive(a.status) : true));
  return (
    <div>
      <PageHeader title="Заявки" description={company.name} actions={<Button asChild><Link to="/app/financing"><Plus /> Новая заявка</Link></Button>} />
      <Tabs value={tab} onValueChange={setTab} className="mb-4">
        <TabsList>
          <TabsTrigger value="active">В работе</TabsTrigger>
          <TabsTrigger value="done">Завершённые</TabsTrigger>
          <TabsTrigger value="all">Все</TabsTrigger>
        </TabsList>
      </Tabs>
      {isLoading ? <div className="grid gap-3 md:grid-cols-2"><Skeleton className="h-40" /><Skeleton className="h-40" /></div>
        : error ? <ErrorState error={error} onRetry={refetch} />
        : list.length === 0 ? <EmptyState icon={<FileText />} title={tab === 'active' ? 'Нет заявок в работе' : 'Здесь пока пусто'} description="Подберите финансирование — заявка займёт пару минут." action={<Button asChild><Link to="/app/financing"><Plus /> Подобрать</Link></Button>} />
        : <div className="grid gap-3 md:grid-cols-2">{list.map((a) => <ApplicationCard key={a.id} app={a} />)}</div>}
    </div>
  );
}
