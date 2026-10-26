import { useState } from 'react';
import { Link } from 'react-router';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { CONSENTS, PD_VERSION } from './consents';

/**
 * «Подробнее» к согласию в заявке: полный текст в окне, чтобы не потерять заполненную анкету.
 * Стоит внутри <label> с галочкой — клик по ссылке галочку не переключает.
 */
export function ConsentLink({ id }: { id: (typeof CONSENTS)[number]['id'] }) {
  const [open, setOpen] = useState(false);
  const c = CONSENTS.find((x) => x.id === id)!;
  return (
    <>
      <button
        type="button"
        className="mt-1 inline cursor-pointer text-xs font-medium text-foreground underline underline-offset-4 hover:no-underline"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen(true);
        }}
      >
        Подробнее
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{c.title}</DialogTitle>
            <DialogDescription>Редакция {PD_VERSION}. Учебный прототип — данные синтетические.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2 text-sm leading-relaxed">{c.body}</div>
          <p className="text-xs text-muted-foreground">
            Как обрабатываются данные, ваши права и как отозвать согласие —{' '}
            <Link to="/privacy" target="_blank" rel="noopener" className="underline underline-offset-4">политика обработки персональных данных</Link> (откроется в новой вкладке).
          </p>
        </DialogContent>
      </Dialog>
    </>
  );
}
