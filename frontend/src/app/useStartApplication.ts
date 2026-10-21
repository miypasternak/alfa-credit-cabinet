import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { useCreateApplication } from '@/api/hooks';
import type { ProductCode, Purpose } from '@/api/types';
import { useAuth } from './auth';

/** Создаёт черновик на сервере и открывает мастер заявки */
export function useStartApplication() {
  const { company } = useAuth();
  const create = useCreateApplication();
  const navigate = useNavigate();
  const start = async (p: { productCode: ProductCode; amount: number; termMonths: number; purpose?: Purpose | null; purposeText?: string }, companyId?: string) => {
    const cid = companyId ?? company?.id;
    if (!cid) return;
    try {
      const app = await create.mutateAsync({ companyId: cid, ...p });
      navigate(`/app/apply/${app.id}`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  return { start, isPending: create.isPending };
}
