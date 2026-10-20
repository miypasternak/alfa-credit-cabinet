import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { Loader2 } from 'lucide-react';
import type { Role } from '@/api/types';
import { useAuth } from '../auth';

export function FullScreenLoader() {
  return (
    <div className="grid min-h-screen place-items-center" aria-busy="true">
      <Loader2 className="size-6 animate-spin text-muted-foreground" />
    </div>
  );
}

export function RequireAuth({ role, children }: { role: Role; children: ReactNode }) {
  const { session, loading } = useAuth();
  const location = useLocation();
  if (loading) return <FullScreenLoader />;
  if (!session) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  if (session.user.role !== role) return <Navigate to={session.user.role === 'analyst' ? '/bank' : '/app'} replace />;
  return <>{children}</>;
}
