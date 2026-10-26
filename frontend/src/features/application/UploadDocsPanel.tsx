import { useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, FileUp, FlaskConical, Loader2, Send, UploadCloud } from 'lucide-react';
import { toast } from 'sonner';
import { useApplicationAction, useUploadDocument } from '@/api/hooks';
import type { Application, RequiredDocument } from '@/api/types';
import { DEMO_ENABLED } from '@/features/demo/DemoPanel';
import { Button } from '@/shared/ui/button';
import { Card, CardContent } from '@/shared/ui/card';
import { cn } from '@/shared/lib/utils';
import { ALLOWED_EXT, MAX_UPLOAD_MB, formatSize, validateUpload } from '@/shared/lib/files';

function DocRow({ app, doc }: { app: Application; doc: RequiredDocument }) {
  const upload = useUploadDocument(app.id);
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const uploaded = app.documents.find((d) => d.code === doc.code);

  const send = (file: File) => {
    // размер и формат проверяем до отправки — не ждём загрузки 20 МБ, чтобы получить отказ
    const invalid = validateUpload(file);
    setError(invalid);
    if (invalid) return;
    upload.mutate(
      { code: doc.code, file },
      {
        onSuccess: () => toast.success('Документ загружен', { description: 'Ключевые показатели распознаны автоматически.' }),
        onError: (e) => setError(e.message),
      },
    );
  };

  return (
    <div className={cn('rounded-2xl border p-4 transition-colors', uploaded ? 'border-st-success/30 bg-st-success-bg/50' : drag && 'border-primary bg-primary/5')}>
      <div className="flex items-start gap-3">
        <span className={cn('mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl', uploaded ? 'bg-st-success text-white' : 'bg-muted')}>
          {uploaded ? <CheckCircle2 className="size-5" /> : <FileUp className="size-4" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{doc.title}</p>
          <p className="text-sm text-muted-foreground">{doc.why}</p>
          {uploaded ? (
            <div className="mt-3 rounded-xl bg-background p-3 text-sm">
              <p className="font-medium">{uploaded.fileName} <span className="text-xs font-normal text-muted-foreground">· {formatSize(uploaded.size)}</span></p>
              {uploaded.extracted && (
                <dl className="mt-2 grid gap-x-4 gap-y-1 text-xs sm:grid-cols-2">
                  {Object.entries(uploaded.extracted).map(([k, v]) => <div key={k} className="flex justify-between gap-2"><dt className="text-muted-foreground">{k}</dt><dd className="font-medium tnum">{v}</dd></div>)}
                </dl>
              )}
              <p className="mt-2 text-[11px] text-muted-foreground">Распознано автоматически — специалист проверит значения. Демо: распознавание смоделировано, значения синтетические</p>
            </div>
          ) : (
            <div
              onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files[0]; if (f) send(f); }}
              className="mt-3 flex flex-col items-center gap-2 rounded-xl border border-dashed bg-background px-4 py-5 text-center"
            >
              <UploadCloud className="size-6 text-muted-foreground" />
              <p className="text-sm">Перетащите файл сюда или</p>
              <div className="flex flex-wrap justify-center gap-2">
                <Button size="sm" variant="outline" onClick={() => input.current?.click()} disabled={upload.isPending}>
                  {upload.isPending ? <Loader2 className="animate-spin" /> : null} Выбрать файл
                </Button>
                {DEMO_ENABLED && (
                  <Button size="sm" variant="ghost" disabled={upload.isPending} onClick={() => send(new File([new Uint8Array(180_000)], `${doc.code}_2026.pdf`, { type: 'application/pdf' }))}>
                    <FlaskConical /> Тестовый документ
                  </Button>
                )}
              </div>
              <p className="text-[11px] text-muted-foreground">PDF, JPG, PNG или XLSX до {MAX_UPLOAD_MB} МБ</p>
              {error && <p className="flex items-start gap-1.5 text-left text-sm text-st-negative" role="alert"><AlertCircle className="mt-0.5 size-4 shrink-0" />{error}</p>}
              <input ref={input} type="file" className="hidden" accept={ALLOWED_EXT.join(',')} onChange={(e) => { const f = e.target.files?.[0]; if (f) send(f); e.target.value = ''; }} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function UploadDocsPanel({ app }: { app: Application }) {
  const action = useApplicationAction(app.id);
  const ready = app.allowedActions.includes('provide_info');
  const left = app.requiredDocuments.filter((d) => !d.uploaded).length;
  return (
    <Card className="animate-fade-up">
      <CardContent className="space-y-3">
        {app.decision?.explanation && <p className="text-sm text-muted-foreground">{app.decision.explanation}</p>}
        {app.requiredDocuments.map((d) => <DocRow key={d.code} app={app} doc={d} />)}
        <div className="flex flex-col gap-2 pt-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted-foreground">{ready ? 'Все документы на месте' : `Осталось загрузить: ${left}`}</p>
          <Button size="lg" disabled={!ready || action.isPending} onClick={() => action.mutate({ path: 'provide-info' }, { onSuccess: () => toast.success('Отправлено на проверку'), onError: (e) => toast.error(e.message) })}>
            {action.isPending ? <Loader2 className="animate-spin" /> : <Send />} Отправить на проверку
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
