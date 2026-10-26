import { Link } from 'react-router';
import { Button } from '@/shared/ui/button';

export function NotFoundPage() {
  return (
    <div className="grid min-h-[60vh] place-items-center px-4 text-center">
      <div>
        <p className="text-6xl font-black text-primary">404</p>
        <h1 className="mt-2 text-2xl font-bold">Страница не найдена</h1>
        <p className="mt-1 text-muted-foreground">Возможно, ссылка устарела.</p>
        <Button className="mt-5" asChild><Link to="/">На главную</Link></Button>
      </div>
    </div>
  );
}
