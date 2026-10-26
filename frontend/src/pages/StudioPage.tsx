import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { ArrowLeft, Copy, Download, FileUp, FlaskConical, Loader2, LogIn, Pencil, Plus, Sparkles, Trash2, Users } from 'lucide-react';
import { useAuth } from '@/app/auth';
import {
  downloadScenario, fetchPreset, fetchStudioClient, useCreateStudioClient, useDeleteStudioClient, useImportStudio,
  useStudioCatalog, useStudioClients, useStudioPersonas, useStudioPreview, useUpdateStudioClient,
  type ApplicationDraft, type ClientSpec, type StudioCreated,
} from '@/features/studio/api';
import { StudioForm } from '@/features/studio/StudioForm';
import { studioSpecValid } from '@/features/studio/validation';
import { StudioPreview } from '@/features/studio/StudioPreview';
import { Logo } from '@/shared/components/Logo';
import { EmptyState, ErrorState } from '@/shared/components/misc';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Card, CardContent } from '@/shared/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Skeleton } from '@/shared/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { cn } from '@/shared/lib/utils';
import { formatDateTime } from '@/shared/lib/format';

const API_MODE = import.meta.env.VITE_API_MODE;

/** Задержка перед пересчётом предпросмотра: не дёргаем сервер на каждый символ */
function useDebounced<T>(value: T, ms = 400) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/**
 * Студия синтетических данных (демо-режим): жюри само собирает клиента — из профиля или с нуля,
 * сразу видит, как система его оценит, создаёт и входит под ним, чтобы пройти весь путь.
 */
export function StudioPage() {
  if (API_MODE !== 'http' && API_MODE !== 'hybrid') {
    return (
      <StudioFrame>
        <EmptyState icon={<FlaskConical />} title="Студия работает только с сервером" description="Запустите проект через docker compose (режим VITE_API_MODE=http) — в браузерном демо-режиме студии нет." />
      </StudioFrame>
    );
  }
  return <Studio />;
}

function StudioFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-surface">
      <header className="border-b bg-background">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <Link to="/" aria-label="На главную"><Logo subtitle="Студия синтетических данных" /></Link>
          <Button asChild variant="outline" size="sm"><Link to="/login"><LogIn /> Вход в кабинет</Link></Button>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">{children}</main>
    </div>
  );
}

function Studio() {
  const catalog = useStudioCatalog();
  const personas = useStudioPersonas();
  const clients = useStudioClients();
  const [tab, setTab] = useState('new');
  const [spec, setSpec] = useState<ClientSpec | null>(null);
  const [preset, setPreset] = useState<string>('reliable');
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [application, setApplication] = useState<ApplicationDraft | null>(null);
  const [created, setCreated] = useState<StudioCreated | null>(null);
  const [toDelete, setToDelete] = useState<{ id: string; name: string } | null>(null);
  const create = useCreateStudioClient();
  const update = useUpdateStudioClient();
  const remove = useDeleteStudioClient();
  const importer = useImportStudio();
  const fileRef = useRef<HTMLInputElement>(null);
  const { login } = useAuth();
  const navigate = useNavigate();

  const debouncedSpec = useDebounced(spec);
  const debouncedApp = useDebounced(application);
  const preview = useStudioPreview(debouncedSpec, debouncedApp);

  const loadPreset = async (code: string) => {
    setPreset(code);
    setEditing(null);
    try { setSpec(await fetchPreset(code)); } catch (e) { toast.error((e as Error).message); }
  };

  useEffect(() => {
    if (catalog.data && !spec) {
      setApplication(catalog.data.defaultApplication);
      void loadPreset('reliable');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalog.data]);

  const enterAs = async (email: string, password: string) => {
    try {
      await login(email, password);
      navigate('/app');
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const save = () => {
    if (!spec) return;
    const onError = (e: Error) => toast.error(e.message);
    if (editing) {
      update.mutate({ id: editing.id, spec }, {
        onSuccess: (r) => { toast.success(`Клиент «${r.name}» обновлён`, { description: 'Новые заявки увидят изменённые данные.' }); setEditing(null); setTab('list'); },
        onError,
      });
    } else {
      create.mutate(spec, { onSuccess: (r) => setCreated(r), onError });
    }
  };

  const startEdit = async (id: string) => {
    try {
      const c = await fetchStudioClient(id);
      setSpec({ ...c.spec, user: { ...(c.spec.user ?? {}), password: null } });
      setEditing({ id, name: c.name });
      setPreset('');
      setTab('new');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) { toast.error((e as Error).message); }
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 200_000) { toast.error('Файл больше 200 КБ'); return; }
    importer.mutate(await file.text(), {
      onSuccess: (rows) => {
        toast.success(rows.length === 1 ? `Создан клиент «${rows[0].name}»` : `Создано клиентов: ${rows.length}`, {
          description: rows.flatMap((r) => r.warnings).join('; ') || undefined,
        });
        if (rows.length === 1) setCreated(rows[0]); else setTab('list');
      },
      onError: (e) => toast.error((e as Error).message),
    });
    if (fileRef.current) fileRef.current.value = '';
  };

  if (catalog.error) return <StudioFrame><ErrorState error={catalog.error} onRetry={() => catalog.refetch()} /></StudioFrame>;
  const cat = catalog.data;
  const busy = create.isPending || update.isPending;

  return (
    <StudioFrame>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight sm:text-3xl"><FlaskConical className="size-7 text-primary" /> Студия синтетических данных</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Соберите своего клиента — из готового профиля или с нуля. Справа сразу видно, как система его оценит и что решит по заявке.
            После создания войдите под ним и пройдите путь до выдачи.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge variant="outline" className="h-8 px-3">Демо-режим · все данные синтетические</Badge>
          <input ref={fileRef} type="file" accept=".yaml,.yml,.json" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} aria-label="Файл сценария" />
          <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()} disabled={importer.isPending}>
            {importer.isPending ? <Loader2 className="animate-spin" /> : <FileUp />} Импорт файла
          </Button>
        </div>
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="mb-4">
          <TabsTrigger value="new">{editing ? `Изменение: ${editing.name}` : 'Новый клиент'}</TabsTrigger>
          <TabsTrigger value="list"><Users className="size-4" /> Созданные{clients.data ? ` · ${clients.data.length}` : ''}</TabsTrigger>
        </TabsList>

        <TabsContent value="new">
          {!cat || !spec || !application ? (
            <div className="grid gap-4 lg:grid-cols-[1fr_420px]"><Skeleton className="h-[600px]" /><Skeleton className="h-[600px]" /></div>
          ) : (
            <>
              {!editing && (
                <section className="mb-4" aria-label="Готовые профили">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold">Начните с профиля</p>
                    {personas.data && (
                      <Select onValueChange={(i) => { const p = personas.data![Number(i)]; setSpec(p.spec); setPreset(''); }}>
                        <SelectTrigger className="h-8 w-auto gap-2 text-xs"><Copy className="size-3.5" /><SelectValue placeholder="Или взять за основу демо-персону" /></SelectTrigger>
                        <SelectContent>{personas.data.map((p, i) => <SelectItem key={p.title} value={String(i)}>{p.title}</SelectItem>)}</SelectContent>
                      </Select>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
                    {cat.presets.map((p) => (
                      <button
                        key={p.code}
                        type="button"
                        aria-pressed={preset === p.code}
                        onClick={() => loadPreset(p.code)}
                        className={cn('rounded-2xl border bg-card p-3 text-left transition-colors cursor-pointer hover:border-foreground/30', preset === p.code && 'border-primary ring-2 ring-primary/20')}
                      >
                        <span className="flex items-center gap-1.5 text-sm font-semibold">{p.code === 'random' && <Sparkles className="size-3.5 text-primary" />}{p.title}</span>
                        <span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground">{p.description}</span>
                        <span className="mt-1.5 block text-[11px] font-medium text-primary">→ {p.expected}</span>
                      </button>
                    ))}
                  </div>
                </section>
              )}
              <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_420px]">
                <div className="space-y-4">
                  <StudioForm spec={spec} onChange={setSpec} catalog={cat} editing={!!editing} />
                  <div className="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center gap-2 rounded-2xl border bg-background/95 p-3 shadow-lg backdrop-blur">
                    <Button size="lg" onClick={save} disabled={busy || !studioSpecValid(spec)}>
                      {busy ? <Loader2 className="animate-spin" /> : editing ? <Pencil /> : <Plus />} {editing ? 'Сохранить изменения' : 'Создать клиента'}
                    </Button>
                    {editing && <Button size="lg" variant="outline" onClick={() => { setEditing(null); void loadPreset('reliable'); }}>Отмена</Button>}
                    <p className="text-xs text-muted-foreground">
                      {editing ? 'ИНН, название и пользователь сохранятся; меняются данные во внешних системах.' : `Пароль по умолчанию — demo. Всего в студии можно создать до ${cat.maxClients} клиентов.`}
                    </p>
                  </div>
                </div>
                <aside className="lg:sticky lg:top-4" aria-label="Предпросмотр решения">
                  <StudioPreview preview={preview.data} loading={preview.isFetching} error={preview.error} catalog={cat} application={application} onApplication={setApplication} />
                </aside>
              </div>
            </>
          )}
        </TabsContent>

        <TabsContent value="list">
          {clients.isLoading ? <Skeleton className="h-40" />
            : clients.error ? <ErrorState error={clients.error} onRetry={() => clients.refetch()} />
            : !clients.data?.length ? (
              <EmptyState icon={<Users />} title="Пока никого нет" description="Создайте клиента на вкладке «Новый клиент» или импортируйте файл сценария." action={<Button onClick={() => setTab('new')}><Plus /> Новый клиент</Button>} />
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {clients.data.map((c) => (
                  <Card key={c.id}>
                    <CardContent className="space-y-3 py-4">
                      <div className="min-w-0">
                        <p className="truncate font-semibold">{c.title || c.name}</p>
                        <p className="truncate text-sm">{c.title ? c.name : c.okvedName}</p>
                        <p className="text-xs text-muted-foreground">ИНН {c.inn} · {c.region} · создан {formatDateTime(c.createdAt)}</p>
                        <p className="text-xs text-muted-foreground">Вход: <span className="font-medium text-foreground">{c.email}</span> · заявок: {c.applications}</p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" onClick={() => c.email && enterAs(c.email, 'demo')} title="Если пароль меняли — войдите через страницу входа"><LogIn /> Войти (пароль demo)</Button>
                        <Button size="sm" variant="outline" onClick={() => startEdit(c.id)}><Pencil /> Изменить</Button>
                        <Button size="sm" variant="outline" onClick={() => downloadScenario(c.id, c.inn).catch((e) => toast.error(e.message))}><Download /> Файл</Button>
                        <Button size="sm" variant="ghost" onClick={() => setToDelete({ id: c.id, name: c.name })} aria-label={`Удалить ${c.name}`}><Trash2 /> Удалить</Button>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
        </TabsContent>
      </Tabs>

      <Dialog open={!!created} onOpenChange={(o) => !o && setCreated(null)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Клиент создан</DialogTitle>
            <DialogDescription>{created?.name} · ИНН {created?.inn}. Данные уже во «внешних системах» — ЕГРЮЛ, БКИ, ФНС и АБС.</DialogDescription>
          </DialogHeader>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-xl bg-muted p-4 text-sm">
            <dt className="text-muted-foreground">Email</dt><dd className="font-mono font-semibold">{created?.email}</dd>
            <dt className="text-muted-foreground">Пароль</dt><dd className="font-mono font-semibold">{created?.password}</dd>
          </dl>
          {!!created?.warnings.length && <ul className="text-xs text-muted-foreground">{created.warnings.map((w) => <li key={w}>• {w}</li>)}</ul>}
          <DialogFooter className="flex-wrap gap-2">
            <Button variant="outline" onClick={() => { setCreated(null); void loadPreset(preset || 'random'); }}><Plus /> Создать ещё</Button>
            <Button variant="outline" onClick={() => created && downloadScenario(created.id, created.inn).catch((e) => toast.error(e.message))}><Download /> Файл сценария</Button>
            <Button onClick={() => created && enterAs(created.email, created.password)}><LogIn /> Войти как этот клиент</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Удалить «{toDelete?.name}»?</DialogTitle>
            <DialogDescription>Удалятся компания, пользователь, все её заявки и кредиты, а также данные во внешних системах.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setToDelete(null)}>Оставить</Button>
            <Button
              variant="destructive"
              disabled={remove.isPending}
              onClick={() => toDelete && remove.mutate(toDelete.id, { onSuccess: () => { toast.success('Клиент удалён'); setToDelete(null); }, onError: (e) => toast.error((e as Error).message) })}
            >
              Удалить
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <p className="mt-8 flex items-center gap-2 text-xs text-muted-foreground">
        <ArrowLeft className="size-3.5" /> Формат файла сценария и все поля описаны в docs/studio.md. Сброс демо удаляет клиентов студии, встроенные персоны остаются.
      </p>
    </StudioFrame>
  );
}
